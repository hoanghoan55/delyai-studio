import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { resolveVieNeuTarget } from '../src/vieneu-voices.mjs';
import { synthesize } from '../src/tts.mjs';
import { encodeWav } from '../src/wav.mjs';
import { Agent } from '../src/agent.mjs';
import { startServer } from '../src/server.mjs';

const ENV_KEYS = [
  'MOTION_ENV',
  'TTS_URL',
  'TTS_KEY',
  'TTS_VOICE_ID',
  'TTS_VOICE_NAME',
  'TTS_VIENEU_URL',
  'TTS_VIENEU_KEY',
  'TTS_VIENEU_VOICE_ID',
  'TTS_VIENEU_VOICE_NAME',
  'TTS_PROVIDER',
  'MOCK_AGENT',
];

function saveEnv() {
  const snap = {};
  for (const k of ENV_KEYS) snap[k] = process.env[k];
  return snap;
}

function restoreEnv(snap) {
  for (const k of ENV_KEYS) {
    if (snap[k] === undefined) delete process.env[k];
    else process.env[k] = snap[k];
  }
}

function loadWithEnvLines(lines) {
  const snap = saveEnv();
  const envFile = path.join(os.tmpdir(), `motion-tts-sync-${process.pid}-${Math.random().toString(36).slice(2)}.env`);
  fs.writeFileSync(envFile, lines.join('\n'));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.MOTION_ENV = envFile;
  try {
    return loadConfig();
  } finally {
    restoreEnv(snap);
    fs.rmSync(envFile, { force: true });
  }
}

function makeToneWav() {
  const sr = 16000;
  const n = Math.floor(sr * 0.4);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / sr);
  return encodeWav(a, sr);
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-tts-sync-root-'));

