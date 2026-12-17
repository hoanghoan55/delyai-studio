#!/usr/bin/env python3
"""Bóc tách phong cách của một video mẫu thành số liệu đo được + design tokens.

  python3 analyze_reference.py reference.mp4 --out ref_analysis [--ocr-lang vie+eng] [--k 8]

Cần: ffmpeg/ffprobe, python3 + numpy + Pillow. Tuỳ chọn: tesseract (OCR; gói tiếng Việt: tesseract-ocr-vie).
Đầu ra trong thư mục --out:
  style_tokens.json   số liệu: kích thước, nhịp cảnh, palette (ink/paper/accents), nhịp sáng-tối, chuyển động, chữ, BPM, LUFS
  report.md           bản tóm tắt dễ đọc
  frames/scene_XX.png khung đại diện mỗi cảnh (full-res)
  contact_sheet.png   ảnh ghép các khung đại diện
Những thứ KHÔNG đo được (phải nhìn khung hình): tên font, kiểu hiệu ứng cụ thể, độ mềm của easing, bố cục chi tiết."""
import argparse, json, os, re, shutil, subprocess, sys
import numpy as np
from PIL import Image

def run(cmd, **kw): return subprocess.run(cmd, capture_output=True, **kw)

def probe(path):
    r = run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate',
             '-of', 'json', path]); j = json.loads(r.stdout)
    v = next((s for s in j['streams'] if s['codec_type'] == 'video'), {}); a = next((s for s in j['streams'] if s['codec_type'] == 'audio'), None)
    n, d = (v.get('r_frame_rate', '0/1').split('/') + ['1'])[:2]
    return dict(duration=float(j['format']['duration']), width=int(v.get('width', 0)), height=int(v.get('height', 0)),
                fps=round(float(n) / float(d or 1), 2), has_audio=a is not None)

def frames(path, fps, w, h):
    p = run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'fps={fps},scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    a = np.frombuffer(p.stdout, np.uint8); n = a.size // (w * h * 3)
    return a[:n * w * h * 3].reshape(n, h, w, 3).astype(np.float32)

