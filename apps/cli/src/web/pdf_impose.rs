use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Copy)]
struct PdfMeta {
    pages: usize,
    width_pt: f64,
    height_pt: f64,
}

fn parse_pdfinfo(path: &Path) -> Option<PdfMeta> {
    let out = Command::new("pdfinfo").arg(path).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let mut pages = 0_usize;
    let mut width_pt = 0.0_f64;
    let mut height_pt = 0.0_f64;

    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("Pages:") {
            pages = rest.trim().parse().unwrap_or(0);
        } else if let Some(rest) = line.strip_prefix("Page size:") {
            let mut parts = rest.split_whitespace();
            if let (Some(w), Some("x"), Some(h)) = (parts.next(), parts.next(), parts.next()) {
                width_pt = w.parse().unwrap_or(0.0);
                height_pt = h.parse().unwrap_or(0.0);
            }
        }
    }
    (pages > 0 && width_pt > 0.0 && height_pt > 0.0).then_some(PdfMeta {
        pages,
        width_pt,
        height_pt,
    })
}

fn is_approx_a4_portrait(meta: PdfMeta) -> bool {
    (meta.width_pt - 595.28).abs() < 6.0 && (meta.height_pt - 841.89).abs() < 6.0
}

fn is_half_a4_landscape(meta: PdfMeta) -> bool {
    meta.pages == 1 && meta.width_pt > meta.height_pt && meta.height_pt <= 460.0
}

fn has_pdfjam() -> bool {
    Path::new("/usr/bin/pdfjam").is_file()
        || Command::new("which")
            .arg("pdfjam")
            .output()
            .is_ok_and(|o| o.status.success())
}

fn place_top_half_a4(input: &Path, output: &Path) -> bool {
    if !has_pdfjam() {
        return false;
    }
    Command::new("pdfjam")
        .args([
            "--quiet",
            "--nup",
            "1x2",
            "--a4paper",
            "--no-landscape",
            "--delta",
            "0mm 4mm",
        ])
        .arg(input)
        .arg("-o")
        .arg(output)
        .status()
        .is_ok_and(|s| s.success() && output.is_file())
}

fn normalize_single_to_a4(input: &Path, output: &Path) -> bool {
    if has_pdfjam() {
        let ok_jam = Command::new("pdfjam")
            .args(["--quiet", "--a4paper", "--no-landscape"])
            .arg(input)
            .arg("-o")
            .arg(output)
            .status()
            .is_ok_and(|s| s.success() && output.is_file());
        if ok_jam {
            return true;
        }
    }
    let out_flag = format!("-sOutputFile={}", output.display());
    Command::new("gs")
        .args([
            "-q",
            "-dBATCH",
            "-dNOPAUSE",
            "-sDEVICE=pdfwrite",
            "-dFIXEDMEDIA",
            "-sPAPERSIZE=a4",
            "-dPDFFitPage",
            &out_flag,
        ])
        .arg(input)
        .status()
        .is_ok_and(|s| s.success() && output.is_file())
}

/// 严格保持每笔票据「发票原件 + 配套行程单 + 佐证附件」的配对顺序：
/// - 半页横版电子发票（如 595x409pt）贴齐 A4 上半页居中（A4 对折线处一刀即可裁齐，无需上下裁两刀）；
/// - 整页 A4 行程单/海外账单保持原样；其他非 A4 尺寸自动无损矢量适配为标准 A4。
pub fn impose_originals_to_a4(
    originals: &[PathBuf],
    cache_dir: &Path,
    run_id: &str,
) -> Vec<PathBuf> {
    let mut result = Vec::with_capacity(originals.len());
    for (idx, path) in originals.iter().enumerate() {
        match parse_pdfinfo(path) {
            Some(meta) if is_approx_a4_portrait(meta) => result.push(path.clone()),
            Some(meta) if is_half_a4_landscape(meta) => {
                let top = cache_dir.join(format!("a4top_{run_id}_{idx}.pdf"));
                if place_top_half_a4(path, &top) {
                    result.push(top);
                } else {
                    result.push(path.clone());
                }
            }
            _ => {
                let norm = cache_dir.join(format!("a4_{run_id}_{idx}.pdf"));
                if normalize_single_to_a4(path, &norm) {
                    result.push(norm);
                } else {
                    result.push(path.clone());
                }
            }
        }
    }
    result
}
