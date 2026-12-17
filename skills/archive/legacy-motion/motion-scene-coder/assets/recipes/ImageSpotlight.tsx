import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame} from 'remotion';
import type {Tokens} from './tokens';
import {useSpring} from './anim';

/** Ảnh thật làm nhân vật chính (Ken Burns + chú thích). `src` = staticFile('x.jpg') hoặc URL https (đã tải về/được phép dùng).
 *  Chỉ layout image_spotlight dùng ảnh thật; các cảnh khác nên là hình vẽ bằng code. */
export const ImageSpotlight: React.FC<{tokens: Tokens; src: string; caption?: string; durationInFrames: number; delay?: number}> =
  ({tokens, src, caption, durationInFrames, delay = 0}) => {
    const frame = useCurrentFrame(); const p = useSpring(tokens, delay + 6);
    const scale = interpolate(frame, [0, durationInFrames], [1.02, 1.12], {extrapolateRight: 'clamp'});
    return (
      <AbsoluteFill style={{overflow: 'hidden', borderRadius: tokens.radius}}>
        <Img src={src} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${scale})`}} />
        <AbsoluteFill style={{background: 'linear-gradient(to top, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0) 45%)'}} />
        {caption && <div style={{position: 'absolute', left: 48, right: 48, bottom: 64, color: '#FFFFFF', fontFamily: tokens.fontHeading, fontWeight: tokens.headingWeight, fontSize: 52, lineHeight: 1.15,
          opacity: p, transform: `translateY(${(1 - p) * 40}px)`, textShadow: '0 2px 18px rgba(0,0,0,0.6)'}}>{caption}</div>}
      </AbsoluteFill>
    );
  };
