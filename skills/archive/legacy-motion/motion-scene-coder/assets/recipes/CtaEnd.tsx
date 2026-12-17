import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {Tokens, Variant} from './tokens';
import {useSpring, onColor} from './anim';
import {KineticTitle} from './KineticTitle';

/** Chốt video: tiêu đề kinetic + nút CTA nhịp thở + URL. */
export const CtaEnd: React.FC<{tokens: Tokens; variant?: Variant; headline: string; button?: string; url?: string; delay?: number}> =
  ({tokens, variant = 'base', headline, button, url, delay = 0}) => {
    const frame = useCurrentFrame(); const p = useSpring(tokens, delay + 24); const pulse = 1 + Math.sin(frame / 7) * 0.025;
    return (
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 56}}>
        <KineticTitle text={headline} tokens={tokens} variant={variant} delay={delay} />
        {button && <div style={{padding: '26px 64px', borderRadius: 999, background: tokens.accent, color: onColor(tokens.accent), fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight,
          fontSize: 48, opacity: p, transform: `scale(${(0.7 + 0.3 * p) * pulse})`, boxShadow: tokens.shadow}}>{button}</div>}
        {url && <div style={{fontFamily: tokens.fontMono, fontSize: 34, color: tokens.muted, opacity: p}}>{url}</div>}
      </div>
    );
  };
