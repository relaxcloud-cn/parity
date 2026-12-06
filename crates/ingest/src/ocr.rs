use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use rapidocr_core::RapidOcr;
use rapidocr_core::config::PipelineConfig;
use rapidocr_core::model::{
    DEFAULT_MODEL_SET_NAME, ModelCache, ModelDownloadMode, model_set_by_name,
};
use uuid::Uuid;

use crate::error::IngestError;

const MAX_OCR_CHARS: usize = 8000;
const MIN_LINE_SCORE: f32 = 0.45;

/// 本地 OCR 引擎抽象（便于替换底层实现与单测 Fake 注入）
pub trait OcrEngine: Send + Sync {
    fn name(&self) -> &'static str;
    fn recognize_image(&self, path: &Path) -> Result<String, IngestError>;
}

/// 基于 `rapidocr-core`（PP-OCRv6/v5 ONNX Runtime）的跨平台轻量离线 OCR 引擎。
/// 模型与推理会话采用懒初始化：仅在纯文本模型真正遇到图片或扫描件 PDF 时才首次下载/加载。
pub struct RapidOcrEngine {
    model_dir: PathBuf,
    model_set_name: String,
    session: Mutex<Option<RapidOcr>>,
}

impl std::fmt::Debug for RapidOcrEngine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RapidOcrEngine")
            .field("model_dir", &self.model_dir)
            .field("model_set_name", &self.model_set_name)
            .finish_non_exhaustive()
    }
}

impl RapidOcrEngine {
    #[must_use]
    pub fn new(model_dir: impl Into<PathBuf>) -> Self {
        let model_set_name = std::env::var("RAPIDOCR_MODEL_SET")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_MODEL_SET_NAME.to_string());
        Self {
            model_dir: model_dir.into(),
            model_set_name,
            session: Mutex::new(None),
        }
    }

    fn init_session(&self) -> Result<RapidOcr, IngestError> {
        let model_set = model_set_by_name(&self.model_set_name)
            .or_else(|| model_set_by_name(DEFAULT_MODEL_SET_NAME))
            .ok_or_else(|| {
                IngestError::ParseFailed(format!("unknown OCR model set: {}", self.model_set_name))
            })?;
        let pipeline = PipelineConfig::full();
        let cache = ModelCache::new(&self.model_dir);
        cache
            .ensure_model_set_for_pipeline(model_set, pipeline, ModelDownloadMode::Missing)
            .map_err(|e| IngestError::ParseFailed(format!("failed to prepare OCR models: {e}")))?;
        let cfg = cache.config_for(model_set).with_pipeline(pipeline);
        RapidOcr::from_config(cfg)
            .map_err(|e| IngestError::ParseFailed(format!("failed to initialize RapidOCR: {e}")))
    }
}

impl OcrEngine for RapidOcrEngine {
    fn name(&self) -> &'static str {
        "rapidocr_onnx"
    }

    fn recognize_image(&self, path: &Path) -> Result<String, IngestError> {
        if !path.is_file() {
            return Err(IngestError::ParseFailed(format!(
                "image not found: {}",
                path.display()
            )));
        }
        let mut guard = self
            .session
            .lock()
            .map_err(|_| IngestError::ParseFailed("OCR engine lock poisoned".to_string()))?;
        if guard.is_none() {
            *guard = Some(self.init_session()?);
        }
        let Some(ocr) = guard.as_mut() else {
            return Err(IngestError::ParseFailed(
                "OCR engine failed to initialize".to_string(),
            ));
        };
        let output = ocr
            .run_path(path)
            .map_err(|e| IngestError::ParseFailed(format!("OCR inference failed: {e}")))?;

        let mut lines = Vec::new();
        for line in output.lines {
            let trimmed = line.text.trim();
            if !trimmed.is_empty() && line.score >= MIN_LINE_SCORE {
                lines.push(trimmed.to_string());
            }
        }
        let joined = lines.join("\n");
        if joined.chars().count() > MAX_OCR_CHARS {
            let truncated: String = joined.chars().take(MAX_OCR_CHARS).collect();
            Ok(format!("{truncated}\n...[truncated]"))
        } else {
            Ok(joined)
        }
    }
}

/// 将无文本层的扫描件 PDF 首页渲染为临时 PNG，供本地 OCR 识别
pub fn render_pdf_first_page_png(pdf_path: &Path) -> Result<PathBuf, IngestError> {
    let prefix = std::env::temp_dir().join(format!("invoice_ocr_{}", Uuid::new_v4().simple()));
    let output = Command::new("pdftoppm")
        .args(["-png", "-r", "200", "-f", "1", "-l", "1", "-singlefile"])
        .arg(pdf_path)
        .arg(&prefix)
        .output()?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(IngestError::ParseFailed(format!(
            "pdftoppm failed: {}",
            stderr.trim()
        )));
    }
    let png_path = prefix.with_extension("png");
    if !png_path.is_file() {
        return Err(IngestError::ParseFailed(
            "pdftoppm produced no output image".to_string(),
        ));
    }
    Ok(png_path)
}

/// 统一识别图片或无文本层 PDF（PDF 自动渲染首页并清理临时 PNG）
pub fn recognize_image_or_pdf(engine: &dyn OcrEngine, path: &Path) -> Result<String, IngestError> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if ext == "pdf" {
        let png = render_pdf_first_page_png(path)?;
        let result = engine.recognize_image(&png);
        let _ = std::fs::remove_file(&png);
        return result;
    }
    engine.recognize_image(path)
}