try {
  // 1. Config consistency & dead/loopback alignment
  {
    const c1 = loadWithEnvLines([
      'TTS_URL=https://vietts.delyai.site',
      'TTS_KEY=',
      'TTS_VIENEU_URL=https://mock-modal.example.run',
      'TTS_VIENEU_KEY=  k-modal\t ',
    ]);
    assert.equal(c1.tts.url, 'https://mock-modal.example.run', 'Dead delyai.site TTS_URL must fall back to remote TTS_VIENEU_URL');
    assert.equal(c1.ttsProviders.vieneu?.url, 'https://mock-modal.example.run');
    assert.equal(c1.tts.key, 'k-modal', 'cfg.tts.key must inherit trimmed TTS_VIENEU_KEY when aligned to VieNeu');
    assert.equal(c1.ttsProviders.vieneu?.key, 'k-modal', 'ttsProviders.vieneu.key must be trimmed');
    assert.equal(resolveVieNeuTarget(c1)?.tts?.url, 'https://mock-modal.example.run');

    const c2 = loadWithEnvLines([
      'TTS_URL=http://127.0.0.1:8123',
      'TTS_KEY=',
      'TTS_VIENEU_URL=https://mock-modal.example.run',
      'TTS_VIENEU_KEY=k-modal',
    ]);
    assert.equal(c2.tts.url, 'https://mock-modal.example.run', 'Default loopback TTS_URL must not split-brain against remote TTS_VIENEU_URL');
    assert.equal(c2.tts.key, 'k-modal');

    const c3 = loadWithEnvLines([
      'TTS_URL=https://mock-modal.example.run',
      'TTS_KEY=k-modal',
      'TTS_VIENEU_URL=http://127.0.0.1:8123',
    ]);
    assert.equal(c3.tts.url, 'https://mock-modal.example.run');
    assert.equal(c3.ttsProviders.vieneu?.url, 'https://mock-modal.example.run', 'Stale default :8123 TTS_VIENEU_URL must follow remote TTS_URL');

    const c4 = loadWithEnvLines([
      'TTS_URL=http://127.0.0.1:19001',
      'TTS_VIENEU_URL=http://127.0.0.1:19002',
    ]);
    assert.equal(c4.tts.url, 'http://127.0.0.1:19001');
    assert.equal(c4.ttsProviders.vieneu?.url, 'http://127.0.0.1:19002', 'Explicit distinct non-default ports stay distinct');

    assert.equal(
      resolveVieNeuTarget({
        tts: { url: 'https://vietts.delyai.site' },
        ttsProviders: { vieneu: { id: 'vieneu', label: 'VieNeu', url: 'https://vietts.delyai.site' } },
      }),
      null,
      'resolveVieNeuTarget must also reject dead delyai.site on pv.url',
    );
  }

  // 2. synthesize retries mid-body socket drops & trims key header
  {
    const wavBytes = makeToneWav();
    let attempts = 0;
    let seenKey = '';
    const srv = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url.startsWith('/v1/text-to-speech/')) {
        attempts++;
        seenKey = String(req.headers['x-api-key'] || '');
        if (attempts === 1) {
          res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': String(wavBytes.length) });
          res.write(wavBytes.subarray(0, 16));
          setTimeout(() => req.socket.destroy(), 10);
          return;
        }
        res.writeHead(200, { 'content-type': 'audio/wav' });
        return res.end(wavBytes);
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    try {
      const url = `http://127.0.0.1:${srv.address().port}`;
      const r = await synthesize({ tts: { url, key: ' k-trim\t ', language: 'vi', speed: 1 } }, 'Trúc Ly', 'Xin chào cả nhà');
      assert.equal(seenKey, 'k-trim');
      assert.equal(attempts, 2, 'Mid-body socket drop must retry inside req() and succeed on retry');
      assert.ok(Buffer.isBuffer(r.wav) && r.wav.length >= wavBytes.length);
    } finally {
      srv.close();
      srv.closeAllConnections?.();
    }
  }

  // 3. Server persistence + UI state.mjs + Story Dashboard / Resume flow
  {
    const wavBytes = makeToneWav();
    const hits = [];
    const ttsSrv = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && u.pathname === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, voices: 1, default_voice: 'Trúc Ly' }));
      }
      if (req.method === 'GET' && u.pathname === '/v1/voices') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ voices: [{ voice_id: 'Trúc Ly', name: 'Trúc Ly' }] }));
      }
      if (req.method === 'POST' && u.pathname.startsWith('/v1/text-to-speech/')) {
        hits.push(decodeURIComponent(u.pathname));
        res.writeHead(200, { 'content-type': 'audio/wav' });
        return res.end(wavBytes);
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise(r => ttsSrv.listen(0, '127.0.0.1', r));
    const mockTtsUrl = `http://127.0.0.1:${ttsSrv.address().port}`;

    const baseCfg = loadWithEnvLines([
      'TTS_URL=https://vietts.delyai.site',
      `TTS_VIENEU_URL=${mockTtsUrl}`,
      'TTS_VIENEU_KEY=k-live',
    ]);
    const srvCfg = {
      ...baseCfg,
      port: 0,
      host: '127.0.0.1',
      projectsDir: path.join(tmpRoot, 'projects'),
      cacheDir: path.join(tmpRoot, 'cache'),
      auth: { ...baseCfg.auth, mode: 'none' },
    };
    const appSrv = await startServer(srvCfg);
    const port = appSrv.address().port;
    const origFetch = globalThis.fetch;

    try {
      globalThis.fetch = (input, init) => {
        if (typeof input === 'string' && input.startsWith('/')) {
          return origFetch(`http://127.0.0.1:${port}${input}`, init);
        }
        return origFetch(input, init);
      };

      const agent = new Agent(srvCfg, { log: () => {} });
      const pid = agent.create('Kiểm tra đồng bộ giọng Trúc Ly', { duration: 15, language: 'vi' });
      fs.writeFileSync(
        path.join(agent.dir(pid), 'storyboard.json'),
        JSON.stringify({ title: 'Test', scenes: [{ name: 'Cảnh 1', lines: [{ text: 'Xin chào các bạn hôm nay.' }] }] }),
      );
      agent.saveMeta(pid, { status: 'awaiting_input', awaiting: { reason: 'story_approval', at: new Date().toISOString() } });

      const { setS, pickVoiceSelection, buildTtsSelectionPayload } = await import('../web/src/state.mjs');
      setS({
        id: pid,
        busy: false,
        meta: agent.meta(pid),
        ttsProviders: [{ id: 'vieneu', label: 'VieNeu' }],
        ttsVoices: [{ id: 'Trúc Ly', name: 'Trúc Ly', description: 'Nữ · Bắc · Phong cách tự nhiên' }],
        defaultTtsVoice: 'Trúc Ly',
        ttsProviderSel: '',
        ttsVoiceSel: '',
        chat: [],
      });

      await pickVoiceSelection('Trúc Ly');
      const afterPick = agent.meta(pid);
      assert.equal(afterPick.tts?.provider, 'vieneu', 'pickVoiceSelection must persist tts.provider on server meta.json');
      assert.equal(afterPick.tts?.voiceId, 'Trúc Ly', 'pickVoiceSelection must persist tts.voiceId=Trúc Ly on server meta.json');
      assert.equal(afterPick.noTts, false);

      await pickVoiceSelection('none');
      assert.equal(agent.meta(pid).noTts, true, 'Switching to none must persist noTts=true on server');

      await pickVoiceSelection('Trúc Ly');
      const payload = buildTtsSelectionPayload();
      assert.equal(payload.ttsProvider, 'vieneu');
      assert.equal(payload.ttsVoiceId, 'Trúc Ly');
      assert.equal(payload.noTts, false);

      // Now simulate project meta somehow out of sync (noTts=true) when calling /resume with selected payload
      agent.saveMeta(pid, { noTts: true, tts: null });
      const resResp = await origFetch(`http://127.0.0.1:${port}/api/projects/${encodeURIComponent(pid)}/resume`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ from: 'tts', ...payload }),
      });
      assert.equal(resResp.status, 202, 'resume endpoint must return 202');
      const afterResume = agent.meta(pid);
      assert.equal(afterResume.tts?.voiceId, 'Trúc Ly', '/resume must persist selected voice before running pipeline');
      assert.equal(afterResume.noTts, false, '/resume must clear noTts when voice selected');

      // Wait briefly for stageVoice inside resume job or invoke stageVoice once job settles
      const t0 = Date.now();
      while (Date.now() - t0 < 5000 && hits.length === 0) {
        await new Promise(r => setTimeout(r, 80));
      }
      if (hits.length === 0) {
        await agent.stageVoice(pid);
      }
      assert.ok(hits.some(p => p.includes('/v1/text-to-speech/Trúc Ly')), 'stageVoice must synthesize using Trúc Ly on configured server: ' + JSON.stringify(hits));

      const panelSrc = fs.readFileSync(path.join(process.cwd(), 'web/src/Panel.jsx'), 'utf8');
      assert.match(panelSrc, /buildTtsSelectionPayload/, 'Panel.jsx must pass buildTtsSelectionPayload when resuming from tts');
      await origFetch(`http://127.0.0.1:${port}/api/projects/${encodeURIComponent(pid)}/cancel`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
      const tWait = Date.now();
      while (Date.now() - tWait < 5000) {
        const st = await origFetch(`http://127.0.0.1:${port}/api/projects/${encodeURIComponent(pid)}`).then(r => r.json()).catch(() => null);
        if (!st || !st.running) break;
        await new Promise(r => setTimeout(r, 80));
      }
    } finally {
      globalThis.fetch = origFetch;
      appSrv.close();
      appSrv.closeAllConnections?.();
      ttsSrv.close();
      ttsSrv.closeAllConnections?.();
    }
  }

  console.log('TTS pipeline sync selftest: PASS');
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* Windows SQLite handle held until exit */ }
}
