import React from 'react';
import type {Tokens, Variant} from './tokens';
import {useSpring} from './anim';

/** Thẻ nội dung theo design language (kính mờ/neubrutal/…); hiện dần theo `index` (stagger của tokens). */
export const GlassCard: React.FC<{tokens: Tokens; variant?: Variant; title: string; desc?: string; icon?: React.ReactNode; index?: number; delay?: number; width?: number | string; quote?: boolean}> =
  ({tokens, title, desc, icon, index = 0, delay = 0, width = '100%', quote = false}) => {
    const p = useSpring(tokens, delay + index * tokens.stagger);
    return (
      <div style={{width, boxSizing: 'border-box', padding: '28px 32px', borderRadius: tokens.radius, background: tokens.surface, border: tokens.surfaceBorder, boxShadow: tokens.shadow,
        backdropFilter: tokens.blur ? `blur(${tokens.blur}px)` : undefined, opacity: p, transform: `translateY(${(1 - p) * 60}px) scale(${0.94 + 0.06 * p})`, display: 'flex', gap: 24, alignItems: 'center'}}>
        {icon && <div style={{flex: '0 0 auto', fontSize: 56, lineHeight: 1, color: tokens.accent}}>{icon}</div>}
        <div style={{display: 'flex', flexDirection: 'column', gap: 8}}>
          <div style={{fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: quote ? 44 : 40, lineHeight: 1.2, fontStyle: quote ? 'italic' : 'normal',
            color: tokens.surface.startsWith('rgba') ? tokens.text.base : '#111111'}}>{quote ? `“${title}”` : title}</div>
          {desc && <div style={{fontSize: 28, lineHeight: 1.35, color: tokens.surface.startsWith('rgba') ? tokens.muted : '#444444'}}>{desc}</div>}
        </div>
      </div>
    );
  };
