#!/usr/bin/env bash
# Chạy toàn bộ kiểm tra tĩnh + runtime cho thư mục cảnh:  bash run_checks.sh <thư_mục_cảnh> [đường_dẫn_module_Video]
# 1) tsc --noEmit (cần tsconfig.json ở thư mục dự án)  2) lint_scene.py  3) smoke_test.tsx (nếu có tsx + jsdom)
set -u
DIR="${1:?cần thư mục chứa scene .tsx}"; VIDEO="${2:-}"; HERE="$(cd "$(dirname "$0")" && pwd)"; FAIL=0
echo "== 1/3 TypeScript"; npx tsc --noEmit || FAIL=1
echo "== 2/3 Lint"; python3 "$HERE/lint_scene.py" "$DIR" || FAIL=1
if [ -n "$VIDEO" ] && npx --no-install tsx --version >/dev/null 2>&1; then echo "== 3/3 Smoke runtime"; npx tsx "$HERE/smoke_test.tsx" "$VIDEO" || FAIL=1; else echo "== 3/3 Smoke runtime: bỏ qua (cần đường dẫn Video và tsx/jsdom)"; fi
[ $FAIL = 0 ] && echo "CHECKS OK" || { echo "CHECKS FAIL"; exit 1; }
