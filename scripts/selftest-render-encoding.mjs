import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { renderProject } from '../src/render.mjs';

const cacheRoot = path.resolve(ROOT, '.cache');
fs.mkdirSync(cacheRoot, { recursive: true });
const testDir = fs.mkdtempSync(path.join(cacheRoot, 'render-encoding-'));
const dir = path.join(testDir, 'probe'); fs.mkdirSync(dir);
const cfg = loadConfig({ projectsDir: testDir, ffmpegThreads: 2 });
const project = `const PROJECT={title:'Encoder control',font:'Geist',bpm:100,dur:.4,fps:30,captions:false,motion:{version:3}};
const SS=[0],VO=[];
function s1(t){bg('#243447');ctx.fillStyle='#c0e5d0';ctx.fillRect(10+t*100,30,50,50);}
const SCENES=[{dur:.4,draw:s1}];function score(K){}`;
fs.writeFileSync(path.join(dir, 'project.js'), project);
let passed = 0;
const pass = message => { passed++; console.log('✔ ' + message); };
try {
  for (const threads of [0, -1, 1.5, 17, NaN]) {
    await assert.rejects(renderProject(cfg, 'probe', { threads }), /FFMPEG_THREADS\/threads/);
  }
  pass('Từ chối số luồng không hợp lệ trước khi mở browser/encoder');
  const result = await renderProject(cfg, 'probe', { width: 320, height: 180, noTimeline: true, loudnorm: false });
  assert.equal(result.threads, 2); assert.equal(result.frames, 12); assert.ok(result.size > 0);
  assert.deepEqual(result.errors, []);
  const log = fs.readFileSync(path.join(dir, 'render-ffmpeg.log'), 'utf8');
  const invocation = JSON.parse(log.slice(0, log.indexOf('\n\n')));
  assert.equal(invocation.args[invocation.args.indexOf('-threads:v') + 1], '2');
  assert.equal(invocation.args[invocation.args.indexOf('-filter_threads') + 1], '1');
  assert.equal(invocation.args[invocation.args.indexOf('-threads') + 1], '1');
  assert.equal(invocation.args[invocation.args.indexOf('-crf') + 1], '18');
  assert.equal(invocation.args[invocation.args.indexOf('-preset') + 1], 'medium');
  const probe = spawnSync(cfg.ffmpeg.replace(/ffmpeg(?:\.exe)?$/, 'ffprobe'), ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,pix_fmt', '-of', 'json', result.out], { encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr);
  const video = JSON.parse(probe.stdout).streams.find(s => s.codec_type === 'video');
  assert.equal(video.codec_name, 'h264'); assert.equal(video.pix_fmt, 'yuv420p');
  assert.equal(video.width, 320); assert.equal(video.height, 180);
  assert.equal(video.nb_read_frames, '12'); assert.equal(video.r_frame_rate, '30/1');
  pass('MP4 thật đủ frame, H.264/yuv420p; giới hạn decoder/filter/encoder, giữ CRF và preset');
  await assert.rejects(renderProject(cfg, 'probe', { width: 321, height: 181, noTimeline: true, loudnorm: false }), error => {
    assert.match(error.message, /not divisible by 2/);
    assert.match(error.message, /render-ffmpeg\.log/);
    return true;
  });
  assert.match(fs.readFileSync(path.join(dir, 'render-ffmpeg.log'), 'utf8'), /not divisible by 2/);
  pass('Lỗi encoder giữ dòng nguyên nhân gốc và lưu stderr đầy đủ, thoát thay vì treo pipe');
} finally {
  if (!path.resolve(testDir).startsWith(cacheRoot + path.sep)) throw new Error('Unsafe test cleanup path');
  fs.rmSync(testDir, { recursive: true, force: true });
}
console.log(`\n${passed} kiểm thử render encoding đạt.`);
