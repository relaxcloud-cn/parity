use std::fmt::Write as _;

use invoice_core::fingerprint::{format_yuan_cents, to_chinese_capital};
use invoice_core::model::UserProfile;

use crate::error::ExportError;
use crate::pagination::{
    DAILY_FORMS_PER_PAGE, DAILY_ROWS_PER_FORM, DailyForm, EntertainmentForm, ReimbursementPlan,
    TRAVEL_ROWS_PER_SHEET, TravelRow,
};

fn esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn fmt_nonzero(cents: i64) -> String {
    if cents == 0 {
        String::new()
    } else {
        format_yuan_cents(cents)
    }
}

fn render_daily_form(
    out: &mut String,
    profile: &UserProfile,
    date: &str,
    form: Option<&DailyForm>,
) {
    let name = form.map_or("", |_| profile.name.as_str());
    let dept = form.map_or("", |_| profile.department.as_str());
    let dt = form.map_or("", |_| date);

    let _ = writeln!(
        out,
        "<div class=\"daily-form\">\
         <div class=\"sheet-title\">费用报销单</div>\
         <table class=\"xls-table daily-table\">\
         <colgroup><col style=\"width:14%\"><col style=\"width:20%\"><col style=\"width:12%\">\
         <col style=\"width:20%\"><col style=\"width:12%\"><col style=\"width:22%\"></colgroup>\
         <tbody>\
         <tr><td class=\"lbl\">姓名</td><td class=\"val\">{}</td>\
         <td class=\"lbl\">部门</td><td class=\"val\">{}</td>\
         <td class=\"lbl\">日期</td><td class=\"val num-l\">{}</td></tr>\
         <tr class=\"hdr\"><td colspan=\"4\">用途（明细）</td><td colspan=\"2\">金额</td></tr>",
        esc(name),
        esc(dept),
        esc(dt),
    );

    for idx in 0..DAILY_ROWS_PER_FORM {
        if let Some(it) = form.and_then(|f| f.items.get(idx)) {
            let _ = writeln!(
                out,
                "<tr class=\"data-row\"><td colspan=\"4\" class=\"left\">{}</td>\
                 <td colspan=\"2\" class=\"num\">{}</td></tr>",
                esc(&it.purpose),
                format_yuan_cents(it.amount_cents),
            );
        } else {
            out.push_str(
                "<tr class=\"data-row\"><td colspan=\"4\">&nbsp;</td><td colspan=\"2\">&nbsp;</td></tr>\n",
            );
        }
    }

    let total_str = form.map_or_else(String::new, |f| {
        let cap = to_chinese_capital(f.subtotal_cents).unwrap_or_default();
        format!("¥{}（大写：{}）", format_yuan_cents(f.subtotal_cents), cap)
    });
    let _ = writeln!(
        out,
        "<tr><td class=\"lbl\">金额合计</td><td colspan=\"5\" class=\"total-val\">{}</td></tr>\
         <tr><td class=\"lbl\">部门负责人（签字）</td><td colspan=\"5\">&nbsp;</td></tr>\
         </tbody></table>\
         <div class=\"note\">注：此表可报销交通费、日常费用等。交通费要写明详细行程。滴滴发票需提供行程单</div>\
         </div>",
        esc(&total_str),
    );
}

