use serde::{Deserialize, Serialize};

use crate::fingerprint::format_yuan_cents;
use crate::model::{CompanyConfig, Invoice, InvoiceCategory, InvoiceRole, InvoiceVendorKind};

/// 确定性财务校验器发现的问题类别（Proposer + Verifier 模式中的 Verifier）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VerificationIssueKind {
    NonPositiveAmount,
    ArithmeticMismatch,
    BuyerNameMismatch,
    BuyerTaxIdMismatch,
    MissingTaxiItinerary,
    MissingEntertainmentDetails,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerificationIssue {
    pub kind: VerificationIssueKind,
    pub message: String,
    /// `true` 表示阻断直接入账，必须弹出 AG-UI 卡片由人工处理
    pub blocking: bool,
}

fn check_buyer(invoice: &Invoice, company: &CompanyConfig, issues: &mut Vec<VerificationIssue>) {
    let expected_name = company.buyer_name.trim();
    if !expected_name.is_empty()
        && let Some(buyer) = &invoice.buyer_name
        && buyer.trim() != expected_name
    {
        issues.push(VerificationIssue {
            kind: VerificationIssueKind::BuyerNameMismatch,
            message: format!(
                "购方抬头不匹配：票面为「{}」，期望「{expected_name}」",
                buyer.trim()
            ),
            blocking: true,
        });
    }

    let expected_tax = company.buyer_tax_id.trim();
    if !expected_tax.is_empty()
        && let Some(tax_id) = &invoice.buyer_tax_id
        && !tax_id.trim().eq_ignore_ascii_case(expected_tax)
    {
        issues.push(VerificationIssue {
            kind: VerificationIssueKind::BuyerTaxIdMismatch,
            message: format!(
                "购方税号不匹配：票面为「{}」，期望「{expected_tax}」",
                tax_id.trim()
            ),
            blocking: true,
        });
    }
}

fn check_attachments_and_meta(invoice: &Invoice, issues: &mut Vec<VerificationIssue>) {
    if invoice.vendor_kind == InvoiceVendorKind::Didi {
        let has_itinerary = invoice
            .taxi_meta
            .as_ref()
            .and_then(|m| m.itinerary_pdf_path.as_deref())
            .is_some_and(|p| !p.trim().is_empty());
        if !has_itinerary {
            issues.push(VerificationIssue {
                kind: VerificationIssueKind::MissingTaxiItinerary,
                message: "网约车发票缺少配套行程单 PDF（贴票单要求附行程单）".to_string(),
                blocking: true,
            });
        }
    }

    if invoice.category == InvoiceCategory::Entertainment {
        let complete = invoice.entertainment_meta.as_ref().is_some_and(|m| {
            m.location.as_deref().is_some_and(|s| !s.trim().is_empty())
                && m.purpose.as_deref().is_some_and(|s| !s.trim().is_empty())
        });
        if !complete {
            issues.push(VerificationIssue {
                kind: VerificationIssueKind::MissingEntertainmentDetails,
                message: "招待费申请表缺少必填项：招待地址或招待目的".to_string(),
                blocking: true,
            });
        }
    }
}

/// 对单张发票执行确定性财务与合规校验
pub fn verify_invoice(
    invoice: &Invoice,
    company: &CompanyConfig,
    net_amount_cents: Option<i64>,
) -> Vec<VerificationIssue> {
    let mut issues = Vec::new();

    if invoice.amount_cents <= 0 {
        issues.push(VerificationIssue {
            kind: VerificationIssueKind::NonPositiveAmount,
            message: format!(
                "发票金额必须大于 0，当前为 {}",
                format_yuan_cents(invoice.amount_cents)
            ),
            blocking: true,
        });
    }

    if let (Some(net), Some(tax)) = (net_amount_cents, invoice.tax_cents)
        && net + tax != invoice.amount_cents
    {
        issues.push(VerificationIssue {
            kind: VerificationIssueKind::ArithmeticMismatch,
            message: format!(
                "价税勾稽失败：不含税({}) + 税额({}) != 价税合计({})",
                format_yuan_cents(net),
                format_yuan_cents(tax),
                format_yuan_cents(invoice.amount_cents)
            ),
            blocking: true,
        });
    }

    if invoice.role == InvoiceRole::UninvoicedExpense {
        return issues;
    }

    if invoice.vendor_kind != InvoiceVendorKind::ForeignReceipt {
        check_buyer(invoice, company, &mut issues);
    }
    check_attachments_and_meta(invoice, &mut issues);
    issues
}
