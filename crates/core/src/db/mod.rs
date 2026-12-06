mod events_and_memory;
mod sessions;
mod usage;

use std::path::Path;

use chrono::{DateTime, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

pub use events_and_memory::LedgerEvent;
pub use sessions::{WorkbenchSessionRecord, WorkbenchSessionSummary};
pub use usage::{DailyUsageBucket, UsageRunRecord};

use crate::error::CoreError;
use crate::model::{HistoricalApproval, Invoice, InvoiceStatus};

/// 基于 `SQLite` 的确定性本地财务账本
#[derive(Debug)]
pub struct Ledger {
    pub(crate) conn: Connection,
}

const SCHEMA_SQL: &str = r"
CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    batch_id TEXT,
    source_ref TEXT NOT NULL,
    invoice_number TEXT,
    business_fingerprint TEXT NOT NULL,
    status TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoices_number ON invoices(invoice_number);
CREATE INDEX IF NOT EXISTS idx_invoices_fp ON invoices(business_fingerprint);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

CREATE TABLE IF NOT EXISTS historical_approvals (
    instance_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    invoice_number TEXT,
    business_fingerprint TEXT,
    payload_json TEXT NOT NULL,
    submitted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hist_number ON historical_approvals(invoice_number);
CREATE INDEX IF NOT EXISTS idx_hist_fp ON historical_approvals(business_fingerprint);

CREATE TABLE IF NOT EXISTS ledger_events (
    id TEXT PRIMARY KEY,
    entity_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_entity ON ledger_events(entity_id);

CREATE TABLE IF NOT EXISTS sync_cursors (
    source_name TEXT PRIMARY KEY,
    cursor_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_memories (
    key TEXT PRIMARY KEY,
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workbench_sessions (
    thread_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    agent_session_json TEXT NOT NULL,
    timeline_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_updated ON workbench_sessions(updated_at);

CREATE TABLE IF NOT EXISTS usage_runs (
    run_id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    model TEXT NOT NULL,
    status TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL,
    completion_tokens INTEGER NOT NULL,
    total_tokens INTEGER NOT NULL,
    tool_calls_count INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_runs_started ON usage_runs(started_at);
";

impl Ledger {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, CoreError> {
        let conn = Connection::open(path)?;
        Self::from_connection(conn)
    }

    pub fn open_in_memory() -> Result<Self, CoreError> {
        let conn = Connection::open_in_memory()?;
        Self::from_connection(conn)
    }

    fn from_connection(conn: Connection) -> Result<Self, CoreError> {
        conn.execute_batch(SCHEMA_SQL)?;
        ensure_invoices_batch_column(&conn)?;
        Ok(Self { conn })
    }

    pub fn upsert_invoice(&self, invoice: &Invoice, now: DateTime<Utc>) -> Result<(), CoreError> {
        let payload = serde_json::to_string(invoice)?;
        let status = serde_json::to_string(&invoice.status)?;
        self.conn.execute(
            "INSERT INTO invoices (
                id, batch_id, source_ref, invoice_number, business_fingerprint,
                status, amount_cents, payload_json, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                batch_id = COALESCE(excluded.batch_id, invoices.batch_id),
                invoice_number = excluded.invoice_number,
                business_fingerprint = excluded.business_fingerprint,
                status = excluded.status,
                amount_cents = excluded.amount_cents,
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at",
            params![
                invoice.id.to_string(),
                invoice.batch_id,
                invoice.source_ref,
                invoice.invoice_number,
                invoice.business_fingerprint,
                status,
                invoice.amount_cents,
                payload,
                invoice.created_at.to_rfc3339(),
                now.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_invoice(&self, id: Uuid) -> Result<Option<Invoice>, CoreError> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT payload_json FROM invoices WHERE id = ?1",
                params![id.to_string()],
                |row| row.get(0),
            )
            .optional()?;
        raw.map(|json| serde_json::from_str(&json).map_err(CoreError::from))
            .transpose()
    }

    pub fn list_invoices(
        &self,
        status_filter: Option<InvoiceStatus>,
    ) -> Result<Vec<Invoice>, CoreError> {
        let mut results = Vec::new();
        if let Some(status) = status_filter {
            let status_json = serde_json::to_string(&status)?;
            let mut stmt = self.conn.prepare(
                "SELECT payload_json FROM invoices WHERE status = ?1 ORDER BY created_at ASC",
            )?;
            let rows = stmt.query_map(params![status_json], |row| row.get::<_, String>(0))?;
            for row in rows {
                results.push(serde_json::from_str(&row?)?);
            }
        } else {
            let mut stmt = self
                .conn
                .prepare("SELECT payload_json FROM invoices ORDER BY created_at ASC")?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
            for row in rows {
                results.push(serde_json::from_str(&row?)?);
            }
        }
        Ok(results)
    }

    pub fn list_invoices_by_batch(
        &self,
        batch_id: &str,
        status_filter: Option<InvoiceStatus>,
    ) -> Result<Vec<Invoice>, CoreError> {
        let mut results = Vec::new();
        if let Some(status) = status_filter {
            let status_json = serde_json::to_string(&status)?;
            let mut stmt = self.conn.prepare(
                "SELECT payload_json FROM invoices
                 WHERE batch_id = ?1 AND status = ?2
                 ORDER BY created_at ASC",
            )?;
            let rows = stmt.query_map(params![batch_id, status_json], |row| {
                row.get::<_, String>(0)
            })?;
            for row in rows {
                results.push(serde_json::from_str(&row?)?);
            }
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT payload_json FROM invoices
                 WHERE batch_id = ?1
                 ORDER BY created_at ASC",
            )?;
            let rows = stmt.query_map(params![batch_id], |row| row.get::<_, String>(0))?;
            for row in rows {
                results.push(serde_json::from_str(&row?)?);
            }
        }
        Ok(results)
    }

    /// 将历史存量未绑定批次的票据归属到指定批次（平滑升级旧数据库）
    pub fn assign_orphan_invoices_to_batch(&self, batch_id: &str) -> Result<usize, CoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, payload_json FROM invoices WHERE batch_id IS NULL")?;
        let rows: Vec<(String, String)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let mut updated = 0usize;
        for (id, raw) in rows {
            if let Ok(mut inv) = serde_json::from_str::<Invoice>(&raw) {
                inv.batch_id = Some(batch_id.to_string());
                let next_json = serde_json::to_string(&inv)?;
                self.conn.execute(
                    "UPDATE invoices SET batch_id = ?1, payload_json = ?2 WHERE id = ?3",
                    params![batch_id, next_json, id],
                )?;
                updated += 1;
            }
        }
        Ok(updated)
    }

    pub fn upsert_historical_approval(
        &self,
        approval: &HistoricalApproval,
    ) -> Result<(), CoreError> {
        let payload = serde_json::to_string(approval)?;
        self.conn.execute(
            "INSERT INTO historical_approvals (
                instance_id, provider, status, invoice_number,
                business_fingerprint, payload_json, submitted_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(instance_id) DO UPDATE SET
                status = excluded.status,
                invoice_number = excluded.invoice_number,
                business_fingerprint = excluded.business_fingerprint,
                payload_json = excluded.payload_json",
            params![
                approval.instance_id,
                approval.provider,
                approval.status,
                approval.invoice_number,
                approval.business_fingerprint,
                payload,
                approval.submitted_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn list_historical_approvals(&self) -> Result<Vec<HistoricalApproval>, CoreError> {
        let mut stmt = self
            .conn
            .prepare("SELECT payload_json FROM historical_approvals ORDER BY submitted_at DESC")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut results = Vec::new();
        for row in rows {
            results.push(serde_json::from_str(&row?)?);
        }
        Ok(results)
    }
}

fn ensure_invoices_batch_column(conn: &Connection) -> Result<(), CoreError> {
    let mut stmt = conn.prepare("PRAGMA table_info(invoices)")?;
    let cols: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<_, _>>()?;
    if !cols.iter().any(|c| c == "batch_id") {
        conn.execute("ALTER TABLE invoices ADD COLUMN batch_id TEXT", [])?;
    }
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_invoices_batch ON invoices(batch_id)",
        [],
    )?;
    Ok(())
}
