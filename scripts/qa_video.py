#!/usr/bin/env python3
"""Kiểm tra kỹ thuật một file video thành phẩm (mp4) bằng ffprobe/ffmpeg — không cần thư viện ngoài.

  python3 qa_video.py video.mp4 --preset tiktok [--json report.json] [--sheet sheet.png]

Preset: tiktok | reels | shorts (9:16 1080x1920) · youtube (16:9 1920x1080) · web (không ràng buộc kích thước)
Kiểm tra: luồng video/audio, codec, kích thước, fps, thời lượng, độ ồn LUFS + true peak, khung hình đen,
đoạn tĩnh (freeze), đoạn im lặng, nhịp đổi cảnh (theo màu nền, chịu được wipe). Thoát mã 1 nếu có LỖI (cảnh báo/ghi chú thì không)."""
import argparse, json, os, re, subprocess, sys

PRESETS = {
    'tiktok':  dict(w=1080, h=1920, dur=(5, 60)),
    'reels':   dict(w=1080, h=1920, dur=(5, 60)),
    'shorts':  dict(w=1080, h=1920, dur=(5, 60)),
    'youtube': dict(w=1920, h=1080, dur=(5, 600)),
    'web':     dict(w=None, h=None, dur=(1, 3600)),
}
LUFS_TARGET, LUFS_TOL, TP_MAX = -14.0, 2.0, -1.0
# QA also launches FFmpeg/FFprobe; hiding only the parent Python process is insufficient.
PROCESS_FLAGS = {'creationflags': subprocess.CREATE_NO_WINDOW} if os.name == 'nt' else {}

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, **PROCESS_FLAGS)
    return r.stdout, r.stderr

def probe(path):
    out, _ = run(['ffprobe', '-v', 'error', '-show_entries',
                  'format=duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,pix_fmt,r_frame_rate,sample_rate,channels,bit_rate',
                  '-of', 'json', path])
    return json.loads(out)

def fps_of(s):
    try:
        a, b = s.split('/'); return float(a) / float(b)
    except Exception:
        return 0.0

def loudness(path):
    _, err = run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-'])
    seg = err[err.rfind('Summary:'):] if 'Summary:' in err else ''
    g = lambda pat: (lambda m: float(m.group(1)) if m else None)(re.search(pat, seg))
    return dict(lufs=g(r'I:\s+(-?[\d.]+) LUFS'), lra=g(r'LRA:\s+([\d.]+) LU'), true_peak=g(r'Peak:\s+(-?[\d.]+) dBFS'))

def detect_black(path):
    _, err = run(['ffmpeg', '-nostats', '-i', path, '-vf', 'blackdetect=d=0.25:pic_th=0.98:pix_th=0.02', '-an', '-f', 'null', '-'])
    return [dict(start=float(a), end=float(b)) for a, b in re.findall(r'black_start:([\d.]+) black_end:([\d.]+)', err)]

def detect_freeze(path):
    _, err = run(['ffmpeg', '-nostats', '-i', path, '-vf', 'freezedetect=n=-60dB:d=1.0', '-an', '-f', 'null', '-'])
    starts = [float(x) for x in re.findall(r'freeze_start: ([\d.]+)', err)]
    ends = [float(x) for x in re.findall(r'freeze_end: ([\d.]+)', err)]
    return [dict(start=s, end=(ends[i] if i < len(ends) else None)) for i, s in enumerate(starts)]

def detect_silence(path):
    _, err = run(['ffmpeg', '-nostats', '-i', path, '-af', 'silencedetect=n=-45dB:d=1.5', '-vn', '-f', 'null', '-'])
    starts = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', err)]
    ends = [float(x) for x in re.findall(r'silence_end: ([\d.]+)', err)]
    return [dict(start=s, end=(ends[i] if i < len(ends) else None)) for i, s in enumerate(starts)]

