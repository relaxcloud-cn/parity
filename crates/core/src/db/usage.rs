use chrono::{DateTime, Duration, Utc};
use rusqlite::params;
use serde::{Deserialize, Serialize};

use super::Ledger;
use crate::error::CoreError;

/// 单次智能核验运行记录（用于开销统计、热力图与运行审计）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageRunRecord {
    pub run_id: String,
    pub thread_id: String,
    pub model: String,
    pub status: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub total_tokens: i64,
    pub tool_calls_count: i64,
    pub duration_ms: i64,
    pub started_at: DateTime<Utc>,
    pub ended_at: DateTime<Utc>,
}

/// 按自然日聚合的消耗桶（驱动 GitHub 风格热力图）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyUsageBucket {
    pub date: String,
    pub total_tokens: i64,
    pub runs: i64,
    pub tool_calls: i64,
}

fn parse_ts(raw: &str) -> Result<DateTime<Utc>, CoreError> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| CoreError::InvalidData(format!("invalid usage timestamp: {e}")))
}

impl Ledger {
    pub fn upsert_usage_run(&self, rec: &UsageRunRecord) -> Result<(), CoreError> {
        self.conn.execute(
            "INSERT INTO usage_runs (
                run_id, thread_id, model, status, prompt_tokens, completion_tokens,
                total_tokens, tool_calls_count, duration_ms, started_at, ended_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(run_id) DO UPDATE SET
                status = excluded.status,
                prompt_tokens = excluded.prompt_tokens,
                completion_tokens = excluded.completion_tokens,
                total_tokens = excluded.total_tokens,
                tool_calls_count = excluded.tool_calls_count,
                duration_ms = excluded.duration_ms,
                ended_at = excluded.ended_at",
            params![
                rec.run_id,
                rec.thread_id,
                rec.model,
                rec.status,
                rec.prompt_tokens,
                rec.completion_tokens,
                rec.total_tokens,
                rec.tool_calls_count,
                rec.duration_ms,
                rec.started_at.to_rfc3339(),
                rec.ended_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn list_recent_usage_runs(&self, limit: i64) -> Result<Vec<UsageRunRecord>, CoreError> {
        let mut stmt = self.conn.prepare(
            "SELECT run_id, thread_id, model, status, prompt_tokens, completion_tokens,
                    total_tokens, tool_calls_count, duration_ms, started_at, ended_at
             FROM usage_runs ORDER BY started_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, String>(9)?,
                r.get::<_, String>(10)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (
                run_id,
                thread_id,
                model,
                status,
                prompt_tokens,
                completion_tokens,
                total_tokens,
                tool_calls_count,
                duration_ms,
                s,
                e,
            ) = row?;
            out.push(UsageRunRecord {
                run_id,
                thread_id,
                model,
                status,
                prompt_tokens,
                completion_tokens,
                total_tokens,
                tool_calls_count,
                duration_ms,
                started_at: parse_ts(&s)?,
                ended_at: parse_ts(&e)?,
            });
        }
        Ok(out)
    }

    pub fn aggregate_daily_usage(&self, days: i64) -> Result<Vec<DailyUsageBucket>, CoreError> {
        let cutoff = (Utc::now() - Duration::days(days)).to_rfc3339();
        let mut stmt = self.conn.prepare(
            "SELECT substr(started_at, 1, 10) AS day,
                    COALESCE(SUM(total_tokens), 0),
                    COUNT(*),
                    COALESCE(SUM(tool_calls_count), 0)
             FROM usage_runs
             WHERE started_at >= ?1
             GROUP BY day
             ORDER BY day ASC",
        )?;
        let rows = stmt.query_map(params![cutoff], |r| {
            Ok(DailyUsageBucket {
                date: r.get(0)?,
                total_tokens: r.get(1)?,
                runs: r.get(2)?,
                tool_calls: r.get(3)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }
}
