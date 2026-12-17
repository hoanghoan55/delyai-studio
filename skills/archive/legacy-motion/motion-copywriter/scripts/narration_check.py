#!/usr/bin/env python3
"""Kiểm tra bản lời đọc (narration.json) trước khi giao cho Visual Director.

  python3 narration_check.py narration.json [--lang vi] [--target 45] [--wps 3.6]

narration.json = {"meta":{"language":"vi","target_duration_s":45}, "segments":[{"id","role","text","say"?,"claims"?:["f1"]}]}
Báo: số từ & thời lượng đọc ước tính từng đoạn và tổng; câu quá dài; số/ký hiệu/viết tắt cần viết ra chữ trong `say`;
từ viết hoa liền (viết tắt/tên riêng) dễ bị TTS đọc sai; claim không có nguồn (id trong facts.json); đoạn đầu quá dài cho hook.
Tốc độ ước tính mặc định = số đo thật của Piper: vi 4.5 từ/s (speed 0.9), en 2.9 từ/s (speed 1.0). Mỗi TTS/giọng/tốc độ khác nhau:
đo lại bằng độ dài file thật rồi truyền --wps (giọng người thu âm thường chậm hơn nhiều)."""
import argparse, json, re, sys

WPS = {'vi': 4.5, 'en': 2.9}   # đo thật: Piper vi (vais1000, speed 0.9) 4.5 từ/s; Piper en (lessac, speed 1.0) 2.9 từ/s
def words(s): return re.findall(r'[^\W_]+', s, flags=re.UNICODE)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('file'); ap.add_argument('--lang'); ap.add_argument('--target', type=float); ap.add_argument('--wps', type=float); ap.add_argument('--facts')
    a = ap.parse_args(); d = json.load(open(a.file, encoding='utf8')); meta = d.get('meta', {})
    lang = a.lang or meta.get('language', 'vi'); wps = a.wps or WPS.get(lang, 3.0); tgt = a.target or meta.get('target_duration_s')
    facts = {f['id'] for f in json.load(open(a.facts, encoding='utf8')).get('facts', [])} if a.facts else None
    warn, err, tot_w, tot_s = [], [], 0, 0.0
    for i, s in enumerate(d['segments']):
        txt = s.get('say') or s['text']; w = len(words(txt)); sec = w / wps; tot_w += w; tot_s += sec
        sid = s.get('id', f's{i+1}')
        for sent in re.split(r'(?<=[.!?…])\s+', s['text']):
            if len(words(sent)) > 18: warn.append(f"{sid}: câu {len(words(sent))} từ (> 18), khó đọc/khó khớp hình: '{sent[:50]}…'")
        if re.search(r'\d', txt) and not s.get('say'): warn.append(f"{sid}: có chữ số mà chưa có `say` (TTS đọc số/đơn vị thường sai): '{re.search(r'.{0,12}\d+.{0,12}', txt).group(0)}'")
        if re.search(r'[%$€&@#/+=<>°]|\bkm/h\b', txt) and not s.get('say'): warn.append(f"{sid}: ký hiệu trong lời đọc nên viết ra chữ trong `say`")
        caps = [t for t in re.findall(r'\b[A-ZĐ]{2,}\b', txt)]
        if caps: warn.append(f"{sid}: từ viết hoa liền {sorted(set(caps))} — nghe thử; cần `say` nếu đọc sai")
        if i == 0 and w > 14: warn.append(f"{sid}: hook {w} từ (> 14): nên ≤ ~3–4 giây nói")
        if facts is not None:
            for c in s.get('claims', []):
                if c not in facts: err.append(f"{sid}: claim '{c}' không có trong facts.json")
        if re.search(r'\d', s['text']) and facts is not None and not s.get('claims'): warn.append(f"{sid}: có số liệu nhưng không gắn claim/nguồn")
        print(f"  {sid:<5} {s.get('role','-'):<8} {w:>3} từ  ~{sec:4.1f}s  {s['text'][:60]}")
    print(f"TỔNG: {tot_w} từ, ~{tot_s:.1f}s lời đọc (+ ~0.85s/đoạn khoảng thở = ~{tot_s + 0.85 * len(d['segments']):.1f}s video)")
    if tgt:
        est = tot_s + 0.85 * len(d['segments'])     # cận dưới: mỗi layout còn có thời lượng tối thiểu để animation chạy hết nên video thật thường dài hơn
        if est > tgt * 1.12: warn.append(f"lời đọc ước tính {est:.0f}s (đã gồm khoảng thở) vượt mục tiêu {tgt:.0f}s: rút khoảng {(est - tgt) * wps:.0f} từ hoặc tăng mục tiêu")
        elif est < tgt * 0.6: warn.append(f"lời đọc chỉ ~{est:.0f}s so với mục tiêu {tgt:.0f}s (<60%): video sẽ trống; thêm ~{(tgt * 0.7 - est) * wps:.0f} từ hoặc giảm mục tiêu")
    for m in warn: print('CẢNH BÁO:', m)
    for m in err: print('LỖI:', m)
    print('NARRATION', 'FAIL' if err else 'OK', f'({len(warn)} cảnh báo)'); sys.exit(1 if err else 0)

if __name__ == '__main__': main()
