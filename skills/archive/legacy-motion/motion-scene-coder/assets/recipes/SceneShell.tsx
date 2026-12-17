import React from 'react';
import {AbsoluteFill, random, useCurrentFrame, useVideoConfig} from 'remotion';
import type {Tokens, Variant} from './tokens';
import {fadeInOut} from './anim';

/** Vùng an toàn theo khổ. 9:16: chừa trên/dưới cho UI của nền tảng (giá trị bảo thủ, KHÔNG phải số chính thức: đối chiếu
 *  overlay của nền tảng đích). 16:9: lề 5%. */
export const useSafeArea = () => {
  const {width, height} = useVideoConfig();
  const portrait = height > width;
  return portrait
    ? {top: Math.round(height * 0.10), bottom: Math.round(height * 0.23), side: Math.round(width * 0.06), portrait, width, height}
    : {top: Math.round(height * 0.06), bottom: Math.round(height * 0.10), side: Math.round(width * 0.05), portrait, width, height};
};

export const AuroraBackground: React.FC<{tokens: Tokens; seed?: string}> = ({tokens, seed = 'aurora'}) => {
  const frame = useCurrentFrame(); const {width, height} = useVideoConfig();
  const colors = [tokens.accent, tokens.accent2, tokens.accent3];
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      {colors.map((c, i) => {
        const bx = random(`${seed}-x${i}`), by = random(`${seed}-y${i}`), r = 0.35 + random(`${seed}-r${i}`) * 0.3;
        const x = (bx + Math.sin(frame / 90 + i * 2) * 0.12) * width, y = (by + Math.cos(frame / 110 + i) * 0.1) * height;
        const d = r * Math.max(width, height);
        return <div key={i} style={{position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: '50%',
          background: `radial-gradient(circle, ${c}55 0%, ${c}00 70%)`, filter: 'blur(40px)'}} />;
      })}
    </AbsoluteFill>
  );
};

const GridBackground: React.FC<{tokens: Tokens}> = ({tokens}) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{backgroundImage: `linear-gradient(${tokens.accent}22 1px, transparent 1px), linear-gradient(90deg, ${tokens.accent}22 1px, transparent 1px)`,
    backgroundSize: '80px 80px', backgroundPosition: `0px ${frame * 0.6}px`}} />;
};

const StripesBackground: React.FC<{tokens: Tokens}> = ({tokens}) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{backgroundImage: `repeating-linear-gradient(135deg, ${tokens.accent}1f 0 40px, transparent 40px 80px)`, backgroundPosition: `${frame * 1.2}px 0`}} />;
};

/** Vỏ chung cho mọi cảnh: nền theo variant + kiểu nền của design language + mờ vào/ra + vùng an toàn. */
export const SceneShell: React.FC<{tokens: Tokens; variant?: Variant; durationInFrames: number; children: React.ReactNode; padded?: boolean}> =
  ({tokens, variant = 'base', durationInFrames, children, padded = true}) => {
    const frame = useCurrentFrame(); const safe = useSafeArea();
    const opacity = fadeInOut(frame, durationInFrames, 6, 6);
    return (
      <AbsoluteFill style={{backgroundColor: tokens.bg[variant], color: tokens.text[variant], fontFamily: tokens.fontBody}}>
        {tokens.background === 'aurora' && <AuroraBackground tokens={tokens} />}
        {tokens.background === 'grid' && <GridBackground tokens={tokens} />}
        {tokens.background === 'stripes' && <StripesBackground tokens={tokens} />}
        <AbsoluteFill style={{opacity, padding: padded ? `${safe.top}px ${safe.side}px ${safe.bottom}px` : 0, justifyContent: 'center'}}>{children}</AbsoluteFill>
      </AbsoluteFill>
    );
  };
