import React from 'react';
import type {Tokens, Variant} from './tokens';
import {useSpring, springAt} from './anim';
import {useCurrentFrame, useVideoConfig, interpolate} from 'remotion';

/** Chữ lớn vào từng ký tự (lò xo lệch pha). Dùng cho hook_title / hook_question / cta_end. Có thể xuống dòng theo từ. */
export const KineticTitle: React.FC<{text: string; sub?: string; tokens: Tokens; variant?: Variant; delay?: number; size?: number; highlight?: string[]}> =
  ({text, sub, tokens, variant = 'base', delay = 0, size, highlight = []}) => {
    const {width, height, fps} = useVideoConfig(); const frame = useCurrentFrame();
    const fs = size ?? Math.round(Math.min(width, height) * 0.115);
    const words = text.normalize('NFC').split(/\s+/); let idx = 0;
    const subIn = useSpring(tokens, delay + words.join('').length * 2 + 10);
    return (
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: fs * 0.35}}>
        <div style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: fs, lineHeight: 1.08, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: fs * 0.28}}>
          {words.map((w, wi) => (
            <span key={wi} style={{display: 'inline-block', whiteSpace: 'nowrap'}}>
              {Array.from(w).map((ch, ci) => {
                const i = idx++; const p = springAt(frame, fps, tokens, delay + i * 2);
                const hl = highlight.some((h) => h.toLowerCase() === w.toLowerCase().replace(/[.,!?;:]/g, ''));
                return <span key={ci} style={{display: 'inline-block', opacity: p, transform: `translateY(${(1 - p) * fs * 0.5}px) rotate(${(1 - p) * (i % 2 ? 6 : -6)}deg)`,
                  color: hl ? tokens.accent : tokens.text[variant]}}>{ch}</span>;
              })}
            </span>
          ))}
        </div>
        {sub && <div style={{fontSize: fs * 0.34, color: tokens.muted, opacity: subIn, transform: `translateY(${(1 - subIn) * 20}px)`, maxWidth: width * 0.8}}>{sub}</div>}
        <div style={{height: fs * 0.06, width: interpolate(frame, [delay + 6, delay + 26], [0, fs * 2.2], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}), background: tokens.accent, borderRadius: 99}} />
      </div>
    );
  };
