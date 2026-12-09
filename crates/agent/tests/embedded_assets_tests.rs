#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};

use invoice_agent::embedded_assets::{
    EMBEDDED_PROMPT, EMBEDDED_SKILLS, embedded_skill_names, materialize_runtime_assets,
};
use invoice_agent::skills::discover_skill_catalog;
use uuid::Uuid;

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// Collects every file under `root` as `(relative path, content)` pairs.
fn collect_tree(root: &Path) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.is_file() {
                let rel = path
                    .strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                let content = std::fs::read_to_string(&path).unwrap_or_default();
                out.push((rel, content));
            }
        }
    }
    out.sort();
    out
}

fn temp_root(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "invoice_embedded_assets_{}_{}",
        tag,
        Uuid::new_v4().simple()
    ))
}

#[test]
fn embedded_skills_match_repository_skills_tree() {
    let disk = collect_tree(&repo_root().join("skills"));
    let embedded: Vec<(String, String)> = EMBEDDED_SKILLS
        .iter()
        .map(|a| {
            (
                a.path.strip_prefix("skills/").unwrap().to_string(),
                a.contents.to_string(),
            )
        })
        .collect();

    let disk_paths: Vec<&String> = disk.iter().map(|(p, _)| p).collect();
    let embedded_paths: Vec<&String> = embedded.iter().map(|(p, _)| p).collect();
    assert_eq!(
        disk_paths, embedded_paths,
        "embedded skills are out of sync with skills/: \
         add the new file to `crates/agent/src/embedded_assets.rs` (or remove it from skills/)"
    );

    for ((path, content), (embedded_path, embedded_content)) in disk.iter().zip(embedded.iter()) {
        assert_eq!(path, embedded_path);
        assert_eq!(
            content, embedded_content,
            "embedded copy of '{path}' is stale; re-run the embed step"
        );
    }
}

#[test]
fn embedded_prompt_matches_repository_prompt() {
    let disk = std::fs::read_to_string(repo_root().join("prompts/system.md")).unwrap();
    assert_eq!(
        EMBEDDED_PROMPT.path, "prompts/system.md",
        "embedded prompt path must stay stable"
    );
    assert_eq!(
        disk.trim(),
        EMBEDDED_PROMPT.contents.trim(),
        "embedded system prompt is stale relative to prompts/system.md"
    );
}

#[test]
fn materialize_fills_missing_files_and_preserves_existing_unless_overwrite() {
    let root = temp_root("materialize");
    let skills_dir = root.join("skills");
    let target = skills_dir.join("railway-12306/SKILL.md");

    let report = materialize_runtime_assets(&root, false).unwrap();
    assert_eq!(report.written, EMBEDDED_SKILLS.len() + 1);
    assert_eq!(report.skipped, 0);
    assert!(target.is_file(), "railway skill must be materialized");
    assert!(
        root.join("prompts/system.md").is_file(),
        "system prompt must be materialized"
    );

    std::fs::write(&target, "locally edited").unwrap();
    let again = materialize_runtime_assets(&root, false).unwrap();
    assert_eq!(again.written, 0);
    assert_eq!(again.skipped, EMBEDDED_SKILLS.len() + 1);
    assert_eq!(
        std::fs::read_to_string(&target).unwrap(),
        "locally edited",
        "non-overwrite mode must not clobber existing files"
    );

    let refreshed = materialize_runtime_assets(&root, true).unwrap();
    assert_eq!(refreshed.written, EMBEDDED_SKILLS.len() + 1);
    assert_ne!(
        std::fs::read_to_string(&target).unwrap(),
        "locally edited",
        "overwrite mode must refresh bundled assets"
    );

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn materialized_skills_are_discoverable_by_the_skill_catalog() {
    let root = temp_root("catalog");
    materialize_runtime_assets(&root, false).unwrap();

    let catalog = discover_skill_catalog(&root.join("skills"));
    assert_eq!(
        catalog.len(),
        embedded_skill_names().len(),
        "materialized skills must be discoverable exactly like a source checkout"
    );
    assert!(
        catalog
            .iter()
            .all(|s| !s.description.is_empty() && !s.description.contains("领域操作剧本")),
        "every materialized skill must carry its own description"
    );

    let _ = std::fs::remove_dir_all(&root);
}
