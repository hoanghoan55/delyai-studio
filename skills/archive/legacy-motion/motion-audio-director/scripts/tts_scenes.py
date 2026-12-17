#!/usr/bin/env python3
"""Sinh giọng đọc cho từng cảnh -> vo/<scene_id>.wav + durations.json (độ dài file THẬT, đã cắt khoảng lặng).

  python3 tts_scenes.py script.json --out vo [--narration narration.json] [--lang vi] [--speed 0.95] [--provider sherpa|files]
                        [--models-dir ~/.motion-models] [--sid 0] [--model <thư mục model>] [--force]

Lời đọc lấy từ scene.narration; nếu có --narration thì ưu tiên `say` của segment cùng id (số/viết tắt viết ra chữ).
provider sherpa: Piper offline qua sherpa-onnx (pip install sherpa-onnx numpy); model tự tải lần đầu (~65 MB).
  Đã kiểm thử: vi -> vits-piper-vi_VN-vais1000-medium, en -> vits-piper-en_US-lessac-medium.
provider files: dùng sẵn vo/<id>.wav (giọng thu âm/TTS khác), chỉ đo độ dài.
Cache: câu không đổi (cùng text/speed/model/sid) không sinh lại -> giọng ổn định giữa các lần chạy.
Mẫu adapter cho TTS đám mây: viết hàm synth(text)->wav rồi gọi trim_and_save(); xem references/tts-providers.md."""
import argparse, hashlib, json, os, sys, tarfile, urllib.request, wave
import numpy as np

MODELS = {'vi': 'vits-piper-vi_VN-vais1000-medium', 'en': 'vits-piper-en_US-lessac-medium'}
URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/{}.tar.bz2'

def trim_and_save(x, sr, path):
    """cắt khoảng lặng đầu/cuối (giữ 20 ms đầu, 60 ms cuối) và chuẩn hoá đỉnh 0.9; trả độ dài (giây)"""
    e = np.abs(x); idx = np.where(e > 0.02 * e.max())[0]
    x = x[max(0, idx[0] - int(.02 * sr)):min(len(x), idx[-1] + int(.06 * sr))]; x = x / np.abs(x).max() * 0.9
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((x * 32767).astype(np.int16).tobytes())
    return len(x) / sr

def wav_dur(p):
    with wave.open(p) as w: return w.getnframes() / w.getframerate()

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('script'); ap.add_argument('--out', default='vo'); ap.add_argument('--narration')
    ap.add_argument('--lang'); ap.add_argument('--speed', type=float, default=0.95); ap.add_argument('--provider', default='sherpa', choices=['sherpa', 'files'])
    ap.add_argument('--models-dir', default=os.path.expanduser('~/.motion-models')); ap.add_argument('--sid', type=int, default=0); ap.add_argument('--model'); ap.add_argument('--force', action='store_true')
    a = ap.parse_args(); doc = json.load(open(a.script, encoding='utf8')); os.makedirs(a.out, exist_ok=True)
    lang = a.lang or doc.get('meta', {}).get('language', 'vi'); model = a.model or MODELS.get(lang)
    say = {}
    if a.narration:
        for s in json.load(open(a.narration, encoding='utf8'))['segments']: say[s['id']] = s.get('say') or s['text']
    cache_p = os.path.join(a.out, 'manifest.json'); old = json.load(open(cache_p)) if os.path.exists(cache_p) and not a.force else {}
    durs, man, eng = {}, {}, None
    for sc in doc['scenes']:
        sid = sc['id']; text = say.get(sid) or sc.get('narration', ''); path = os.path.join(a.out, f'{sid}.wav')
        if not text.strip(): durs[sid] = 0.0; continue
        if a.provider == 'files':
            if not os.path.exists(path): sys.exit(f'thiếu {path} (provider=files)')
            durs[sid] = round(wav_dur(path), 3); continue
        key = hashlib.sha1(json.dumps([text, a.speed, a.sid, model], ensure_ascii=False).encode()).hexdigest()[:12]
        if old.get(sid, {}).get('key') == key and os.path.exists(path): durs[sid] = old[sid]['dur']; man[sid] = old[sid]; continue
        if eng is None:
            import sherpa_onnx
            if not model: sys.exit(f"chưa có model cho lang='{lang}': truyền --model (thư mục model sherpa-onnx dạng vits-piper-…)")
            mdir = os.path.join(a.models_dir, model)
            if not os.path.isdir(mdir):
                os.makedirs(a.models_dir, exist_ok=True); tgz = mdir + '.tar.bz2'; print('tải model', model, '(~65 MB, một lần) …')
                urllib.request.urlretrieve(URL.format(model), tgz); tarfile.open(tgz).extractall(a.models_dir); os.remove(tgz)
            onnx = [f for f in os.listdir(mdir) if f.endswith('.onnx')][0]
            cfg = sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(vits=sherpa_onnx.OfflineTtsVitsModelConfig(
                model=f'{mdir}/{onnx}', tokens=f'{mdir}/tokens.txt', data_dir=f'{mdir}/espeak-ng-data'), num_threads=4))
            eng = sherpa_onnx.OfflineTts(cfg)
        g = eng.generate(text, sid=a.sid, speed=a.speed); d = trim_and_save(np.array(g.samples, dtype=np.float32), g.sample_rate, path)
        durs[sid] = round(d, 3); man[sid] = dict(key=key, dur=durs[sid]); print(f'  {sid}: {d:.2f}s  {text[:60]}')
    json.dump(durs, open('durations.json', 'w'), indent=1); json.dump(man, open(cache_p, 'w'), indent=1)
    print(f"{len(durs)} cảnh, tổng giọng {sum(durs.values()):.1f}s -> durations.json, {a.out}/")

if __name__ == '__main__': main()
