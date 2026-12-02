#!/bin/bash
set -e

echo "📦 正在创建 Paperclip Desktop 项目..."

# 创建 .gitignore
cat > .gitignore << 'EOF'
node_modules/
dist/
dist-electron/
release/
*.log
.DS_Store
.env
coverage/
EOF

# 创建 README.md
cat > README.md << 'EOF'
# Paperclip Desktop

Paperclip AI 的 macOS 桌面应用

## 快速开始
bash
pnpm install
pnpm dev
EOF

echo "✅ 文件创建完成"
echo "📤 正在推送到 GitHub..."

git add .
git commit -m "feat: Initial commit - Paperclip Desktop MVP"
git branch -M main
git push -u origin main

echo "🎉 完成！访问: https://github.com/JiaenT/paperclip-desktop"
