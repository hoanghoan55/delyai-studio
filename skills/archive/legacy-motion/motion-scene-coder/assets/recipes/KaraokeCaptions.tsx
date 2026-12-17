import React, {useMemo} from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {createTikTokStyleCaptions, type Caption} from '@remotion/captions';
import type {Tokens} from './tokens';

/** Phụ đề karaoke: nhóm từ thành "trang" (createTikTokStyleCaptions) và tô sáng từ đang được đọc.
 *  `captions` đến từ TTS có mốc từ thật hoặc từ karaoke_timing.py (ước lượng). `offsetMs` = lệch giữa mốc caption và khung 0 của video. */
export const KaraokeCaptions: React.FC<{captions: Caption[]; tokens: Tokens; combineMs?: number; offsetMs?: number; fontSize?: number; y?: number}> =
  ({captions, tokens, combineMs = 1100, offsetMs = 0, fontSize, y}) => {
    const frame = useCurrentFrame(); const {fps, width, height} = useVideoConfig(); const portrait = height > width;
    const {pages} = useMemo(() => createTikTokStyleCaptions({captions, combineTokensWithinMilliseconds: combineMs}), [captions, combineMs]);
    const ms = (frame / fps) * 1000 + offsetMs;
    const page = pages.find((p) => ms >= p.startMs && ms < p.startMs + p.durationMs);
    if (!page) return null;
    const fs = fontSize ?? Math.round(Math.min(width, height) * (portrait ? 0.062 : 0.05));
    return (
      <AbsoluteFill style={{justifyContent: 'flex-start', alignItems: 'center'}}>
        <div style={{position: 'absolute', top: Math.round(height * (y ?? (portrait ? 0.64 : 0.80))), width: width * 0.86, textAlign: 'center', fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight,
          fontSize: fs, lineHeight: 1.25, textShadow: '0 3px 14px rgba(0,0,0,0.7)', whiteSpace: 'pre-wrap'}}>
          {page.tokens.map((t, i) => {
            const active = ms >= t.fromMs && ms < t.toMs; const past = ms >= t.toMs;
            return <span key={i} style={{color: active ? tokens.accent : past ? '#FFFFFF' : 'rgba(255,255,255,0.55)', display: 'inline-block', transform: active ? 'scale(1.08)' : 'scale(1)'}}>{t.text}</span>;
          })}
        </div>
      </AbsoluteFill>
    );
  };
