use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

fn find_workspace_root(start: &Path) -> Option<PathBuf> {
    let mut dir = Some(start.to_path_buf());
    for _ in 0..6 {
        let Some(curr) = dir else {
            break;
        };
        if curr.join("skills").join("reconcile-and-pack").exists()
            || curr.join("data").join("ledger.db").exists()
        {
            return Some(curr);
        }
        dir = curr.parent().map(Path::to_path_buf);
    }
    None
}

/// Resolves the writable runtime root directory for the embedded backend.
///
/// In local dev (running inside or under the repository), reuses the repository root so
/// desktop and web share the exact same `data/ledger.db`, `.env`, `config/rules.yaml`,
/// and `skills/`. In packaged installs, falls back to Tauri's writable `app_data_dir`.
pub fn resolve_runtime_root(app: &AppHandle) -> PathBuf {
    if let Ok(cwd) = std::env::current_dir()
        && let Some(root) = find_workspace_root(&cwd)
    {
        return root;
    }
    if let Ok(exe) = std::env::current_exe()
        && let Some(exe_dir) = exe.parent()
        && let Some(root) = find_workspace_root(exe_dir)
    {
        return root;
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("parity-desktop"));
    for sub in ["data", "config", "output", "skills"] {
        let _ = std::fs::create_dir_all(data_dir.join(sub));
    }
    data_dir
}
