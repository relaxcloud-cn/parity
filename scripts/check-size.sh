#!/usr/bin/env bash
set -euo pipefail

# 自动化文件与体积大小检查（与 docs/development-guidelines.md 保持同步）
# 软限制输出 WARNING，硬限制导致脚本返回非 0 退出码。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

errors=0
warnings=0

check_lines() {
  local file="$1"
  local soft="$2"
  local hard="$3"
  local lines
  lines="$(wc -l < "$file" | tr -d ' ')"

  if (( lines > hard )); then
    echo "ERROR [size]: $file has $lines lines (hard limit: $hard)" >&2
    errors=$((errors + 1))
  elif (( lines > soft )); then
    echo "WARN  [size]: $file has $lines lines (soft limit: $soft)" >&2
    warnings=$((warnings + 1))
  fi
}

check_bytes() {
  local file="$1"
  local bytes
  bytes="$(wc -c < "$file" | tr -d ' ')"
  local soft_bytes=$((500 * 1024))
  local hard_bytes=$((2 * 1024 * 1024))

  if (( bytes > hard_bytes )); then
    echo "ERROR [blob]: $file is $((bytes / 1024)) KB (hard limit: 2048 KB)" >&2
    errors=$((errors + 1))
  elif (( bytes > soft_bytes )); then
    echo "WARN  [blob]: $file is $((bytes / 1024)) KB (soft limit: 500 KB)" >&2
    warnings=$((warnings + 1))
  fi
}

# 扫描所有非忽略文件（含未暂存新文件）
while IFS= read -r file; do
  [[ -f "$file" ]] || continue
  check_bytes "$file"

  case "$file" in
    apps/desktop/src/components/cards/*.tsx)
      check_lines "$file" 150 200
      ;;
    *.rs)
      check_lines "$file" 300 500
      ;;
    *.ts|*.tsx)
      check_lines "$file" 250 400
      ;;
    *.md|*.yaml|*.yml)
      check_lines "$file" 300 500
      ;;
  esac
done < <(git ls-files --cached --others --exclude-standard)

echo "check-size: $errors error(s), $warnings warning(s)"
(( errors == 0 ))
