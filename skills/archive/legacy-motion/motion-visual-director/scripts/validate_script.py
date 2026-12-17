#!/usr/bin/env python3
"""Kiểm tra (và tuỳ chọn tự sửa) kịch bản cảnh JSON trước khi giao cho Audio Director / Scene Coder.

  python3 validate_script.py script.json [--layouts layouts.json] [--lang vi] [--fix out.json]

Kiểm tra: layout có trong danh mục; vai trò (role) hợp layout; KHÔNG hai cảnh liền kề cùng layout;
cảnh đầu là hook, cảnh cuối là cta; thời lượng trong khoảng của layout; tốc độ đọc; số chữ trên màn hình;
số item; không 3 cảnh liền cùng bg_variant; tổng thời lượng so với mục tiêu; số cảnh hợp lý.
--fix: tự đổi layout trùng lặp sang layout thay thế hợp lệ, kẹp thời lượng vào khoảng cho phép, đảo bg_variant khi lặp 3 lần.
Thoát mã 1 nếu còn LỖI sau khi sửa."""
import argparse, copy, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OVERHEAD = 0.9                        # lead + tail không có lời trong mỗi cảnh (giây)
RATE = {'vi': (2.0, 5.6), 'en': (1.6, 3.6)}   # từ/giây trong cửa sổ lời đọc của cảnh (ngoài khoảng: quá chậm/quá nhanh). Piper thật: vi ~4.5, en ~2.9

def words(s): return len(re.findall(r'[^\W_]+', s, flags=re.UNICODE))

