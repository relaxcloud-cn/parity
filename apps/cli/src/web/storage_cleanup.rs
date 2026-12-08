use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use invoice_core::db::Ledger;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettledBatchStorageDto {
    pub thread_id: String,
    pub title: String,
    pub settled_at: String,
    pub bytes: u64,
    pub file_count: usize,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCleanupTargetsDto {
    pub cache_bytes: u64,
    pub cache_files: usize,
    pub orphan_bytes: u64,
    pub orphan_files: usize,
    pub export_bytes: u64,
    pub export_files: usize,
    pub settled_batches: Vec<SettledBatchStorageDto>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCleanupRequest {
    #[serde(default)]
    pub clear_cache: bool,
    #[serde(default)]
    pub clear_orphans: bool,
    #[serde(default)]
    pub clear_exports: bool,
    #[serde(default)]
    pub settled_batch_ids: Vec<String>,
}

pub(crate) fn normalize_rel_path(raw: &str) -> String {
    raw.trim().trim_start_matches("./").replace('\\', "/")
}

fn collect_all_files(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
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
                out.push(path);
            }
        }
    }
    out
}

fn collect_referenced_paths(
    ledger: &Arc<Mutex<Ledger>>,
) -> (HashSet<String>, HashMap<String, Vec<String>>) {
    let mut all_refs = HashSet::new();
    let mut by_batch: HashMap<String, Vec<String>> = HashMap::new();
    let Ok(guard) = ledger.lock() else {
        return (all_refs, by_batch);
    };
    let Ok(invoices) = guard.list_invoices(None) else {
        return (all_refs, by_batch);
    };
    for inv in invoices {
        let bid = inv.batch_id.clone().unwrap_or_default();
        for raw in inv.all_attachment_paths() {
            let norm = normalize_rel_path(raw);
            if norm.is_empty() {
                continue;
            }
            all_refs.insert(norm.clone());
            if !bid.is_empty() {
                let list = by_batch.entry(bid.clone()).or_default();
                if !list.contains(&norm) {
                    list.push(norm);
                }
            }
        }
    }
    (all_refs, by_batch)
}

pub(crate) fn scan_orphan_files(ledger: &Arc<Mutex<Ledger>>) -> Vec<(PathBuf, u64)> {
    let (all_refs, _) = collect_referenced_paths(ledger);
    let mut orphans = Vec::new();
    for root in [Path::new("data/attachments"), Path::new("data/uploads")] {
        for path in collect_all_files(root) {
            let norm = normalize_rel_path(&path.display().to_string());
            if !all_refs.contains(&norm)
                && let Ok(meta) = std::fs::metadata(&path)
            {
                orphans.push((path, meta.len()));
            }
        }
    }
    orphans
}

fn collect_protected_paths(
    ledger: &Arc<Mutex<Ledger>>,
    settled_ids: &HashSet<String>,
) -> HashSet<String> {
    let mut protected = HashSet::new();
    let Ok(guard) = ledger.lock() else {
        return protected;
    };
    let Ok(invoices) = guard.list_invoices(None) else {
        return protected;
    };
    for inv in invoices {
        let is_settled = inv
            .batch_id
            .as_deref()
            .is_some_and(|bid| settled_ids.contains(bid));
        if !is_settled {
            for raw in inv.all_attachment_paths() {
                protected.insert(normalize_rel_path(raw));
            }
        }
    }
    protected
}

pub(crate) fn scan_settled_batches(ledger: &Arc<Mutex<Ledger>>) -> Vec<SettledBatchStorageDto> {
    let sessions = ledger
        .lock()
        .ok()
        .and_then(|g| g.list_workbench_sessions().ok())
        .unwrap_or_default();
    let settled_sessions: Vec<_> = sessions
        .into_iter()
        .filter(|s| s.settled_at.is_some())
        .collect();
    if settled_sessions.is_empty() {
        return Vec::new();
    }
    let settled_ids: HashSet<String> = settled_sessions
        .iter()
        .map(|s| s.thread_id.clone())
        .collect();
    let protected = collect_protected_paths(ledger, &settled_ids);
    let (_, by_batch) = collect_referenced_paths(ledger);

    let mut out = Vec::new();
    for s in settled_sessions {
        let Some(paths) = by_batch.get(&s.thread_id) else {
            continue;
        };
        let mut bytes = 0u64;
        let mut file_count = 0usize;
        for norm in paths {
            if protected.contains(norm) {
                continue;
            }
            if let Ok(meta) = std::fs::metadata(norm)
                && meta.is_file()
            {
                bytes = bytes.saturating_add(meta.len());
                file_count += 1;
            }
        }
        if file_count > 0 {
            out.push(SettledBatchStorageDto {
                thread_id: s.thread_id,
                title: s.title,
                settled_at: s
                    .settled_at
                    .map_or_else(String::new, |dt| dt.format("%Y-%m-%d").to_string()),
                bytes,
                file_count,
            });
        }
    }
    out
}

pub(crate) fn clear_dir_contents(dir: &Path) -> (u64, usize) {
    let mut freed = 0u64;
    let mut files = 0usize;
    for path in collect_all_files(dir) {
        let sz = std::fs::metadata(&path).map_or(0, |m| m.len());
        if std::fs::remove_file(&path).is_ok() {
            freed = freed.saturating_add(sz);
            files += 1;
        }
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                let _ = std::fs::remove_dir_all(entry.path());
            }
        }
    }
    (freed, files)
}

pub(crate) fn execute_storage_cleanup(
    ledger: &Arc<Mutex<Ledger>>,
    req: &StorageCleanupRequest,
) -> (u64, usize) {
    let mut freed = 0u64;
    let mut deleted = 0usize;

    if req.clear_cache {
        for dir in [Path::new("data/preview_cache"), Path::new("data/artifacts")] {
            let (b, c) = clear_dir_contents(dir);
            freed = freed.saturating_add(b);
            deleted += c;
        }
    }
    if req.clear_orphans {
        for (path, sz) in scan_orphan_files(ledger) {
            if std::fs::remove_file(&path).is_ok() {
                freed = freed.saturating_add(sz);
                deleted += 1;
            }
        }
    }
    if req.clear_exports {
        let (b, c) = clear_dir_contents(Path::new("output"));
        freed = freed.saturating_add(b);
        deleted += c;
    }
    if !req.settled_batch_ids.is_empty() {
        let valid_settled: HashSet<String> = scan_settled_batches(ledger)
            .into_iter()
            .map(|b| b.thread_id)
            .collect();
        let target_ids: HashSet<String> = req
            .settled_batch_ids
            .iter()
            .filter(|id| valid_settled.contains(*id))
            .cloned()
            .collect();
        if !target_ids.is_empty() {
            let protected = collect_protected_paths(ledger, &target_ids);
            let (_, by_batch) = collect_referenced_paths(ledger);
            for tid in target_ids {
                for norm in by_batch.get(&tid).into_iter().flatten() {
                    if protected.contains(norm) {
                        continue;
                    }
                    let sz = std::fs::metadata(norm).map_or(0, |m| m.len());
                    if std::fs::remove_file(norm).is_ok() {
                        freed = freed.saturating_add(sz);
                        deleted += 1;
                    }
                }
            }
        }
    }
    (freed, deleted)
}
