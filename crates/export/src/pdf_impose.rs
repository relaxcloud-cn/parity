use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;

use lopdf::{Bookmark, Document, Object, ObjectId};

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

fn command_exists(name: &str) -> bool {
    #[cfg(target_os = "windows")]
    let probe = Command::new("where").arg(name).output();
    #[cfg(not(target_os = "windows"))]
    let probe = Command::new("which").arg(name).output();
    probe.is_ok_and(|o| o.status.success())
}

fn has_pdfjam() -> bool {
    Path::new("/usr/bin/pdfjam").is_file() || command_exists("pdfjam")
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
/// - `save_paper = false`（按单配对）：严格保持「发票原件 → 紧跟配套行程单」顺序，半页发票单独贴齐 A4 上半页方便一刀裁开；
/// - 若目标机器缺少 `pdfjam` / `gs`（如未装 TeX 的 Windows/macOS），优雅保留原 PDF 交由纯 Rust `lopdf` 无损合并。
pub fn impose_originals_to_a4(
    originals: &[PathBuf],
    cache_dir: &Path,
    run_id: &str,
    save_paper: bool,
) -> Vec<PathBuf> {
    if originals.is_empty() || (!has_pdfjam() && !command_exists("gs")) {
        return originals.to_vec();
    }
    if !save_paper {
        return impose_in_order(originals, cache_dir, run_id);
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

fn impose_in_order(originals: &[PathBuf], cache_dir: &Path, run_id: &str) -> Vec<PathBuf> {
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
    result
}

/// 纯 Rust 无损合并多份 PDF（零外部命令依赖，macOS/Windows/Linux 全平台可用）。
pub fn merge_pdfs_pure_rust(inputs: &[PathBuf], output: &Path) -> Result<(), String> {
    let mut max_id = 1_u32;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut document = Document::with_version("1.5");
    let mut pagenum = 1_u32;

    for path in inputs {
        let mut doc = Document::load(path)
            .map_err(|e| format!("lopdf load {} failed: {e}", path.display()))?;
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;
        let mut first = false;
        documents_pages.extend(
            doc.get_pages()
                .into_values()
                .filter_map(|object_id| {
                    if !first {
                        let bm =
                            Bookmark::new(format!("Page {pagenum}"), [0.0, 0.0, 1.0], 0, object_id);
                        document.add_bookmark(bm, None);
                        first = true;
                        pagenum += 1;
                    }
                    doc.get_object(object_id)
                        .ok()
                        .map(|obj| (object_id, obj.to_owned()))
                })
                .collect::<BTreeMap<ObjectId, Object>>(),
        );
        documents_objects.extend(doc.objects);
    }

    finalize_merged_document(&mut document, &documents_pages, documents_objects)?;
    document
        .save(output)
        .map_err(|e| format!("lopdf save failed: {e}"))?;
    Ok(())
}

fn finalize_merged_document(
    document: &mut Document,
    documents_pages: &BTreeMap<ObjectId, Object>,
    documents_objects: BTreeMap<ObjectId, Object>,
) -> Result<(), String> {
    let mut catalog_object: Option<(ObjectId, Object)> = None;
    let mut pages_object: Option<(ObjectId, Object)> = None;

    for (object_id, object) in documents_objects {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                catalog_object = Some((
                    catalog_object.as_ref().map_or(object_id, |(id, _)| *id),
                    object,
                ));
            }
            b"Pages" => {
                if let Ok(dictionary) = object.as_dict() {
                    let mut dictionary = dictionary.clone();
                    if let Some((_, ref prev)) = pages_object
                        && let Ok(old_dict) = prev.as_dict()
                    {
                        dictionary.extend(old_dict);
                    }
                    pages_object = Some((
                        pages_object.as_ref().map_or(object_id, |(id, _)| *id),
                        Object::Dictionary(dictionary),
                    ));
                }
            }
            b"Page" | b"Outlines" | b"Outline" => {}
            _ => {
                document.objects.insert(object_id, object);
            }
        }
    }

    let (pages_id, pages_obj) =
        pages_object.ok_or_else(|| "lopdf merge: missing Pages root".to_string())?;
    let (catalog_id, catalog_obj) =
        catalog_object.ok_or_else(|| "lopdf merge: missing Catalog root".to_string())?;

    for (object_id, mut object) in documents_pages.clone() {
        if let Ok(dict) = object.as_dict_mut() {
            dict.set("Parent", pages_id);
            document.objects.insert(object_id, object);
        }
    }

    if let Ok(mut dict) = pages_obj.as_dict().cloned() {
        dict.set("Count", i64::try_from(documents_pages.len()).unwrap_or(0));
        dict.set(
            "Kids",
            documents_pages
                .keys()
                .map(|&id| Object::Reference(id))
                .collect::<Vec<_>>(),
        );
        document.objects.insert(pages_id, Object::Dictionary(dict));
    }

    if let Ok(mut dict) = catalog_obj.as_dict().cloned() {
        dict.set("Pages", pages_id);
        dict.remove(b"Outlines");
        document
            .objects
            .insert(catalog_id, Object::Dictionary(dict));
    }

    document.trailer.set("Root", catalog_id);
    document.max_id = document.objects.len().try_into().unwrap_or(u32::MAX);
    document.renumber_objects();
    document.adjust_zero_pages();
    if let Some(n) = document.build_outline()
        && let Ok(Object::Dictionary(dict)) = document.get_object_mut(catalog_id)
    {
        dict.set("Outlines", Object::Reference(n));
    }
    document.compress();
    Ok(())
}
