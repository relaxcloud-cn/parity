use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::error::CoreError;
use crate::fingerprint::format_yuan_cents;

/// 1.000000 对应的微倍率缩放因子（6 位小数，全整型运算零浮点误差）
pub const RATE_SCALE: i64 = 1_000_000;

/// 汇率报价与本地缓存记录
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FxRateQuote {
    pub currency: String,
    pub rate_date: String,
    pub rate_micros: i64,
    pub rate_display: String,
    pub source: String,
    pub fetched_at: DateTime<Utc>,
}

/// 标准化 ISO 4217 货币代码（支持常见中文/别名）
pub fn normalize_currency(raw: &str) -> Result<String, CoreError> {
    let trimmed = raw.trim();
    let upper = trimmed.to_ascii_uppercase();
    let code = match upper.as_str() {
        "CNY" | "RMB" | "¥" | "￥" | "人民币" => "CNY",
        "USD" | "$" | "US$" | "美元" | "美金" => "USD",
        "EUR" | "€" | "欧元" => "EUR",
        "GBP" | "£" | "英镑" => "GBP",
        "JPY" | "日元" | "日币" => "JPY",
        "HKD" | "HK$" | "港币" | "港元" => "HKD",
        "SGD" | "S$" | "新币" | "新加坡元" => "SGD",
        "AUD" | "A$" | "澳元" => "AUD",
        "CAD" | "C$" | "加元" => "CAD",
        "CHF" | "瑞郎" => "CHF",
        "KRW" | "₩" | "韩元" => "KRW",
        "THB" | "฿" | "泰铢" => "THB",
        "MYR" | "马币" | "林吉特" => "MYR",
        "TWD" | "NT$" | "新台币" | "台币" => "TWD",
        "MOP" | "澳门元" => "MOP",
        "AED" | "迪拉姆" => "AED",
        other if other.len() == 3 && other.chars().all(|c| c.is_ascii_alphabetic()) => other,
        _ => {
            return Err(CoreError::InvalidData(format!(
                "unsupported currency code: {raw}"
            )));
        }
    };
    Ok(code.to_string())
}

/// 纯字符串十进制定点解析（零浮点）：将 `"7.245"` 按 `scale_digits=6` 解析为 `7_245_000`
pub fn parse_decimal_scaled(raw: &str, scale_digits: u32) -> Result<i64, CoreError> {
    let cleaned = raw.trim().replace(',', "");
    if cleaned.is_empty() {
        return Err(CoreError::InvalidData("empty decimal value".to_string()));
    }
    let (neg, body) = cleaned
        .strip_prefix('-')
        .map_or((false, cleaned.as_str()), |b| (true, b));
    let body = body.strip_prefix('+').unwrap_or(body);
    let mut parts = body.split('.');
    let whole_str = parts.next().unwrap_or("");
    let frac_str = parts.next().unwrap_or("");
    if parts.next().is_some()
        || (whole_str.is_empty() && frac_str.is_empty())
        || !whole_str.chars().all(|c| c.is_ascii_digit())
        || !frac_str.chars().all(|c| c.is_ascii_digit())
    {
        return Err(CoreError::InvalidData(format!(
            "invalid decimal string: {raw}"
        )));
    }

    let scale = 10_i128.pow(scale_digits);
    let whole: i128 = if whole_str.is_empty() {
        0
    } else {
        whole_str
            .parse::<i128>()
            .map_err(|_| CoreError::InvalidData(format!("decimal overflow: {raw}")))?
    };

    let scale_usize = usize::try_from(scale_digits).unwrap_or(6);
    let mut frac_buf = String::with_capacity(scale_usize);
    let mut round_up = false;
    for (idx, ch) in frac_str.chars().enumerate() {
        if idx < scale_usize {
            frac_buf.push(ch);
        } else if idx == scale_usize {
            round_up = ch >= '5';
            break;
        }
    }
    while frac_buf.len() < scale_usize {
        frac_buf.push('0');
    }
    let frac: i128 = if frac_buf.is_empty() {
        0
    } else {
        frac_buf
            .parse::<i128>()
            .map_err(|_| CoreError::InvalidData(format!("decimal fraction error: {raw}")))?
    };

    let mut total = whole
        .checked_mul(scale)
        .and_then(|v| v.checked_add(frac))
        .and_then(|v| if round_up { v.checked_add(1) } else { Some(v) })
        .ok_or_else(|| CoreError::InvalidData(format!("decimal overflow: {raw}")))?;
    if neg {
        total = -total;
    }
    i64::try_from(total).map_err(|_| CoreError::InvalidData(format!("decimal out of range: {raw}")))
}

/// 确定性外币转人民币分（`foreign_cents` 为外币最小单位 1/100，`rate_micros` 为 1e6 缩放汇率，四舍五入到分）
pub fn convert_to_cny_cents(foreign_cents: i64, rate_micros: i64) -> Result<i64, CoreError> {
    if rate_micros <= 0 {
        return Err(CoreError::InvalidData(
            "exchange rate must be positive".to_string(),
        ));
    }
    let prod = i128::from(foreign_cents.unsigned_abs())
        .checked_mul(i128::from(rate_micros))
        .ok_or_else(|| CoreError::InvalidData("fx conversion overflow".to_string()))?;
    let scale = i128::from(RATE_SCALE);
    let rounded = (prod + scale / 2) / scale;
    let signed = if foreign_cents < 0 { -rounded } else { rounded };
    i64::try_from(signed).map_err(|_| CoreError::InvalidData("fx result overflow".to_string()))
}

/// 格式化微倍率汇率为人类可读字符串（默认保留 4 位小数，若后两位非零保留 6 位）
#[must_use]
pub fn format_rate_micros(rate_micros: i64) -> String {
    let abs = rate_micros.unsigned_abs();
    let sign = if rate_micros < 0 { "-" } else { "" };
    let whole = abs / 1_000_000;
    let frac = abs % 1_000_000;
    if frac.is_multiple_of(100) {
        format!("{sign}{whole}.{:04}", frac / 100)
    } else {
        format!("{sign}{whole}.{frac:06}")
    }
}

/// 生成规范财务审计摘要（如 `USD 49.50 × 7.2450（2026-11-14）= ¥358.63`）
#[must_use]
pub fn format_fx_audit_note(
    currency: &str,
    foreign_cents: i64,
    rate_micros: i64,
    rate_date: &str,
    cny_cents: i64,
) -> String {
    format!(
        "{currency} {} × {}（{rate_date}）= ¥{}",
        format_yuan_cents(foreign_cents),
        format_rate_micros(rate_micros),
        format_yuan_cents(cny_cents),
    )
}
