import React from 'react';
import {Easing, interpolate, useCurrentFrame} from 'remotion';
import type {Tokens, Variant} from './tokens';
import {useSpring} from './anim';

export type Bar = {label: string; value: number};

/** Biểu đồ cột ngang: thanh dài ra bằng lò xo, số đếm lên. Highlight cột lớn nhất bằng accent, các cột còn lại accent2. */
export const BarChart: React.FC<{tokens: Tokens; variant?: Variant; items: Bar[]; unit?: string; delay?: number; locale?: string}> =
  ({tokens, variant = 'base', items, unit = '', delay = 0, locale = 'vi-VN'}) => {
    const frame = useCurrentFrame(); const max = Math.max(...items.map((i) => i.value), 1); const top = items.reduce((a, b) => (b.value > a.value ? b : a), items[0]);
    return (
      <div style={{display: 'flex', flexDirection: 'column', gap: 26, width: '100%'}}>
        {items.map((it, i) => <BarRow key={i} tokens={tokens} variant={variant} item={it} max={max} index={i} hot={it === top} delay={delay} unit={unit} locale={locale} frame={frame} />)}
      </div>
    );
  };

const BarRow: React.FC<{tokens: Tokens; variant: Variant; item: Bar; max: number; index: number; hot: boolean; delay: number; unit: string; locale: string; frame: number}> =
  ({tokens, variant, item, max, index, hot, delay, unit, locale, frame}) => {
    const d = delay + index * tokens.stagger; const p = useSpring(tokens, d);
    const k = interpolate(frame, [d, d + 36], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
    return (
      <div style={{opacity: Math.min(1, p * 1.5)}}>
        <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 32, marginBottom: 8, color: tokens.text[variant]}}>
          <span style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight}}>{item.label}</span>
          <span style={{fontVariantNumeric: 'tabular-nums'}}>{(item.value * k).toLocaleString(locale, {maximumFractionDigits: 1})}{unit}</span>
        </div>
        <div style={{height: 38, borderRadius: tokens.radius / 2, background: 'rgba(127,127,127,0.18)', overflow: 'hidden'}}>
          <div style={{height: '100%', width: `${(item.value / max) * 100 * Math.min(1, p)}%`, background: hot ? tokens.accent : tokens.accent2, borderRadius: tokens.radius / 2}} />
        </div>
      </div>
    );
  };
