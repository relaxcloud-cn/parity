#![allow(clippy::unwrap_used)]

use std::io::{Cursor, Write};

use chrono::{DateTime, NaiveDate, Utc};
use invoice_core::fingerprint::compute_business_fingerprint;
use invoice_core::model::InvoiceVendorKind;
use invoice_ingest::ofd::{parse_ofd_bytes, parse_yuan_to_cents};
use invoice_ingest::url_guard::{extract_whitelisted_links, validate_download_url};
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

fn fixed_ts() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-11-20T08:00:00Z")
        .unwrap()
        .with_timezone(&Utc)
}

fn build_synthetic_12306_ofd() -> Vec<u8> {
    let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<EInvoice>
  <InvoiceNo>26112000000012345678</InvoiceNo>
  <IssueDate>2026-11-18</IssueDate>
  <TaxExclusiveTotalAmount>51.38</TaxExclusiveTotalAmount>
  <TaxTotalAmount>4.62</TaxTotalAmount>
  <TaxInclusiveTotalAmount>56.00</TaxInclusiveTotalAmount>
  <SellerName>示例铁路局集团</SellerName>
  <BuyerName>示例科技有限公司</BuyerName>
  <BuyerTaxID>91110000XXXXXXXXXX</BuyerTaxID>
  <TicketNo>E202610120001</TicketNo>
  <TrainNo>C2701</TrainNo>
  <FromStation>示例常驻站</FromStation>
  <ToStation>示例目的地A</ToStation>
  <TravelDate>2026-10-12</TravelDate>
  <SeatClass>二等座</SeatClass>
</EInvoice>"#;

    let mut buf = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
        zip.start_file(
            "Doc_0/Attachs/original_invoice.xml",
            SimpleFileOptions::default(),
        )
        .unwrap();
        zip.write_all(xml.as_bytes()).unwrap();
        zip.finish().unwrap();
    }
    buf.into_inner()
}

#[test]
fn ofd_parser_extracts_12306_ticket_with_exact_cents_and_fingerprint() {
    let ofd_bytes = build_synthetic_12306_ofd();
    let parsed = parse_ofd_bytes(&ofd_bytes, "mail:m1", "ticket.ofd", fixed_ts()).unwrap();

    assert_eq!(parsed.invoice.vendor_kind, InvoiceVendorKind::Railway12306);
    assert_eq!(
        parsed.invoice.invoice_number.as_deref(),
        Some("26112000000012345678")
    );
    assert_eq!(parsed.invoice.amount_cents, 5600);
    assert_eq!(parsed.invoice.tax_cents, Some(462));
    assert_eq!(parsed.net_amount_cents, Some(5138));
    assert_eq!(
        parsed.invoice.service_date,
        NaiveDate::from_ymd_opt(2026, 10, 12)
    );
    assert_eq!(
        parsed.invoice.issue_date,
        NaiveDate::from_ymd_opt(2026, 11, 18)
    );

    let rail = parsed.invoice.rail_meta.as_ref().unwrap();
    assert_eq!(rail.train_no, "C2701");
    assert_eq!(rail.from_station, "示例常驻站");
    assert_eq!(rail.to_station, "示例目的地A");
    assert_eq!(
        parsed.invoice.business_fingerprint,
        compute_business_fingerprint(&parsed.invoice)
    );
}

#[test]
fn parse_yuan_to_cents_handles_symbols_and_exact_integers() {
    assert_eq!(parse_yuan_to_cents("¥1,327.50").unwrap(), 132_750);
    assert_eq!(parse_yuan_to_cents("56").unwrap(), 5600);
    assert_eq!(parse_yuan_to_cents("0.5").unwrap(), 50);
    assert_eq!(parse_yuan_to_cents("-12.34").unwrap(), -1234);
}

#[test]
fn url_guard_allows_whitelisted_https_and_blocks_ssrf_and_spoofed_domains() {
    let allowed = vec!["jss.com.cn".to_string(), "nuonuo.com".to_string()];

    assert!(validate_download_url("https://nnfp.jss.com.cn/abc123", &allowed).is_ok());
    assert!(validate_download_url("https://nuonuo.com/dl?id=1", &allowed).is_ok());

    // 必须拦截：非 HTTPS、内网 SSRF、localhost、伪造后缀域名、未知域名
    assert!(validate_download_url("http://nnfp.jss.com.cn/abc123", &allowed).is_err());
    assert!(validate_download_url("https://127.0.0.1/secret", &allowed).is_err());
    assert!(validate_download_url("https://169.254.169.254/latest/meta-data", &allowed).is_err());
    assert!(validate_download_url("https://localhost/admin", &allowed).is_err());
    assert!(validate_download_url("https://jss.com.cn.evil.com/phish", &allowed).is_err());
    assert!(validate_download_url("https://unknown-site.example.org/f.pdf", &allowed).is_err());

    let untrusted_mail =
        "请点击下载：https://nnfp.jss.com.cn/ok123，以及恶意链接 https://evil.example.org/steal";
    let extracted = extract_whitelisted_links(untrusted_mail, &allowed);
    assert_eq!(extracted, vec!["https://nnfp.jss.com.cn/ok123".to_string()]);
}

#[test]
fn browser_spa_helpers_detect_verification_and_document_links() {
    use invoice_ingest::browser_fetch::{
        detect_verification_gate, is_likely_document_link, strip_html_for_preview,
    };

    assert!(detect_verification_gate("<div>请完成安全验证后下载</div>"));
    assert!(detect_verification_gate(
        "<div class='geetest_captcha'></div>"
    ));
    assert!(!detect_verification_gate("<div>电子发票预览 ¥120.00</div>"));

    assert!(is_likely_document_link(
        "https://nnfp.jss.com.cn/file/abc.pdf"
    ));
    assert!(is_likely_document_link(
        "https://nnfp.jss.com.cn/api/downloadPdf?id=1"
    ));
    assert!(!is_likely_document_link(
        "https://nnfp.jss.com.cn/scan-invoice/printQrcode"
    ));

    let preview = strip_html_for_preview(
        "<html><head><style>.a{color:red}</style><script>var x=1;</script></head><body><h1>电子发票</h1><p>价税合计&nbsp;&yen;88.50</p><a href=\"https://fp.keruyun.com/dl/demo.pdf\">点击下载</a></body></html>",
    );
    assert!(preview.contains("电子发票"));
    assert!(preview.contains("¥88.50"));
    assert!(preview.contains("https://fp.keruyun.com/dl/demo.pdf"));
    assert!(!preview.contains("var x=1"));

    // 邮件开头有大量冗长宣传/免责声明时，业务聚焦截断必须保住尾部金额、发票号与下载链接
    let noise = "尊敬的客户感谢您的光临欢迎下次再来本邮件由系统自动发送请勿直接回复。".repeat(60);
    let noisy_html = format!(
        "<div>{noise}</div><p>发票号码：26120000001234567890</p><p>价税合计 ¥268.00</p><a href=\"https://fp.keruyun.com/dl/dining.pdf\">下载电子发票</a>"
    );
    let focused = strip_html_for_preview(&noisy_html);
    assert!(focused.chars().count() <= 1500);
    assert!(focused.contains("26120000001234567890"));
    assert!(focused.contains("¥268.00"));
    assert!(focused.contains("https://fp.keruyun.com/dl/dining.pdf"));
}
