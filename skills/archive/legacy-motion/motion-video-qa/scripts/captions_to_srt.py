#!/usr/bin/env python3
"""Chuyển captions.json (mảng Caption của @remotion/captions: text,startMs,endMs) -> .srt để đăng kèm video / kiểm tra khớp lời.

  python3 captions_to_srt.py captions.json out.srt [--max-chars 38] [--max-ms 3500]

Gộp các từ thành dòng phụ đề: ngắt khi quá --max-chars, quá --max-ms, hoặc khi gặp dấu câu cuối câu / pageBreakAfter."""
import argparse, json

def ts(ms):
    ms = int(round(ms)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f'{h:02d}:{m:02d}:{s:02d},{ms:03d}'

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('captions'); ap.add_argument('out'); ap.add_argument('--max-chars', type=int, default=38); ap.add_argument('--max-ms', type=int, default=3500)
    a = ap.parse_args(); caps = json.load(open(a.captions, encoding='utf8')); cues = []; cur = None
    for c in caps:
        if cur is None: cur = dict(text=c['text'].lstrip(), start=c['startMs'], end=c['endMs'])
        else: cur['text'] += c['text']; cur['end'] = c['endMs']
        stop = c.get('pageBreakAfter') or c['text'].rstrip()[-1:] in '.!?…' or len(cur['text']) >= a.max_chars or cur['end'] - cur['start'] >= a.max_ms
        if stop: cues.append(cur); cur = None
    if cur: cues.append(cur)
    with open(a.out, 'w', encoding='utf8') as f:
        for i, c in enumerate(cues, 1): f.write(f"{i}\n{ts(c['start'])} --> {ts(c['end'])}\n{c['text'].strip()}\n\n")
    print(f'{len(cues)} dòng phụ đề -> {a.out}')

if __name__ == '__main__': main()
