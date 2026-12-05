use thiserror::Error;

/// `invoice-export` 导出与贴票单渲染领域错误
#[derive(Debug, Error)]
pub enum ExportError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    #[error("zip write error: {0}")]
    Zip(#[from] zip::result::ZipError),

    #[error("xlsx write error: {0}")]
    Xlsx(#[from] rust_xlsxwriter::XlsxError),

    #[error("core error: {0}")]
    Core(#[from] invoice_core::error::CoreError),

    #[error("cannot export an empty invoice batch")]
    EmptyBatch,
}
