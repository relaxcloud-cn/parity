#!/usr/bin/env bash
set -euo pipefail

# 隐私与密钥防泄漏检查
# 可在仓库根目录创建本地 .privacy-blocklist（已加入 .gitignore），每行一个敏感词。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

errors=0

# 1. 检查高危密钥前缀（排除自身脚本）
SECRET_PATTERN='(sk-[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|cli_[a-f0-9]{16})'
if git ls-files --cached --others --exclude-standard \
  | grep -v '^scripts/check-privacy\.sh$' \
  | xargs -r grep -nE "$SECRET_PATTERN" 2>/dev/null; then
  echo "ERROR [privacy]: Potential secret/token detected above!" >&2
  errors=$((errors + 1))
fi

# 2. 检查真实社会信用代码（18位且非 XXXXXXXXXX 占位符）
TAX_PATTERN='91[0-9]{6}[0-9A-HJ-NPQRTUWXY]{10}'
if git ls-files --cached --others --exclude-standard \
  | grep -v '^scripts/check-privacy\.sh$' \
  | xargs -r grep -nE "$TAX_PATTERN" 2>/dev/null \
  | grep -v 'XXXXXXXXXX'; then
  echo "ERROR [privacy]: Potential real tax ID detected above!" >&2
  errors=$((errors + 1))
fi

# 3. 检查本地私有敏感词表（若存在 .privacy-blocklist）
if [[ -f .privacy-blocklist ]]; then
  while IFS= read -r word; do
    [[ -z "$word" || "$word" == \#* ]] && continue
    if git ls-files --cached --others --exclude-standard \
      | xargs -r grep -nF "$word" 2>/dev/null; then
      echo "ERROR [privacy]: Forbidden keyword '$word' found!" >&2
      errors=$((errors + 1))
    fi
  done < .privacy-blocklist
fi

if (( errors > 0 )); then
  echo "check-privacy: FAILED with $errors issue(s)" >&2
  exit 1
fi

echo "check-privacy: OK"
