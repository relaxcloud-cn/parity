use sha2::{Digest, Sha256};

use crate::error::CoreError;
use crate::model::{Invoice, RailTicketMeta, TaxiItineraryMeta};

const CN_DIGITS: [&str; 10] = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
const CN_SMALL_UNITS: [&str; 4] = ["", "拾", "佰", "仟"];
const CN_BIG_UNITS: [&str; 4] = ["", "万", "亿", "兆"];

/// 规范化文本用于指纹计算：去首尾空白并转大写
fn norm(input: &str) -> String {
    input.trim().to_uppercase()
}

fn sha256_hex(payload: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(payload.as_bytes());
    hex::encode(hasher.finalize())
}

/// 计算 12306 铁路电子客票业务指纹（防 180 天内补开票重报）
pub fn rail_fingerprint(meta: &RailTicketMeta, amount_cents: i64) -> String {
    let payload = format!(
        "rail|{}|{}|{}|{}|{}",
        meta.travel_date,
        norm(&meta.train_no),
        norm(&meta.from_station),
        norm(&meta.to_station),
        amount_cents
    );
    sha256_hex(&payload)
}

/// 计算网约车行程业务指纹
pub fn taxi_fingerprint(date: &str, meta: &TaxiItineraryMeta, amount_cents: i64) -> String {
    let payload = format!(
        "taxi|{}|{}|{}|{}",
        norm(date),
        norm(&meta.origin),
        norm(&meta.destination),
        amount_cents
    );
    sha256_hex(&payload)
}

/// 计算通用发票业务指纹
pub fn compute_business_fingerprint(invoice: &Invoice) -> String {
    if let Some(rail) = &invoice.rail_meta {
        return rail_fingerprint(rail, invoice.amount_cents);
    }

    let date_str = invoice
        .effective_date()
        .map_or_else(|| "unknown".to_string(), |d| d.to_string());

    if let Some(taxi) = &invoice.taxi_meta {
        return taxi_fingerprint(&date_str, taxi, invoice.amount_cents);
    }

    let payload = format!(
        "vat|{}|{}|{}",
        date_str,
        norm(&invoice.seller_name),
        invoice.amount_cents
    );
    sha256_hex(&payload)
}

/// 精确格式化分 -> 元字符串（纯整数运算，零浮点精度误差）
pub fn format_yuan_cents(amount_cents: i64) -> String {
    let sign = if amount_cents < 0 { "-" } else { "" };
    let abs = amount_cents.unsigned_abs();
    let yuan = abs / 100;
    let cents = abs % 100;
    format!("{sign}{yuan}.{cents:02}")
}

fn convert_four_digit_section(section: u64) -> String {
    let mut out = String::new();
    let mut zero_pending = false;
    let digits = [
        (section / 1000) % 10,
        (section / 100) % 10,
        (section / 10) % 10,
        section % 10,
    ];

    for (idx, d) in digits.into_iter().enumerate() {
        let unit_idx = 3 - idx;
        if d == 0 {
            if !out.is_empty() {
                zero_pending = true;
            }
        } else {
            if zero_pending {
                out.push_str(CN_DIGITS[0]);
                zero_pending = false;
            }
            if let Ok(di) = usize::try_from(d) {
                out.push_str(CN_DIGITS[di]);
            }
            out.push_str(CN_SMALL_UNITS[unit_idx]);
        }
    }
    out
}

fn convert_integer_yuan(mut yuan: u64) -> String {
    if yuan == 0 {
        return CN_DIGITS[0].to_string();
    }

    let mut sections = Vec::new();
    while yuan > 0 {
        sections.push(yuan % 10_000);
        yuan /= 10_000;
    }

    let mut out = String::new();
    let mut need_zero = false;

    for (idx, &sec) in sections.iter().enumerate().rev() {
        if sec == 0 {
            if !out.is_empty() {
                need_zero = true;
            }
            continue;
        }
        if (need_zero || (sec < 1000 && !out.is_empty())) && !out.ends_with(CN_DIGITS[0]) {
            out.push_str(CN_DIGITS[0]);
        }
        need_zero = false;
        out.push_str(&convert_four_digit_section(sec));
        if idx < CN_BIG_UNITS.len() {
            out.push_str(CN_BIG_UNITS[idx]);
        }
    }
    out
}

/// 将整型分转换为中国财务规范大写金额（如 `132750` -> `壹仟叁佰贰拾柒元伍角整`）
pub fn to_chinese_capital(amount_cents: i64) -> Result<String, CoreError> {
    if amount_cents < 0 {
        return Err(CoreError::InvalidData(
            "negative amount is not supported for Chinese capital formatting".to_string(),
        ));
    }

    let total = amount_cents.unsigned_abs();
    if total == 0 {
        return Ok("零元整".to_string());
    }

    let yuan = total / 100;
    let jiao = usize::try_from((total / 10) % 10).unwrap_or(0);
    let fen = usize::try_from(total % 10).unwrap_or(0);

    let mut result = String::new();
    if yuan > 0 {
        result.push_str(&convert_integer_yuan(yuan));
        result.push('元');
    }

    match (jiao, fen) {
        (0, 0) => result.push('整'),
        (j, 0) => {
            result.push_str(CN_DIGITS[j]);
            result.push_str("角整");
        }
        (0, f) => {
            if yuan > 0 {
                result.push_str(CN_DIGITS[0]);
            }
            result.push_str(CN_DIGITS[f]);
            result.push('分');
        }
        (j, f) => {
            result.push_str(CN_DIGITS[j]);
            result.push('角');
            result.push_str(CN_DIGITS[f]);
            result.push('分');
        }
    }

    Ok(result)
}