def scene_bounds(path, fps=10, tol=40.0, min_seg=0.6):
    """Ranh giới cảnh = chỗ màu nền (viền khung) đổi bền vững; các đoạn chuyển tiếp ngắn (wipe) được gộp.
    Chính xác hơn select=scene khi cảnh chuyển bằng wipe/mờ dần. Cần numpy; không có thì dùng select=scene."""
    try:
        import numpy as np
    except ImportError:
        _, err = run(['ffmpeg', '-nostats', '-i', path, '-vf', "select='gt(scene,0.05)',showinfo", '-an', '-f', 'null', '-'])
        ts = sorted(float(x) for x in re.findall(r'pts_time:([\d.]+)', err)); out = []
        for x in ts:
            if not out or x - out[-1] > 0.6: out.append(x)
        return out
    w, h = 48, 27
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'fps={fps},scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, **PROCESS_FLAGS)
    a = np.frombuffer(p.stdout, np.uint8); n = a.size // (w * h * 3)
    if n < 3: return []
    F = a[:n * w * h * 3].reshape(n, h, w, 3).astype(np.float32)
    m = np.ones((h, w), bool); m[3:-3, 3:-3] = False
    C = np.array([f[m].mean(axis=0) for f in F])
    segs, s = [], 0
    for i in range(1, n):
        if np.linalg.norm(C[i] - C[max(s, i - 3):i].mean(axis=0)) > tol: segs.append((s, i - 1)); s = i
    segs.append((s, n - 1))
    longs = [g for g in segs if (g[1] - g[0] + 1) / fps >= min_seg]
    return [round(((x[1] + 1) + y[0]) / 2 / fps, 2) for x, y in zip(longs, longs[1:])]

