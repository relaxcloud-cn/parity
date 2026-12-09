//! 内置运行时资产：把领域技能与系统提示词编译进二进制，并在运行时落盘。
//!
//! 打包版桌面端没有仓库目录，`skills/` 与 `prompts/system.md` 若不随二进制分发，
//! Agent 会丢失全部 10 个领域技能，并退化到兜底规则文本。这里用 `include_str!`
//! 随二进制分发内置副本，运行时写入可写运行时根目录，使打包版与源码检出行为完全一致。
//!
//! 内置副本与仓库 `skills/`、`prompts/` 的一致性由
//! `crates/agent/tests/embedded_assets_tests.rs` 强制校验（无漂移门禁）。

use std::fs;
use std::path::Path;

/// 内置资产条目：`path` 相对于运行时根目录（如 `skills/railway-12306/SKILL.md`）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EmbeddedAsset {
    /// 相对运行时根目录的资源路径
    pub path: &'static str,
    /// 资源文本内容
    pub contents: &'static str,
}

/// 全部内置领域技能（与仓库 `skills/` 一一对应）
pub const EMBEDDED_SKILLS: &[EmbeddedAsset] = &[
    EmbeddedAsset {
        path: "skills/approval-history-bootstrap/SKILL.md",
        contents: include_str!("../../../skills/approval-history-bootstrap/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/batch-kickoff/SKILL.md",
        contents: include_str!("../../../skills/batch-kickoff/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/batch-kickoff/scripts/batch_context.py",
        contents: include_str!("../../../skills/batch-kickoff/scripts/batch_context.py"),
    },
    EmbeddedAsset {
        path: "skills/cloud-invoice-links/SKILL.md",
        contents: include_str!("../../../skills/cloud-invoice-links/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/feishu-approval-splitting/SKILL.md",
        contents: include_str!("../../../skills/feishu-approval-splitting/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/foreign-receipts/SKILL.md",
        contents: include_str!("../../../skills/foreign-receipts/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/foreign-receipts/references/fx-and-receipt-rules.md",
        contents: include_str!(
            "../../../skills/foreign-receipts/references/fx-and-receipt-rules.md"
        ),
    },
    EmbeddedAsset {
        path: "skills/railway-12306/SKILL.md",
        contents: include_str!("../../../skills/railway-12306/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/reconcile-and-pack/SKILL.md",
        contents: include_str!("../../../skills/reconcile-and-pack/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/reimbursement-sheets/SKILL.md",
        contents: include_str!("../../../skills/reimbursement-sheets/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/reimbursement-sheets/references/audit-checklist.md",
        contents: include_str!(
            "../../../skills/reimbursement-sheets/references/audit-checklist.md"
        ),
    },
    EmbeddedAsset {
        path: "skills/reimbursement-sheets/scripts/preflight_audit.py",
        contents: include_str!("../../../skills/reimbursement-sheets/scripts/preflight_audit.py"),
    },
    EmbeddedAsset {
        path: "skills/ride-hailing-pairing/SKILL.md",
        contents: include_str!("../../../skills/ride-hailing-pairing/SKILL.md"),
    },
    EmbeddedAsset {
        path: "skills/ride-hailing-pairing/references/platforms.md",
        contents: include_str!("../../../skills/ride-hailing-pairing/references/platforms.md"),
    },
    EmbeddedAsset {
        path: "skills/substitute-invoices/SKILL.md",
        contents: include_str!("../../../skills/substitute-invoices/SKILL.md"),
    },
];

/// 内置系统提示词（仓库 `prompts/system.md`）
pub const EMBEDDED_PROMPT: &EmbeddedAsset = &EmbeddedAsset {
    path: "prompts/system.md",
    contents: include_str!("../../../prompts/system.md"),
};

/// 落盘结果：写入与跳过的文件数量
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct MaterializeReport {
    /// 实际写入磁盘的文件数
    pub written: usize,
    /// 因已存在且未开启覆盖而跳过的文件数
    pub skipped: usize,
}

/// 将内置领域技能写入 `skills_root`（即运行时的 `skills/` 目录）。
///
/// `overwrite = false` 时只补齐缺失文件（本地开发不会覆盖开发者改动）；
/// `overwrite = true` 时用内置版本覆盖同名文件（打包版升级后刷新技能）。
pub fn materialize_embedded_skills(
    skills_root: &Path,
    overwrite: bool,
) -> std::io::Result<MaterializeReport> {
    let mut report = MaterializeReport::default();
    for asset in EMBEDDED_SKILLS {
        let rel = asset.path.strip_prefix("skills/").unwrap_or(asset.path);
        write_asset(
            &skills_root.join(rel),
            asset.contents,
            overwrite,
            &mut report,
        )?;
    }
    Ok(report)
}

/// 将内置系统提示词写入 `runtime_root/prompts/system.md`。
pub fn materialize_embedded_prompt(runtime_root: &Path, overwrite: bool) -> std::io::Result<bool> {
    let mut report = MaterializeReport::default();
    write_asset(
        &runtime_root.join(EMBEDDED_PROMPT.path),
        EMBEDDED_PROMPT.contents,
        overwrite,
        &mut report,
    )?;
    Ok(report.written > 0)
}

/// 将内置技能与系统提示词写入运行时根目录（`root/skills/` 与 `root/prompts/system.md`）。
pub fn materialize_runtime_assets(
    runtime_root: &Path,
    overwrite: bool,
) -> std::io::Result<MaterializeReport> {
    let mut report = materialize_embedded_skills(&runtime_root.join("skills"), overwrite)?;
    let prompt = materialize_embedded_prompt(runtime_root, overwrite)?;
    if prompt {
        report.written += 1;
    } else {
        report.skipped += 1;
    }
    Ok(report)
}

fn write_asset(
    target: &Path,
    contents: &str,
    overwrite: bool,
    report: &mut MaterializeReport,
) -> std::io::Result<()> {
    if !overwrite && target.is_file() {
        report.skipped += 1;
        return Ok(());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(target, contents)?;
    report.written += 1;
    Ok(())
}

/// 内置技能目录名（按目录名去重排序），用于诊断与一致性校验
#[must_use]
pub fn embedded_skill_names() -> Vec<&'static str> {
    let mut names: Vec<&'static str> = EMBEDDED_SKILLS
        .iter()
        .filter_map(|asset| {
            asset
                .path
                .strip_prefix("skills/")
                .and_then(|rest| rest.split('/').next())
        })
        .collect();
    names.sort_unstable();
    names.dedup();
    names
}
