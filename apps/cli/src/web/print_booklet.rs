use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use invoice_export::booklet::{BookletSectionData, build_booklet_pdf, open_file_in_os};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::web::state::ServerState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookletSection {
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub sheet_html: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintBookletRequest {
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub sheet_html: Option<String>,
    #[serde(default)]
    pub sections: Vec<BookletSection>,
    #[serde(default = "default_true")]
    pub include_originals: bool,
    #[serde(default = "default_true")]
    pub save_paper: bool,
    #[serde(default)]
    pub open_in_os: bool,
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintBookletResponse {
    pub pdf_url: String,
    pub original_count: usize,
    pub skipped_count: usize,
}

pub async fn post_invoice_print_booklet_pdf(
    State(state): State<ServerState>,
    Json(req): Json<PrintBookletRequest>,
) -> Result<Json<PrintBookletResponse>, (StatusCode, String)> {
    let raw_sections = if req.sections.is_empty() {
        vec![BookletSection {
            ids: req.ids,
            sheet_html: req.sheet_html,
        }]
    } else {
        req.sections
    };

    let sections: Vec<BookletSectionData> = {
        let guard = state
            .ledger
            .lock()
            .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "ledger lock".to_string()))?;
        raw_sections
            .into_iter()
            .map(|sec| {
                let mut invoices = Vec::with_capacity(sec.ids.len());
                for raw_id in &sec.ids {
                    if let Ok(uuid) = Uuid::parse_str(raw_id)
                        && let Ok(Some(inv)) = guard.get_invoice(uuid)
                    {
                        invoices.push(inv);
                    }
                }
                BookletSectionData {
                    sheet_html: sec.sheet_html,
                    invoices,
                }
            })
            .collect()
    };

    let include_originals = req.include_originals;
    let save_paper = req.save_paper;
    let out = tokio::task::spawn_blocking(move || {
        build_booklet_pdf(&sections, include_originals, save_paper)
    })
    .await
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("join error: {e}"),
        )
    })?
    .map_err(|e| (StatusCode::BAD_GATEWAY, e))?;

    if req.open_in_os {
        let _ = open_file_in_os(&out.abs_path);
    }

    Ok(Json(PrintBookletResponse {
        pdf_url: format!("/api/artifacts/{}", out.rel_path),
        original_count: out.original_count,
        skipped_count: out.skipped_count,
    }))
}
