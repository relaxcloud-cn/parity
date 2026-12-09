mod bootstrap;
mod download_window;
mod updater;

use std::path::PathBuf;

use tauri::{Manager, State};

struct EmbeddedBackendState {
    base_url: String,
    data_root: PathBuf,
}

#[tauri::command]
fn get_backend_base_url(state: State<'_, EmbeddedBackendState>) -> String {
    state.base_url.clone()
}

#[tauri::command]
fn open_invoice_download_window(
    app: tauri::AppHandle,
    url: String,
    invoice_id: String,
    buyer_name: Option<String>,
    buyer_tax_id: Option<String>,
    state: State<'_, EmbeddedBackendState>,
) -> Result<(), String> {
    let download_dir = state.data_root.join("data/uploads");
    let autofill = download_window::BillingAutofill {
        buyer_name,
        buyer_tax_id,
    };
    download_window::open_whitelisted_download_window(
        &app,
        &url,
        invoice_id,
        download_dir,
        autofill,
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let root = bootstrap::resolve_runtime_root(app.handle());
            // Packaged installs ship the domain skills and system prompt inside the binary;
            // refresh them on every start so app upgrades pick up new skill revisions.
            // In a repository checkout (dev mode) only missing files are filled in.
            if let Err(err) =
                invoice_cli::web::ensure_runtime_assets(&root.path, !root.is_workspace)
            {
                eprintln!("[parity] failed to prepare embedded runtime assets: {err}");
            }
            let _ = std::env::set_current_dir(&root.path);
            let port = tauri::async_runtime::block_on(
                invoice_cli::web::start_embedded_server_in_dir(&root.path),
            )
            .map_err(|e| std::io::Error::other(e.to_string()))?;
            let base_url = format!("http://127.0.0.1:{port}");
            println!(
                "Parity embedded backend listening on {base_url} (root: {})",
                root.path.display()
            );
            app.manage(EmbeddedBackendState {
                base_url,
                data_root: root.path,
            });
            #[cfg(not(target_os = "macos"))]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_decorations(false);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_backend_base_url,
            open_invoice_download_window,
            updater::check_app_update,
            updater::install_app_update
        ])
        .run(tauri::generate_context!());
}