def main():
    if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8', errors='replace')  # Windows mặc định cp1252 — vỡ với tiếng Việt
    ap = argparse.ArgumentParser()
    ap.add_argument('video'); ap.add_argument('--preset', default='web', choices=list(PRESETS))
    ap.add_argument('--json'); ap.add_argument('--sheet'); ap.add_argument('--no-audio', action='store_true')
    a = ap.parse_args(); P = PRESETS[a.preset]
    err, warn, info = [], [], []
    pr = probe(a.video); fmt = pr['format']; dur = float(fmt['duration'])
    v = next((s for s in pr['streams'] if s['codec_type'] == 'video'), None)
    au = next((s for s in pr['streams'] if s['codec_type'] == 'audio'), None)
    rep = dict(file=os.path.basename(a.video), preset=a.preset, duration=round(dur, 3), size_mb=round(int(fmt['size']) / 1e6, 2))
    if not v: err.append('không có luồng video')
    else:
        w, h, fps = int(v['width']), int(v['height']), fps_of(v['r_frame_rate'])
        rep.update(width=w, height=h, fps=round(fps, 2), vcodec=v['codec_name'], pix_fmt=v.get('pix_fmt'))
        if P['w'] and (w, h) != (P['w'], P['h']): err.append(f"kích thước {w}x{h}, preset {a.preset} cần {P['w']}x{P['h']}")
        if v['codec_name'] != 'h264': warn.append(f"codec video {v['codec_name']} (khuyến nghị h264 để tương thích rộng)")
        if v.get('pix_fmt') != 'yuv420p': warn.append(f"pix_fmt {v.get('pix_fmt')} (khuyến nghị yuv420p, nếu không một số trình phát/nền tảng lỗi màu)")
        if fps > 60.5: warn.append(f'fps {fps:.1f} > 60')
        if fps < 23.5: warn.append(f'fps {fps:.1f} < 24 (giật)')
    if not au and not a.no_audio: err.append('không có luồng audio (dùng --no-audio nếu cố ý)')
    if au:
        rep.update(acodec=au['codec_name'], sample_rate=au.get('sample_rate'), channels=au.get('channels'))
        if au['codec_name'] != 'aac': warn.append(f"codec audio {au['codec_name']} (khuyến nghị aac)")
        if au.get('sample_rate') and int(au['sample_rate']) != 48000: info.append(f"audio {au['sample_rate']} Hz (YouTube khuyến nghị 48 kHz; mức khác vẫn được chấp nhận)")
        L = loudness(a.video); rep['loudness'] = L
        if L['lufs'] is None: warn.append('không đo được LUFS')
        else:
            if abs(L['lufs'] - LUFS_TARGET) > LUFS_TOL: warn.append(f"độ ồn {L['lufs']} LUFS lệch mục tiêu {LUFS_TARGET}±{LUFS_TOL} (các nền tảng thường chuẩn hoá quanh −14; nguồn công khai không thống nhất)")
            if L['true_peak'] is not None and L['true_peak'] > TP_MAX: warn.append(f"true peak {L['true_peak']} dBFS > {TP_MAX} (nguy cơ méo sau khi nền tảng nén lại)")
        sil = detect_silence(a.video); rep['silence'] = sil
        for s in sil:
            if s['end'] is None or s['end'] - s['start'] >= 2.5: info.append(f"audio im lặng từ {s['start']:.1f}s" + (f" đến {s['end']:.1f}s" if s['end'] else ' đến hết'))
    lo, hi = P['dur']
    if not (lo <= dur <= hi): warn.append(f"thời lượng {dur:.1f}s ngoài khoảng khuyến nghị {lo}–{hi}s của preset (giới hạn cứng của nền tảng có thể khác; hãy kiểm tra tài liệu chính thức)")
    if v:
        bl = detect_black(a.video); rep['black'] = bl
        for b in bl:
            d = b['end'] - b['start']
            (err if d > 1.0 else warn).append(f"khung đen {b['start']:.2f}–{b['end']:.2f}s ({d:.2f}s)")
        fr = detect_freeze(a.video); rep['freeze'] = fr
        for f in fr: info.append(f"đoạn tĩnh từ {f['start']:.1f}s" + (f" đến {f['end']:.1f}s" if f['end'] else ' đến hết') + ' (bình thường nếu là end card)')
        cs = scene_bounds(a.video); rep['scene_bounds'] = [round(c, 2) for c in cs]
        pts = [0] + cs + [dur]; segs = [pts[i + 1] - pts[i] for i in range(len(pts) - 1)]
        if segs:
            rep['pacing'] = dict(segments=len(segs), avg=round(sum(segs) / len(segs), 2), shortest=round(min(segs), 2), longest=round(max(segs), 2))
            if min(segs) < 1.5: warn.append(f"có cảnh chỉ {min(segs):.2f}s (quá ngắn để đọc/nhìn, trừ khi cố ý dồn nhịp)")
            if max(segs) > 9: warn.append(f"có đoạn liền mạch dài {max(segs):.1f}s không đổi cảnh (chỉ đổi nền một lần; ổn nếu cố ý, nếu không hãy chia cảnh)")
        if a.sheet:
            n = 12; cols = 4; rows = 3
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', a.video, '-vf', f'fps={n}/{dur:.3f},scale=480:-1,tile={cols}x{rows}', '-frames:v', '1', a.sheet], **PROCESS_FLAGS)
            rep['sheet'] = a.sheet
    rep.update(errors=err, warnings=warn, notes=info)
    if a.json: json.dump(rep, open(a.json, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    head = f"{rep['file']}: {rep.get('width')}x{rep.get('height')} @ {rep.get('fps')} fps, {dur:.2f}s, {rep['size_mb']} MB"
    print(head)
    if 'loudness' in rep: print(f"  âm thanh: {rep['loudness']['lufs']} LUFS, LRA {rep['loudness']['lra']}, true peak {rep['loudness']['true_peak']} dBFS")
    if 'pacing' in rep: print(f"  nhịp đổi cảnh: {rep['pacing']}  ranh giới: {rep.get('scene_bounds')}")
    for m in info: print('  · ' + m)
    for m in warn: print('  CẢNH BÁO: ' + m)
    for m in err: print('  LỖI: ' + m)
    print('QA ' + ('FAIL' if err else 'PASS') + f" ({len(warn)} cảnh báo)")
    sys.exit(1 if err else 0)

if __name__ == '__main__': main()
