import {interpolate, spring, useCurrentFrame, useVideoConfig, Easing} from 'remotion';
import type {Tokens} from './tokens';

export const secondsToFrames = (s: number, fps: number) => Math.round(s * fps);

/** Lò xo 0→1 bắt đầu sau `delay` khung; cấu hình lấy từ tokens để cả video cùng "cảm giác chuyển động". */
export const useSpring = (tokens: Tokens, delay = 0): number => {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  return spring({frame: frame - delay, fps, config: tokens.spring});
};

/** Tiến độ 0→1 tuyến tính-có-easing trong [start, start+dur] khung; luôn kẹp ở hai đầu. */
export const useProgress = (start: number, dur: number, easing: (t: number) => number = Easing.out(Easing.cubic)): number => {
  const frame = useCurrentFrame();
  return interpolate(frame, [start, start + dur], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing});
};

/** Mờ vào/ra cho cả cảnh. */
export const fadeInOut = (frame: number, durationInFrames: number, inFrames = 8, outFrames = 8): number =>
  interpolate(frame, [0, inFrames, durationInFrames - outFrames, durationInFrames], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

/** dB → hệ số tuyến tính (cho volume của <Audio>). */
export const dbToLinear = (db: number) => Math.pow(10, db / 20);

/** Âm lượng nhạc nền theo khung, hạ xuống khi có giọng (ducking mượt bằng interpolate). */
export const duckVolume = (frame: number, voiceWindows: Array<[number, number]>, base = 0.25, ducked = 0.07, ramp = 8): number => {
  let v = base;
  for (const [a, b] of voiceWindows) {
    const k = interpolate(frame, [a - ramp, a, b, b + ramp * 2], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    v = Math.min(v, base + (ducked - base) * k);
  }
  return v;
};

/** Phiên bản thuần (không phải hook) của useSpring: dùng trong vòng lặp/hàm map. */
export const springAt = (frame: number, fps: number, tokens: Tokens, delay = 0): number =>
  spring({frame: frame - delay, fps, config: tokens.spring});

/** Màu chữ đọc được (đen/trắng) trên nền hex #RRGGBB, theo độ sáng cảm nhận. */
export const onColor = (hex: string): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return '#111111';
  const n = parseInt(m[1], 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.55 ? '#111111' : '#FFFFFF';
};
