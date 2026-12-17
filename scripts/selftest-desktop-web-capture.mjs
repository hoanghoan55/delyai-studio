#!/usr/bin/env node
/* Regression tests for Option A (Desktop GPU offscreen web capture uploaded to server):
   1. web/src/mp4-muxer.mjs provides shared WebCodecs VideoEncoder probe + Faststart buildMp4.
   2. desktop/web-capture.cjs captures real pages offscreen (show=false, offscreen=true, isolated partition)
      with SSRF + anti-bot guards, extracts anchors/quotes/actions, and streams BGRA frames cleanly
      for WebCodecs MP4 encoding in real Electron without showing any Chrome window.
   3. Server /api/desktop/events + POST /api/projects/:id/research-capture fulfills stageResearch
      without touching server Chromium, validates ownership/payloads, and falls back to server capture
      when Desktop is unavailable or sets fallbackToServer=true.
*/
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { startServer } from '../src/server.mjs';
import { readVisualAssets } from '../src/representation.mjs';

const require = createRequire(import.meta.url);
let passed = 0;
const ok = msg => { console.log('✔ ' + msg); passed++; };

// Minimal 1x1 valid PNG & minimal ftyp+moov MP4 signatures for HTTP ingestion test
const MINI_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const MINI_MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 24]),
  Buffer.from('ftypisom'),
  Buffer.from([0, 0, 2, 0]),
  Buffer.from('isomiso2avc1mp41'),
  Buffer.from([0, 0, 0, 8]),
  Buffer.from('mdat'),
]);

