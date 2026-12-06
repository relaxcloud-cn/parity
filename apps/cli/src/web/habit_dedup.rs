use std::collections::HashSet;

use invoice_core::model::MemoryEntry;

/// 通用报销习惯的 5 个固定标准槽位 key
pub const SLOT_HOME_CITY: &str = "home_city";
pub const SLOT_OFFICE_LOCATION: &str = "office_location";
pub const SLOT_OVERTIME_TAXI: &str = "overtime_taxi_policy";
pub const SLOT_DINING_POLICY: &str = "dining_invoice_policy";
pub const SLOT_FX_POLICY: &str = "fx_policy";

const LANDMARK_SUFFIXES: &[&str] = &[
    "地铁站",
    "高铁站",
    "火车站",
    "机场",
    "大厦",
    "广场",
    "园区",
    "软件园",
    "中心",
    "写字楼",
    "酒店",
    "宾馆",
];

fn looks_like_overtime_taxi(key: &str, content: &str) -> bool {
    let k = key.to_ascii_lowercase();
    if k.contains("overtime")
        || k.contains("late_taxi")
        || k.contains("feeder")
        || k.contains("home_commute")
    {
        return true;
    }
    let has_overtime = content.contains("加班")
        || content.contains("晚间")
        || content.contains("22:00")
        || content.contains("21:00");
    let has_ride = content.contains("打车")
        || content.contains("返程")
        || content.contains("接驳")
        || content.contains("网约车");
    has_overtime && has_ride
}

fn looks_like_office_location(key: &str, content: &str) -> bool {
    let k = key.to_ascii_lowercase();
    if k.contains("office") || k.contains("workplace") || k.contains("company_address") {
        return true;
    }
    (content.contains("办公地") || content.contains("办公地址") || content.contains("公司位于"))
        && !looks_like_overtime_taxi(key, content)
}

/// 将任意 key + 正文归一到标准固定槽位（若属于通用习惯）
pub fn canonical_habit_slot(key: &str, content: &str) -> Option<&'static str> {
    let k = key.trim().to_ascii_lowercase();
    if matches!(k.as_str(), "home_city" | "base_city" | "resident_city")
        || (content.contains("常驻") && content.contains("城市"))
    {
        return Some(SLOT_HOME_CITY);
    }
    if looks_like_overtime_taxi(&k, content) {
        return Some(SLOT_OVERTIME_TAXI);
    }
    if looks_like_office_location(&k, content) {
        return Some(SLOT_OFFICE_LOCATION);
    }
    if k.contains("dining") || k.contains("entertainment") {
        return Some(SLOT_DINING_POLICY);
    }
    if k.contains("fx_") || k == "fx_policy" || k.contains("foreign_currency") {
        return Some(SLOT_FX_POLICY);
    }
    None
}

/// 规范化建议的 key：属于 5 个固定通用槽位时强制归一，避免模型反复发明新 key
pub fn normalize_habit_key(key: &str, content: &str) -> String {
    canonical_habit_slot(key, content).map_or_else(|| key.trim().to_string(), str::to_string)
}

fn content_bigrams(text: &str) -> HashSet<(char, char)> {
    let chars: Vec<char> = text
        .chars()
        .filter(|c| c.is_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    chars.windows(2).map(|w| (w[0], w[1])).collect()
}

/// 提取正文中的关键地标/站点锚点（用于识别同一路线/地点的重复规则）
fn extract_landmark_anchors(text: &str) -> HashSet<String> {
    let mut anchors = HashSet::new();
    let chars: Vec<char> = text.chars().collect();
    for suffix in LANDMARK_SUFFIXES {
        let suf_chars: Vec<char> = suffix.chars().collect();
        if suf_chars.len() > chars.len() {
            continue;
        }
        for i in 0..=chars.len().saturating_sub(suf_chars.len()) {
            if chars[i..i + suf_chars.len()] == suf_chars[..] {
                let start = i.saturating_sub(4);
                let prefix: String = chars[start..i]
                    .iter()
                    .rev()
                    .take_while(|c| {
                        c.is_alphanumeric()
                            && !matches!(**c, '的' | '至' | '到' | '从' | '在' | '为' | '往' | '返')
                    })
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect();
                if prefix.chars().count() >= 2 {
                    anchors.insert(format!("{prefix}{suffix}"));
                }
            }
        }
    }
    anchors
}

/// 判断候选建议是否已被已有报销规则覆盖：
/// 1) 精确 key 命中；
/// 2) 同一固定业务槽位命中（同时结合 key 与正文语义）；
/// 3) 命中 ≥ 2 个相同地标/站点锚点（同一条通勤/拜访/出差路线）；
/// 4) 正文二元组重合度 ≥ 45%。
pub fn is_habit_already_covered(key: &str, content: &str, memories: &[MemoryEntry]) -> bool {
    let key_trimmed = key.trim();
    let cand_slot = canonical_habit_slot(key_trimmed, content);
    let cand_anchors = extract_landmark_anchors(content);
    let cand_grams = content_bigrams(content);

    for mem in memories {
        if mem.key.trim() == key_trimmed {
            return true;
        }
        if let (Some(s1), Some(s2)) = (cand_slot, canonical_habit_slot(&mem.key, &mem.content))
            && s1 == s2
        {
            return true;
        }
        if cand_anchors.len() >= 2 {
            let mem_anchors = extract_landmark_anchors(&mem.content);
            if cand_anchors.intersection(&mem_anchors).count() >= 2 {
                return true;
            }
        }
        if cand_grams.len() >= 6 {
            let mem_grams = content_bigrams(&mem.content);
            let overlap = cand_grams.intersection(&mem_grams).count();
            if overlap * 100 >= cand_grams.len() * 45 {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use chrono::Utc;
    use invoice_core::model::MemoryEntry;

    use super::{SLOT_OVERTIME_TAXI, is_habit_already_covered, normalize_habit_key};

    fn mem(key: &str, content: &str) -> MemoryEntry {
        MemoryEntry {
            key: key.to_string(),
            content: content.to_string(),
            updated_at: Utc::now(),
        }
    }

    #[test]
    fn dedup_blocks_renamed_overtime_and_same_landmark_route_but_allows_new_destination() {
        let saved = vec![
            mem("office_location", "办公地为示例科技大厦A座"),
            mem(
                "home_commute_metro",
                "多次于工作日 22:00 后从示例南地铁站打车返回示例时代大厦，属于晚间加班接驳返程可报销",
            ),
            mem(
                "client_visit_alpha",
                "示例科技大厦与示例金融广场之间的往返打车属于市内客户拜访，可报销",
            ),
        ];

        // 换了不同 key 的同类加班打车规则必须被拦截
        assert!(is_habit_already_covered(
            "overtime_taxi_window",
            "工作日 22:00 后加班打车返程可报销",
            &saved
        ));
        assert_eq!(
            normalize_habit_key("overtime_taxi_subway_feeder", "晚间加班地铁接驳打车"),
            SLOT_OVERTIME_TAXI
        );
        // 换了不同 key 但包含相同两个地标锚点的路线规则必须被拦截
        assert!(is_habit_already_covered(
            "city_route_custom",
            "示例科技大厦往返示例金融广场的出行费用",
            &saved
        ));
        // 真正的新出差目的地不被误杀
        assert!(!is_habit_already_covered(
            "travel_city_b",
            "前往示例B城高铁站及示例创新园区的差旅费用归入差旅报销",
            &saved
        ));
    }
}
