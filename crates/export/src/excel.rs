use invoice_core::model::Invoice;
use rust_xlsxwriter::{Format, Workbook};

use crate::error::ExportError;

/// 生成带实时 `=SUM(...)` 公式的报销汇总清单 `.xlsx`（内存字节流，便于直写磁盘或打进 ZIP）
pub fn build_summary_xlsx_bytes(invoices: &[Invoice]) -> Result<Vec<u8>, ExportError> {
    if invoices.is_empty() {
        return Err(ExportError::EmptyBatch);
    }

    let mut wb = Workbook::new();
    let sheet = wb.add_worksheet();
    sheet.set_name("报销汇总清单")?;

    let header_fmt = Format::new().set_bold();
    let money_fmt = Format::new().set_num_format("0.00");
    let headers = [
        "序号",
        "消费日期",
        "报销大类",
        "项目名称",
        "销售方",
        "用途/明细",
        "发票号码",
        "金额(元)",
    ];

    for (col, title) in headers.iter().enumerate() {
        if let Ok(c) = u16::try_from(col) {
            sheet.write_string_with_format(0, c, *title, &header_fmt)?;
        }
    }

    for (idx, inv) in invoices.iter().enumerate() {
        let row = u32::try_from(idx + 1).unwrap_or(u32::MAX);
        let date_str = inv
            .effective_date()
            .map_or_else(String::new, |d| d.to_string());
        sheet.write_number(row, 0, f64::from(row))?;
        sheet.write_string(row, 1, &date_str)?;
        sheet.write_string(row, 2, inv.category.display_zh())?;
        sheet.write_string(row, 3, inv.project_name.as_deref().unwrap_or(""))?;
        sheet.write_string(row, 4, &inv.seller_name)?;
        sheet.write_string(row, 5, &inv.description)?;
        sheet.write_string(row, 6, inv.invoice_number.as_deref().unwrap_or(""))?;
        sheet.write_number_with_format(row, 7, inv.amount_yuan(), &money_fmt)?;
    }

    let last_data_row = u32::try_from(invoices.len()).unwrap_or(1) + 1;
    let total_row = last_data_row;
    sheet.write_string_with_format(total_row, 6, "合计", &header_fmt)?;
    sheet.write_formula_with_format(
        total_row,
        7,
        format!("=SUM(H2:H{last_data_row})").as_str(),
        &money_fmt,
    )?;

    Ok(wb.save_to_buffer()?)
}
