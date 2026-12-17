#!/usr/bin/env python3
"""Sinh thư viện SFX WAV (không bản quyền, tổng hợp bằng numpy) để dùng với <Audio> của Remotion hoặc ffmpeg.

  python3 make_sfx.py sfx/            -> whoosh pop tick boom chime riser impact click swoosh .wav (44.1 kHz, mono, đỉnh ~ -3 dBFS)

Đây là SFX tối giản, đủ làm UI/motion sạch sẽ; muốn chất lượng thương mại hãy thay bằng thư viện có giấy phép rõ ràng
(giữ nguyên tên file để cue_sheet/mix_master vẫn chạy)."""
import os, sys, wave
import numpy as np

SR = 44100
rng = np.random.default_rng(42)
def t_(d): return np.arange(int(SR * d)) / SR
def env_exp(n, k): return np.exp(-k * np.arange(n) / n)
def lp(x, fc):                       # lọc thông thấp 1 cực, fc có thể là mảng theo thời gian
    fc = np.broadcast_to(fc, x.shape); y = np.zeros_like(x); s = 0.0
    for i in range(len(x)):
        a = 1 - np.exp(-2 * np.pi * fc[i] / SR); s += a * (x[i] - s); y[i] = s
    return y
def hp(x, fc): return x - lp(x, fc)
def norm(x, peak=0.7): return x / (np.abs(x).max() + 1e-9) * peak
def fade(x, ms=4):
    n = int(SR * ms / 1000); x = x.copy(); x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n); return x

def whoosh(d=0.55):
    t = t_(d); n = len(t); sw = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.5
    x = lp(rng.standard_normal(n), 300 + 5500 * sw); return norm(x * sw)
def swoosh(d=0.25):
    t = t_(d); n = len(t); sw = np.sin(np.pi * np.linspace(0, 1, n)); x = lp(rng.standard_normal(n), 800 + 4500 * sw); return norm(x * sw)
def pop(d=0.16):
    t = t_(d); f = 900 * np.exp(-9 * t) + 260; ph = 2 * np.pi * np.cumsum(f) / SR
    return norm(np.sin(ph) * env_exp(len(t), 9))
def tick(d=0.05): return norm(hp(rng.standard_normal(int(SR * d)), 2500) * env_exp(int(SR * d), 12))
def click(d=0.03): return norm(hp(rng.standard_normal(int(SR * d)), 1200) * env_exp(int(SR * d), 18))
def boom(d=1.0):
    t = t_(d); f = 90 * np.exp(-3 * t) + 32; ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * env_exp(len(t), 4) + 0.25 * lp(rng.standard_normal(len(t)), 500) * env_exp(len(t), 12); return norm(x)
def impact(d=0.9):
    b = boom(d); c = hp(rng.standard_normal(len(b)), 3000) * env_exp(len(b), 7) * 0.25; return norm(b + c)
def chime(d=0.9):
    t = t_(d); x = np.zeros_like(t)
    for i, f in enumerate([523.25, 659.25, 783.99, 1046.5]):
        s = int(SR * 0.05 * i); tt = t[:len(t) - s]; x[s:] += np.sin(2 * np.pi * f * tt) * np.exp(-4.5 * tt) * (0.8 ** i)
    return norm(x)
def riser(d=1.2):
    t = t_(d); n = len(t); u = np.linspace(0, 1, n); f = 200 + 1800 * u ** 2; ph = 2 * np.pi * np.cumsum(f) / SR
    nz = lp(rng.standard_normal(n), 400 + 6000 * u ** 2)
    return norm((0.5 * np.sin(ph) + nz) * u ** 1.5)

LIB = dict(whoosh=whoosh, pop=pop, tick=tick, boom=boom, chime=chime, riser=riser, impact=impact, click=click, swoosh=swoosh)

def save(path, x):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(fade(x), -1, 1) * 32767).astype(np.int16).tobytes())

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'sfx'; os.makedirs(out, exist_ok=True)
    for k, f in LIB.items():
        x = f(); save(os.path.join(out, k + '.wav'), x); print(f'{k}.wav  {len(x) / SR:.2f}s')
