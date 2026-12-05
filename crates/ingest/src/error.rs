use thiserror::Error;

/// `invoice-ingest` 解析与安全抓取领域错误
#[derive(Debug, Error)]
pub enum IngestError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("zip archive error: {0}")]
    Zip(#[from] zip::result::ZipError),

    #[error("xml parse error: {0}")]
    Xml(#[from] quick_xml::Error),

    #[error("http error: {0}")]
    Http(#[from] reqwest::Error),

    #[error("blocked unsafe url: {0}")]
    UnsafeUrl(String),

    #[error("downloaded file exceeds limit ({limit_bytes} bytes)")]
    FileTooLarge { limit_bytes: usize },

    #[error("invoice parse failed: {0}")]
    ParseFailed(String),
}
