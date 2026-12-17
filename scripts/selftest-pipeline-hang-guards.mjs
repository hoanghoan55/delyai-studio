#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT } from '../src/config.mjs';
import { chat } from '../src/llm.mjs';
import { createCompatibleFetch } from '../src/llm-compat.mjs';
import { enrichProjectAssets } from '../src/media-vision.mjs';
import { updateStreamSteps } from '../web/src/state.mjs';

let passed = 0;
const ok = (msg) => {
  passed++;
  console.log('✔ ' + msg);
};

let handler = null;
const server = http.createServer(async (req, res) => {
  for await (const _ of req) { /* drain */ }
  if (!handler) {
    res.writeHead(500);
    res.end('no handler');
    return;
  }
  await handler(req, res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const tmpDir = fs.mkdtempSync(path.join(ROOT, '.cache/hang-guards-'));

try {
  // 1. chat() keeps idle timer alive on raw SSE keep-alive comments/pings
  {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      let ticks = 0;
      const iv = setInterval(() => {
        if (res.destroyed) { clearInterval(iv); return; }
        ticks++;
        if (ticks <= 4) {
          res.write(': keep-alive\n\n');
          return;
        }
        clearInterval(iv);
        res.write(`data: ${JSON.stringify({ id: 'ka1', choices: [{ index: 0, delta: { content: 'ok keepalive' }, finish_reason: 'stop' }] })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }, 30);
    };

    const res = await chat(
      { router: { url: baseUrl, key: 'k', model: 'm', maxTokens: 200, temperature: 0.7, idleTimeoutMs: 70, callTimeoutMs: 1000 } },
      { messages: [{ role: 'user', content: 'hi' }], model: 'm', retries: 0 },
    );
    assert.equal(res.text, 'ok keepalive');
    ok('chat() resets idle timer on raw SSE keep-alive comments without dropping slow thinking providers');
  }

  // 2a. chat() enforces overall callTimeoutMs deadline across retries and formats seconds/minutes cleanly
  {
    let attempts = 0;
    const openSockets = new Set();
    handler = (_req, res) => {
      attempts++;
      openSockets.add(res);
      res.on('close', () => openSockets.delete(res));
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      res.write(': initial\n\n');
      // Intentionally stall forever
    };

    const t0 = Date.now();
    let caught = null;
    try {
      await chat(
        { router: { url: baseUrl, key: 'k', model: 'm', maxTokens: 200, temperature: 0.7, idleTimeoutMs: 50, callTimeoutMs: 120 } },
        { messages: [{ role: 'user', content: 'stall' }], model: 'm', retries: 3 },
      );
    } catch (err) {
      caught = err;
    } finally {
      for (const s of openSockets) try { s.destroy(); } catch {}
    }
    const elapsed = Date.now() - t0;
    assert.ok(caught, 'Expected timeout error on stalled stream');
    assert.equal(caught.code, 'LLM_CALL_TIMEOUT');
    assert.match(caught.message, /(?:giây|phút)/);
    assert.doesNotMatch(caught.message, /\(0 phút/);
    assert.ok(elapsed < 600, `Overall callTimeoutMs deadline took too long: ${elapsed}ms (attempts=${attempts})`);
    ok('chat() enforces total callTimeoutMs across retries and formats timeout duration accurately');
  }

  // 2b. chat() caps idle retries at most once even when retries=3 and callTimeoutMs=0
  {
    let attempts = 0;
    const openSockets = new Set();
    handler = (_req, res) => {
      attempts++;
      openSockets.add(res);
      res.on('close', () => openSockets.delete(res));
      // Hang before headers
    };

    let caught = null;
    try {
      await chat(
        { router: { url: baseUrl, key: 'k', model: 'm', maxTokens: 200, temperature: 0.7, idleTimeoutMs: 45, callTimeoutMs: 0 } },
        { messages: [{ role: 'user', content: 'stall-idle' }], model: 'm', retries: 3 },
      );
    } catch (err) {
      caught = err;
    } finally {
      for (const s of openSockets) try { s.destroy(); } catch {}
    }
    assert.ok(caught, 'Expected idle failure');
    assert.ok(attempts <= 2, `Expected at most 2 attempts (1 idle retry cap), got ${attempts}`);
    ok('chat() caps blind idle retries to at most 1 retry');
  }

  // 3a. createCompatibleFetch() aborts hung SSE streams via idleTimeoutMs instead of hanging forever
  {
    const openSockets = new Set();
    handler = (_req, res) => {
      openSockets.add(res);
      res.on('close', () => openSockets.delete(res));
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ id: 'p1', choices: [{ index: 0, delta: { content: 'hello ' }, finish_reason: null }] })}\n\n`);
      // Stall mid-stream
    };

    const compatFetch = createCompatibleFetch({
      router: { url: baseUrl, key: 'k', model: 'm', idleTimeoutMs: 70, callTimeoutMs: 300 },
    });
    const t0 = Date.now();
    let streamErr = null;
    try {
      const res = await compatFetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'm', stream: true, messages: [{ role: 'user', content: 'hi' }] }),
      });
      const reader = res.body.getReader();
      for (;;) {
        const { done } = await reader.read();
        if (done) break;
      }
    } catch (err) {
      streamErr = err;
    } finally {
      for (const s of openSockets) try { s.destroy(); } catch {}
    }
    const elapsed = Date.now() - t0;
    assert.ok(streamErr, 'Expected compatFetch stream read to abort on stall');
    assert.ok(elapsed < 450, `Expected compatFetch to abort within ~70-300ms, took ${elapsed}ms`);
    ok('createCompatibleFetch() aborts stalled upstream streams within configured idle/call timeout');
  }

  // 3b. createCompatibleFetch() keeps idle timer alive on raw SSE keep-alives and reads full response
  {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      let step = 0;
      const iv = setInterval(() => {
        if (res.destroyed) { clearInterval(iv); return; }
        step++;
        if (step <= 4) {
          res.write(': OPENROUTER PROCESSING\n\n');
          return;
        }
        clearInterval(iv);
        res.write(`data: ${JSON.stringify({ id: 'p2', choices: [{ index: 0, delta: { content: 'done-compat' }, finish_reason: 'stop' }] })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }, 30);
    };

    const compatFetch = createCompatibleFetch({
      router: { url: baseUrl, key: 'k', model: 'm', idleTimeoutMs: 70, callTimeoutMs: 1000 },
    });
    const res = await compatFetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', stream: true, messages: [{ role: 'user', content: 'hi' }] }),
    });
    const text = await res.text();
    assert.ok(text.includes('done-compat'));
    ok('createCompatibleFetch() keeps orchestrator stream alive across SSE keep-alives');
  }

  // 4. enrichProjectAssets() runs concurrently and marks failed Vision assets with attemptedAt so pass 2 skips them
  {
    const mediaDir = path.join(tmpDir, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });
    for (const f of ['a.png', 'b.png', 'c.png']) {
      fs.writeFileSync(path.join(mediaDir, f), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    }
    fs.writeFileSync(path.join(tmpDir, 'visual-assets.json'), JSON.stringify({
      assets: [
        { id: 'img-a', kind: 'image', file: 'media/a.png', width: 640, height: 360, role: 'screenshot', tags: ['uploaded'] },
        { id: 'img-b', kind: 'image', file: 'media/b.png', width: 640, height: 360, role: 'screenshot', tags: ['uploaded'] },
        { id: 'img-c', kind: 'image', file: 'media/c.png', width: 640, height: 360, role: 'screenshot', tags: ['uploaded'] },
      ],
    }, null, 2));

    const calls = [];
    let failB = true;
    const mockExtract = () => ({ mode: 'image', mime: 'image/jpeg', base64: 'AA==', timestamps: [], sceneChanges: [] });
    const mockChat = async (_cfg, opts) => {
      const promptText = opts?.messages?.[1]?.content?.[0]?.text || '';
      const callIdx = calls.push(promptText.slice(0, 20));
      await new Promise((r) => setTimeout(r, 80));
      if (failB && callIdx === 2) {
        throw new Error('Model does not support image input');
      }
      return {
        text: JSON.stringify({
          summary: 'Màn hình hợp lệ',
          subject: 'App UI',
          role: 'screenshot',
          usable: true,
          anchors: [],
          tags: ['ui'],
        }),
      };
    };

    const t0 = Date.now();
    const first = await enrichProjectAssets(
      { router: { url: baseUrl, key: 'k', model: 'm' } },
      tmpDir,
      null,
      { chatFn: mockChat, extractFn: mockExtract, concurrency: 3 },
    );
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 200, `Expected 3 concurrent Vision calls to finish < 200ms, took ${elapsed}ms`);
    assert.equal(first.analyzed.length, 2);
    assert.equal(first.warnings.length, 1);

    const saved = JSON.parse(fs.readFileSync(path.join(tmpDir, 'visual-assets.json'), 'utf8'));
    const failedAsset = saved.assets.find((a) => a.vision?.failed);
    assert.ok(failedAsset, 'Expected failed asset to record vision.failed=true');
    assert.ok(failedAsset.vision?.attemptedAt, 'Expected failed asset to record vision.attemptedAt');

    // Second pass without force must NOT re-call Vision on previously failed/succeeded assets
    const prevCount = calls.length;
    const second = await enrichProjectAssets(
      { router: { url: baseUrl, key: 'k', model: 'm' } },
      tmpDir,
      null,
      { chatFn: mockChat, extractFn: mockExtract, concurrency: 3 },
    );
    assert.equal(second.analyzed.length, 0);
    assert.equal(calls.length, prevCount, 'Second pass must skip assets with attemptedAt');

    // Forced pass retries the failed asset
    failB = false;
    const forced = await enrichProjectAssets(
      { router: { url: baseUrl, key: 'k', model: 'm' } },
      tmpDir,
      [failedAsset.id],
      { chatFn: mockChat, extractFn: mockExtract, force: true },
    );
    assert.equal(forced.analyzed.length, 1);
    assert.equal(forced.analyzed[0].vision.failed, false);
    ok('enrichProjectAssets() runs bounded concurrency and skips previously failed Vision assets unless forced');
  }

  // 5. updateStreamSteps() SSE replay & state snapshot do not corrupt earlier rows and keep current step active
  {
    let steps = [];
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'agent', status: 'progress', message: '→ build_video' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'storyboard', status: 'progress', message: 'Đang xếp hàng đợi AI dựng kịch bản (vị trí #1/1)…' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'research', status: 'start', message: 'Đang phân tích nội dung…' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'research', status: 'done', message: '8 nguồn · 22 trích dẫn' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'narrative', status: 'start', message: 'Đang hoàn thiện kịch bản lời kể…' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'narrative', status: 'done', message: '4 cụm ý · 0 vấn đề còn lại' });

    // Simulate SSE replay of new storyboard start event after research/narrative completed
    steps = updateStreamSteps(steps, {
      type: 'stage',
      stage: 'storyboard',
      status: 'start',
      message: 'Đang viết kịch bản…',
      replay: true,
    });
    assert.equal(steps[1].stage, 'storyboard');
    assert.equal(steps[1].detail, 'Đang xếp hàng đợi AI dựng kịch bản (vị trí #1/1)…', 'Earlier queued storyboard row must NOT be overwritten');
    assert.equal(steps.at(-1).stage, 'storyboard');
    assert.equal(steps.at(-1).detail, 'Đang viết kịch bản…');

    // Simulate live state snapshot arriving while still running storyboard
    steps = updateStreamSteps(steps, {
      type: 'stage',
      stage: 'storyboard',
      status: 'progress',
      message: 'Đang thiết kế các phân cảnh…',
      replay: true,
      fromStateSnapshot: true,
    });
    assert.equal(steps[1].detail, 'Đang xếp hàng đợi AI dựng kịch bản (vị trí #1/1)…');
    assert.equal(steps.at(-1).stage, 'storyboard');
    assert.equal(steps.at(-1).status, 'active');
    assert.equal(steps.at(-1).detail, 'Đang thiết kế các phân cảnh…');
    assert.equal(steps.filter((s) => s.status === 'active').length, 1);

    // Even if all steps were prematurely marked done, fromStateSnapshot reactivates the running tail stage
    steps = updateStreamSteps(steps, { type: 'job', status: 'done', replay: true });
    assert.ok(steps.every((s) => s.status === 'done'));
    steps = updateStreamSteps(steps, {
      type: 'stage',
      stage: 'storyboard',
      status: 'progress',
      message: 'Đang thiết kế các phân cảnh…',
      replay: true,
      fromStateSnapshot: true,
    });
    assert.equal(steps.at(-1).stage, 'storyboard');
    assert.equal(steps.at(-1).status, 'active');
    ok('updateStreamSteps() preserves earlier storyboard row order and restores live active tail step on SSE reconnect');
  }

  console.log(`\nALL ${passed} HANG-GUARD CHECKS PASSED.`);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
