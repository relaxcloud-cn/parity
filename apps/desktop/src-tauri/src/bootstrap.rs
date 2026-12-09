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

/// Resolved writable runtime root for the embedded backend.
pub struct RuntimeRoot {
    /// Writable root holding `data/`, `config/`, `output/`, `skills/` and `prompts/`.
    pub path: PathBuf,
    /// `true` when the root is a repository checkout (dev mode): built-in assets must
    /// never overwrite the developer's local skill edits.
    pub is_workspace: bool,
}

/// Resolves the writable runtime root directory for the embedded backend.
///
/// In local dev (running inside or under the repository), reuses the repository root so
/// desktop and web share the exact same `data/ledger.db`, `.env`, `config/rules.yaml`,
/// and `skills/`. In packaged installs, falls back to Tauri's writable `app_data_dir`.
pub fn resolve_runtime_root(app: &AppHandle) -> RuntimeRoot {
    if let Ok(cwd) = std::env::current_dir()
        && let Some(root) = find_workspace_root(&cwd)
    {
        return RuntimeRoot {
            path: root,
            is_workspace: true,
        };
    }
    if let Ok(exe) = std::env::current_exe()
        && let Some(exe_dir) = exe.parent()
        && let Some(root) = find_workspace_root(exe_dir)
    {
        return RuntimeRoot {
            path: root,
            is_workspace: true,
        };
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("parity-desktop"));
    for sub in ["data", "config", "output", "skills", "prompts"] {
        let _ = std::fs::create_dir_all(data_dir.join(sub));
    }
    RuntimeRoot {
        path: data_dir,
        is_workspace: false,
    }
}
