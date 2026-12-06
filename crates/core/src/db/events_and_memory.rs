use chrono::{DateTime, Utc};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::Ledger;
use crate::error::CoreError;
use crate::model::MemoryEntry;

/// 不可变事件溯源记录（支持审计追溯与离线重放）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LedgerEvent {
    pub id: Uuid,
    pub entity_id: String,
    pub event_type: String,
    pub payload_json: String,
    pub created_at: DateTime<Utc>,
}

/// 旁路智能体提炼的待确认报销习惯建议（持久化在本地 SQLite，不污染主会话）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitSuggestionRecord {
    pub key: String,
    pub label: String,
    pub suggested_content: String,
    pub evidence: String,
    pub source_count: usize,
    pub status: String,
    pub updated_at: DateTime<Utc>,
}

impl Ledger {
    pub fn append_event(&self, event: &LedgerEvent) -> Result<(), CoreError> {
        self.conn.execute(
            "INSERT INTO ledger_events (id, entity_id, event_type, payload_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                event.id.to_string(),
                event.entity_id,
                event.event_type,
                event.payload_json,
                event.created_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn has_event(&self, entity_id: &str, event_type: &str) -> Result<bool, CoreError> {
        let found: Option<i64> = self
            .conn
            .query_row(
                "SELECT 1 FROM ledger_events WHERE entity_id = ?1 AND event_type = ?2 LIMIT 1",
                params![entity_id, event_type],
                |r| r.get(0),
            )
            .optional()?;
        Ok(found.is_some())
    }

    pub fn list_events_for_entity(&self, entity_id: &str) -> Result<Vec<LedgerEvent>, CoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, entity_id, event_type, payload_json, created_at
             FROM ledger_events WHERE entity_id = ?1 ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map(params![entity_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })?;

        let mut events = Vec::new();
        for row in rows {
            let (id_str, ent, etype, payload_json, ts_str) = row?;
            let id = Uuid::parse_str(&id_str)
                .map_err(|e| CoreError::InvalidData(format!("invalid event uuid: {e}")))?;
            let created_at = DateTime::parse_from_rfc3339(&ts_str)
                .map_err(|e| CoreError::InvalidData(format!("invalid event timestamp: {e}")))?
                .with_timezone(&Utc);
            events.push(LedgerEvent {
                id,
                entity_id: ent,
                event_type: etype,
                payload_json,
                created_at,
            });
        }
        Ok(events)
    }

    pub fn set_sync_cursor(
        &self,
        source_name: &str,
        cursor: &str,
        now: DateTime<Utc>,
    ) -> Result<(), CoreError> {
        self.conn.execute(
            "INSERT INTO sync_cursors (source_name, cursor_value, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(source_name) DO UPDATE SET
                cursor_value = excluded.cursor_value,
                updated_at = excluded.updated_at",
            params![source_name, cursor, now.to_rfc3339()],
        )?;
        Ok(())
    }

    pub fn get_sync_cursor(&self, source_name: &str) -> Result<Option<String>, CoreError> {
        let val = self
            .conn
            .query_row(
                "SELECT cursor_value FROM sync_cursors WHERE source_name = ?1",
                params![source_name],
                |row| row.get(0),
            )
            .optional()?;
        Ok(val)
    }

    pub fn upsert_memory(&self, entry: &MemoryEntry) -> Result<(), CoreError> {
        self.conn.execute(
            "INSERT INTO agent_memories (key, content, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET
                content = excluded.content,
                updated_at = excluded.updated_at",
            params![entry.key, entry.content, entry.updated_at.to_rfc3339()],
        )?;
        Ok(())
    }

    pub fn delete_memory(&self, key: &str) -> Result<bool, CoreError> {
        let rows = self
            .conn
            .execute("DELETE FROM agent_memories WHERE key = ?1", params![key])?;
        Ok(rows > 0)
    }

    pub fn list_memories(&self) -> Result<Vec<MemoryEntry>, CoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT key, content, updated_at FROM agent_memories ORDER BY key ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        let mut memories = Vec::new();
        for row in rows {
            let (key, content, ts_str) = row?;
            let updated_at = DateTime::parse_from_rfc3339(&ts_str)
                .map_err(|e| CoreError::InvalidData(format!("invalid memory timestamp: {e}")))?
                .with_timezone(&Utc);
            memories.push(MemoryEntry {
                key,
                content,
                updated_at,
            });
        }
        Ok(memories)
    }

