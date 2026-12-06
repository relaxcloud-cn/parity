use serde_json::json;

use crate::agui::{AgUiCard, CardType};

const FEISHU_AUTH_NUMERIC_CODES: &[&str] = &[
    "20064", "20063", "20026", "20027", "20003", "20004", "20005", "99991663", "99991668",
    "99991671", "99991672", "99991677", "401", "403",
];

const FEISHU_AUTH_TEXT_MARKERS: &[&str] = &[
    "unauthorized",
    "not authenticated",
    "access_denied",
    "invalid_grant",
    "token",
    "permission",
    "未授权",
    "未连接",
    "过期",
];

fn contains_exact_numeric_code(haystack: &str, code: &str) -> bool {
    let bytes = haystack.as_bytes();
    let mut offset = 0;
    while let Some(pos) = haystack[offset..].find(code) {
        let start = offset + pos;
        let end = start + code.len();
        let left_ok = start == 0 || !bytes[start - 1].is_ascii_digit();
        let right_ok = end == bytes.len() || !bytes[end].is_ascii_digit();
        if left_ok && right_ok {
            return true;
        }
        offset = start + 1;
    }
    false
}

pub(crate) fn is_feishu_auth_error(msg: &str) -> bool {
    let lower = msg.to_ascii_lowercase();
    FEISHU_AUTH_NUMERIC_CODES
        .iter()
        .any(|code| contains_exact_numeric_code(&lower, code))
        || FEISHU_AUTH_TEXT_MARKERS
            .iter()
            .any(|marker| lower.contains(marker))
}

fn extract_error_code(msg: &str) -> Option<String> {
    let marker = "code ";
    let idx = msg.find(marker)?;
    let rest = &msg[idx + marker.len()..];
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    if digits.is_empty() {
        None
    } else {
        Some(digits)
    }
}

pub(crate) fn build_feishu_auth_card(
    tool_call_id: &str,
    failed_tool: &str,
    scope_label: &str,
    reason: &str,
    not_connected: bool,
) -> AgUiCard {
    let title = if not_connected {
        format!("连接飞书以{scope_label}")
    } else {
        format!("飞书授权已失效，请扫码重新连接以{scope_label}")
    };
    AgUiCard {
        card_id: format!("card_feishu_auth_{tool_call_id}"),
        tool_call_id: tool_call_id.to_string(),
        card_type: CardType::FeishuAuth,
        title,
        payload: json!({
            "failedTool": failed_tool,
            "scopeLabel": scope_label,
            "reason": reason,
            "errorCode": extract_error_code(reason),
            "notConnected": not_connected,
            "autoStartQr": true,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::is_feishu_auth_error;

    #[test]
    fn numeric_error_codes_require_digit_boundaries() {
        assert!(!is_feishu_auth_error(
            "feishu api error (code 4039): folder_id and label_id selector is invalid"
        ));
        assert!(!is_feishu_auth_error(
            "feishu api error (code 14032): bad request"
        ));
        assert!(!is_feishu_auth_error(
            "feishu api error (code 4010): invalid param"
        ));

        assert!(is_feishu_auth_error("HTTP 403 Forbidden"));
        assert!(is_feishu_auth_error(
            "feishu api error (code 401): invalid session"
        ));
        assert!(is_feishu_auth_error(
            "feishu api error (code 99991663): invalid access token"
        ));
    }
}
