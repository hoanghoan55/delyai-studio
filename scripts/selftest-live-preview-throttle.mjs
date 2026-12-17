import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hasEnvKey = Object.prototype.hasOwnProperty.call(process.env, 'LIVE_CODE_PREVIEW_MS');
const prevEnv = hasEnvKey ? process.env.LIVE_CODE_PREVIEW_MS : undefined;

try {
  // 1. Config parsing & clamping for LIVE_CODE_PREVIEW_MS
  delete process.env.LIVE_CODE_PREVIEW_MS;
  assert.equal(loadConfig().liveCodePreviewIntervalMs, 3000, 'default liveCodePreviewIntervalMs must be 3000ms');

  process.env.LIVE_CODE_PREVIEW_MS = '0';
  assert.equal(loadConfig().liveCodePreviewIntervalMs, 0, '0 must disable mid-stream progressive emits');

  process.env.LIVE_CODE_PREVIEW_MS = '100';
  assert.equal(loadConfig().liveCodePreviewIntervalMs, 500, 'minimum liveCodePreviewIntervalMs clamp must be 500ms');

  process.env.LIVE_CODE_PREVIEW_MS = '99999';
  assert.equal(loadConfig().liveCodePreviewIntervalMs, 15000, 'maximum liveCodePreviewIntervalMs clamp must be 15000ms');

  process.env.LIVE_CODE_PREVIEW_MS = '2500';
  assert.equal(loadConfig().liveCodePreviewIntervalMs, 2500, 'valid value must parse as rounded milliseconds');
} finally {
  if (prevEnv === undefined) delete process.env.LIVE_CODE_PREVIEW_MS;
  else process.env.LIVE_CODE_PREVIEW_MS = prevEnv;
}

// 2. Backend emitProgressiveCode uses configurable throttle instead of hardcoded 900ms
const agentSrc = fs.readFileSync(path.join(ROOT, 'src/agent.mjs'), 'utf8');
assert.ok(agentSrc.includes('liveCodePreviewIntervalMs'), 'agent.mjs must read cfg.liveCodePreviewIntervalMs');
assert.ok(!agentSrc.includes('now - lastLiveEmitAt < 900'), 'agent.mjs must not hardcode 900ms progressive emit throttle');
assert.ok(agentSrc.includes('if (sig === lastLiveSig) return;'), 'agent.mjs must deduplicate identical progressive emits even on force');

// 3. Runtime hotUpdateCode supports staticSceneIndex, targetTime, and skipDraw
const runtimeSrc = fs.readFileSync(path.join(ROOT, 'web/runtime.js'), 'utf8');
assert.ok(/async hotUpdateCode\(code,\s*opts\s*=\s*\{\}\)/.test(runtimeSrc), 'runtime.js hotUpdateCode must accept opts');
assert.ok(runtimeSrc.includes('opts?.staticSceneIndex'), 'runtime.js hotUpdateCode must support staticSceneIndex');
assert.ok(runtimeSrc.includes('opts?.targetTime'), 'runtime.js hotUpdateCode must support targetTime');
assert.ok(runtimeSrc.includes('!opts?.skipDraw'), 'runtime.js hotUpdateCode must respect skipDraw');

// 4. Panel.jsx defaults live preview to static-first, throttles motion loop to >=250ms, and exposes toggle button
const panelSrc = fs.readFileSync(path.join(ROOT, 'web/src/Panel.jsx'), 'utf8');
assert.ok(panelSrc.includes("localStorage.getItem('motion-agent:live-preview-motion') === '1'"), 'Panel.jsx must default livePreviewMotion to false unless opted in');
assert.ok(!panelSrc.includes('now - lastDraw >= 90'), 'Panel.jsx must remove hardcoded 90ms (~11fps) RAF loop');
assert.ok(panelSrc.includes('if (!livePreviewMotion)'), 'Panel.jsx must gate RAF loop behind livePreviewMotion');
assert.ok(panelSrc.includes('now - lastDraw >= 250'), 'Panel.jsx opt-in motion loop must throttle draws to >=250ms');
assert.ok(panelSrc.includes('live-preview-mode-btn'), 'Panel.jsx must render .live-preview-mode-btn toggle inside LIVE CODE pill');

// 5. CSS enables clickability on .live-preview-mode-btn inside pointer-events:none pill
const editorCss = fs.readFileSync(path.join(ROOT, 'web/src/editor/studio-editor.css'), 'utf8');
assert.ok(
  /\.live-preview-mode-btn\s*\{[^}]*pointer-events\s*:\s*auto\b/s.test(editorCss),
  'studio-editor.css must set pointer-events:auto on .live-preview-mode-btn',
);
const editorialCss = fs.readFileSync(path.join(ROOT, 'web/src/editorial-studio.css'), 'utf8');
assert.ok(editorialCss.includes('.live-preview-mode-btn'), 'editorial-studio.css must style .live-preview-mode-btn');

console.log('selftest-live-preview-throttle: OK');