    /// 替换当前所有待审批（pending）习惯建议，同时保留用户已忽略（dismissed）或已采纳（accepted）的记录
    pub fn replace_pending_habit_suggestions(
        &self,
        items: &[HabitSuggestionRecord],
    ) -> Result<(), CoreError> {
        self.conn
            .execute("DELETE FROM habit_suggestions WHERE status = 'pending'", [])?;
        for item in items {
            let existing_status: Option<String> = self
                .conn
                .query_row(
                    "SELECT status FROM habit_suggestions WHERE key = ?1",
                    params![item.key],
                    |row| row.get(0),
                )
                .optional()?;
            if matches!(existing_status.as_deref(), Some("dismissed" | "accepted")) {
                continue;
            }
            let count_i64 = i64::try_from(item.source_count).unwrap_or(1);
            self.conn.execute(
                "INSERT INTO habit_suggestions
                 (key, label, suggested_content, evidence, source_count, status, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)
                 ON CONFLICT(key) DO UPDATE SET
                    label = excluded.label,
                    suggested_content = excluded.suggested_content,
                    evidence = excluded.evidence,
                    source_count = excluded.source_count,
                    status = 'pending',
                    updated_at = excluded.updated_at",
                params![
                    item.key,
                    item.label,
                    item.suggested_content,
                    item.evidence,
                    count_i64,
                    item.updated_at.to_rfc3339()
                ],
            )?;
        }
        Ok(())
    }

    /// 写入或更新单条待审批（pending）报销记忆建议（不清除其他已有待审批建议）
    pub fn upsert_pending_habit_suggestion(
        &self,
        item: &HabitSuggestionRecord,
    ) -> Result<(), CoreError> {
        let count_i64 = i64::try_from(item.source_count.max(1)).unwrap_or(1);
        self.conn.execute(
            "INSERT INTO habit_suggestions
             (key, label, suggested_content, evidence, source_count, status, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6)
             ON CONFLICT(key) DO UPDATE SET
                label = excluded.label,
                suggested_content = excluded.suggested_content,
                evidence = excluded.evidence,
                source_count = excluded.source_count,
                status = 'pending',
                updated_at = excluded.updated_at",
            params![
                item.key,
                item.label,
                item.suggested_content,
                item.evidence,
                count_i64,
                item.updated_at.to_rfc3339()
            ],
        )?;
        Ok(())
    }

    pub fn list_pending_habit_suggestions(&self) -> Result<Vec<HabitSuggestionRecord>, CoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT key, label, suggested_content, evidence, source_count, status, updated_at
             FROM habit_suggestions
             WHERE status = 'pending'
             ORDER BY source_count DESC, updated_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (key, label, suggested_content, evidence, count_i64, status, ts_str) = row?;
            let updated_at = DateTime::parse_from_rfc3339(&ts_str)
                .map_err(|e| CoreError::InvalidData(format!("invalid suggestion timestamp: {e}")))?
                .with_timezone(&Utc);
            out.push(HabitSuggestionRecord {
                key,
                label,
                suggested_content,
                evidence,
                source_count: usize::try_from(count_i64).unwrap_or(1),
                status,
                updated_at,
            });
        }
        Ok(out)
    }

    pub fn list_dismissed_habit_keys(&self) -> Result<Vec<String>, CoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT key FROM habit_suggestions WHERE status = 'dismissed' ORDER BY key ASC",
        )?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn set_habit_suggestion_status(&self, key: &str, status: &str) -> Result<bool, CoreError> {
        let rows = self.conn.execute(
            "UPDATE habit_suggestions SET status = ?2, updated_at = ?3 WHERE key = ?1",
            params![key, status, Utc::now().to_rfc3339()],
        )?;
        Ok(rows > 0)
    }
}
