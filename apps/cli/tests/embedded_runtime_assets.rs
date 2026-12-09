#![allow(clippy::unwrap_used)]

use std::path::PathBuf;

use invoice_agent::skills::discover_skill_catalog;
use uuid::Uuid;

/// 打包版桌面端通过 `invoice_cli::web::ensure_runtime_assets` 准备运行时资产；
/// 这里从 CLI 的公开 API 侧验证同一路径：空目录 → 技能与提示词齐备。
#[test]
fn ensure_runtime_assets_populates_a_fresh_packaged_runtime_root() {
    let root: PathBuf = std::env::temp_dir().join(format!(
        "invoice_runtime_assets_{}",
        Uuid::new_v4().simple()
    ));
    std::fs::create_dir_all(&root).unwrap();

    invoice_cli::web::ensure_runtime_assets(&root, true).unwrap();

    let catalog = discover_skill_catalog(&root.join("skills"));
    assert_eq!(
        catalog.len(),
        10,
        "packaged runtime must expose all 10 skills"
    );
    assert!(
        root.join("prompts/system.md").is_file(),
        "packaged runtime must expose the agent system prompt"
    );
    assert!(
        root.join("skills/reimbursement-sheets/scripts/preflight_audit.py")
            .is_file(),
        "skill scripts must be materialized as real files"
    );

    let _ = std::fs::remove_dir_all(&root);
}

/// 部分缺失的 `skills/` 目录必须被补齐到完整技能集，且不覆盖已存在的文件。
#[test]
fn ensure_skill_dir_populated_fills_gaps_without_touching_existing_files() {
    let root: PathBuf =
        std::env::temp_dir().join(format!("invoice_skill_gap_{}", Uuid::new_v4().simple()));
    let skills = root.join("skills");
    std::fs::create_dir_all(skills.join("railway-12306")).unwrap();
    let existing = skills.join("railway-12306/SKILL.md");
    std::fs::write(&existing, "# 本地改写").unwrap();

    invoice_cli::web::ensure_skill_dir_populated(&skills);

    assert_eq!(
        std::fs::read_to_string(&existing).unwrap(),
        "# 本地改写",
        "existing skill files must never be overwritten"
    );
    assert!(
        skills.join("substitute-invoices/SKILL.md").is_file(),
        "missing skills must be materialized"
    );

    let _ = std::fs::remove_dir_all(&root);
}
