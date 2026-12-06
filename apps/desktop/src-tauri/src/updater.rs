use serde::Serialize;
use tauri::ipc::Channel;
use tauri_plugin_updater::UpdaterExt;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckDto {
    pub current_version: String,
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pub_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: String,
    pub downloaded_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
}

#[tauri::command]
pub async fn check_app_update(app: tauri::AppHandle) -> Result<UpdateCheckDto, String> {
    let current_version = app.package_info().version.to_string();
    let updater = app
        .updater()
        .map_err(|e| format!("updater not configured: {e}"))?;
    let maybe_update = updater
        .check()
        .await
        .map_err(|e| format!("failed to check update: {e}"))?;

    match maybe_update {
        Some(update) => Ok(UpdateCheckDto {
            current_version,
            available: true,
            version: Some(update.version),
            notes: update.body,
            pub_date: update.date.map(|d| d.to_string()),
        }),
        None => Ok(UpdateCheckDto {
            current_version,
            available: false,
            version: None,
            notes: None,
            pub_date: None,
        }),
    }
}

#[tauri::command]
pub async fn install_app_update(
    app: tauri::AppHandle,
    on_progress: Channel<UpdateProgressEvent>,
) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|e| format!("updater not configured: {e}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("failed to check update: {e}"))?
    else {
        return Err("当前已是最新版本".to_string());
    };

    let mut downloaded: u64 = 0;
    let progress_cb = on_progress.clone();
    update
        .download_and_install(
            move |chunk_len, total| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let _ = progress_cb.send(UpdateProgressEvent {
                    stage: "downloading".to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes: total,
                });
            },
            move || {
                let _ = on_progress.send(UpdateProgressEvent {
                    stage: "installing".to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes: Some(downloaded),
                });
            },
        )
        .await
        .map_err(|e| format!("failed to install update: {e}"))?;

    app.restart();
}
