use std::path::PathBuf;

use axum::Json;
use axum::extract::Query;
use axum::http::StatusCode;
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Deserialize)]
pub struct UploadQuery {
    pub filename: String,
}

fn sanitize_upload_name(raw: &str) -> Option<String> {
    let base = std::path::Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())?
        .trim();
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | '\0' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let ext = std::path::Path::new(&cleaned)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)?;
    if !matches!(
        ext.as_str(),
        "pdf" | "ofd" | "png" | "jpg" | "jpeg" | "webp" | "xml"
    ) {
        return None;
    }
    Some(cleaned)
}

pub async fn post_upload_invoice(
    Query(q): Query<UploadQuery>,
    bytes: axum::body::Bytes,
) -> Result<Json<Value>, StatusCode> {
    if bytes.is_empty() || bytes.len() > 20 * 1024 * 1024 {
        return Err(StatusCode::BAD_REQUEST);
    }
    let safe_name = sanitize_upload_name(&q.filename).ok_or(StatusCode::BAD_REQUEST)?;
    let dir = PathBuf::from("data/uploads");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let short_id = &uuid::Uuid::new_v4().simple().to_string()[..8];
    let target = dir.join(format!("{short_id}_{safe_name}"));
    tokio::fs::write(&target, &bytes)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let path_str = target.display().to_string();
    let is_image = std::path::Path::new(&safe_name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| {
            matches!(
                e.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp"
            )
        });
    Ok(Json(serde_json::json!({
        "path": path_str,
        "filename": safe_name,
        "sizeBytes": bytes.len(),
        "isImage": is_image,
        "url": format!("/api/artifacts/{path_str}"),
    })))
}
