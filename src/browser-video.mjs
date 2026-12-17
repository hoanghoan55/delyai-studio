import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { hasAudioStream } from './media-audio-mix.mjs';

const pending = new Map();
const pendingAudio = new Map();
let queue = Promise.resolve();
let audioQueue = Promise.resolve();

function resolveSafeProjectVideo(cfg, id, file) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || !file || !/^[a-zA-Z0-9_./ -]+$/.test(file) || file.startsWith('/') || file.split('/').some(p => p === '..' || !p) || !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file)) {
    throw new Error('Invalid project video path');
  }
  const projects = fs.realpathSync(cfg.projectsDir);
  const dir = fs.realpathSync(path.join(projects, id));
  const source = fs.realpathSync(path.join(dir, file));
  if (!dir.startsWith(projects + path.sep) || !source.startsWith(dir + path.sep) || !fs.statSync(source).isFile()) {
    throw new Error('Video must remain inside its project');
  }
  return { source, st: fs.statSync(source) };
}

/** Chromium distributions without H.264 use a local, cached VP9 proxy. Never change the source. */
export async function browserVideo(cfg, id, file) {
  const { source, st } = resolveSafeProjectVideo(cfg, id, file);
  const key = crypto.createHash('sha256').update(source + '|' + st.size + '|' + st.mtimeMs + '|vp9-v2').digest('hex');
  const cache = path.join(cfg.cacheDir, 'browser-video');
  fs.mkdirSync(cache, { recursive: true });
  const out = path.join(cache, key + '.webm');
  if (fs.existsSync(out) && fs.statSync(out).size) return out;
  if (!pending.has(out)) {
    const task = queue.catch(() => {}).then(async () => {
      const temp = path.join(cache, key + '.pending.webm');
      await new Promise((resolve, reject) => {
        const child = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-filter_threads', '1', '-threads', '1', '-i', source, '-map', '0:v:0', '-an', '-vf', "scale='min(1920,iw)':-2", '-c:v', 'libvpx-vp9', '-threads', '2', '-row-mt', '1', '-deadline', 'realtime', '-cpu-used', '8', '-crf', '18', '-b:v', '0', '-g', '12', temp], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
        let err = '';
        let settled = false;
        const done = e => { if (settled) return; settled = true; clearTimeout(timer); e ? reject(e) : resolve(); };
        const timer = setTimeout(() => { child.kill(); done(new Error('Video proxy conversion timed out')); }, 180000);
        child.stderr.on('data', d => { err = (err + d).slice(-3000); });
        child.on('error', done);
        child.on('close', code => done(code ? new Error('Video proxy FFmpeg failed: ' + err) : null));
      });
      fs.renameSync(temp, out);
      return out;
    });
    queue = task;
    pending.set(out, task);
    task.finally(() => pending.delete(out)).catch(() => {});
  }
  return pending.get(out);
}

/** Extract & cache 44.1kHz stereo PCM WAV for WebAudio clip playback when MP4 lacks native decode support. */
export async function browserAudio(cfg, id, file) {
  const { source, st } = resolveSafeProjectVideo(cfg, id, file);
  const key = crypto.createHash('sha256').update(source + '|' + st.size + '|' + st.mtimeMs + '|wav-44100-v1').digest('hex');
  const cache = path.join(cfg.cacheDir, 'browser-audio');
  fs.mkdirSync(cache, { recursive: true });
  const out = path.join(cache, key + '.wav');
  const silentMarker = path.join(cache, key + '.silent');
  if (fs.existsSync(silentMarker)) return null;
  if (fs.existsSync(out) && fs.statSync(out).size > 44) return out;
  if (!pendingAudio.has(key)) {
    const task = audioQueue.catch(() => {}).then(async () => {
      if (fs.existsSync(silentMarker)) return null;
      if (fs.existsSync(out) && fs.statSync(out).size > 44) return out;
      if (!hasAudioStream(cfg, source)) {
        fs.writeFileSync(silentMarker, '');
        return null;
      }
      const temp = path.join(cache, key + '.pending.wav');
      await new Promise((resolve, reject) => {
        const child = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '1', '-i', source, '-vn', '-map', '0:a:0', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', temp], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
        let err = '';
        let settled = false;
        const done = e => { if (settled) return; settled = true; clearTimeout(timer); e ? reject(e) : resolve(); };
        const timer = setTimeout(() => { child.kill(); done(new Error('Audio extraction timed out')); }, 60000);
        child.stderr.on('data', d => { err = (err + d).slice(-3000); });
        child.on('error', done);
        child.on('close', code => done(code ? new Error('Audio extract FFmpeg failed: ' + err) : null));
      });
      if (!fs.existsSync(temp) || fs.statSync(temp).size <= 44) {
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
        fs.writeFileSync(silentMarker, '');
        return null;
      }
      fs.renameSync(temp, out);
      return out;
    });
    audioQueue = task;
    pendingAudio.set(key, task);
    task.finally(() => pendingAudio.delete(key)).catch(() => {});
  }
  return pendingAudio.get(key);
}
