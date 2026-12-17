import React from 'react';
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import type {Tokens, Variant} from './tokens';
import {useSpring} from './anim';

/** Số lớn đếm từ 0 → value. Định dạng theo locale (vi-VN: 1.234,5). Dùng cho big_stat / stat_row. */
export const CounterStat: React.FC<{tokens: Tokens; variant?: Variant; value: number; prefix?: string; suffix?: string; label?: string; decimals?: number; delay?: number; size?: number; locale?: string; color?: string}> =
  ({tokens, variant = 'base', value, prefix = '', suffix = '', label, decimals = 0, delay = 0, size = 190, locale = 'vi-VN', color}) => {
    const frame = useCurrentFrame(); const p = useSpring(tokens, delay);
    const k = interpolate(frame, [delay, delay + 42], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
    const shown = (value * k).toLocaleString(locale, {minimumFractionDigits: decimals, maximumFractionDigits: decimals});
    return (
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, opacity: p, transform: `scale(${0.85 + 0.15 * p})`}}>
        <div style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: size, lineHeight: 1, color: color ?? tokens.accent, fontVariantNumeric: 'tabular-nums'}}>{prefix}{shown}{suffix}</div>
        <div style={{height: 8, width: `${Math.round(60 * k)}%`, background: color ?? tokens.accent, borderRadius: 99}} />
        {label && <div style={{fontSize: size * 0.2, color: tokens.text[variant], textAlign: 'center', maxWidth: 900}}>{label}</div>}
      </div>
    );
  };
