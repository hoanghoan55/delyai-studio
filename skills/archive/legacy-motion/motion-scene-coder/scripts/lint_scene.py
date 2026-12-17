#!/usr/bin/env python3
"""Lint tĩnh cho scene Remotion/React (.tsx/.ts/.jsx): bắt các mẫu làm video KHÔNG tái lập được hoặc sai khi render.

  python3 lint_scene.py path/to/scenes [more paths] [--json out.json]

LỖI (chặn): CSS transition/animation/@keyframes, Math.random, setTimeout/setInterval/requestAnimationFrame, thư viện animation
chạy theo đồng hồ thật (framer-motion, react-spring, gsap), Date.now.
CẢNH BÁO: <img>/<video> thô, useState+useEffect (animation theo state), toLocaleString không locale, fetch/localStorage/window trong cảnh,
chữ < 24px, nhiều backdropFilter (nặng), fontFamily viết cứng, nhiều màu hex viết cứng (nên dùng tokens).
Thoát mã 1 nếu có LỖI."""
import json, os, re, sys

RULES = [  # (mức, regex, thông điệp)
    ('error', r'\btransition\s*:\s*[\'"`{]|transitionDuration|transitionProperty', 'CSS transition không chạy đúng khi render theo khung; dùng interpolate()/spring()'),
    ('error', r'\banimation\s*:\s*[\'"`{]|animationName|animationDuration|@keyframes', 'CSS animation/@keyframes chạy theo đồng hồ thật; dùng useCurrentFrame()'),
    ('error', r'Math\.random\s*\(', 'Math.random() làm mỗi khung khác nhau; dùng random("seed") của remotion'),
    ('error', r'\bDate\.now\s*\(', 'Date.now() không tái lập được giữa các lần render'),
    ('error', r'\b(setTimeout|setInterval|requestAnimationFrame)\s*\(', 'bộ hẹn giờ không đồng bộ với khung; dùng frame'),
    ('error', r"from\s+['\"](framer-motion|motion|react-spring|@react-spring/[^'\"]+|gsap)['\"]", 'thư viện animation chạy theo đồng hồ; không dùng trong Remotion (GSAP chỉ hợp lệ trong HyperFrames đúng quy ước)'),
    ('warn', r'<img\b', 'dùng <Img> của remotion (đợi ảnh tải xong trước khi chụp khung)'),
    ('warn', r'<video\b', 'dùng <OffthreadVideo> hoặc <Video> của remotion'),
    ('warn', r'new Date\s*\(', 'new Date() phụ thuộc thời điểm chạy'),
    ('warn', r'\.toLocaleString\(\s*\)', 'toLocaleString() không có locale: kết quả phụ thuộc môi trường; truyền "vi-VN"/"en-US"'),
    ('warn', r'\b(localStorage|sessionStorage)\b', 'không dùng web storage trong cảnh render'),
    ('warn', r'\bfetch\s*\(', 'fetch trong cảnh: bọc bằng delayRender/continueRender hoặc truyền dữ liệu qua inputProps'),
]
HEX = re.compile(r'#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b')

def files(paths):
    for p in paths:
        if os.path.isfile(p): yield p
        else:
            for d, ds, fs in os.walk(p):
                ds[:] = [x for x in ds if x not in ('node_modules', '.git', 'out', 'build')]
                for f in fs:
                    if f.endswith(('.tsx', '.ts', '.jsx', '.js')) and not f.endswith('.d.ts'): yield os.path.join(d, f)

def lint(path):
    src = open(path, encoding='utf8', errors='ignore').read(); issues = []
    lines = src.splitlines()
    for i, ln in enumerate(lines, 1):
        code = re.sub(r'//.*$', '', ln)
        if ln.strip().startswith(('*', '/*', '//')): continue
        for lvl, rx, msg in RULES:
            if re.search(rx, code): issues.append((lvl, i, msg))
        m = re.search(r'fontSize\s*:\s*(\d+)\b', code)
        if m and int(m.group(1)) < 24: issues.append(('warn', i, f'chữ {m.group(1)}px quá nhỏ trên canvas 1080 (đọc không nổi trên điện thoại)'))
        if re.search(r"fontFamily\s*:\s*['\"`]", code): issues.append(('warn', i, 'fontFamily viết cứng: dùng tokens.fontHeading/fontBody và loadFont(subsets gồm "vietnamese")'))
    if re.search(r'\buseState\b', src) and re.search(r'\buseEffect\b', src): issues.append(('warn', 0, 'useState + useEffect: animation theo state không tái lập; suy ra mọi thứ từ useCurrentFrame()'))
    if len(re.findall(r'backdropFilter', src)) > 6: issues.append(('warn', 0, 'nhiều backdropFilter: render chậm; giảm số thẻ kính trên cùng một khung'))
    if len(HEX.findall(src)) > 12 and 'tokens' not in os.path.basename(path): issues.append(('warn', 0, f'{len(HEX.findall(src))} màu hex viết cứng: ưu tiên tokens để đổi design language được'))
    return issues

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]; out = None
    if '--json' in sys.argv: out = sys.argv[sys.argv.index('--json') + 1]; args = [a for a in args if a != out]
    if not args: sys.exit(__doc__)
    rep = {}; ne = nw = 0
    for f in files(args):
        iss = lint(f)
        if iss: rep[f] = [dict(level=l, line=n, message=m) for l, n, m in iss]
        for l, n, m in iss:
            print(f"{'LỖI' if l == 'error' else 'CẢNH BÁO'}: {f}:{n or '-'}: {m}"); ne += l == 'error'; nw += l == 'warn'
    if out: json.dump(rep, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(f"LINT {'FAIL' if ne else 'OK'}: {ne} lỗi, {nw} cảnh báo")
    sys.exit(1 if ne else 0)

if __name__ == '__main__': main()
