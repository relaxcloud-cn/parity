use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use chrono::{NaiveDate, Utc};
use invoice_core::db::Ledger;
use invoice_core::fingerprint::format_yuan_cents;
use invoice_core::fx::{
    FxRateQuote, RATE_SCALE, convert_to_cny_cents, format_fx_audit_note, format_rate_micros,
    normalize_currency, parse_decimal_scaled,
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::AgentError;
use crate::tool::{AgentTool, ToolContext, ToolOutcome, ToolPermission, ToolSpec};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FxConvertResult {
    pub currency: String,
    pub foreign_amount: String,
    pub foreign_cents: i64,
    pub rate: String,
    pub rate_micros: i64,
    pub rate_date: String,
    pub source: String,
    pub cny_cents: i64,
    pub cny_yuan: String,
    pub audit_note: String,
    pub cached: bool,
}

fn value_to_decimal_str(val: &Value) -> Option<String> {
    if let Some(s) = val.as_str() {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(n) = val.as_i64() {
        return Some(n.to_string());
    }
    if let Some(u) = val.as_u64() {
        return Some(u.to_string());
    }
    if let Some(f) = val.as_f64() {
        return Some(format!("{f:.6}"));
    }
    None
}

async fn fetch_from_frankfurter(
    client: &Client,
    currency: &str,
    date_opt: Option<&str>,
) -> Option<FxRateQuote> {
    let segment = date_opt.unwrap_or("latest");
    let url = format!("https://api.frankfurter.app/{segment}?from={currency}&to=CNY");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: Value = resp.json().await.ok()?;
    let rate_val = body.get("rates")?.get("CNY")?;
    let rate_str = value_to_decimal_str(rate_val)?;
    let rate_micros = parse_decimal_scaled(&rate_str, 6).ok()?;
    if rate_micros <= 0 {
        return None;
    }
    let rate_date = body
        .get("date")
        .and_then(Value::as_str)
        .unwrap_or_else(|| date_opt.unwrap_or("latest"))
        .to_string();
    Some(FxRateQuote {
        currency: currency.to_string(),
        rate_date,
        rate_micros,
        rate_display: format_rate_micros(rate_micros),
        source: "ECB / Frankfurter".to_string(),
        fetched_at: Utc::now(),
    })
}

async fn fetch_from_open_er(client: &Client, currency: &str) -> Option<FxRateQuote> {
    let url = format!("https://open.er-api.com/v6/latest/{currency}");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: Value = resp.json().await.ok()?;
    let rate_val = body.get("rates")?.get("CNY")?;
    let rate_str = value_to_decimal_str(rate_val)?;
    let rate_micros = parse_decimal_scaled(&rate_str, 6).ok()?;
    if rate_micros <= 0 {
        return None;
    }
    let today = Utc::now().format("%Y-%m-%d").to_string();
    Some(FxRateQuote {
        currency: currency.to_string(),
        rate_date: today,
        rate_micros,
        rate_display: format_rate_micros(rate_micros),
        source: "Open Exchange Rates".to_string(),
        fetched_at: Utc::now(),
    })
}

/// 获取汇率报价（优先本地 `SQLite` 缓存，未命中则请求公开参考汇率源并落库缓存）
pub async fn resolve_fx_quote(
    ledger: &Arc<Mutex<Ledger>>,
    currency_raw: &str,
    date_opt: Option<&str>,
    override_rate_raw: Option<&str>,
    force_refresh: bool,
) -> Result<(FxRateQuote, bool), String> {
    let currency = normalize_currency(currency_raw).map_err(|e| e.to_string())?;
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let valid_date = date_opt
        .map(str::trim)
        .filter(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok());
    let cache_date = valid_date.unwrap_or(&today);

    if currency == "CNY" {
        return Ok((
            FxRateQuote {
                currency,
                rate_date: cache_date.to_string(),
                rate_micros: RATE_SCALE,
                rate_display: "1.0000".to_string(),
                source: "本币 CNY".to_string(),
                fetched_at: Utc::now(),
            },
            true,
        ));
    }

    if let Some(custom_str) = override_rate_raw.map(str::trim).filter(|s| !s.is_empty()) {
        let micros = parse_decimal_scaled(custom_str, 6).map_err(|e| e.to_string())?;
        if micros <= 0 {
            return Err("自定义汇率必须大于 0".to_string());
        }
        return Ok((
            FxRateQuote {
                currency,
                rate_date: cache_date.to_string(),
                rate_micros: micros,
                rate_display: format_rate_micros(micros),
                source: "手动指定汇率".to_string(),
                fetched_at: Utc::now(),
            },
            false,
        ));
    }

    if !force_refresh
        && let Ok(guard) = ledger.lock()
        && let Ok(Some(hit)) = guard.get_fx_rate(&currency, cache_date)
    {
        return Ok((hit, true));
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("http client error: {e}"))?;

    let quote = match fetch_from_frankfurter(&client, &currency, valid_date).await {
        Some(q) => q,
        None => fetch_from_open_er(&client, &currency)
            .await
            .ok_or_else(|| {
                format!("暂无法联网获取 {currency}/CNY 参考汇率，请手动填写参考汇率或信用卡实付人民币金额")
            })?,
    };

    if let Ok(guard) = ledger.lock() {
        let _ = guard.upsert_fx_rate(&quote);
        if quote.rate_date != cache_date {
            let mut aliased = quote.clone();
            aliased.rate_date = cache_date.to_string();
            let _ = guard.upsert_fx_rate(&aliased);
        }
    }
    Ok((quote, false))
}

/// 确定性外币折算人民币（Agent 工具与前端 HTTP 接口共用）
pub async fn convert_foreign_amount(
    ledger: &Arc<Mutex<Ledger>>,
    currency_raw: &str,
    amount_raw: &str,
    date_opt: Option<&str>,
    override_rate_raw: Option<&str>,
    force_refresh: bool,
) -> Result<FxConvertResult, String> {
    let foreign_cents = parse_decimal_scaled(amount_raw, 2).map_err(|e| e.to_string())?;
    let (quote, cached) = resolve_fx_quote(
        ledger,
        currency_raw,
        date_opt,
        override_rate_raw,
        force_refresh,
    )
    .await?;
    let cny_cents =
        convert_to_cny_cents(foreign_cents, quote.rate_micros).map_err(|e| e.to_string())?;
    let audit_note = format_fx_audit_note(
        &quote.currency,
        foreign_cents,
        quote.rate_micros,
        &quote.rate_date,
        cny_cents,
    );
    Ok(FxConvertResult {
        currency: quote.currency,
        foreign_amount: format_yuan_cents(foreign_cents),
        foreign_cents,
        rate: quote.rate_display,
        rate_micros: quote.rate_micros,
        rate_date: quote.rate_date,
        source: quote.source,
        cny_cents,
        cny_yuan: format_yuan_cents(cny_cents),
        audit_note,
        cached,
    })
}

#[derive(Debug)]
pub struct FxConvertTool {
    ledger: Arc<Mutex<Ledger>>,
}

impl FxConvertTool {
    pub fn new(ledger: Arc<Mutex<Ledger>>) -> Self {
        Self { ledger }
    }
}

#[async_trait]
impl AgentTool for FxConvertTool {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: "fx_convert".to_string(),
            description: "查询实时或消费当日历史参考汇率，并按整型确定性算法将外币金额折算为人民币（分）。处理海外收据时必须调用本工具，严禁口算汇率。".to_string(),
            parameters_schema: json!({
                "type": "object",
                "required": ["currency", "amount"],
                "properties": {
                    "currency": { "type": "string", "description": "ISO 货币代码，如 USD、EUR、JPY、HKD、GBP、SGD" },
                    "amount": { "type": ["string", "number"], "description": "外币原金额，如 \"49.50\" 或 8500" },
                    "date": { "type": "string", "description": "可选消费日期 YYYY-MM-DD（留空则查询最新实时汇率）" },
                    "override_rate": { "type": ["string", "number"], "description": "可选用户指定汇率（1外币兑人民币），填了则按此汇率精确折算" }
                }
            }),
            permission: ToolPermission::ExternalRead,
        }
    }

    async fn execute(
        &self,
        _tool_call_id: &str,
        args: Value,
        _ctx: &ToolContext,
    ) -> Result<ToolOutcome, AgentError> {
        let currency = args
            .get("currency")
            .and_then(Value::as_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "fx_convert".to_string(),
                message: "missing currency".to_string(),
            })?;
        let amount_str = args
            .get("amount")
            .and_then(value_to_decimal_str)
            .ok_or_else(|| AgentError::ToolExecution {
                tool: "fx_convert".to_string(),
                message: "missing amount".to_string(),
            })?;
        let date_opt = args.get("date").and_then(Value::as_str);
        let override_rate = args.get("override_rate").and_then(value_to_decimal_str);

        let res = convert_foreign_amount(
            &self.ledger,
            currency,
            &amount_str,
            date_opt,
            override_rate.as_deref(),
            false,
        )
        .await
        .map_err(|message| AgentError::ToolExecution {
            tool: "fx_convert".to_string(),
            message,
        })?;

        let value = serde_json::to_value(&res).map_err(|e| AgentError::ToolExecution {
            tool: "fx_convert".to_string(),
            message: e.to_string(),
        })?;
        Ok(ToolOutcome::Completed(value))
    }
}