fn render_travel_sheet(out: &mut String, profile: &UserProfile, rows: &[TravelRow]) {
    let total_cents: i64 = rows.iter().map(|r| r.total_cents).sum();
    let total_docs: usize = rows.iter().map(|r| r.attachment_count).sum();
    let project = rows.first().map_or("", |r| r.project_name.as_str());
    let reason = if project.is_empty() || project == "通用出差" {
        "项目出差"
    } else {
        project
    };
    let capital = to_chinese_capital(total_cents).unwrap_or_default();

    let _ = writeln!(
        out,
        "<section class=\"page\"><div class=\"sheet-wrap\">\
         <div class=\"sheet-title\">差旅费报销表</div>\
         <table class=\"xls-table travel-table\">\
         <colgroup><col style=\"width:17%\"><col style=\"width:21%\"><col style=\"width:11%\">\
         <col style=\"width:11%\"><col style=\"width:12%\"><col style=\"width:14%\"><col style=\"width:14%\"></colgroup>\
         <tbody>\
         <tr><td class=\"lbl\">姓名</td><td class=\"val\">{}</td>\
         <td class=\"lbl\">部门</td><td class=\"val\">{}</td>\
         <td class=\"lbl\">职务</td><td colspan=\"2\" class=\"val\">{}</td></tr>\
         <tr><td class=\"lbl\">项目名称</td><td colspan=\"6\" class=\"left\">{}</td></tr>\
         <tr><td class=\"lbl\">出差事由</td><td colspan=\"3\" class=\"left\">{}</td>\
         <td class=\"lbl\">附单据</td><td colspan=\"2\" class=\"val\">{} 张</td></tr>\
         <tr class=\"hdr\"><td rowspan=\"2\">出差地点</td><td rowspan=\"2\">起止日期</td>\
         <td colspan=\"3\">交通费</td><td rowspan=\"2\">住宿费</td><td rowspan=\"2\">补助</td></tr>\
         <tr class=\"hdr\"><td>飞机</td><td>火车</td><td>市内交通</td></tr>",
        esc(&profile.name),
        esc(&profile.department),
        esc(&profile.title),
        esc(project),
        esc(reason),
        total_docs,
    );

    for idx in 0..TRAVEL_ROWS_PER_SHEET {
        if let Some(r) = rows.get(idx) {
            let _ = writeln!(
                out,
                "<tr class=\"data-row\"><td>{}</td><td class=\"num-c\">{}</td>\
                 <td class=\"num\">{}</td><td class=\"num\">{}</td><td class=\"num\">{}</td>\
                 <td class=\"num\">{}</td><td class=\"num\">{}</td></tr>",
                esc(&r.destination),
                esc(&r.date_range),
                fmt_nonzero(r.flight_cents),
                fmt_nonzero(r.train_cents),
                fmt_nonzero(r.local_taxi_cents),
                fmt_nonzero(r.lodging_cents),
                fmt_nonzero(r.allowance_cents),
            );
        } else {
            out.push_str(
                "<tr class=\"data-row\"><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td>\
                 <td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>\n",
            );
        }
    }

    let _ = writeln!(
        out,
        "<tr><td class=\"lbl\">报销金额合计</td><td colspan=\"6\" class=\"total-val\">¥{}（大写：{}）</td></tr>\
         <tr class=\"sign-row\"><td class=\"lbl\">部门负责人（签字）</td><td colspan=\"6\">&nbsp;</td></tr>\
         <tr class=\"sign-row\"><td class=\"lbl\">总经理（签字）</td><td colspan=\"6\">&nbsp;</td></tr>\
         </tbody></table></div></section>",
        format_yuan_cents(total_cents),
        esc(&capital),
    );
}

fn entertainment_cell(form: &EntertainmentForm, kind: &str) -> String {
    if form.sub_type.eq_ignore_ascii_case(kind) {
        format_yuan_cents(form.amount_cents)
    } else {
        String::new()
    }
}

