import React from 'react';
import {interpolate, useCurrentFrame} from 'remotion';
import type {Tokens} from './tokens';
import {useSpring} from './anim';

/** Khung code/lệnh/prompt gõ dần (không cần thư viện tô màu). Dòng bắt đầu bằng # hoặc // là chú thích (mờ), `$ ` là dấu nhắc (accent). */
export const CodeCard: React.FC<{tokens: Tokens; lines: string[]; title?: string; delay?: number; charsPerFrame?: number; fontSize?: number}> =
  ({tokens, lines, title = 'terminal', delay = 0, charsPerFrame = 1.1, fontSize = 34}) => {
    const frame = useCurrentFrame(); const p = useSpring(tokens, delay);
    const typed = Math.max(0, Math.floor((frame - delay - 8) * charsPerFrame)); const total = lines.reduce((a, l) => a + l.length, 0);
    let acc = 0; let active = lines.findIndex((l) => { acc += l.length; return typed < acc; });      // dòng đang được gõ
    if (active < 0) active = lines.length - 1;                                                         // gõ xong: con trỏ nháy ở dòng cuối
    const blink = typed < total || Math.floor(frame / 14) % 2 === 0;
    return (
      <div style={{width: '100%', borderRadius: tokens.radius, overflow: 'hidden', background: '#0D1117', border: tokens.surfaceBorder, boxShadow: tokens.shadow, opacity: p, transform: `translateY(${(1 - p) * 50}px)`}}>
        <div style={{display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px', background: '#161B22'}}>
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => <span key={c} style={{width: 16, height: 16, borderRadius: '50%', background: c}} />)}
          <span style={{marginLeft: 12, fontFamily: tokens.fontMono, fontSize: 24, color: '#8B949E'}}>{title}</span>
        </div>
        <div style={{padding: '28px 32px', fontFamily: tokens.fontMono, fontSize, lineHeight: 1.55, color: '#E6EDF3', whiteSpace: 'pre-wrap'}}>
          {lines.map((ln, i) => {
            const before = lines.slice(0, i).reduce((a, l) => a + l.length, 0); const take = Math.max(0, Math.min(ln.length, typed - before));
            const shown = ln.slice(0, take); const isComment = /^\s*(#|\/\/)/.test(ln); const prompt = shown.startsWith('$ ');
            return <div key={i} style={{minHeight: fontSize * 1.55, color: isComment ? '#8B949E' : undefined}}>
              {prompt ? <><span style={{color: tokens.accent}}>$ </span>{shown.slice(2)}</> : shown}
              {i === active && blink ? <span style={{background: tokens.accent, display: 'inline-block', width: fontSize * 0.55, height: fontSize, verticalAlign: 'text-bottom', marginLeft: 2}} /> : null}
            </div>;
          })}
        </div>
        <div style={{height: 6, background: tokens.accent, width: `${interpolate(frame, [delay, delay + total / charsPerFrame + 10], [0, 100], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}%`}} />
      </div>
    );
  };
