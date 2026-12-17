#!/usr/bin/env python3
"""Ước lượng mốc thời gian từng từ để làm phụ đề karaoke khi nhà cung cấp TTS KHÔNG trả về mốc từ.

  python3 karaoke_timing.py --text "Xin chào, mình là Claude." --start 0.55 --dur 1.9 > captions.json
  python3 karaoke_timing.py --script script.json --durations durs.json --timeline timeline.json --out captions.json

Đầu ra: mảng Caption đúng kiểu của @remotion/captions: {text,startMs,endMs,timestampMs,confidence} (từ thứ 2 trở đi có
khoảng trắng đầu — createTikTokStyleCaptions dựa vào đó để tách từ/trang). confidence = null vì đây là ước lượng.
Cách ước lượng: trọng số mỗi từ ~ số ký tự + 1; dấu phẩy/chấm/hỏi tạo khoảng nghỉ. Sai số điển hình ±0.1–0.25 s;
nếu TTS trả về mốc thật (alignment) hãy dùng mốc đó thay vì file này (adapter: --words words.json = [{word,start,end}])."""
import argparse, json, re, sys

PAUSE = {',': 3.0, ';': 3.0, ':': 3.0, '.': 5.0, '!': 5.0, '?': 5.0, '…': 5.0}   # đơn vị trọng số, không phải giây

def estimate(text, start_s, dur_s):
    toks = text.split()
    if not toks: return []
    units = []                                   # (token, word_units, pause_units)
    for t in toks:
        core = re.sub(r'[^\w]', '', t, flags=re.UNICODE)
        units.append((t, len(core) + 1.0, PAUSE.get(t[-1], 0.0)))
    total = sum(u + p for _, u, p in units) - units[-1][2]          # nghỉ sau từ cuối không tính
    k = dur_s / total if total else 0
    out, cur = [], start_s
    for i, (t, u, p) in enumerate(units):
        s, e = cur, cur + u * k
        out.append(dict(text=(t if i == 0 else ' ' + t), startMs=int(round(s * 1000)), endMs=int(round(e * 1000)),
                        timestampMs=int(round((s + e) / 2 * 1000)), confidence=None))
        cur = e + (p * k if i < len(units) - 1 else 0)
    return out

def from_words(words, offset_s=0.0):
    out = []
    for i, w in enumerate(words):
        s, e = w['start'] + offset_s, w['end'] + offset_s
        out.append(dict(text=(w['word'] if i == 0 else ' ' + w['word']), startMs=int(round(s * 1000)), endMs=int(round(e * 1000)),
                        timestampMs=int(round((s + e) / 2 * 1000)), confidence=None))
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--text'); ap.add_argument('--start', type=float, default=0.0); ap.add_argument('--dur', type=float)
    ap.add_argument('--words'); ap.add_argument('--script'); ap.add_argument('--durations'); ap.add_argument('--timeline'); ap.add_argument('--out')
    a = ap.parse_args(); caps = []
    if a.script:
        sc = json.load(open(a.script, encoding='utf8'))['scenes']; durs = json.load(open(a.durations)); tl = {s['id']: s for s in json.load(open(a.timeline))['scenes']}
        for s in sc:
            n = tl[s['id']]['narration']; caps += estimate(s['narration'], n['start_s'] + tl[s['id']]['start_s'], durs[s['id']])
            if caps: caps[-1]['pageBreakAfter'] = True        # hết câu thoại của cảnh -> ngắt trang caption
    elif a.words: caps = from_words(json.load(open(a.words)), a.start)
    else:
        if a.text is None or a.dur is None: sys.exit('cần --text và --dur (hoặc --script/--words)')
        caps = estimate(a.text, a.start, a.dur)
    s = json.dumps(caps, ensure_ascii=False, indent=1)
    if a.out: open(a.out, 'w', encoding='utf8').write(s)
    else: print(s)

if __name__ == '__main__': main()
