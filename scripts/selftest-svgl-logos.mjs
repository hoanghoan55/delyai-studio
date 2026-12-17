#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, loadConfig } from '../src/config.mjs';
import { launchBrowser, startStaticServer, pageUrl } from '../src/browser.mjs';
import {
  sanitizeSvgMarkup,
  slugifyLogoId,
  fetchSvglCatalog,
  matchSvglLogos,
  ensureProjectSvglLogos,
} from '../src/svgl-logos.mjs';
import { codegenPrompt } from '../src/prompts.mjs';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'selftest-svgl-'));

try {
  // 1. SVG sanitizer
  const okSvg = sanitizeSvgMarkup('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#ff5500"/></svg>');
  assert.ok(okSvg.startsWith('<svg') && okSvg.endsWith('</svg>'));
  assert.throws(() => sanitizeSvgMarkup('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  assert.throws(() => sanitizeSvgMarkup('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><rect width="1" height="1"/></svg>'));
  assert.throws(() => sanitizeSvgMarkup('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.test/a.png"/></svg>'));

  // 2. Slugify & Vietnamese stopword / short-token safety
  assert.equal(slugifyLogoId('Next.js'), 'nextjs');
  assert.equal(slugifyLogoId('Claude Code'), 'claude-code');
  assert.equal(slugifyLogoId('C++'), 'cplusplus');

  const catalog = [
    { id: 1, title: 'Claude Code', category: ['AI'], route: 'https://svgl.app/library/claude-code.svg' },
    { id: 2, title: 'Supabase', category: ['Database'], route: { light: 'https://svgl.app/library/supabase-light.svg', dark: 'https://svgl.app/library/supabase-dark.svg' } },
    { id: 3, title: 'Vercel', category: ['Hosting'], route: { light: 'https://svgl.app/library/vercel.svg', dark: 'https://svgl.app/library/vercel_dark.svg' } },
    { id: 4, title: 'Go', category: ['Language'], route: 'https://svgl.app/library/go.svg' },
    { id: 5, title: 'Pi', category: ['AI'], route: 'https://svgl.app/library/pi.svg' },
    { id: 6, title: 'EvilBrand', category: ['Test'], route: 'https://svgl.app/library/evil.svg' },
    { id: 7, title: 'Google', category: ['Company'], route: 'https://svgl.app/library/google.svg' },
    { id: 8, title: 'Gemini', category: ['AI'], route: 'https://svgl.app/library/gemini.svg' },
  ];

  // Lowercase Vietnamese "go" ("gõ phím") and "pi" or "ai" must NOT falsely match short ambiguous logos unless exact
  const falsePositiveCheck = matchSvglLogos({ brief: 'Video hướng dẫn gõ văn bản mượt mà cho mọi người' }, catalog);
  assert.equal(falsePositiveCheck.length, 0, 'Vietnamese prose must not falsely match short English tech logos');

  // Ecosystem expansion: mentioning "Gemini 4" automatically includes both "gemini" and "google"
  const geminiMatched = matchSvglLogos({ brief: 'Giới thiệu sức mạnh Gemini 4' }, catalog);
  assert.deepEqual(geminiMatched.map(x => x.id).sort(), ['gemini', 'google']);

  const realMatched = matchSvglLogos({ brief: 'Xây app Next.js với Supabase và deploy Vercel cùng Claude Code, EvilBrand' }, catalog);
  assert.deepEqual(realMatched.map(x => x.id).sort(), ['claude-code', 'evilbrand', 'supabase', 'vercel']);

  // 3. Catalog disk caching avoids hitting api.svgl.app repeatedly
  let netCalls = 0;
  const mockFetch = async url => {
    netCalls++;
    if (url === 'https://api.svgl.app') {
      return { ok: true, status: 200, json: async () => catalog };
    }
    if (url.endsWith('evil.svg')) {
      return { ok: true, status: 200, text: async () => '<svg xmlns="http://www.w3.org/2000/svg"><script>bad()</script></svg>' };
    }
    return {
      ok: true,
      status: 200,
      text: async () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#d4ff00"/></svg>',
    };
  };

  const cacheDir = path.join(tmpRoot, 'cache');
  const firstCat = await fetchSvglCatalog({ cacheDir, fetchFn: mockFetch });
  assert.equal(firstCat.length, catalog.length);
  assert.equal(netCalls, 1);
  const secondCat = await fetchSvglCatalog({ cacheDir, fetchFn: mockFetch });
  assert.equal(secondCat.length, catalog.length);
  assert.equal(netCalls, 1, 'Second catalog lookup within TTL must use disk cache without network call');

  // 4. Per-project logo download + prompt surface + Playwright V.logo render with empty global manifest
  const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'projects'), host: '127.0.0.1', port: 0 });
  const projDir = path.join(cfg.projectsDir, 'svgl-probe');
  fs.mkdirSync(projDir, { recursive: true });

  const logs = [];
  const res = await ensureProjectSvglLogos(projDir, {
    rootDir: tmpRoot,
    brief: 'Triển khai Claude Code với Supabase trên Vercel và EvilBrand',
    sb: { palette: { paper: '#0b1020' } },
    fetchFn: mockFetch,
    log: m => logs.push(m),
  });
  assert.deepEqual(res.installed.sort(), ['claude-code', 'supabase', 'vercel'], 'Unsafe EvilBrand SVG must be rejected cleanly');
  assert.ok(fs.existsSync(path.join(projDir, 'logos', 'claude-code.svg')));
  assert.ok(fs.existsSync(path.join(projDir, 'logos', 'manifest.json')));

  const prompt = codegenPrompt({
    sb: { title: 'SVGL Test', creative: {}, scenes: [] },
    tl: { scenes: [], vo: [], duration: 10, fps: 30, bpm: 120 },
    header: '',
    format: 'youtube',
    projectDir: projDir,
  });
  assert.match(prompt, /Logo thương hiệu CÓ SẴN.*claude-code.*supabase.*vercel/);

  // 5. Code scanning: if project.js calls V.logo('g', 'google') or an unlisted brand, ensureProjectSvglLogos auto-installs both
  fs.writeFileSync(path.join(projDir, 'project.js'), `const PROJECT={title:'SVGL Probe',font:'Be Vietnam Pro',dur:2,fps:30,captions:false,motion:{version:3}};
const SS=[0],VO=[];
function setup(V){V.logo('claude','claude-code');V.logo('g','google');V.logo('custom','custom-brand');}
function s1(t){bg('#0f172a');V.drawLogo('claude',{x:80,y:45,w:160,h:90,fit:'contain'});}
const SCENES=[{dur:2,draw:s1}];
function score(K){}`);

  await ensureProjectSvglLogos(projDir, {
    rootDir: tmpRoot,
    brief: 'Triển khai Claude Code',
    fetchFn: mockFetch,
  });
  assert.ok(fs.existsSync(path.join(projDir, 'logos', 'google.svg')), 'V.logo("g","google") in code must auto-fetch google.svg');
  assert.ok(fs.existsSync(path.join(projDir, 'logos', 'custom-brand.svg')), 'Unlisted V.logo id in code must auto-create wordmark fallback SVG');

  const srv = await startStaticServer(cfg);
  const browser = await launchBrowser(cfg);
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await page.goto(pageUrl(srv.base, 'svgl-probe', { w: 320, height: 180, notl: 1 }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.__error || null), null);
    const centerPx = await page.evaluate(async () => {
      await window.__p.drawFrame(0.5, true);
      const c = window.__p.canvas.getContext('2d', { willReadFrequently: true });
      return [...c.getImageData(160, 90, 1, 1).data];
    });
    assert.ok(centerPx[0] > 180 && centerPx[1] > 220 && centerPx[2] < 40,
      `Expected lime #d4ff00 SVGL logo pixels at center, got ${JSON.stringify(centerPx)}`);
  } finally {
    await browser.close().catch(() => {});
    await staticSrvClose(srv);
  }

  console.log('selftest-svgl-logos: PASS (sanitizer + Vietnamese stopword filter + 6h disk cache + per-project /projects/<id>/logos/ + Chromium V.logo draw)');
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
}

async function staticSrvClose(srv) {
  await srv?.close?.().catch?.(() => {});
}
