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

/// 轻量核验批次摘要（供前端下拉切换器展示）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchSessionSummary {
    pub thread_id: String,
    pub title: String,
    pub status: String,
    pub updated_at: DateTime<Utc>,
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

    pub fn list_workbench_sessions(&self) -> Result<Vec<WorkbenchSessionSummary>, CoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT thread_id, title, status, updated_at
             FROM workbench_sessions ORDER BY updated_at DESC LIMIT 30",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?;
        let mut list = Vec::new();
        for row in rows {
            let (thread_id, title, status, u) = row?;
            list.push(WorkbenchSessionSummary {
                thread_id,
                title,
                status,
                updated_at: parse_ts(&u)?,
            });
        }
        Ok(list)
    }
}
