import React from 'react';
import {Composition} from 'remotion';
import {Video, type VideoProps, type Script, type Timeline} from './Video';
import script from './data/script.json';
import timeline from './data/timeline.json';

const defaultProps: VideoProps = {script: script as unknown as Script, timeline: timeline as unknown as Timeline};

/** Độ dài, fps lấy từ timeline.json (do cue_sheet.py tạo từ độ dài giọng đọc THẬT) -> video luôn khít với giọng. */
export const RemotionRoot: React.FC = () => (
  <Composition id="Video" component={Video} width={1080} height={1920} fps={timeline.fps} durationInFrames={timeline.total_frames} defaultProps={defaultProps}
    calculateMetadata={async ({props}) => ({durationInFrames: props.timeline.total_frames, fps: props.timeline.fps})} />
);
