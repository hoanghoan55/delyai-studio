import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';
import { health, listVoices, ensureVoice, synthesize, synthesizeAll, TTSError } from '../src/tts.mjs';
import { parseWav } from '../src/wav.mjs';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url + '/health');
      if (r.ok) return await r.json();
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for Modal TTS ASGI test server');
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'modal-tts-test-'));
const port = await freePort();
const py = `
import math, threading
import numpy as np
import uvicorn
import tools.modal_vieneu_tts as mod

class FakeEngine:
    sample_rate = 48000
    backend = "onnx"
    def list_preset_voices(self):
        return [("Trúc Ly — Nữ miền Bắc", "Trúc Ly"), ("Phạm Tuyên — Nam miền Bắc", "Phạm Tuyên")]
    def infer(self, text, voice=None):
        n = int(self.sample_rate * 0.45)
        t = np.arange(n, dtype=np.float32) / self.sample_rate
        return 0.2 * np.sin(2.0 * math.pi * 220.0 * t).astype(np.float32)

eng = FakeEngine()
voices, resolve_map, default_voice = mod._build_voice_catalog(eng, "Trúc Ly")
state = {
    "engine": eng,
    "lock": threading.Lock(),
    "voices": voices,
    "resolve": resolve_map,
    "default_voice": default_voice,
    "profile": "cpu_turbo",
    "backend": "onnx",
    "precision": "fp32",
    "device": "cpu",
}
app = mod.create_web_app(get_state=lambda: state)
uvicorn.run(app, host="127.0.0.1", port=${port}, log_level="warning")
`;

const child = spawn('python', ['-m', 'py_compile', 'tools/modal_vieneu_tts.py'], { stdio: 'inherit' });
await new Promise((resolve, reject) => child.on('exit', c => (c === 0 ? resolve() : reject(new Error('py_compile failed')))));

// Verify fail-closed 503 when server secret is unconfigured
const failClosedCheck = spawn('python', ['-c', `
import threading
from fastapi.testclient import TestClient
import tools.modal_vieneu_tts as mod
class Dummy:
    sample_rate = 48000
    backend = "onnx"
    def list_preset_voices(self): return [("Trúc Ly", "Trúc Ly")]
    def infer(self, text, voice=None): return [0.1] * 4800
eng = Dummy()
voices, resolve_map, default_voice = mod._build_voice_catalog(eng, "Trúc Ly")
state = {"engine": eng, "lock": threading.Lock(), "voices": voices, "resolve": resolve_map, "default_voice": default_voice, "profile": "cpu_turbo", "backend": "onnx", "precision": "fp32", "device": "cpu"}
client = TestClient(mod.create_web_app(get_state=lambda: state))
assert client.get("/health").status_code == 200
r = client.get("/v1/voices", headers={"x-api-key": "anything"})
assert r.status_code == 503, f"expected 503 fail-closed, got {r.status_code}"
`], {
  env: { ...process.env, TTS_KEY: '', TTS_API_KEY: '', API_KEY: '', ALLOW_UNAUTHENTICATED_TTS: '' },
  stdio: 'inherit',
});
await new Promise((resolve, reject) => failClosedCheck.on('exit', c => (c === 0 ? resolve() : reject(new Error('fail-closed check failed')))));

