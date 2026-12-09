# Invoice Agent 统一工程命令入口（需要 just: https://github.com/casey/just）

default:
    @just --list

# 安装本地 Git pre-commit 钩子
setup-hooks:
    git config core.hooksPath .githooks
    chmod +x .githooks/pre-commit scripts/*.sh
    @echo "Git hooks configured (.githooks)"

# 格式化全部代码
fmt:
    cargo fmt --all

# 检查文件大小与二进制体积红线
check-size:
    ./scripts/check-size.sh

# 检查隐私与密钥泄漏
check-privacy:
    ./scripts/check-privacy.sh

# 禁止手写 CSS（仅允许 Astryx defineTheme 生成文件与 index.css 打印规则）
check-no-custom-css:
    ./scripts/check-no-custom-css.sh

# 校验 README 引用的媒体/文档链接真实存在，且不存在无人引用的陈旧素材
check-readme-assets:
    ./scripts/check-readme-assets.sh

# 校验 macOS 签名 / 公证配置（entitlements 必须是 XML plist，工作流必须含签名与公证步骤）
check-macos-signing:
    ./scripts/check-macos-signing.sh

# 运行 Rust 静态检查（fmt + clippy -D warnings）
lint-rust:
    cargo fmt --all -- --check
    cargo clippy --workspace --all-targets -- -D warnings

# 运行前端静态检查（仅在已安装依赖时执行）
lint-web:
    @if [ -d apps/desktop/node_modules ]; then \
        cd apps/desktop && bun run typecheck && bun run lint; \
    else \
        echo "apps/desktop/node_modules not installed, skipping web lint"; \
    fi

# 全量 Lint 门禁
lint: check-size check-privacy check-no-custom-css check-readme-assets check-macos-signing lint-rust lint-web

# 运行全部测试
test:
    cargo test --workspace

# CI 完整检查（与 PR 门禁一致）
ci: lint test