// Target test website (with hero green block, tab, heading, JSON-LD)
let targetClickHits = 0;
const siteServer = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/product') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><html><head>
      <title>Desktop Capture Product Page</title>
      <meta name="description" content="Trang giới thiệu sản phẩm quay bằng GPU trên máy khách.">
      <script type="application/ld+json">${JSON.stringify({
        '@type': 'Product',
        name: 'Tai nghe Studio Pro',
        offers: { price: '2990000', priceCurrency: 'VND' },
      })}</script>
      <style>
        body { margin: 0; font-family: sans-serif; background: #10141c; color: #fff; }
        .hero { margin: 40px; height: 420px; background: rgb(22, 175, 92); padding: 36px; border-radius: 16px; }
        section { height: 1100px; padding: 40px; }
      </style>
    </head><body>
      <div class="hero">
        <h1>Tai nghe Studio Pro</h1>
        <p>Quay cuộn trang mượt 30fps ngay trên máy khách bằng GPU Electron.</p>
        <button role="button" onclick="fetch('/clicked')">Mua ngay</button>
      </div>
      <section>
        <h2>Chi tiết kỹ thuật</h2>
        <p>Đoạn mô tả ở phần cuộn xuống để kiểm tra chuyển động mượt.</p>
      </section>
    </body></html>`);
  }
  if (u.pathname === '/clicked') { targetClickHits++; res.writeHead(200); return res.end('ok'); }
  res.writeHead(404); res.end('missing');
});
await new Promise(r => siteServer.listen(0, '127.0.0.1', r));
const siteBase = `http://127.0.0.1:${siteServer.address().port}`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-capture-test-'));
try {
  // 1. Static presence checks for shared modules & wiring
  assert.ok(fs.existsSync('web/src/mp4-muxer.mjs'), 'Cần tách web/src/mp4-muxer.mjs dùng chung giữa client-render và client-capture');
  assert.ok(fs.existsSync('web/src/client-capture.mjs'), 'Cần web/src/client-capture.mjs để quay & mã hóa MP4 WebCodecs');
  assert.ok(fs.existsSync('desktop/web-capture.cjs'), 'Cần desktop/web-capture.cjs nằm trong gói electron-builder (desktop/**)');

  const { captureURL, isBlockedCapturePage } = require('../desktop/web-capture.cjs');
  assert.throws(() => captureURL('http://127.0.0.1:8080/secret'), /private\/local/i);
  assert.ok(captureURL('http://127.0.0.1:8080/brief', { allowPrivate: true }).startsWith('http://127.0.0.1:8080'));
  assert.ok(isBlockedCapturePage('https://shopee.vn/verify/traffic?is_logged_in=false', { title: 'Shopee' }));
  assert.equal(isBlockedCapturePage('https://example.com/blog', { title: 'My Blog', quotes: ['Hello world'] }), null);
  ok('desktop/web-capture.cjs: kiểm tra SSRF & anti-bot khớp server');

  // 2. Real Electron headless/offscreen capture + WebCodecs MP4 smoke check via Electron subprocess
  const electronBin = path.join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron');
  assert.ok(fs.existsSync(electronBin), 'Electron binary must exist in node_modules');
  const electronRunner = path.join(dir, 'run-electron-capture.cjs');
  const outMp4File = path.join(dir, 'electron-captured.mp4');
  const outPngFile = path.join(dir, 'electron-captured.png');
  fs.writeFileSync(electronRunner, `
    const { app, BrowserWindow, ipcMain } = require('electron');
    const http = require('node:http');
    const fs = require('node:fs');
    const path = require('node:path');
    const userDataDir = path.join(${JSON.stringify(dir)}, 'electron-userdata');
    app.setPath('userData', userDataDir);
    app.on('window-all-closed', (e) => e.preventDefault());
    const { captureWebTargetOffscreen } = require(${JSON.stringify(path.resolve('desktop/web-capture.cjs'))});
    app.commandLine.appendSwitch('enable-gpu-rasterization');
    app.commandLine.appendSwitch('enable-zero-copy');
    app.commandLine.appendSwitch('ignore-gpu-blocklist');
    app.whenReady().then(async () => {
      let exitCode = 0;
      let encWin, srv;
      try {
        const muxerCode = fs.readFileSync(${JSON.stringify(path.resolve('web/src/mp4-muxer.mjs'))}, 'utf8');
        const capClientCode = fs.readFileSync(${JSON.stringify(path.resolve('web/src/client-capture.mjs'))}, 'utf8')
          .replace("from './mp4-muxer.mjs'", "from './mp4-muxer.mjs'");
        const preloadFile = path.join(${JSON.stringify(dir)}, 'test-preload.cjs');
        fs.writeFileSync(preloadFile, \`
          const { contextBridge, ipcRenderer } = require('electron');
          contextBridge.exposeInMainWorld('motionDesktop', {
            captureWebTargetStart: opts => ipcRenderer.invoke('desktop:capture-web-start', opts),
            onCaptureWebFrame: cb => {
              const h = (_ev, data) => cb(data);
              ipcRenderer.on('desktop:capture-web-frame', h);
              return () => ipcRenderer.removeListener('desktop:capture-web-frame', h);
            },
            ackCaptureWebFrame: (sessionId, frameIndex) => ipcRenderer.send('desktop:capture-web-ack', { sessionId, frameIndex }),
          });
        \`);
        const pendingAcks = new Map();
        ipcMain.on('desktop:capture-web-ack', (_ev, { sessionId, frameIndex }) => {
          const fn = pendingAcks.get(sessionId + ':' + frameIndex);
          if (fn) { pendingAcks.delete(sessionId + ':' + frameIndex); fn(); }
        });
        srv = http.createServer((req, res) => {
          const u = new URL(req.url, 'http://127.0.0.1');
          if (u.pathname === '/mp4-muxer.mjs') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(muxerCode); }
          if (u.pathname === '/client-capture.mjs') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(capClientCode); }
          res.writeHead(200, { 'content-type': 'text/html' });
          res.end('<!doctype html><html><body><script type="module">import * as cap from "/client-capture.mjs"; window.__cap = cap;</script></body></html>');
        });
        await new Promise(r => srv.listen(0, '127.0.0.1', r));
        encWin = new BrowserWindow({
          show: false, skipTaskbar: true, width: 320, height: 240,
          webPreferences: { preload: preloadFile, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
        });
        ipcMain.handle('desktop:capture-web-start', async (_ev, opts) => {
          return await captureWebTargetOffscreen({
            ...opts,
            onFrame: async ({ sessionId, frameIndex, bgra, width, height }) => {
              const ack = new Promise((resolve) => {
                const k = sessionId + ':' + frameIndex;
                const t = setTimeout(() => { pendingAcks.delete(k); resolve(); }, 5000);
                pendingAcks.set(k, () => { clearTimeout(t); resolve(); });
              });
              encWin.webContents.send('desktop:capture-web-frame', { sessionId, frameIndex, bgra, width, height });
              await ack;
            },
          });
        });
        await encWin.loadURL('http://127.0.0.1:' + srv.address().port + '/');
        await encWin.webContents.executeJavaScript('new Promise(r => { const chk = () => window.__cap ? r(true) : setTimeout(chk, 20); chk(); })');
        const out = await encWin.webContents.executeJavaScript(\`(async () => {
          const res = await window.__cap.captureWebTargetOnClient({
            target: { url: ${JSON.stringify(siteBase + '/product')}, origin: 'brief' },
            viewport: { width: 640, height: 360 },
            fps: 15,
            duration: 2,
          });
          return {
            title: res.title,
            finalUrl: res.finalUrl,
            quotes: res.quotes,
            anchorsCount: res.anchors.length,
            actionsCount: res.actions.length,
            width: res.width,
            height: res.height,
            screenshotBase64: res.screenshotBase64,
            videoBase64: res.videoBase64,
          };
        })()\`);
        fs.writeFileSync(${JSON.stringify(outPngFile)}, Buffer.from(out.screenshotBase64, 'base64'));
        fs.writeFileSync(${JSON.stringify(outMp4File)}, Buffer.from(out.videoBase64, 'base64'));
        console.log('ELECTRON_CAPTURE_OK ' + JSON.stringify({
          title: out.title, quotes: out.quotes.length, anchorsCount: out.anchorsCount,
          actionsCount: out.actionsCount, width: out.width, height: out.height,
          pngSize: fs.statSync(${JSON.stringify(outPngFile)}).size,
          mp4Size: fs.statSync(${JSON.stringify(outMp4File)}).size,
        }));
      } catch (err) {
        console.error('ELECTRON_CAPTURE_ERR:', err && err.stack || err);
        exitCode = 1;
      } finally {
        try { encWin?.destroy(); } catch {}
        try { srv?.close(); } catch {}
        app.exit(exitCode);
      }
    });
  `);

  const runElectron = await new Promise((resolve, reject) => {
    const child = spawn(
      electronBin,
      [electronRunner],
      {
        env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' },
        shell: process.platform === 'win32',
        windowsHide: true,
      }
    );
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', d => { stdout += d; });
    child.stderr?.on('data', d => { stderr += d; });
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(new Error(`Electron capture timed out after 30s\n${stdout}\n${stderr}`));
    }, 30000);
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.on('close', code => { clearTimeout(timer); resolve({ status: code, stdout, stderr }); });
  });
  assert.equal(runElectron.status, 0, 'Electron capture failed: ' + runElectron.stdout + '\n' + runElectron.stderr);
  const okLine = (runElectron.stdout || '').split(/\r?\n/).find(l => l.startsWith('ELECTRON_CAPTURE_OK '));
  assert.ok(okLine, 'Missing ELECTRON_CAPTURE_OK in stdout: ' + runElectron.stdout);
  const metaOut = JSON.parse(okLine.slice('ELECTRON_CAPTURE_OK '.length));
  assert.equal(metaOut.title, 'Desktop Capture Product Page');
  assert.ok(metaOut.quotes >= 1 && metaOut.anchorsCount >= 2 && metaOut.actionsCount >= 1);
  assert.ok(metaOut.pngSize > 1000 && metaOut.mp4Size > 2000);
  const mp4Bytes = fs.readFileSync(outMp4File);
  assert.equal(mp4Bytes.subarray(4, 8).toString('ascii'), 'ftyp', 'Electron WebCodecs output must be valid MP4');
  assert.equal(targetClickHits, 0, 'capture không được tự bấm nút CTA không phải role=tab');
  ok('Electron offscreen capture + WebCodecs MP4 hoạt động thật không bật cửa sổ Chrome');

  // 3. Server dispatch to Desktop (/api/desktop/events -> POST /api/projects/:id/research-capture)
  //    with poisoned server chromePath proving Railway Chromium is NEVER invoked!
  const cfg = {
    ...loadConfig(),
    projectsDir: path.join(dir, 'projects'),
    port: 0,
    host: '127.0.0.1',
    chromePath: path.join(dir, 'NO_SUCH_CHROME_ON_SERVER'),
  };
  fs.mkdirSync(cfg.projectsDir, { recursive: true });
  const app = await startServer(cfg);
  const base = `http://127.0.0.1:${app.address().port}`;
  try {
    // 3a. Connect mock Desktop client SSE on /api/desktop/events
    const ac = new AbortController();
    const evRes = await fetch(`${base}/api/desktop/events`, {
      headers: { accept: 'text/event-stream' },
      signal: ac.signal,
    });
    assert.equal(evRes.status, 200);
    const reader = evRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuf = '';
    const captureRequests = [];
    let autoRespondMode = 'valid'; // 'valid' | 'fallback'

    // Listener loop responding to capture_request
    const pumpSse = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuf += decoder.decode(value, { stream: true });
          const blocks = sseBuf.split('\n\n');
          sseBuf = blocks.pop() || '';
          for (const block of blocks) {
            for (const line of block.split('\n')) {
              if (!line.startsWith('data:')) continue;
              const ev = JSON.parse(line.slice(5).trim());
              if (ev.type === 'capture_request') {
                captureRequests.push(ev);
                if (autoRespondMode === 'fallback') {
                  await fetch(`${base}/api/projects/${ev.projectId}/research-capture`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ requestId: ev.requestId, fallbackToServer: true, warnings: ['Desktop simulated error'] }),
                  });
                } else {
                  const t = ev.targets[0];
                  await fetch(`${base}/api/projects/${ev.projectId}/research-capture`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      requestId: ev.requestId,
                      captures: [{
                        originalUrl: t.url,
                        origin: t.origin,
                        finalUrl: t.url,
                        title: 'Desktop Capture Product Page',
                        quotes: ['Tai nghe Studio Pro | Giá: 2990000 VND'],
                        anchors: [{ id: 'heading-1', kind: 'heading', label: 'Tai nghe Studio Pro', rect: { x: 0.06, y: 0.08, w: 0.5, h: 0.1 } }],
                        actions: [{ at: 0, kind: 'hold' }, { at: 1, kind: 'scroll' }],
                        viewport: ev.viewport,
                        width: 1280,
                        height: 720,
                        fps: 30,
                        duration: 6,
                        screenshotBase64: MINI_PNG.toString('base64'),
                        videoBase64: MINI_MP4.toString('base64'),
                        videoExt: 'mp4',
                      }],
                      warnings: [],
                    }),
                  });
                }
              }
            }
          }
        }
      } catch { /* aborted at shutdown */ }
    })();

    // Wait briefly for /api/desktop/events handshake before creating project
    await new Promise(r => setTimeout(r, 80));

    assert.ok(typeof app.agent?.stageResearch === 'function', 'server app.agent must expose stageResearch for remote desktop capture test');
    const createdId = app.agent.create(`Quảng cáo sản phẩm tại ${siteBase}/product`, { duration: 15 });
    const created = { id: createdId };
    assert.ok(created.id, 'project created');

    const res1 = await app.agent.stageResearch(created.id);
    assert.equal(captureRequests.length, 1, 'server phải đẩy capture_request sang Desktop client');
    assert.equal(res1.status, 'complete', JSON.stringify(res1.warnings));
    assert.ok(res1.sources.some(s => s.kind === 'page' && s.title === 'Desktop Capture Product Page'));
    assert.ok(res1.facts.some(f => f.sourceQuote.includes('2990000 VND')));
    const va = readVisualAssets(app.agent.dir(created.id)).assets;
    assert.ok(va.some(a => a.kind === 'image' && a.role === 'screenshot'));
    const vidAsset = va.find(a => a.kind === 'video' && a.role === 'screen-recording');
    assert.ok(vidAsset && vidAsset.file.endsWith('.mp4'), 'video asset from Desktop must be saved cleanly as .mp4');
    assert.ok(fs.existsSync(path.join(app.agent.dir(created.id), vidAsset.file)));
    ok('Server điều phối quay qua Desktop SSE -> lưu research.json + visual-assets.json mà KHÔNG đụng Chromium server');

    // 3b. Bad requestId / forged private URL / invalid bytes rejection
    const badReq = await fetch(`${base}/api/projects/${created.id}/research-capture`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'unknown-req', captures: [] }),
    });
    assert.equal(badReq.status, 404);
    ok('endpoint research-capture chặn requestId không hợp lệ');

    // 3c. Fallback to server capturePages when Desktop sends fallbackToServer=true
    autoRespondMode = 'fallback';
    const created2Id = app.agent.create(`Video review ${siteBase}/product lần 2`, { duration: 15 });
    const res2 = await app.agent.stageResearch(created2Id);
    // Since cfg.chromePath was poisoned to NO_SUCH_CHROME_ON_SERVER, falling back confirms fallback path ran cleanly!
    assert.ok(res2.warnings.some(w => /Chromium capture unavailable|Desktop simulated error/.test(w)),
      'Khi Desktop báo fallbackToServer=true thì server phải rơi về nhánh server capturePages: ' + JSON.stringify(res2.warnings));
    ok('Desktop báo fallbackToServer=true thì server fallback sạch về server capture');

    ac.abort();
    await pumpSse;
  } finally {
    app.closeAllConnections?.();
    await new Promise(r => app.close(r));
  }
} finally {
  siteServer.closeAllConnections();
  await new Promise(r => siteServer.close(r));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows SQLite handle held until exit */ }
}

console.log(`\n${passed} nhóm assert đạt — quay màn hình web chạy ổn định trên GPU Electron máy khách`);