const srv = spawn('python', ['-c', py], {
  env: { ...process.env, TTS_KEY: 'secret-modal-key-123', TTS_API_KEY: '', API_KEY: '', ALLOW_UNAUTHENTICATED_TTS: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stderr = '';
srv.stderr.on('data', d => { stderr += d.toString(); });

try {
  const baseUrl = `http://127.0.0.1:${port}`;
  const h0 = await waitForHealth(baseUrl);
  assert.equal(h0.ok, true);
  assert.equal(h0.profile, 'cpu_turbo');

  // Isolate env vars so host machine TTS_* env doesn't shadow MOTION_ENV
  const envFile = path.join(root, '.env');
  fs.writeFileSync(envFile, [
    `TTS_URL=${baseUrl}`,
    'TTS_KEY=secret-modal-key-123',
    'TTS_VOICE_ID=',
    'TTS_VOICE_NAME=motion_agent_voice',
    'TTS_CONCURRENCY=1',
    `TTS_VIENEU_URL=${baseUrl}`,
    'TTS_VIENEU_KEY=secret-modal-key-123',
    'PIPELINE_SPEECH_REUSE=1',
  ].join('\n'));
  const keys = ['MOTION_ENV', 'TTS_URL', 'TTS_KEY', 'TTS_VOICE_ID', 'TTS_VOICE_NAME', 'TTS_CONCURRENCY', 'TTS_VIENEU_URL', 'TTS_VIENEU_KEY', 'PIPELINE_SPEECH_REUSE'];
  const savedEnv = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  process.env.MOTION_ENV = envFile;
  let cfg;
  try {
    cfg = loadConfig({ projectsDir: root });
  } finally {
    for (const k of keys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  }
  assert.equal(cfg.tts.url, baseUrl);
  assert.equal(cfg.tts.concurrency, 1);
  assert.equal(cfg.ttsProviders.vieneu.key, 'secret-modal-key-123');
  assert.equal(cfg.pipelineOptimization.speechReuse, true);

  // /health open, /v1/* rejects missing/wrong API key
  const h = await health({ tts: { ...cfg.tts, key: '' } });
  assert.equal(h.ok, true);
  await assert.rejects(listVoices({ ...cfg, tts: { ...cfg.tts, key: 'wrong' } }), e => e instanceof TTSError && e.status === 401);

  // /v1/voices + alias motion_agent_voice + NFD/NFC voice resolution
  const vs = await listVoices(cfg);
  assert.equal(vs[0].voice_id, 'motion_agent_voice');
  const picked = await ensureVoice(cfg);
  assert.equal(picked, 'motion_agent_voice');

  // Synthesize via alias and via NFD Unicode voice name
  const r1 = await synthesize(cfg, 'motion_agent_voice', 'Xin chào từ Modal serverless.');
  const w1 = parseWav(r1.wav);
  assert.ok(w1 && w1.sr === 48000 && w1.samples.length > 0);

  const nfdVoice = 'Trúc Ly'.normalize('NFD');
  const r2 = await synthesize(cfg, nfdVoice, 'Kiểm tra Unicode NFD.');
  assert.ok(parseWav(r2.wav)?.sr === 48000);

  // Unknown voice returns 404 (not 500)
  await assert.rejects(synthesize(cfg, 'nonexistent_voice_xyz', 'Test'), e => e instanceof TTSError && e.status === 404);

  // Empty text returns 400
  const emptyRes = await fetch(baseUrl + '/v1/text-to-speech/motion_agent_voice', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': 'secret-modal-key-123' },
    body: JSON.stringify({ text: '   ' }),
  });
  assert.equal(emptyRes.status, 400);

  // OpenAI fallback endpoint /v1/audio/speech
  const oai = await fetch(baseUrl + '/v1/audio/speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': 'secret-modal-key-123' },
    body: JSON.stringify({ model: 'tts-1', input: 'Thử endpoint OpenAI.', voice: 'motion_agent_voice' }),
  });
  assert.equal(oai.status, 200);
  assert.ok(parseWav(Buffer.from(await oai.arrayBuffer()))?.sr === 48000);

  // synthesizeAll with speech reuse and local cache
  const voDir = path.join(root, 'proj', 'vo');
  const cacheDir = path.join(root, 'cache');
  const out1 = await synthesizeAll(cfg, picked, [{ say: 'Câu một.' }, { say: 'Câu hai.' }], voDir, { cacheDir });
  assert.equal(out1.length, 2);
  assert.equal(out1[0].cached, false);
  const out2 = await synthesizeAll(cfg, picked, [{ say: 'Câu một.' }, { say: 'Câu hai.' }], voDir, { cacheDir });
  assert.equal(out2[0].cached, true);
  assert.equal(out2[1].cached, true);

  console.log('modal TTS contract: PASS (fail-closed 503, auth 401, /health, /v1/voices, alias, NFD Unicode, WAV 48kHz, /v1/audio/speech, speechReuse)');
} catch (err) {
  console.error('Server stderr:', stderr);
  throw err;
} finally {
  srv.kill();
  fs.rmSync(root, { recursive: true, force: true });
}