def hexc(c): return '#%02X%02X%02X' % tuple(int(round(x)) for x in c)
def luma(c): return float((0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255)
def sat(c):
    mx, mn = max(c), min(c); return float(0 if mx == 0 else (mx - mn) / mx)

def segment(F, fps, tol=40.0, min_seg=0.6, ring=5):
    """Cảnh = đoạn màu nền (viền khung) ổn định; đoạn chuyển tiếp ngắn (wipe) bị bỏ -> bền với wipe/mờ dần."""
    h, w = F.shape[1:3]; m = np.ones((h, w), bool); m[ring:-ring, ring:-ring] = False
    C = np.array([f[m].mean(axis=0) for f in F]); n = len(C); segs, s = [], 0
    for i in range(1, n):
        if np.linalg.norm(C[i] - C[max(s, i - 3):i].mean(axis=0)) > tol: segs.append((s, i - 1)); s = i
    segs.append((s, n - 1))
    longs = [g for g in segs if (g[1] - g[0] + 1) / fps >= min_seg] or [(0, n - 1)]
    # mở rộng mỗi cảnh ra giữa khoảng chuyển tiếp để các cảnh phủ kín timeline
    scenes = []
    for i, g in enumerate(longs):
        a = 0 if i == 0 else (longs[i - 1][1] + 1 + g[0]) // 2
        b = n - 1 if i == len(longs) - 1 else (g[1] + 1 + longs[i + 1][0]) // 2 - 1
        scenes.append((a, b, g))
    return scenes, C

def kmeans(X, k, seed=7, it=14):
    rng = np.random.default_rng(seed); cent = [X[rng.integers(len(X))]]
    for _ in range(k - 1):
        d = np.min([((X - c) ** 2).sum(1) for c in cent], axis=0); cent.append(X[rng.choice(len(X), p=d / d.sum())] if d.sum() > 0 else X[rng.integers(len(X))])
    cent = np.array(cent)
    for _ in range(it):
        lab = np.argmin(((X[:, None, :] - cent[None]) ** 2).sum(2), axis=1)
        for j in range(k):
            if (lab == j).any(): cent[j] = X[lab == j].mean(0)
    lab = np.argmin(((X[:, None, :] - cent[None]) ** 2).sum(2), axis=1)
    return cent, np.bincount(lab, minlength=k) / len(lab)

def palette(F, k):
    X = F.reshape(-1, 3); rng = np.random.default_rng(1)
    X = X[rng.choice(len(X), size=min(len(X), 60000), replace=False)]
    cent, share = kmeans(X, k); order = np.argsort(-share); out = []
    for i in order:                                    # gộp màu gần nhau (<28)
        for o in out:
            if np.linalg.norm(cent[i] - o['rgb']) < 28: o['share'] += float(share[i]); break
        else: out.append(dict(rgb=cent[i], share=float(share[i])))
    for o in out: o['hex'] = hexc(o['rgb']); o['luma'] = round(luma(o['rgb']), 3); o['sat'] = round(sat(o['rgb']), 3)
    return out

def roles(pal):
    """ink = màu tối nhất đáng kể, paper = sáng nhất đáng kể, accents = màu bão hoà cao nhất còn lại (gợi ý để người xem duyệt)"""
    big = [p for p in pal if p['share'] >= 0.02] or pal
    ink = min(big, key=lambda p: p['luma']); paper = max(big, key=lambda p: p['luma'])
    rest = [p for p in pal if p is not ink and p is not paper and p['sat'] > 0.35]
    acc = sorted(rest, key=lambda p: -(p['sat'] * (p['share'] ** 0.4)))[:3]
    return dict(ink=ink['hex'], paper=paper['hex'], accents=[a['hex'] for a in acc])

def ocr(img_path, lang):
    if not shutil.which('tesseract'): return None
    r = run(['tesseract', img_path, 'stdout', '-l', lang, '--psm', '11'])
    lines = [l.strip() for l in r.stdout.decode('utf8', 'ignore').splitlines() if len(l.strip()) >= 2]
    return lines

def loudness(path):
    r = run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']).stderr.decode('utf8', 'ignore')
    seg = r[r.rfind('Summary:'):] if 'Summary:' in r else ''
    g = lambda p: (lambda m: float(m.group(1)) if m else None)(re.search(p, seg))
    return dict(lufs=g(r'I:\s+(-?[\d.]+) LUFS'), lra=g(r'LRA:\s+([\d.]+) LU'), true_peak=g(r'Peak:\s+(-?[\d.]+) dBFS'))

def estimate_bpm(path, lo=70, hi=180):
    """BPM từ tự tương quan của đường bao onset (spectral flux). Chỉ là ước lượng; có hệ số tin cậy."""
    sr = 22050; p = run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 's16le', '-'])
    x = np.frombuffer(p.stdout, np.int16).astype(np.float32) / 32768
    if len(x) < sr * 4: return None
    N, hop = 1024, 512; win = np.hanning(N); nfr = (len(x) - N) // hop
    mags = np.array([np.abs(np.fft.rfft(x[i * hop:i * hop + N] * win)) for i in range(nfr)])
    flux = np.maximum(0, np.diff(np.log1p(mags * 10), axis=0)).sum(1); flux -= flux.mean()
    ac = np.correlate(flux, flux, 'full')[len(flux) - 1:]; fps = sr / hop
    lags = np.arange(len(ac)); bpm = 60 * fps / np.maximum(lags, 1); sel = (bpm >= lo) & (bpm <= hi)
    cand = np.where(sel)[0]; best = cand[np.argmax(ac[cand])]; conf = float(ac[best] / (ac[0] + 1e-9))
    b = float(60 * fps / best)
    while b < 90: b *= 2                       # đưa về dải phổ biến 90–180
    while b > 180: b /= 2
    return dict(bpm=round(b, 1), confidence=round(conf, 3), note='ước lượng; kiểm tra bằng tai/đếm tay trước khi dùng')

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('video'); ap.add_argument('--out', default='ref_analysis')
    ap.add_argument('--k', type=int, default=8); ap.add_argument('--ocr-lang', default=None)
    ap.add_argument('--tol', type=float, default=40.0, help='ngưỡng đổi màu nền để tách cảnh (giảm nếu bỏ sót cảnh, tăng nếu bị chia nhỏ)')
    a = ap.parse_args(); os.makedirs(os.path.join(a.out, 'frames'), exist_ok=True)
    meta = probe(a.video); fps = 10; F = frames(a.video, fps, 96, 54)
    scenes, C = segment(F, fps, tol=a.tol)
    gray = F.mean(axis=3); motion = np.abs(np.diff(gray, axis=0)).mean(axis=(1, 2)); motion = np.concatenate([[0], motion])
    pal = palette(F, a.k); tok_roles = roles(pal)
    langs = run(['tesseract', '--list-langs']).stdout.decode() if shutil.which('tesseract') else ''
    lang = a.ocr_lang or ('vie+eng' if ' vie' in ' ' + langs.replace('\n', ' ') else 'eng')
    out_scenes = []; keys = []
    for i, (s0, s1, core) in enumerate(scenes):
        mid = (core[0] + core[1]) / 2 / fps; t80 = (core[0] + (core[1] - core[0]) * 0.85) / fps
        fp = os.path.join(a.out, 'frames', f'scene_{i:02d}.png')
        run(['ffmpeg', '-y', '-v', 'error', '-ss', f'{t80:.2f}', '-i', a.video, '-frames:v', '1', fp]); keys.append(fp)
        bgc = np.median(C[core[0]:core[1] + 1], axis=0); lm = float(np.mean([luma(f.reshape(-1, 3).mean(0)) for f in F[core[0]:core[1] + 1:3]]))
        lines = ocr(fp, lang)
        out_scenes.append(dict(index=i, start=round(s0 / fps, 2), end=round((s1 + 1) / fps, 2), length=round((s1 - s0 + 1) / fps, 2),
            bg=hexc(bgc), tone='dark' if luma(bgc) < 0.4 else 'light', brightness=round(lm, 3),
            motion=round(float(motion[s0:s1 + 1].mean()), 2), keyframe=fp, text=lines, words=(None if lines is None else sum(len(l.split()) for l in lines))))
    ms = np.array([s['motion'] for s in out_scenes]); q = np.quantile(ms, [1 / 3, 2 / 3]) if len(ms) >= 3 else [ms.mean()] * 2
    for s in out_scenes: s['motion_level'] = 'low' if s['motion'] <= q[0] else ('high' if s['motion'] >= q[1] else 'mid')
    lens = [s['length'] for s in out_scenes]
    audio = dict(loudness=loudness(a.video), bpm=estimate_bpm(a.video)) if meta['has_audio'] else None
    tokens = dict(source=os.path.basename(a.video), video=meta,
        aspect='9:16' if meta['height'] > meta['width'] else ('16:9' if meta['width'] / max(meta['height'], 1) > 1.5 else 'other'),
        pacing=dict(scenes=len(out_scenes), avg_scene_s=round(sum(lens) / len(lens), 2), shortest_s=min(lens), longest_s=max(lens),
                    cuts_per_min=round((len(out_scenes) - 1) / meta['duration'] * 60, 1)),
        rhythm=''.join('D' if s['tone'] == 'dark' else 'L' for s in out_scenes),
        palette=dict(roles=tok_roles, all=[dict(hex=p['hex'], share=round(p['share'], 3), luma=p['luma'], sat=p['sat']) for p in pal]),
        text=dict(ocr_lang=lang if shutil.which('tesseract') else None, avg_words_per_scene=(None if not shutil.which('tesseract') else round(float(np.mean([s['words'] or 0 for s in out_scenes])), 1))),
        audio=audio, scenes=out_scenes,
        unmeasured=['tên font', 'loại hiệu ứng/easing cụ thể', 'bố cục chi tiết', 'nội dung lời đọc'])
    json.dump(tokens, open(os.path.join(a.out, 'style_tokens.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    # contact sheet
    ims = [Image.open(k).convert('RGB') for k in keys]; tw = 480; ims = [im.resize((tw, int(im.height * tw / im.width))) for im in ims]
    cols = min(3, len(ims)); rows = (len(ims) + cols - 1) // cols; th = ims[0].height
    sheet = Image.new('RGB', (cols * tw, rows * th), (20, 20, 20))
    for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * tw, (i // cols) * th))
    sheet.save(os.path.join(a.out, 'contact_sheet.png'))
    md = [f"# Phân tích video mẫu: {tokens['source']}", '',
          f"- Kích thước {meta['width']}x{meta['height']} ({tokens['aspect']}), {meta['fps']} fps, {meta['duration']:.1f}s",
          f"- {tokens['pacing']['scenes']} cảnh, trung bình {tokens['pacing']['avg_scene_s']}s/cảnh (ngắn nhất {tokens['pacing']['shortest_s']}s, dài nhất {tokens['pacing']['longest_s']}s), {tokens['pacing']['cuts_per_min']} lần đổi cảnh/phút",
          f"- Nhịp sáng/tối (D=nền tối, L=nền sáng): `{tokens['rhythm']}`",
          f"- Palette gợi ý: ink {tok_roles['ink']}, paper {tok_roles['paper']}, nhấn {', '.join(tok_roles['accents'])}"]
    if audio:
        L = audio['loudness']; md.append(f"- Âm thanh: {L['lufs']} LUFS, LRA {L['lra']}, true peak {L['true_peak']} dBFS" + (f"; BPM ước lượng {audio['bpm']['bpm']} (tin cậy {audio['bpm']['confidence']})" if audio['bpm'] else ''))
    md += ['', '## Từng cảnh', '', '| # | thời gian | dài | nền | sáng/tối | chuyển động | số từ OCR |', '|---|---|---|---|---|---|---|']
    for s in out_scenes: md.append(f"| {s['index']} | {s['start']}–{s['end']} | {s['length']}s | {s['bg']} | {s['tone']} | {s['motion_level']} ({s['motion']}) | {s['words']} |")
    md += ['', '## Không đo được (cần xem khung hình)', '- ' + '\n- '.join(tokens['unmeasured']), '', 'Xem `contact_sheet.png` và `frames/` để chốt các mục trên.']
    open(os.path.join(a.out, 'report.md'), 'w', encoding='utf8').write('\n'.join(md))
    print('\n'.join(md[:9])); print(f"\n-> {a.out}/style_tokens.json, report.md, contact_sheet.png")

if __name__ == '__main__': main()
