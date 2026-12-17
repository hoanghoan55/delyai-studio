import React from 'react';
import {AbsoluteFill, Audio, Sequence, staticFile, useVideoConfig} from 'remotion';
import type {Caption} from '@remotion/captions';
import {withFonts, type DesignLanguage} from './tokens';
import {LAYOUTS, type SceneData} from './layouts';
import {KaraokeCaptions} from './KaraokeCaptions';
import {dbToLinear, duckVolume} from './anim';

export type TimelineScene = {id: string; layout: string; start_s: number; end_s: number; start_frame: number; duration_frames: number;
  narration: {file: string; start_s: number; end_s: number; abs_start_s: number}; reveal_s: number[]};
export type Timeline = {fps: number; total_s: number; total_frames: number; scenes: TimelineScene[]; cues: Array<{t: number; sfx: string; gain_db: number; scene?: string; why?: string}>};
export type Script = {meta: {design_language?: DesignLanguage; [k: string]: unknown}; scenes: SceneData[]};
export type VideoProps = {script: Script; timeline: Timeline; captions?: Caption[]; musicSrc?: string; musicBase?: number};

/** Ghép toàn bộ: cảnh theo timeline, giọng đọc, SFX theo cue, nhạc nền hạ khi có giọng, phụ đề karaoke. */
export const Video: React.FC<VideoProps> = ({script, timeline, captions, musicSrc, musicBase = 0.22}) => {
  const {fps} = useVideoConfig(); const tokens = withFonts(script.meta.design_language ?? 'glass-dark');
  const voiceWindows: Array<[number, number]> = timeline.scenes.map((s) => [Math.round(s.narration.abs_start_s * fps), Math.round((s.narration.abs_start_s + (s.narration.end_s - s.narration.start_s)) * fps)]);
  return (
    <AbsoluteFill style={{backgroundColor: tokens.bg.base}}>
      {timeline.scenes.map((ts) => {
        const sc = script.scenes.find((s) => s.id === ts.id); const L = sc && LAYOUTS[sc.layout];
        if (!sc || !L) throw new Error(`Cảnh '${ts.id}' dùng layout '${ts.layout}' chưa có trong LAYOUTS`);
        const reveals = ts.reveal_s.map((t) => Math.round((t - ts.start_s) * fps));
        return (
          <Sequence key={ts.id} from={ts.start_frame} durationInFrames={ts.duration_frames} name={`${ts.id}:${ts.layout}`}>
            <L scene={sc} tokens={tokens} durationInFrames={ts.duration_frames} reveals={reveals} />
            <Sequence from={Math.round(ts.narration.start_s * fps)}><Audio src={staticFile(ts.narration.file)} /></Sequence>
          </Sequence>);
      })}
      {timeline.cues.map((c, i) => (
        <Sequence key={i} from={Math.max(0, Math.round(c.t * fps))} durationInFrames={Math.round(2 * fps)}><Audio src={staticFile(`sfx/${c.sfx}.wav`)} volume={dbToLinear(c.gain_db)} /></Sequence>))}
      {musicSrc && <Audio src={staticFile(musicSrc)} loop volume={(f) => duckVolume(f, voiceWindows, musicBase, musicBase * 0.3)} />}
      {captions && <KaraokeCaptions captions={captions} tokens={tokens} />}
    </AbsoluteFill>
  );
};
