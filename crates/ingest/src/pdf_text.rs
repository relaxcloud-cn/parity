use std::path::Path;
use std::process::Command;

use crate::error::IngestError;

const MAX_TEXT_CHARS: usize = 8000;

/// 极薄 PDF 文本感官：仅调用本机 `pdftotext` 提取原始文本供 Agent 自主理解，绝不写脆弱正则
pub fn extract_pdf_raw_text(path: &Path) -> Result<String, IngestError> {
    let output = Command::new("pdftotext")
        .arg("-layout")
        .arg(path)
        .arg("-")
        .output()?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(IngestError::ParseFailed(format!(
            "pdftotext failed: {}",
            stderr.trim()
        )));
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let trimmed = text.trim();
    if trimmed.chars().count() > MAX_TEXT_CHARS {
        let truncated: String = trimmed.chars().take(MAX_TEXT_CHARS).collect();
        Ok(format!("{truncated}\n...[truncated]"))
    } else {
        Ok(trimmed.to_string())
    }
}
