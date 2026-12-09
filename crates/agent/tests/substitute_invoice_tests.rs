use std::sync::{Arc, Mutex};

use chrono::{NaiveDate, Utc};
use invoice_agent::tool::{AgentTool, ToolContext, ToolOutcome};
use invoice_agent::tools::substitute_tools::SubstitutePairTool;
use invoice_core::db::Ledger;
use invoice_core::model::{
    Invoice, InvoiceCategory, InvoiceRole, InvoiceStatus, InvoiceVendorKind, SubstituteAmountMode,
    SubstituteMeta,
};
use invoice_export::pagination::build_reimbursement_plan;
use serde_json::json;
use uuid::Uuid;

fn make_record(
    role: InvoiceRole,
    amount_cents: i64,
    seller: &str,
    desc: &str,
    category: InvoiceCategory,
) -> Invoice {
    Invoice {
        id: Uuid::new_v4(),
        batch_id: Some("batch_sub".to_string()),
        role,
        source_ref: format!("local:{}", Uuid::new_v4().simple()),
        vendor_kind: InvoiceVendorKind::GenericVat,
        invoice_number: (role != InvoiceRole::UninvoicedExpense)
            .then(|| format!("2612{}", Uuid::new_v4().simple())),
        invoice_code: None,
        issue_date: NaiveDate::from_ymd_opt(2026, 12, 2),
        service_date: NaiveDate::from_ymd_opt(2026, 12, 1),
        amount_cents,
        tax_cents: None,
        seller_name: seller.to_string(),
        buyer_name: Some("示例科技有限公司".to_string()),
        buyer_tax_id: Some("91110000000000000X".to_string()),
        item_name: None,
        category,
        expense_type: None,
        project_name: Some("华东交付项目".to_string()),
        status: InvoiceStatus::NeedsInput,
        description: desc.to_string(),
        file_path: "data/uploads/sample.pdf".to_string(),
        business_fingerprint: format!("fp_{}", Uuid::new_v4().simple()),
        rail_meta: None,
        taxi_meta: None,
        entertainment_meta: None,
        substitute_meta: (role == InvoiceRole::Substitute).then(|| SubstituteMeta {
            ticket_face_cents: Some(amount_cents),
            ..SubstituteMeta::default()
        }),
        extra_attachments: Vec::new(),
        approval_instance_id: None,
        created_at: Utc::now(),
    }
}

#[tokio::test]
async fn substitute_pair_defaults_to_actual_paid_and_uses_original_purpose() {
    let ledger = Arc::new(Mutex::new(Ledger::open_in_memory().unwrap()));
    let now = Utc::now();
    let expense = make_record(
        InvoiceRole::UninvoicedExpense,
        21_800,
        "五金配件店",
        "购买开发测试配件（无发票）",
        InvoiceCategory::Daily,
    );
    let sub = make_record(
        InvoiceRole::Substitute,
        23_000,
        "示例餐饮店",
        "餐饮服务",
        InvoiceCategory::NeedsReview,
    );
    {
        let g = ledger.lock().unwrap();
        g.upsert_invoice(&expense, now).unwrap();
        g.upsert_invoice(&sub, now).unwrap();
    }

    let tool = SubstitutePairTool::new(Arc::clone(&ledger));
    let outcome = tool
        .execute(
            "tc_1",
            json!({
                "expense_id": expense.id.to_string(),
                "substitute_ids": [sub.id.to_string()],
            }),
            &ToolContext::default(),
        )
        .await
        .unwrap();

    let ToolOutcome::Completed(val) = outcome else {
        panic!("expected Completed");
    };
    assert_eq!(val["total_reimburse_yuan"], "218.00");
    assert_eq!(val["total_face_yuan"], "230.00");

    let g = ledger.lock().unwrap();
    let updated_sub = g.get_invoice(sub.id).unwrap().unwrap();
    assert_eq!(updated_sub.amount_cents, 21_800);
    assert_eq!(updated_sub.description, "购买开发测试配件（无发票）");
    assert_eq!(updated_sub.category, InvoiceCategory::Daily);
    assert_eq!(updated_sub.status, InvoiceStatus::Confirmed);
    let meta = updated_sub.substitute_meta.unwrap();
    assert_eq!(meta.ticket_face_cents, Some(23_000));
    assert_eq!(meta.actual_paid_cents, Some(21_800));
    assert_eq!(meta.amount_mode, SubstituteAmountMode::ActualPaid);

    // 导出计划必须自动排除原无票支出，防止金额翻倍
    let all = g.list_invoices_by_batch("batch_sub", None).unwrap();
    let plan = build_reimbursement_plan(&all);
    assert_eq!(plan.grand_total_cents, 21_800);
}

