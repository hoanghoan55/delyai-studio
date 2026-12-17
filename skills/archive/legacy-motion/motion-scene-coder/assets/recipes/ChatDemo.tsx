import React from 'react';
import {useCurrentFrame} from 'remotion';
import type {Tokens} from './tokens';
import {springAt, onColor} from './anim';
import {useVideoConfig} from 'remotion';

export type Msg = {from: 'user' | 'ai'; text: string};

/** Hội thoại: mỗi tin nhắn hiện sau `gapFrames`; tin của AI gõ dần. Dùng cho chat_demo. */
export const ChatDemo: React.FC<{tokens: Tokens; items: Msg[]; delay?: number; gapFrames?: number; charsPerFrame?: number}> =
  ({tokens, items, delay = 0, gapFrames = 40, charsPerFrame = 1.4}) => {
    const frame = useCurrentFrame(); const {fps} = useVideoConfig();
    return (
      <div style={{display: 'flex', flexDirection: 'column', gap: 26, width: '100%'}}>
        {items.map((m, i) => {
          const d = delay + i * gapFrames; const p = springAt(frame, fps, tokens, d); const user = m.from === 'user';
          const n = user ? m.text.length : Math.max(0, Math.min(m.text.length, Math.floor((frame - d - 6) * charsPerFrame)));
          return (
            <div key={i} style={{alignSelf: user ? 'flex-end' : 'flex-start', maxWidth: '82%', opacity: Math.min(1, p * 1.5), transform: `translateY(${(1 - p) * 30}px) scale(${0.92 + 0.08 * p})`,
              padding: '22px 30px', borderRadius: tokens.radius, background: user ? tokens.accent : tokens.surface, color: user ? onColor(tokens.accent) : tokens.text.base, border: user ? 'none' : tokens.surfaceBorder,
              fontSize: 34, lineHeight: 1.35, boxShadow: tokens.shadow, backdropFilter: !user && tokens.blur ? `blur(${tokens.blur}px)` : undefined}}>
              {m.text.slice(0, n)}
            </div>);
        })}
      </div>
    );
  };
