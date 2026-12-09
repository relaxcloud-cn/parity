#!/usr/bin/env bash
set -euo pipefail

# macOS 签名 / 公证配置自检
# 1) entitlements 必须是 Apple 接受的 **XML 文本 plist**（二进制 plist 会被公证判定为
#    "Embedded entitlements are invalid"）；
# 2) tauri.conf.json 必须真的引用了这份 entitlements；
# 3) 发版工作流必须包含签名与公证步骤，避免"看起来配好了其实没生效"。

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

errors=0
ENTITLEMENTS="apps/desktop/src-tauri/entitlements.plist"
CONF="apps/desktop/src-tauri/tauri.conf.json"
WORKFLOW=".github/workflows/release.yml"

if [[ ! -f "$ENTITLEMENTS" ]]; then
  echo "ERROR [macos-signing]: missing $ENTITLEMENTS" >&2
  errors=$((errors + 1))
else
  if head -c 8 "$ENTITLEMENTS" | grep -q "bplist00"; then
    echo "ERROR [macos-signing]: $ENTITLEMENTS is a binary plist; Apple rejects it (use XML text plist)" >&2
    errors=$((errors + 1))
  fi
  if ! head -1 "$ENTITLEMENTS" | grep -q "<?xml"; then
    echo "ERROR [macos-signing]: $ENTITLEMENTS must start with an XML declaration" >&2
    errors=$((errors + 1))
  fi
  for key in "com.apple.security.cs.allow-jit" "com.apple.security.cs.allow-unsigned-executable-memory" "com.apple.security.cs.disable-library-validation"; do
    if ! grep -q "$key" "$ENTITLEMENTS"; then
      echo "ERROR [macos-signing]: $ENTITLEMENTS is missing '$key' (WKWebView needs it under the hardened runtime)" >&2
      errors=$((errors + 1))
    fi
  done
fi

if [[ ! -f "$CONF" ]]; then
  echo "ERROR [macos-signing]: missing $CONF" >&2
  errors=$((errors + 1))
elif ! grep -q '"entitlements"' "$CONF"; then
  echo "ERROR [macos-signing]: $CONF does not reference bundle.macOS.entitlements" >&2
  errors=$((errors + 1))
fi

if [[ ! -f "$WORKFLOW" ]]; then
  echo "ERROR [macos-signing]: missing $WORKFLOW" >&2
  errors=$((errors + 1))
else
  for step in "Import Apple Developer ID certificate" "Prepare Apple notarization credentials" "stapler validate"; do
    if ! grep -q "$step" "$WORKFLOW"; then
      echo "ERROR [macos-signing]: $WORKFLOW is missing the '$step' step" >&2
      errors=$((errors + 1))
    fi
  done
fi

if (( errors > 0 )); then
  echo "check-macos-signing: FAILED with $errors issue(s)" >&2
  exit 1
fi

echo "check-macos-signing: OK"
