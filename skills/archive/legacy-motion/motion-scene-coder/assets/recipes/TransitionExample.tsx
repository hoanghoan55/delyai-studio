import React from 'react';
import {AbsoluteFill} from 'remotion';
import {TransitionSeries, linearTiming} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import {slide} from '@remotion/transitions/slide';
import {wipe} from '@remotion/transitions/wipe';

/**
 * Chuyển cảnh có chồng lấn bằng @remotion/transitions.
 * CHÚ Ý TỔNG THỜI LƯỢNG: tổng = Σ durationInFrames của các Sequence − Σ durationInFrames của các Transition.
 * Nếu dùng timeline.json từ cue_sheet.py (không tính chồng lấn) thì phải cộng lại phần chồng lấn vào durationInFrames của
 * composition, và dời mốc âm thanh/SFX của các cảnh sau lên sớm tương ứng — hoặc dùng Sequence + wipe tự vẽ (không chồng lấn).
 */
export const fadePresentation = fade;   // fade() dùng như slide()/wipe(): presentation={fadePresentation()}

export const TransitionExample: React.FC<{a: React.ReactNode; b: React.ReactNode; c: React.ReactNode; durations: [number, number, number]; overlap?: number}> =
  ({a, b, c, durations, overlap = 12}) => (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={durations[0]}><AbsoluteFill>{a}</AbsoluteFill></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={slide({direction: 'from-right'})} timing={linearTiming({durationInFrames: overlap})} />
      <TransitionSeries.Sequence durationInFrames={durations[1]}><AbsoluteFill>{b}</AbsoluteFill></TransitionSeries.Sequence>
      <TransitionSeries.Transition presentation={wipe({direction: 'from-left'})} timing={linearTiming({durationInFrames: overlap})} />
      {/* Transition chỉ đặt GIỮA hai Sequence, không đặt ở cuối chuỗi. Thử fade(): presentation={fade()} */}
      <TransitionSeries.Sequence durationInFrames={durations[2]}><AbsoluteFill>{c}</AbsoluteFill></TransitionSeries.Sequence>
    </TransitionSeries>
  );
