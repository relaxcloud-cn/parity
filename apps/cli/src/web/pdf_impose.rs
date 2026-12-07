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

fn place_half_a4_pair(inputs: &[&Path], output: &Path) -> bool {
    if !has_pdfjam() {
        return false;
    }
    let mut cmd = Command::new("pdfjam");
    cmd.args([
        "--quiet",
        "--nup",
        "1x2",
        "--a4paper",
        "--no-landscape",
        "--delta",
        "0mm 4mm",
    ]);
    for inp in inputs {
        cmd.arg(inp);
    }
    cmd.arg("-o").arg(output);
    cmd.status().is_ok_and(|s| s.success() && output.is_file())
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

/// 将原始发票 PDF 无损矢量整理为统一 A4 竖版：
/// - `save_paper = true`（省纸模式，默认）：半页横版电子发票每 2 张无损拼到 1 张 A4（上下各 1 张，对折一刀切开），落单的贴齐 A4 上半页；整页 A4 行程单/海外账单独占整页；
/// - `save_paper = false`（按单配对）：严格保持「发票原件 → 紧跟配套行程单」顺序，半页发票单独贴齐 A4 上半页方便一刀裁开。
pub fn impose_originals_to_a4(
    originals: &[PathBuf],
    cache_dir: &Path,
    run_id: &str,
    save_paper: bool,
) -> Vec<PathBuf> {
    if !save_paper {
        let mut result = Vec::with_capacity(originals.len());
        for (idx, path) in originals.iter().enumerate() {
            match parse_pdfinfo(path) {
                Some(meta) if is_approx_a4_portrait(meta) => result.push(path.clone()),
                Some(meta) if is_half_a4_landscape(meta) => {
                    let top = cache_dir.join(format!("a4top_{run_id}_{idx}.pdf"));
                    if place_half_a4_pair(&[path.as_path()], &top) {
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
        return result;
    }

    let mut half_a4: Vec<PathBuf> = Vec::new();
    let mut full_pages: Vec<PathBuf> = Vec::new();
    for (idx, path) in originals.iter().enumerate() {
        match parse_pdfinfo(path) {
            Some(meta) if is_half_a4_landscape(meta) => half_a4.push(path.clone()),
            Some(meta) if is_approx_a4_portrait(meta) => full_pages.push(path.clone()),
            _ => {
                let norm = cache_dir.join(format!("a4_{run_id}_{idx}.pdf"));
                if normalize_single_to_a4(path, &norm) {
                    full_pages.push(norm);
                } else {
                    full_pages.push(path.clone());
                }
            }
        }
    }

    let mut result = Vec::with_capacity(half_a4.len().div_ceil(2) + full_pages.len());
    for (pair_idx, pair) in half_a4.chunks(2).enumerate() {
        let out = cache_dir.join(format!("2up_{run_id}_{pair_idx}.pdf"));
        let refs: Vec<&Path> = pair.iter().map(PathBuf::as_path).collect();
        if place_half_a4_pair(&refs, &out) {
            result.push(out);
        } else {
            result.extend(pair.iter().cloned());
        }
    }
    result.extend(full_pages);
    result
}
