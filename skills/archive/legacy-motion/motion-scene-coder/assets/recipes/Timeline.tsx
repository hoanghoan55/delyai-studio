import React from 'react';
import {interpolate, useCurrentFrame} from 'remotion';
import type {Tokens, Variant} from './tokens';
import {useSpring, onColor} from './anim';

export type Step = {title: string; desc?: string; time?: string};

/** Các bước/mốc thời gian. orientation 'column' = danh sách đánh dấu (steps_checklist), 'row' = lộ trình ngang (timeline_roadmap). */
export const Timeline: React.FC<{tokens: Tokens; variant?: Variant; items: Step[]; orientation?: 'row' | 'column'; delay?: number; stepFrames?: number}> =
  ({tokens, variant = 'base', items, orientation = 'column', delay = 0, stepFrames}) => {
    const frame = useCurrentFrame(); const gap = stepFrames ?? tokens.stagger * 5; const last = delay + (items.length - 1) * gap;
    const prog = interpolate(frame, [delay, last + 10], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    const col = orientation === 'column';
    return (
      <div style={{position: 'relative', display: 'flex', flexDirection: col ? 'column' : 'row', gap: col ? 36 : 24, width: '100%', alignItems: col ? 'stretch' : 'flex-start', justifyContent: 'space-between'}}>
        <div style={{position: 'absolute', background: 'rgba(127,127,127,0.25)', borderRadius: 99, ...(col ? {left: 31, top: 32, bottom: 32, width: 6} : {left: '6%', right: '6%', top: 31, height: 6})}}>
          <div style={{background: tokens.accent, borderRadius: 99, ...(col ? {width: '100%', height: `${prog * 100}%`} : {height: '100%', width: `${prog * 100}%`})}} />
        </div>
        {items.map((it, i) => <StepNode key={i} tokens={tokens} variant={variant} step={it} index={i} delay={delay + i * gap} column={col} />)}
      </div>
    );
  };

const StepNode: React.FC<{tokens: Tokens; variant: Variant; step: Step; index: number; delay: number; column: boolean}> = ({tokens, variant, step, index, delay, column}) => {
  const p = useSpring(tokens, delay);
  return (
    <div style={{position: 'relative', display: 'flex', flexDirection: column ? 'row' : 'column', alignItems: column ? 'center' : 'center', gap: 22, flex: column ? undefined : 1, textAlign: column ? 'left' : 'center', opacity: Math.min(1, p * 1.4)}}>
      <div style={{flex: '0 0 auto', width: 68, height: 68, borderRadius: '50%', background: tokens.accent, color: onColor(tokens.accent), display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: 34, transform: `scale(${p})`, boxShadow: tokens.shadow}}>{index + 1}</div>
      <div style={{transform: `translateX(${column ? (1 - p) * 40 : 0}px) translateY(${column ? 0 : (1 - p) * 30}px)`}}>
        <div style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: 40, lineHeight: 1.15, color: tokens.text[variant]}}>{step.title}</div>
        {step.time && <div style={{fontSize: 24, color: tokens.accent2}}>{step.time}</div>}
        {step.desc && <div style={{fontSize: 28, marginTop: 6, color: tokens.muted, lineHeight: 1.3}}>{step.desc}</div>}
      </div>
    </div>
  );
};
