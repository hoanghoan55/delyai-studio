import React from 'react';
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import type {Tokens} from './tokens';
import {useSpring, onColor} from './anim';

export type Side = {label: string; text: string};

/** Trước/sau: hai tấm, đường chia quét từ trái sang phải để lộ "sau". Dùng cho before_after. */
export const SplitCompare: React.FC<{tokens: Tokens; before: Side; after: Side; delay?: number; revealFrames?: number}> =
  ({tokens, before, after, delay = 0, revealFrames = 36}) => {
    const frame = useCurrentFrame(); const p = useSpring(tokens, delay);
    const k = interpolate(frame, [delay + 24, delay + 24 + revealFrames], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
    const Panel = ({side, bg, fg, tag}: {side: Side; bg: string; fg: string; tag: string}) => (
      <div style={{position: 'absolute', inset: 0, background: bg, color: fg, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20, padding: 48, textAlign: 'center'}}>
        <div style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: 36, letterSpacing: 2, textTransform: 'uppercase', color: tag}}>{side.label}</div>
        <div style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: 64, lineHeight: 1.15}}>{side.text}</div>
      </div>);
    return (
      <div style={{position: 'relative', width: '100%', height: 760, borderRadius: tokens.radius, overflow: 'hidden', border: tokens.surfaceBorder, boxShadow: tokens.shadow, opacity: p, transform: `scale(${0.95 + 0.05 * p})`}}>
        <Panel side={before} bg="#2A2A2E" fg="#E8E8EC" tag="#9AA0A6" />
        <div style={{position: 'absolute', inset: 0, clipPath: `inset(0 ${(1 - k) * 100}% 0 0)`}}><Panel side={after} bg={tokens.accent} fg={onColor(tokens.accent)} tag={onColor(tokens.accent)} /></div>
        <div style={{position: 'absolute', top: 0, bottom: 0, left: `${k * 100}%`, width: 6, background: '#FFFFFF', transform: 'translateX(-3px)', boxShadow: '0 0 24px rgba(255,255,255,0.8)', opacity: k > 0 && k < 1 ? 1 : 0}} />
      </div>
    );
  };
