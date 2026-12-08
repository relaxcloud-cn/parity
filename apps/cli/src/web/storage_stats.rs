use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use axum::extract::State;
use axum::routing::{get, post};
use axum::{Json, Router};
use invoice_core::db::Ledger;
use serde::Serialize;
use serde_json::{Value, json};

use crate::web::server::ServerState;
use crate::web::storage_cleanup::{
    StorageCleanupRequest, StorageCleanupTargetsDto, clear_dir_contents, execute_storage_cleanup,
    scan_orphan_files, scan_settled_batches,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageBucketDto {
    pub id: String,
    pub label: String,
    pub description: String,
    pub bytes: u64,
    pub file_count: usize,
    pub clearable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageOverviewDto {
    pub total_bytes: u64,
    pub clearable_bytes: u64,
    pub buckets: Vec<StorageBucketDto>,
    pub cleanup_targets: StorageCleanupTargetsDto,
}

pub fn storage_router() -> Router<ServerState> {
    Router::new()
        .route("/api/storage", get(get_storage_overview))
        .route("/api/storage/clear-cache", post(post_clear_storage_cache))
        .route("/api/storage/cleanup", post(post_storage_cleanup))
}

fn dir_size_and_count(root: &Path) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut count = 0usize;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                stack.push(path);
            } else if meta.is_file() {
                bytes = bytes.saturating_add(meta.len());
                count += 1;
            }
        }
    }
    (bytes, count)
}

fn sum_dirs(paths: &[&Path]) -> (u64, usize) {
    paths.iter().fold((0u64, 0usize), |(b, c), p| {
        let (db, dc) = dir_size_and_count(p);
        (b.saturating_add(db), c + dc)
    })
}

fn sqlite_db_size_and_count(db_path: &Path) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut count = 0usize;
    let base = db_path.display().to_string();
    for candidate in [
        db_path.to_path_buf(),
        PathBuf::from(format!("{base}-wal")),
        PathBuf::from(format!("{base}-shm")),
    ] {
        if let Ok(meta) = std::fs::metadata(&candidate)
            && meta.is_file()
        {
            bytes = bytes.saturating_add(meta.len());
            count += 1;
        }
    }
    (bytes, count)
}

fn collect_storage_overview(db_path: &Path, ledger: &Arc<Mutex<Ledger>>) -> StorageOverviewDto {
    let (orig_bytes, orig_count) =
        sum_dirs(&[Path::new("data/attachments"), Path::new("data/uploads")]);
    let (db_bytes, db_count) = sqlite_db_size_and_count(db_path);
    let (export_bytes, export_count) = dir_size_and_count(Path::new("output"));
    let (cache_bytes, cache_count) =
        sum_dirs(&[Path::new("data/preview_cache"), Path::new("data/artifacts")]);
    let orphans = scan_orphan_files(ledger);
    let orphan_bytes: u64 = orphans.iter().map(|(_, s)| *s).sum();
    let orphan_files = orphans.len();
    let settled_batches = scan_settled_batches(ledger);

    let buckets = vec![
        StorageBucketDto {
            id: "originals".to_string(),
            label: "票据原件与上传附件".to_string(),
            description: "发票 PDF / OFD、行程单、付款截图等原件".to_string(),
            bytes: orig_bytes,
            file_count: orig_count,
            clearable: false,
        },
        StorageBucketDto {
            id: "database".to_string(),
            label: "台账与记忆数据库".to_string(),
            description: "报销批次、防重底库与报销记忆".to_string(),
            bytes: db_bytes,
            file_count: db_count,
            clearable: false,
        },
        StorageBucketDto {
            id: "exports".to_string(),
            label: "导出贴票单与归档包".to_string(),
            description: "已生成的贴票打印包、明细表与压缩归档".to_string(),
            bytes: export_bytes,
            file_count: export_count,
            clearable: true,
        },
        StorageBucketDto {
            id: "cache".to_string(),
            label: "预览缓存与临时产物".to_string(),
            description: "PDF 预览渲染图与临时缓存（清理后按需自动重建）".to_string(),
            bytes: cache_bytes,
            file_count: cache_count,
            clearable: true,
        },
    ];
    let total_bytes = buckets
        .iter()
        .fold(0u64, |acc, b| acc.saturating_add(b.bytes));
    let clearable_bytes = cache_bytes
        .saturating_add(orphan_bytes)
        .saturating_add(export_bytes);
    StorageOverviewDto {
        total_bytes,
        clearable_bytes,
        buckets,
        cleanup_targets: StorageCleanupTargetsDto {
            cache_bytes,
            cache_files: cache_count,
            orphan_bytes,
            orphan_files,
            export_bytes,
            export_files: export_count,
            settled_batches,
        },
    }
}

fn empty_overview() -> StorageOverviewDto {
    StorageOverviewDto {
        total_bytes: 0,
        clearable_bytes: 0,
        buckets: Vec::new(),
        cleanup_targets: StorageCleanupTargetsDto::default(),
    }
}

pub async fn get_storage_overview(State(state): State<ServerState>) -> Json<StorageOverviewDto> {
    let db_path = PathBuf::from(state.current_status().db_path);
    let ledger = Arc::clone(&state.ledger);
    let overview = tokio::task::spawn_blocking(move || collect_storage_overview(&db_path, &ledger))
        .await
        .unwrap_or_else(|_| empty_overview());
    Json(overview)
}

pub async fn post_clear_storage_cache(State(state): State<ServerState>) -> Json<Value> {
    let db_path = PathBuf::from(state.current_status().db_path);
    let ledger = Arc::clone(&state.ledger);
    let (freed, after) = tokio::task::spawn_blocking(move || {
        let (f1, _) = clear_dir_contents(Path::new("data/preview_cache"));
        let (f2, _) = clear_dir_contents(Path::new("data/artifacts"));
        let after = collect_storage_overview(&db_path, &ledger);
        (f1.saturating_add(f2), after)
    })
    .await
    .unwrap_or_else(|_| (0, empty_overview()));
    Json(json!({ "ok": true, "freedBytes": freed, "storage": after }))
}

pub async fn post_storage_cleanup(
    State(state): State<ServerState>,
    Json(req): Json<StorageCleanupRequest>,
) -> Json<Value> {
    let db_path = PathBuf::from(state.current_status().db_path);
    let ledger = Arc::clone(&state.ledger);
    let (freed, deleted, after) = tokio::task::spawn_blocking(move || {
        let (freed, deleted) = execute_storage_cleanup(&ledger, &req);
        let after = collect_storage_overview(&db_path, &ledger);
        (freed, deleted, after)
    })
    .await
    .unwrap_or_else(|_| (0, 0, empty_overview()));
    Json(json!({
        "ok": true,
        "freedBytes": freed,
        "deletedFiles": deleted,
        "storage": after,
    }))
}