def screen_words(sc):
    n = 0
    def walk(o, key=None):
        nonlocal n
        if isinstance(o, str):
            if key not in ('icon', 'image', 'from', 'color', 'language', 'url'): n += words(o)
        elif isinstance(o, dict):
            for k, v in o.items(): walk(v, k)
        elif isinstance(o, list):
            for v in o: walk(v, key)
    walk(sc.get('on_screen', {})); walk(sc.get('items', []))
    return n

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('script'); ap.add_argument('--layouts', default=None)
    ap.add_argument('--lang', default=None); ap.add_argument('--fix', default=None)
    a = ap.parse_args()
    lp = a.layouts or os.path.join(HERE, '..', 'assets', 'layouts.json')
    cat = {l['id']: l for l in json.load(open(lp, encoding='utf8'))['layouts']}
    doc = json.load(open(a.script, encoding='utf8')); fixed = copy.deepcopy(doc); S = fixed['scenes']
    meta = doc.get('meta', {}); lang = a.lang or meta.get('language', 'vi'); changes = []; err = []; warn = []

    # ---- sửa tự động ----
    if a.fix:
        for i, sc in enumerate(S):
            lay = cat.get(sc.get('layout'))
            if not lay: continue
            prev = S[i - 1]['layout'] if i else None; nxt = S[i + 1]['layout'] if i + 1 < len(S) else None
            if sc['layout'] == prev:
                n_it = len(sc.get('items', []))
                for alt in lay['alternatives']:
                    L2 = cat.get(alt)
                    if not L2 or alt == prev or alt == nxt or sc.get('role') not in L2['roles']: continue
                    if L2['items'] is not None and not (L2['items'][0] <= n_it <= L2['items'][1]): continue
                    if L2['items'] is None and n_it: continue
                    changes.append(f"{sc.get('id', i)}: layout trùng cảnh trước → đổi {sc['layout']} → {alt}"); sc['layout'] = alt; lay = L2; break
            lo, hi = lay['duration']; d = sc.get('duration_s')
            if d is not None and not (lo <= d <= hi):
                nd = min(max(d, lo), hi); changes.append(f"{sc.get('id', i)}: duration {d}s → {nd}s (khoảng của {sc['layout']}: {lo}–{hi}s)"); sc['duration_s'] = nd
        for i in range(2, len(S)):
            v = [S[j].get('bg_variant') for j in (i - 2, i - 1, i)]
            if v[0] and v[0] == v[1] == v[2]:
                S[i - 1]['bg_variant'] = 'alt' if v[0] != 'alt' else 'base'; changes.append(f"{S[i-1].get('id', i-1)}: bg_variant lặp 3 lần → đổi thành {S[i-1]['bg_variant']}")
        json.dump(fixed, open(a.fix, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
        doc = fixed

    S = doc['scenes']
    if not S: err.append('không có cảnh nào')
    total = 0.0
    for i, sc in enumerate(S):
        sid = sc.get('id', f's{i+1}'); lay = cat.get(sc.get('layout'))
        if not lay: err.append(f"{sid}: layout '{sc.get('layout')}' không có trong danh mục"); continue
        role = sc.get('role')
        if role and role not in lay['roles']: err.append(f"{sid}: role '{role}' không hợp layout {lay['id']} (hợp: {', '.join(lay['roles'])})")
        if i and sc['layout'] == S[i - 1].get('layout'): err.append(f"{sid}: trùng layout '{sc['layout']}' với cảnh liền trước")
        d = sc.get('duration_s'); nar = sc.get('narration', ''); nw = words(nar)
        if d is None: err.append(f'{sid}: thiếu duration_s'); continue
        total += d; lo, hi = lay['duration']
        if d < lo: warn.append(f"{sid}: {d}s ngắn hơn mức tối thiểu {lo}s của {lay['id']} (animation không kịp chạy)")
        if d > hi: warn.append(f"{sid}: {d}s dài hơn mức tối đa {hi}s của {lay['id']} (dễ chết nhịp)")
        if nw:
            rate = nw / max(0.5, d - OVERHEAD); lo_r, hi_r = RATE.get(lang, RATE['vi'])
            if rate > hi_r: warn.append(f"{sid}: đọc {rate:.1f} từ/giây (> {hi_r}) — rút lời hoặc tăng duration_s")
            if rate < lo_r: warn.append(f"{sid}: đọc {rate:.1f} từ/giây (< {lo_r}) — thừa thời lượng hoặc thiếu lời")
        sw = screen_words(sc)
        if sw > lay['max_words']: warn.append(f"{sid}: {sw} từ trên màn hình > {lay['max_words']} cho {lay['id']} (chữ quá dày)")
        n_it = len(sc.get('items', [])); r = lay['items']
        if r is None and n_it: warn.append(f"{sid}: layout {lay['id']} không dùng items nhưng có {n_it}")
        if r is not None and not (r[0] <= n_it <= r[1]): err.append(f"{sid}: {n_it} items, {lay['id']} cần {r[0]}–{r[1]}")
    if S:
        if S[0].get('layout') in cat and 'hook' not in cat[S[0]['layout']]['roles']: warn.append('cảnh đầu không phải layout mở đầu (hook)')
        if S[-1].get('layout') in cat and 'cta' not in cat[S[-1]['layout']]['roles']: warn.append('cảnh cuối không phải cta')
        for i in range(2, len(S)):
            v = [S[j].get('bg_variant') for j in (i - 2, i - 1, i)]
            if v[0] and v[0] == v[1] == v[2]: warn.append(f"{S[i].get('id', i)}: 3 cảnh liền cùng bg_variant '{v[0]}' (thiếu nhịp thị giác)")
        tgt = meta.get('target_duration_s')
        if tgt and abs(total - tgt) > max(2.0, tgt * 0.1): warn.append(f'tổng {total:.1f}s lệch mục tiêu {tgt}s quá 10%')
        lo_n, hi_n = max(1, int(total / 8)), int(total / 2.5)
        if not (lo_n <= len(S) <= hi_n): warn.append(f'{len(S)} cảnh cho {total:.0f}s (hợp lý: {lo_n}–{hi_n}; mỗi cảnh ~2.5–8s)')
    for c in changes: print('SỬA:', c)
    for m in warn: print('CẢNH BÁO:', m)
    for m in err: print('LỖI:', m)
    print(f"VALIDATE {'FAIL' if err else 'OK'}: {len(S)} cảnh, {total:.1f}s, {len(err)} lỗi, {len(warn)} cảnh báo" + (f" → đã ghi {a.fix}" if a.fix else ''))
    sys.exit(1 if err else 0)

if __name__ == '__main__': main()
