#!/usr/bin/env python3
"""Từ kịch bản cảnh + độ dài giọng đọc thật -> timeline.json (thời gian/khung hình từng cảnh) + cues.csv (SFX).

  python3 cue_sheet.py script.json --durations durs.json [--audio-dir vo] [--fps 30] [--bpm 120 --snap bar] [--lead 0.55 --tail 0.3]
                       [--words words.json] [--out timeline.json] [--csv cues.csv] [--layouts layouts.json]

durs.json = {"s1": 3.42, "s2": 2.1, ...} (giây, độ dài file giọng đọc của từng cảnh, đã cắt khoảng lặng đầu/cuối).
Thời lượng cảnh do GIỌNG quyết định: D = max(tối thiểu của layout, lead + giọng + tail), tuỳ chọn làm tròn lên bar/beat.
Cue SFX là mặc định hợp lý theo layout (không phải chân lý): sửa cues.csv hoặc timeline.json nếu cần.
items bật theo thời điểm ước lượng (chia đều trong lời đọc) hoặc theo --words (mốc từ thật: {scene_id:[{word,start,end}]}, giây tính từ đầu file giọng)."""
import argparse, csv, json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('script'); ap.add_argument('--durations', required=True)
    ap.add_argument('--audio-dir', default='vo'); ap.add_argument('--fps', type=int, default=30)
    ap.add_argument('--bpm', type=float); ap.add_argument('--snap', choices=['none', 'beat', 'bar'], default='none')
    ap.add_argument('--lead', type=float, default=0.55); ap.add_argument('--tail', type=float, default=0.3)
    ap.add_argument('--words'); ap.add_argument('--out', default='timeline.json'); ap.add_argument('--csv', default='cues.csv'); ap.add_argument('--layouts')
    a = ap.parse_args()
    doc = json.load(open(a.script, encoding='utf8')); durs = json.load(open(a.durations)); words = json.load(open(a.words)) if a.words else {}
    lp = a.layouts or os.path.join(HERE, '..', 'assets', 'layouts.json')
    cat = {l['id']: l for l in json.load(open(lp, encoding='utf8'))['layouts']} if os.path.exists(lp) else {}
    unit = 60 / a.bpm * (4 if a.snap == 'bar' else 1) if (a.bpm and a.snap != 'none') else None
    t0 = 0.0; scenes = []; cues = []; warn = []
    for i, sc in enumerate(doc['scenes']):
        sid = sc['id']; nd = float(durs[sid]); lay = cat.get(sc['layout'], {}); mn, mx = (lay.get('duration') or [2.5, 8])
        D = max(mn, a.lead + nd + a.tail)
        if unit: D = math.ceil(D / unit - 1e-6) * unit
        D = math.ceil(D * a.fps - 1e-6) / a.fps                          # làm tròn lên khung hình
        if D > mx: warn.append(f"{sid}: {D:.2f}s vượt tối đa {mx}s của {sc['layout']} (giọng quá dài → tách cảnh hoặc rút lời)")
        n_start = a.lead; n_end = a.lead + nd; abs0 = t0
        items = sc.get('items', []) or []; reveals = []
        ww = words.get(sid)
        for k, it in enumerate(items):
            key = str(it.get('title') or it.get('label') or it.get('text') or '').split(' ')[0].lower().strip('.,!?;:')
            hit = next((w for w in (ww or []) if key and re.sub(r'[^\w]', '', w['word'].lower()) == re.sub(r'[^\w]', '', key)), None)
            r = n_start + (hit['start'] if hit else (k + 0.35) / max(1, len(items)) * nd)
            reveals.append(round(r, 3))
        c = []
        L = sc['layout']
        if i: c.append((-0.12, 'whoosh', -10, 'vào cảnh'))
        if L.startswith('hook'): c += [(0.0, 'impact', -8, 'mở đầu'), (n_start - 0.1, 'whoosh', -12, 'chữ vào')]
        if L in ('big_stat', 'stat_row'):
            for r in reveals or [n_start + 0.3]: c += [(r, 'pop', -9, 'số xuất hiện'), (r + 0.1, 'riser', -16, 'đếm lên'), (r + 1.3, 'chime', -12, 'đếm xong')]
        elif L == 'bar_chart':
            for r in reveals: c.append((r, 'pop', -10, 'cột lên'))
            c.append((reveals[-1] + 0.7 if reveals else n_start + 1, 'chime', -13, 'kết quả'))
        elif L in ('steps_checklist', 'timeline_roadmap'):
            for r in reveals: c += [(r, 'pop', -10, 'bước'), (r + 0.12, 'tick', -14, 'đánh dấu')]
            if reveals: c.append((reveals[-1] + 0.5, 'chime', -12, 'hoàn tất'))
        elif L in ('feature_cards', 'icon_grid'):
            for r in reveals: c += [(r - 0.08, 'whoosh', -16, 'thẻ trượt'), (r, 'pop', -10, 'thẻ vào')]
        elif L == 'before_after':
            c += [((reveals[0] if reveals else n_start + 0.3), 'pop', -10, 'trước'), ((reveals[1] if len(reveals) > 1 else n_start + nd * 0.55), 'chime', -11, 'sau')]
        elif L == 'code_card':
            for k in range(14): c.append((n_start + 0.3 + k * 0.09, 'tick', -16, 'gõ code'))
        elif L == 'chat_demo':
            for r in reveals: c.append((r, 'pop', -11, 'tin nhắn'))
        elif L == 'quote_card': c.append((n_start + 0.1, 'chime', -13, 'trích dẫn'))
        elif L == 'image_spotlight': c += [(n_start, 'whoosh', -12, 'ảnh vào'), (n_start + 0.4, 'pop', -12, 'chú thích')]
        elif L == 'cta_end': c += [(n_start - 0.4, 'riser', -12, 'dồn lên'), (n_start, 'impact', -8, 'chốt'), (n_start + nd * 0.6, 'chime', -11, 'nút CTA')]
        if i < len(doc['scenes']) - 1 and sc.get('transition_out', 'wipe') != 'none': c.append((D - 0.35, 'whoosh', -10, 'ra cảnh'))
        for (t, s, g, why) in c:
            ta = abs0 + t
            if 0 <= ta <= t0 + D + 0.2: cues.append(dict(t=round(ta, 3), sfx=s, gain_db=g, scene=sid, why=why))
        scenes.append(dict(id=sid, layout=L, start_s=round(t0, 3), end_s=round(t0 + D, 3), start_frame=round(t0 * a.fps), duration_frames=round(D * a.fps),
                           narration=dict(file=os.path.join(a.audio_dir, f'{sid}.wav'), start_s=round(n_start, 3), end_s=round(n_end, 3), abs_start_s=round(abs0 + n_start, 3)),
                           reveal_s=[round(abs0 + r, 3) for r in reveals]))
        t0 += D
    cues.sort(key=lambda x: x['t'])
    out = dict(fps=a.fps, total_s=round(t0, 3), total_frames=round(t0 * a.fps), snap=a.snap, bpm=a.bpm, scenes=scenes, cues=cues)
    json.dump(out, open(a.out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    with open(a.csv, 'w', newline='', encoding='utf8') as f:
        w = csv.DictWriter(f, fieldnames=['t', 'sfx', 'gain_db', 'scene', 'why']); w.writeheader(); w.writerows(cues)
    for m in warn: print('CẢNH BÁO:', m)
    print(f"timeline: {len(scenes)} cảnh, {t0:.2f}s ({out['total_frames']} khung @ {a.fps} fps), {len(cues)} cue SFX -> {a.out}, {a.csv}")

if __name__ == '__main__': main()