#[tokio::test]
async fn substitute_pair_supports_ticket_face_mode_and_multi_ticket_allocation() {
    let ledger = Arc::new(Mutex::new(Ledger::open_in_memory().unwrap()));
    let now = Utc::now();
    let expense = make_record(
        InvoiceRole::UninvoicedExpense,
        25_000,
        "本地停车与杂费",
        "项目现场临时停车及耗材",
        InvoiceCategory::Travel,
    );
    let sub_a = make_record(
        InvoiceRole::Substitute,
        15_000,
        "替票商户A",
        "办公用品",
        InvoiceCategory::Daily,
    );
    let sub_b = make_record(
        InvoiceRole::Substitute,
        13_000,
        "替票商户B",
        "交通费",
        InvoiceCategory::Daily,
    );
    {
        let g = ledger.lock().unwrap();
        g.upsert_invoice(&expense, now).unwrap();
        g.upsert_invoice(&sub_a, now).unwrap();
        g.upsert_invoice(&sub_b, now).unwrap();
    }

    let tool = SubstitutePairTool::new(Arc::clone(&ledger));
    tool.execute(
        "tc_alloc",
        json!({
            "expense_id": expense.id.to_string(),
            "substitute_ids": [sub_a.id.to_string(), sub_b.id.to_string()],
            "amount_mode": "actual_paid",
        }),
        &ToolContext::default(),
    )
    .await
    .unwrap();

    {
        let g = ledger.lock().unwrap();
        let a = g.get_invoice(sub_a.id).unwrap().unwrap();
        let b = g.get_invoice(sub_b.id).unwrap().unwrap();
        assert_eq!(a.amount_cents + b.amount_cents, 25_000);
        assert_eq!(a.amount_cents, 15_000);
        assert_eq!(b.amount_cents, 10_000);
    }

    // 切换为按替票票面填报：恢复各张原始票面合计 280.00
    let res = tool
        .execute(
            "tc_face",
            json!({
                "expense_id": expense.id.to_string(),
                "substitute_ids": [sub_a.id.to_string(), sub_b.id.to_string()],
                "amount_mode": "ticket_face",
            }),
            &ToolContext::default(),
        )
        .await
        .unwrap();
    let ToolOutcome::Completed(val) = res else {
        panic!("expected Completed");
    };
    assert_eq!(val["total_reimburse_yuan"], "280.00");
}

#[tokio::test]
async fn substitute_pair_blocks_normal_invoices_from_being_misused_as_substitutes() {
    let ledger = Arc::new(Mutex::new(Ledger::open_in_memory().unwrap()));
    let now = Utc::now();
    let expense = make_record(
        InvoiceRole::UninvoicedExpense,
        10_000,
        "无票商户",
        "临时采购",
        InvoiceCategory::Daily,
    );
    let normal_invoice = make_record(
        InvoiceRole::Normal,
        12_000,
        "12306",
        "正常出差高铁票",
        InvoiceCategory::Travel,
    );
    {
        let g = ledger.lock().unwrap();
        g.upsert_invoice(&expense, now).unwrap();
        g.upsert_invoice(&normal_invoice, now).unwrap();
    }

    let tool = SubstitutePairTool::new(Arc::clone(&ledger));
    let err = tool
        .execute(
            "tc_block",
            json!({
                "expense_id": expense.id.to_string(),
                "substitute_ids": [normal_invoice.id.to_string()],
            }),
            &ToolContext::default(),
        )
        .await
        .unwrap_err();
    assert!(
        err.to_string().contains("正常报销票"),
        "expected error explaining normal invoice cannot be used as substitute, got: {err}"
    );
}
