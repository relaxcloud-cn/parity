use std::fmt::Write as _;

use invoice_core::fingerprint::{format_yuan_cents, to_chinese_capital};
use invoice_core::model::UserProfile;

use crate::error::ExportError;
use crate::pagination::{
    DAILY_ROWS_PER_FORM, DailyForm, EntertainmentForm, ReimbursementPlan, TRAVEL_ROWS_PER_SHEET,
    TravelRow,
};

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn render_daily_form(out: &mut String, profile: &UserProfile, date: &str, form: &DailyForm) {
    let _ = writeln!(
        out,
        "<div class=\"sheet-box\"><h2>费用报销单</h2>\
         <div class=\"meta\"><span>姓名：{}</span><span>部门：{}</span><span>日期：{}</span></div>\
         <table><thead><tr><th>用途（明细）</th><th class=\"num\">金额</th></tr></thead><tbody>",
        esc(&profile.name),
        esc(&profile.department),
        esc(date)
    );
    for idx in 0..DAILY_ROWS_PER_FORM {
        if let Some(it) = form.items.get(idx) {
            let _ = writeln!(
                out,
                "<tr><td>{}</td><td class=\"num\">{}</td></tr>",
                esc(&it.purpose),
                format_yuan_cents(it.amount_cents)
            );
        } else {
            out.push_str("<tr><td>&nbsp;</td><td>&nbsp;</td></tr>\n");
        }
    }
    let capital = to_chinese_capital(form.subtotal_cents).unwrap_or_default();
    let _ = writeln!(
        out,
        "<tr class=\"total\"><td>金额合计（{}）</td><td class=\"num\">{}</td></tr>\
         </tbody></table>\
         <div class=\"sign\">部门负责人（签字）：__________________</div>\
         <p class=\"note\">注：此表可报销交通费、日常费用等。交通费要写明详细行程。滴滴发票需提供行程单</p></div>",
        esc(&capital),
        format_yuan_cents(form.subtotal_cents)
    );
}

fn render_travel_sheet(out: &mut String, profile: &UserProfile, rows: &[TravelRow]) {
    let total_cents: i64 = rows.iter().map(|r| r.total_cents).sum();
    let total_docs: usize = rows.iter().map(|r| r.attachment_count).sum();
    let project = rows.first().map_or("", |r| r.project_name.as_str());
    let capital = to_chinese_capital(total_cents).unwrap_or_default();

    let _ = writeln!(
        out,
        "<section class=\"page\"><div class=\"sheet-box\"><h2>差旅费报销表</h2>\
         <div class=\"meta\"><span>姓名：{}</span><span>部门：{}</span><span>职务：{}</span></div>\
         <div class=\"meta\"><span>项目名称：{}</span><span>附单据：{} 张</span></div>\
         <table><thead><tr><th>出差地点</th><th>起止日期</th><th class=\"num\">飞机</th>\
         <th class=\"num\">火车</th><th class=\"num\">市内交通</th><th class=\"num\">住宿费</th>\
         <th class=\"num\">补助</th></tr></thead><tbody>",
        esc(&profile.name),
        esc(&profile.department),
        esc(&profile.title),
        esc(project),
        total_docs
    );

    for idx in 0..TRAVEL_ROWS_PER_SHEET {
        if let Some(r) = rows.get(idx) {
            let _ = writeln!(
                out,
                "<tr><td>{}</td><td>{}</td><td class=\"num\">{}</td><td class=\"num\">{}</td>\
                 <td class=\"num\">{}</td><td class=\"num\">{}</td><td class=\"num\">{}</td></tr>",
                esc(&r.destination),
                esc(&r.date_range),
                format_yuan_cents(r.flight_cents),
                format_yuan_cents(r.train_cents),
                format_yuan_cents(r.local_taxi_cents),
                format_yuan_cents(r.lodging_cents),
                format_yuan_cents(r.allowance_cents),
            );
        } else {
            out.push_str("<tr><td colspan=\"7\">&nbsp;</td></tr>\n");
        }
    }

    let _ = writeln!(
        out,
        "<tr class=\"total\"><td colspan=\"5\">报销金额合计（{}）</td><td colspan=\"2\" class=\"num\">{}</td></tr>\
         </tbody></table>\
         <div class=\"sign\">部门负责人（签字）：______________ 总经理（签字）：______________</div>\
         </div></section>",
        esc(&capital),
        format_yuan_cents(total_cents)
    );
}

fn render_entertainment_sheet(out: &mut String, profile: &UserProfile, form: &EntertainmentForm) {
    let capital = to_chinese_capital(form.amount_cents).unwrap_or_default();
    let _ = writeln!(
        out,
        "<section class=\"page\"><div class=\"sheet-box\"><h2>招待费申请表</h2>\
         <div class=\"meta\"><span>部门：{}</span><span>姓名：{}</span><span>职务：{}</span></div>\
         <div class=\"meta\"><span>报销时间：{}</span><span>招待地址：{}</span></div>\
         <div class=\"meta\"><span>招待目的：{}</span><span>类别：{}</span></div>\
         <div class=\"total-bar\">招待金额合计（{}）：¥{}</div>\
         <div class=\"sign\">部门负责人（签字）：______________ 总经理（签字）：______________</div>\
         </div></section>",
        esc(&profile.department),
        esc(&profile.name),
        esc(&profile.title),
        esc(&form.date),
        esc(&form.location),
        esc(&form.purpose),
        esc(&form.sub_type),
        esc(&capital),
        format_yuan_cents(form.amount_cents)
    );
}

/// 生成 1:1 复刻《报销贴票单据模板》的跨平台 A4 打印 HTML（无 `LibreOffice` 依赖）
pub fn render_printable_html(
    plan: &ReimbursementPlan,
    profile: &UserProfile,
    report_date: &str,
) -> Result<String, ExportError> {
    if plan.daily_pages.is_empty()
        && plan.travel_rows.is_empty()
        && plan.entertainment_forms.is_empty()
    {
        return Err(ExportError::EmptyBatch);
    }

    let mut html = String::from(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">\
         <title>报销贴票单据</title><style>\
         @page{size:A4 portrait;margin:10mm;}\
         *{box-sizing:border-box;}\
         body{font-family:sans-serif;color:#111;font-size:12px;margin:12px;}\
         .page{page-break-after:always;}\
         .sheet-box{border:1px solid #222;padding:10px;margin-bottom:12px;}\
         h2{text-align:center;margin:0 0 8px;font-size:15px;letter-spacing:2px;}\
         .meta{display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;}\
         table{width:100%;border-collapse:collapse;}\
         th,td{border:1px solid #333;padding:4px 6px;white-space:nowrap;}\
         .num{text-align:right;font-variant-numeric:tabular-nums;}\
         .total,.total-bar{font-weight:bold;margin:8px 0;}\
         .sign{margin-top:8px;}\
         .note{font-size:10px;color:#555;margin:6px 0 0;}\
         </style></head><body>\n",
    );

    for page in &plan.daily_pages {
        html.push_str("<section class=\"page\">\n");
        for form in &page.forms {
            render_daily_form(&mut html, profile, report_date, form);
        }
        html.push_str("</section>\n");
    }

    for chunk in plan.travel_rows.chunks(TRAVEL_ROWS_PER_SHEET) {
        render_travel_sheet(&mut html, profile, chunk);
    }

    for form in &plan.entertainment_forms {
        render_entertainment_sheet(&mut html, profile, form);
    }

    html.push_str("</body></html>");
    Ok(html)
}
