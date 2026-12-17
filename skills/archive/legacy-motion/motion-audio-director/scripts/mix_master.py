#!/usr/bin/env python3
"""Trộn master: giọng + SFX (theo cue) + nhạc nền (tuỳ chọn) -> ducking -> chuẩn hoá độ ồn (loudnorm 2 lượt) -> mux vào video.

  python3 mix_master.py timeline.json --sfx-dir sfx --out final.mp4 [--video silent.mp4] [--music bed.mp3 --music-db -20]
                        [--lufs -14 --tp -1.5] [--voice-gain-db 4]

timeline.json do cue_sheet.py tạo ra (scenes[].narration.file + abs_start_s, cues[]). Không có --video -> xuất .wav/.m4a theo đuôi --out.
Ducking: nhạc bị hạ khi có giọng (sidechain). Chuẩn hoá: mục tiêu mặc định −14 LUFS, true peak −1.5 dBTP (nguồn công khai về
mục tiêu của từng nền tảng không thống nhất; −14 là mức an toàn phổ biến)."""
import argparse, json, os, re, subprocess, sys

def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr[-1500:])
    return r.stderr

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('timeline'); ap.add_argument('--sfx-dir', default='sfx'); ap.add_argument('--out', required=True)
    ap.add_argument('--video'); ap.add_argument('--music'); ap.add_argument('--music-db', type=float, default=-20.0)
    ap.add_argument('--lufs', type=float, default=-14.0); ap.add_argument('--tp', type=float, default=-1.5); ap.add_argument('--voice-gain-db', type=float, default=4.0)
    a = ap.parse_args(); T = json.load(open(a.timeline, encoding='utf8')); total = T['total_s']; base = os.path.dirname(os.path.abspath(a.timeline))
    ins, parts, vlabs, slabs = [], [], [], []; n = 0
    def add(path):
        nonlocal n; ins.extend(['-i', path]); n += 1; return n - 1
    for s in T['scenes']:
        f = s['narration']['file']; f = f if os.path.isabs(f) else os.path.join(base, f)
        if not os.path.exists(f): sys.exit(f'thiếu file giọng {f}')
        i = add(f); ms = int(s['narration']['abs_start_s'] * 1000)
        parts.append(f'[{i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms}|{ms},volume={a.voice_gain_db}dB[v{i}]'); vlabs.append(f'[v{i}]')
    for k, c in enumerate(T['cues']):
        f = os.path.join(a.sfx_dir, c['sfx'] + '.wav')
        if not os.path.exists(f): sys.exit(f'thiếu SFX {f} (chạy make_sfx.py)')
        i = add(f); ms = max(0, int(c['t'] * 1000))
        parts.append(f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo,volume={c['gain_db']}dB,adelay={ms}|{ms}[x{i}]"); slabs.append(f'[x{i}]')
    parts.append(''.join(vlabs) + f'amix=inputs={len(vlabs)}:normalize=0:duration=longest,apad=whole_dur={total},atrim=0:{total}' + (',asplit=2[voice][vkey]' if a.music else '[voice]'))
    parts.append(''.join(slabs) + f'amix=inputs={len(slabs)}:normalize=0:duration=longest,apad=whole_dur={total},atrim=0:{total}[sfx]' if slabs else f'anullsrc=r=44100:cl=stereo,atrim=0:{total}[sfx]')
    if a.music:
        mi = add(a.music)
        parts.append(f'[{mi}:a]aresample=44100,aformat=channel_layouts=stereo,aloop=loop=-1:size=2147483647,atrim=0:{total},volume={a.music_db}dB[mus]')
        parts.append('[mus][vkey]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=300[duck]')
        parts.append('[voice][sfx][duck]amix=inputs=3:normalize=0:duration=first[mix]')
    else:
        parts.append('[voice][sfx]amix=inputs=2:normalize=0:duration=first[mix]')
    pre = ';'.join(parts)
    # lượt 1: đo; lượt 2: chuẩn hoá tuyến tính theo số đo
    err = run(['ffmpeg', '-y', '-hide_banner', '-nostats', *ins, '-filter_complex', pre + f';[mix]loudnorm=I={a.lufs}:TP={a.tp}:LRA=11:print_format=json[o]', '-map', '[o]', '-f', 'null', '-'])
    j = json.loads(err[err.rfind('{'):err.rfind('}') + 1])
    ln = (f"loudnorm=I={a.lufs}:TP={a.tp}:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:"
          f"measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
    filt = pre + f';[mix]{ln},aresample=48000,afade=t=out:st={max(0, total - 0.4)}:d=0.4[o]'
    if a.video: cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', a.video, *ins, '-filter_complex', filt.replace('[', '[', 1), '-map', '0:v', '-map', '[o]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', str(total), '-movflags', '+faststart', a.out]
    else: cmd = ['ffmpeg', '-y', '-loglevel', 'error', *ins, '-filter_complex', filt, '-map', '[o]', '-t', str(total)] + (['-c:a', 'aac', '-b:a', '192k'] if a.out.endswith(('.m4a', '.mp4')) else []) + [a.out]
    if a.video:                       # đẩy chỉ số input: video là input 0 nên các input âm thanh dịch +1
        shifted = re.sub(r'\[(\d+):a\]', lambda m: f'[{int(m.group(1)) + 1}:a]', filt); cmd[cmd.index('-filter_complex') + 1] = shifted
    run(cmd); print(f"wrote {a.out}  (đo trước chuẩn hoá: {j['input_i']} LUFS, TP {j['input_tp']} → mục tiêu {a.lufs} LUFS, TP {a.tp})")

if __name__ == '__main__': main()
