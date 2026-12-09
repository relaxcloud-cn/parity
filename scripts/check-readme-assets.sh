#!/usr/bin/env bash
set -euo pipefail

# README 媒体与文档链接一致性检查
# 1) README / README_EN 中引用的本地资源必须真实存在（防止 README 挂上已删除或改名的素材）；
# 2) docs/assets/ 下的每个素材都必须被至少一个 README 引用（防止演示媒体悄悄变成无人引用的陈旧产物）。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

errors=0

collect_refs() {
  local file="$1"
  # HTML <img src="..."> 与 Markdown ![alt](path) / [text](path)
  {
    grep -oE 'src="[^"]+"' "$file" 2>/dev/null | sed -E 's/^src="//; s/"$//' || true
    grep -oE '\]\([^)]+\)' "$file" 2>/dev/null | sed -E 's/^\]\(//; s/\)$//' || true
  }
}

for readme in README.md README_EN.md; do
  [[ -f "$readme" ]] || continue
  while IFS= read -r ref; do
    [[ -z "$ref" ]] && continue
    [[ "$ref" == *"://"* ]] && continue          # 外链（shields.io 等）跳过
    [[ "$ref" == \#* ]] && continue              # 页内锚点跳过
    [[ "$ref" == *"#"* ]] && ref="${ref%%#*}"     # 去掉锚点
    [[ -z "$ref" ]] && continue
    if [[ ! -e "$ref" ]]; then
      echo "ERROR [readme-assets]: $readme references a missing local path: $ref" >&2
      errors=$((errors + 1))
    fi
  done < <(collect_refs "$readme")
done

if [[ -d docs/assets ]]; then
  while IFS= read -r asset; do
    [[ -z "$asset" ]] && continue
    if ! grep -qF "$asset" README.md README_EN.md 2>/dev/null; then
      echo "ERROR [readme-assets]: orphan media asset not referenced by any README: $asset" >&2
      errors=$((errors + 1))
    fi
  done < <(find docs/assets -maxdepth 1 -type f | sort)
fi

if (( errors > 0 )); then
  echo "check-readme-assets: FAILED with $errors issue(s)" >&2
  exit 1
fi

echo "check-readme-assets: OK"
