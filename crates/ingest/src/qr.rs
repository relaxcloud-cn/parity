use std::path::Path;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QrCodeKind {
    VatVerification,
    Url,
    Text,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VatQrFields {
    pub invoice_code: String,
    pub invoice_number: String,
    pub net_amount_yuan: String,
    pub issue_date: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DecodedQrCode {
    pub kind: QrCodeKind,
    pub raw: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vat_fields: Option<VatQrFields>,
}

/// 解析中国增值税电子发票/全电发票查验二维码（`01,类型,代码,号码,不含税金额,YYYYMMDD,...`）
#[must_use]
pub fn parse_vat_qr_fields(raw: &str) -> Option<VatQrFields> {
    let parts: Vec<&str> = raw.trim().split(',').collect();
    if parts.len() < 6 || parts[0] != "01" {
        return None;
    }
    let invoice_code = parts[2].trim().to_string();
    let invoice_number = parts[3].trim().to_string();
    let net_amount_yuan = parts[4].trim().to_string();
    let raw_date = parts[5].trim();
    if invoice_number.is_empty()
        || raw_date.len() != 8
        || !raw_date.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let issue_date = format!(
        "{}-{}-{}",
        &raw_date[0..4],
        &raw_date[4..6],
        &raw_date[6..8]
    );
    Some(VatQrFields {
        invoice_code,
        invoice_number,
        net_amount_yuan,
        issue_date,
    })
}

#[must_use]
pub fn classify_qr_payload(raw: &str) -> DecodedQrCode {
    let trimmed = raw.trim();
    if let Some(vat) = parse_vat_qr_fields(trimmed) {
        return DecodedQrCode {
            kind: QrCodeKind::VatVerification,
            raw: trimmed.to_string(),
            vat_fields: Some(vat),
        };
    }
    let lower = trimmed.to_ascii_lowercase();
    let kind = if lower.starts_with("https://") || lower.starts_with("http://") {
        QrCodeKind::Url
    } else {
        QrCodeKind::Text
    };
    DecodedQrCode {
        kind,
        raw: trimmed.to_string(),
        vat_fields: None,
    }
}

fn decode_from_gray(gray: image::GrayImage) -> Vec<String> {
    let mut prepared = rqrr::PreparedImage::prepare(gray);
    let mut out = Vec::new();
    for grid in prepared.detect_grids() {
        if let Ok((_, content)) = grid.decode() {
            let trimmed = content.trim().to_string();
            if !trimmed.is_empty() && !out.contains(&trimmed) {
                out.push(trimmed);
            }
        }
    }
    out
}

/// 纯 Rust 本地解码图片中的二维码（零外部依赖；自动对超大图降采样重试）
#[must_use]
pub fn decode_qr_codes_from_image(path: &Path) -> Vec<DecodedQrCode> {
    let Ok(img) = image::open(path) else {
        return Vec::new();
    };
    let mut raw_list = decode_from_gray(img.to_luma8());
    if raw_list.is_empty() && (img.width() > 1400 || img.height() > 1400) {
        let resized = img.resize(1200, 1200, image::imageops::FilterType::Triangle);
        raw_list = decode_from_gray(resized.to_luma8());
    }
    raw_list
        .into_iter()
        .map(|raw| classify_qr_payload(&raw))
        .collect()
}

/// 将解码结果格式化为简洁提示段（供上传预扫注入模型上下文）
#[must_use]
pub fn format_qr_prompt_summary(codes: &[DecodedQrCode]) -> String {
    if codes.is_empty() {
        return String::new();
    }
    let mut lines = Vec::with_capacity(codes.len());
    for qr in codes {
        match (&qr.kind, &qr.vat_fields) {
            (QrCodeKind::VatVerification, Some(v)) => lines.push(format!(
                "  - [增值税发票查验码] 发票号：{}，代码：{}，不含税金额：{}，开票日期：{}",
                v.invoice_number, v.invoice_code, v.net_amount_yuan, v.issue_date
            )),
            (QrCodeKind::Url, _) => lines.push(format!(
                "  - [二维码链接] {}（若为诺诺/百望等电子发票下载链接，可尝试调用 fetch_url 拉取原件；若为商户扫码开票页，请提供链接与公司抬头/税号方便用户开票，并将此图存夹防忘）",
                qr.raw
            )),
            _ => lines.push(format!("  - [二维码文本] {}", qr.raw)),
        }
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_china_vat_invoice_qr_payload() {
        let qr = classify_qr_payload(
            "01,10,011002300111,26117000001954597019,200.38,20261206,123456,ABCD",
        );
        assert_eq!(qr.kind, QrCodeKind::VatVerification);
        let vat = qr.vat_fields.expect("vat fields");
        assert_eq!(vat.invoice_code, "011002300111");
        assert_eq!(vat.invoice_number, "26117000001954597019");
        assert_eq!(vat.net_amount_yuan, "200.38");
        assert_eq!(vat.issue_date, "2026-12-06");
    }

    #[test]
    fn classifies_https_invoicing_url_qr_payload() {
        let qr = classify_qr_payload("https://nnfp.jss.com.cn/scan-invoice/abc123");
        assert_eq!(qr.kind, QrCodeKind::Url);
        assert!(qr.vat_fields.is_none());
    }
}
