use chrono::{DateTime, Utc};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::Ledger;
use crate::error::CoreError;

/// 持久化核验批次会话（同时保存 Agent 上下文与前端展示时间线/卡片状态）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkbenchSessionRecord {
    pub thread_id: String,
    pub title: String,
    pub status: String,
    pub agent_session_json: String,
    pub timeline_json: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// 轻量核验批次摘要（供批次首页卡片与切换器展示）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchSessionSummary {
    pub thread_id: String,
    pub title: String,
    pub status: String,
    pub updated_at: DateTime<Utc>,
    pub settled_at: Option<DateTime<Utc>>,
    pub invoice_count: usize,
    pub confirmed_count: usize,
    pub submitted_count: usize,
    pub total_amount_cents: i64,
}

fn parse_ts(raw: &str) -> Result<DateTime<Utc>, CoreError> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| CoreError::InvalidData(format!("invalid session timestamp: {e}")))
}

impl Ledger {
    pub fn upsert_workbench_session(&self, rec: &WorkbenchSessionRecord) -> Result<(), CoreError> {
        self.conn.execute(
            "INSERT INTO workbench_sessions (
                thread_id, title, status, agent_session_json, timeline_json, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(thread_id) DO UPDATE SET
                title = excluded.title,
                status = excluded.status,
                agent_session_json = excluded.agent_session_json,
                timeline_json = excluded.timeline_json,
                updated_at = excluded.updated_at",
            params![
                rec.thread_id,
                rec.title,
                rec.status,
                rec.agent_session_json,
                rec.timeline_json,
                rec.created_at.to_rfc3339(),
                rec.updated_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_workbench_session(
        &self,
        thread_id: &str,
    ) -> Result<Option<WorkbenchSessionRecord>, CoreError> {
        let row = self
            .conn
            .query_row(
                "SELECT thread_id, title, status, agent_session_json, timeline_json, created_at, updated_at
                 FROM workbench_sessions WHERE thread_id = ?1",
                params![thread_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                    ))
                },
            )
            .optional()?;
        row.map(
            |(thread_id, title, status, agent_session_json, timeline_json, c, u)| {
                Ok(WorkbenchSessionRecord {
                    thread_id,
                    title,
                    status,
                    agent_session_json,
                    timeline_json,
                    created_at: parse_ts(&c)?,
                    updated_at: parse_ts(&u)?,
                })
            },
        )
        .transpose()
    }

    pub fn get_latest_workbench_session(
        &self,
    ) -> Result<Option<WorkbenchSessionRecord>, CoreError> {
        let id: Option<String> = self
            .conn
            .query_row(
                "SELECT thread_id FROM workbench_sessions ORDER BY updated_at DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match id {
            Some(tid) => self.get_workbench_session(&tid),
            None => Ok(None),
        }
    }

    pub fn rename_workbench_session(
        &self,
        thread_id: &str,
        title: &str,
        now: DateTime<Utc>,
    ) -> Result<bool, CoreError> {
        let changed = self.conn.execute(
            "UPDATE workbench_sessions SET title = ?1, updated_at = ?2 WHERE thread_id = ?3",
            params![title, now.to_rfc3339(), thread_id],
        )?;
        Ok(changed > 0)
    }

    /// 删除指定报销批次：清除该批次未报销草稿票据，保留已报销票据在共享台账中（仅解绑批次）
    pub fn delete_workbench_session(&self, thread_id: &str) -> Result<bool, CoreError> {
        let changed = self.conn.execute(
            "DELETE FROM workbench_sessions WHERE thread_id = ?1",
            params![thread_id],
        )?;
        if changed == 0 {
            return Ok(false);
        }
        self.conn.execute(
            "DELETE FROM invoices WHERE batch_id = ?1 AND status != '\"submitted\"'",
            params![thread_id],
        )?;
        self.conn.execute(
            "UPDATE invoices SET batch_id = NULL WHERE batch_id = ?1 AND status = '\"submitted\"'",
            params![thread_id],
        )?;
        Ok(true)
    }

    pub fn set_workbench_session_settled(
        &self,
        thread_id: &str,
        settled: bool,
        now: DateTime<Utc>,
    ) -> Result<bool, CoreError> {
        let (status, settled_at) = if settled {
            ("settled", Some(now.to_rfc3339()))
        } else {
            ("active", None)
        };
        let changed = self.conn.execute(
            "UPDATE workbench_sessions SET status = ?1, settled_at = ?2, updated_at = ?3 WHERE thread_id = ?4",
            params![status, settled_at, now.to_rfc3339(), thread_id],
        )?;
        Ok(changed > 0)
    }

    pub fn list_workbench_sessions(&self) -> Result<Vec<WorkbenchSessionSummary>, CoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT
                s.thread_id,
                s.title,
                s.status,
                s.updated_at,
                s.settled_at,
                COUNT(i.id) AS invoice_count,
                COALESCE(SUM(CASE WHEN i.status = '\"confirmed\"' THEN 1 ELSE 0 END), 0) AS confirmed_count,
                COALESCE(SUM(CASE WHEN i.status = '\"submitted\"' THEN 1 ELSE 0 END), 0) AS submitted_count,
                COALESCE(SUM(CASE WHEN i.status != '\"skipped_duplicate\"' THEN i.amount_cents ELSE 0 END), 0) AS total_amount_cents
             FROM workbench_sessions s
             LEFT JOIN invoices i ON i.batch_id = s.thread_id
             GROUP BY s.thread_id, s.title, s.status, s.updated_at, s.settled_at
             ORDER BY s.updated_at DESC
             LIMIT 30",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
            ))
        })?;
        let mut list = Vec::new();
        for row in rows {
            let (
                thread_id,
                title,
                status,
                u,
                settled_raw,
                invoice_count,
                confirmed_count,
                submitted_count,
                total_amount_cents,
            ) = row?;
            let settled_at = settled_raw.as_deref().map(parse_ts).transpose()?;
            list.push(WorkbenchSessionSummary {
                thread_id,
                title,
                status,
                updated_at: parse_ts(&u)?,
                settled_at,
                invoice_count: usize::try_from(invoice_count).unwrap_or(0),
                confirmed_count: usize::try_from(confirmed_count).unwrap_or(0),
                submitted_count: usize::try_from(submitted_count).unwrap_or(0),
                total_amount_cents,
            });
        }
        Ok(list)
    }
}