fn render_entertainment_sheet(out: &mut String, profile: &UserProfile, form: &EntertainmentForm) {
    let capital = to_chinese_capital(form.amount_cents).unwrap_or_default();
    let _ = writeln!(
        out,
        "<section class=\"page\"><div class=\"sheet-wrap\">\
         <div class=\"sheet-title\">招待费申请表</div>\
         <table class=\"xls-table ent-table\">\
         <colgroup><col style=\"width:18%\"><col style=\"width:11%\"><col style=\"width:16%\">\
         <col style=\"width:11%\"><col style=\"width:16%\"><col style=\"width:11%\"><col style=\"width:17%\"></colgroup>\
         <tbody>\
         <tr><td class=\"lbl\">部门</td><td colspan=\"6\" class=\"left\">{}</td></tr>\
         <tr><td class=\"lbl\">姓名</td><td colspan=\"2\" class=\"val\">{}</td>\
         <td class=\"lbl\">职务</td><td colspan=\"3\" class=\"val\">{}</td></tr>\
         <tr><td class=\"lbl\">报销时间</td><td colspan=\"2\" class=\"num-c\">{}</td>\
         <td class=\"lbl\">招待地址</td><td colspan=\"3\" class=\"left\">{}</td></tr>\
         <tr><td class=\"lbl\">招待目的</td><td colspan=\"6\" class=\"left\">{}</td></tr>\
         <tr><td rowspan=\"2\" class=\"lbl\">费用类别</td>\
         <td class=\"lbl\">餐费</td><td class=\"num\">{}</td>\
         <td class=\"lbl\">娱乐</td><td class=\"num\">{}</td>\
         <td class=\"lbl\">交通</td><td class=\"num\">{}</td></tr>\
         <tr><td class=\"lbl\">住宿费</td><td class=\"num\">{}</td>\
         <td class=\"lbl\">礼品</td><td class=\"num\">{}</td>\
         <td class=\"lbl\">其他</td><td class=\"num\">{}</td></tr>\
         <tr><td class=\"lbl\">招待金额合计</td><td colspan=\"6\" class=\"total-val\">¥{}（大写：{}）</td></tr>\
         <tr class=\"sign-row\"><td class=\"lbl\">部门负责人（签字）</td><td colspan=\"6\">&nbsp;</td></tr>\
         <tr class=\"sign-row\"><td class=\"lbl\">总经理（签字）</td><td colspan=\"6\">&nbsp;</td></tr>\
         </tbody></table></div></section>",
        esc(&profile.department),
        esc(&profile.name),
        esc(&profile.title),
        esc(&form.date),
        esc(&form.location),
        esc(&form.purpose),
        entertainment_cell(form, "meal"),
        entertainment_cell(form, "entertainment"),
        entertainment_cell(form, "transport"),
        entertainment_cell(form, "lodging"),
        entertainment_cell(form, "gift"),
        entertainment_cell(form, "other"),
        format_yuan_cents(form.amount_cents),
        esc(&capital),
    );
}

const SHEET_CSS: &str = "\
@page{size:A4 portrait;margin:10mm;}\
*{box-sizing:border-box;}\
body{font-family:\"Songti SC\",\"SimSun\",\"STSong\",\"PingFang SC\",serif;color:#000;font-size:12px;margin:0;padding:16px;background:#fff;}\
.page{page-break-after:always;max-width:740px;margin:0 auto 24px;}\
.page:last-child{page-break-after:auto;}\
.daily-form{margin-bottom:22px;}\
.sheet-wrap{margin-bottom:16px;}\
.sheet-title{text-align:center;font-size:18px;font-weight:700;letter-spacing:4px;margin:0 0 8px;}\
.xls-table{width:100%;border-collapse:collapse;table-layout:fixed;}\
.xls-table td{border:1px solid #000;padding:6px 8px;text-align:center;vertical-align:middle;word-break:break-all;}\
.xls-table .lbl,.xls-table .hdr td{font-weight:600;background:#fafafa;}\
.xls-table .left{text-align:left;}\
.xls-table .num{text-align:right;font-variant-numeric:tabular-nums;}\
.xls-table .num-c{text-align:center;font-variant-numeric:tabular-nums;}\
.xls-table .num-l{text-align:center;font-variant-numeric:tabular-nums;}\
.xls-table .data-row td{height:30px;}\
.xls-table .sign-row td{height:34px;}\
.xls-table .total-val{text-align:left;font-weight:600;font-variant-numeric:tabular-nums;}\
.note{font-size:10.5px;color:#333;margin-top:4px;line-height:1.4;}\
@media print{body{padding:0;}.page{max-width:none;margin:0;}}";

/// 生成 1:1 严格复刻《报销贴票单据模板.xls》三张表的跨平台 A4 打印 HTML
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

    let mut html = format!(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">\
         <title>报销贴票单据</title><style>{SHEET_CSS}</style></head><body>\n"
    );

    for page in &plan.daily_pages {
        html.push_str("<section class=\"page\">\n");
        for idx in 0..DAILY_FORMS_PER_PAGE {
            render_daily_form(&mut html, profile, report_date, page.forms.get(idx));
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
