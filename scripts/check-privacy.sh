#!/usr/bin/env bash
set -euo pipefail

# 隐私与密钥防泄漏检查
# 可在仓库根目录创建本地 .privacy-blocklist（已加入 .gitignore），每行一个敏感词。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

errors=0

list_files() {
  git ls-files --cached --others --exclude-standard \
    | grep -v '^scripts/check-privacy\.sh$' \
    | grep -v '^Cargo\.lock$' || true
}

scan_regex() {
  local label="$1"
  local pattern="$2"
  local exclude_pattern="${3:-}"
  local matches=""

  while IFS= read -r file; do
    [[ -f "$file" ]] || continue
    local hit
    hit="$(grep -nEI "$pattern" "$file" 2>/dev/null || true)"
    if [[ -n "$exclude_pattern" && -n "$hit" ]]; then
      hit="$(printf '%s\n' "$hit" | grep -Ev "$exclude_pattern" || true)"
    fi
    if [[ -n "$hit" ]]; then
      matches+="$(printf '%s\n' "$hit" | sed "s|^|${file}:|")"$'\n'
    fi
  done < <(list_files)

  if [[ -n "$matches" ]]; then
    printf '%s' "$matches" >&2
    echo "ERROR [privacy]: Potential $label detected above!" >&2
    errors=$((errors + 1))
  fi
}

# 1. 检查高危密钥前缀
scan_regex "secret/token" '(sk-[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|cli_[a-f0-9]{16}|AKIA[0-9A-Z]{16})'

# 2. 检查真实社会信用代码（18位，排除明确的脱敏/测试占位符）
scan_regex "real tax ID" '91[0-9]{6}[0-9A-HJ-NPQRTUWXY]{10}' '(XXXXXXXXXX|91110000000000000X|91110108MA01ABCD12)'

# 3. 检查本机绝对个人路径泄漏（排除文档示例中的 <user> 占位符）
scan_regex "local personal path" '(/home/[a-zA-Z0-9._-]+/|/Users/[a-zA-Z0-9._-]+/)' '(/home/(user|runner|developer|ubuntu|yourname)/|/Users/(user|yourname|alice|bob)/)'

# 4. 检查本地私有敏感词表（若存在 .privacy-blocklist）
if [[ -f .privacy-blocklist ]]; then
  while IFS= read -r word; do
    [[ -z "$word" || "$word" == \#* ]] && continue
    local_hits=""
    while IFS= read -r file; do
      [[ -f "$file" ]] || continue
      hit="$(grep -nFI "$word" "$file" 2>/dev/null || true)"
      if [[ -n "$hit" ]]; then
        local_hits+="$(printf '%s\n' "$hit" | sed "s|^|${file}:|")"$'\n'
      fi
    done < <(list_files)
    if [[ -n "$local_hits" ]]; then
      printf '%s' "$local_hits" >&2
      echo "ERROR [privacy]: Forbidden keyword from .privacy-blocklist found!" >&2
      errors=$((errors + 1))
    fi
  done < .privacy-blocklist
fi

if (( errors > 0 )); then
  echo "check-privacy: FAILED with $errors issue(s)" >&2
  exit 1
fi

echo "check-privacy: OK"
