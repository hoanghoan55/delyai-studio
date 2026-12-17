import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { staticRoutes } from './http.mjs';

let maxConcurrentOverride = null;
let activeBrowsers = 0;
const waitQueue = [];

export function detectContainerMemoryGb() {
  for (const cgPath of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const raw = fs.readFileSync(cgPath, 'utf8').trim();
      if (!raw || raw === 'max') continue;
      const bytes = Number(raw);
      if (Number.isFinite(bytes) && bytes > 0 && bytes < 1e14) {
        return { gb: bytes / (1024 ** 3), cgroupLimited: true };
      }
    } catch {
      // not in Linux cgroup container
    }
  }
  return { gb: os.totalmem() / (1024 ** 3), cgroupLimited: false };
}

function resolveMaxConcurrent(cfg = null) {
  if (maxConcurrentOverride != null) return maxConcurrentOverride;
  const explicit = Number(cfg?.maxConcurrentBrowsers || process.env.MAX_CONCURRENT_BROWSERS);
  if (Number.isFinite(explicit) && explicit >= 1) return Math.floor(explicit);
  const { gb, cgroupLimited } = detectContainerMemoryGb();
  if (process.env.RAILWAY_ENVIRONMENT || cgroupLimited) {
    if (gb <= 2.2) return 1;
    if (gb <= 4.5) return 2;
    if (gb <= 6.5) return 3;
    return 4;
  }
  return 3;
}

function pumpBrowserQueue(cfg = null) {
  const limit = resolveMaxConcurrent(cfg);
  while (activeBrowsers < limit && waitQueue.length > 0) {
    activeBrowsers++;
    const nextResolve = waitQueue.shift();
    nextResolve();
  }
}

async function acquireBrowserSlot(cfg = null) {
  const limit = resolveMaxConcurrent(cfg);
  if (waitQueue.length === 0 && activeBrowsers < limit) {
    activeBrowsers++;
    return;
  }
  await new Promise((resolve) => {
    waitQueue.push(resolve);
  });
}

function releaseBrowserSlot(cfg = null) {
  activeBrowsers = Math.max(0, activeBrowsers - 1);
  pumpBrowserQueue(cfg);
}

export function setMaxConcurrentBrowsers(n) {
  if (n == null) {
    maxConcurrentOverride = null;
  } else {
    const parsed = Math.floor(Number(n));
    maxConcurrentOverride = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
  }
  pumpBrowserQueue();
  return resolveMaxConcurrent();
}

export function getBrowserPoolStats() {
  return {
    maxConcurrent: resolveMaxConcurrent(),
    active: activeBrowsers,
    waiting: waitQueue.length,
  };
}

/** Mở Chromium headless qua playwright-core (giới hạn đồng thời toàn cục để tránh tràn RAM). */
export async function launchBrowser(cfg = {}) {
  const args = [
    '--autoplay-policy=no-user-gesture-required',
    '--force-color-profile=srgb',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--disable-extensions',
    '--disable-component-extensions-with-background-pages',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-ipc-flooding-protection',
  ];
  if (typeof process.getuid === 'function' && process.getuid() === 0) args.push('--no-sandbox'); // container chạy root

  await acquireBrowserSlot(cfg);
  let released = false;
  const releaseOnce = () => {
    if (released) return;
    released = true;
    releaseBrowserSlot(cfg);
  };

  try {
    let browser;
    if (typeof cfg?.browserLauncher === 'function') {
      browser = await cfg.browserLauncher({ headless: true, executablePath: cfg.chromePath || undefined, args });
    } else {
      let chromium;
      try { ({ chromium } = await import('playwright-core')); }
      catch { throw new Error('Thiếu playwright-core. Chạy: npm install'); }
      try {
        browser = await chromium.launch({ headless: true, executablePath: cfg.chromePath || undefined, args });
      } catch (e) {
        throw new Error('Không mở được Chromium: ' + String(e.message).split('\n')[0] + '\n→ Cài trình duyệt: npx playwright-core install chromium  (hoặc đặt CHROME_PATH trong .env)');
      }
    }

    if (!browser || typeof browser !== 'object') {
      releaseOnce();
      return browser;
    }

    if (typeof browser.once === 'function') {
      browser.once('disconnected', releaseOnce);
    }
    if (typeof browser.close === 'function') {
      const origClose = browser.close.bind(browser);
      browser.close = async (...closeArgs) => {
        try {
          return await origClose(...closeArgs);
        } finally {
          releaseOnce();
        }
      };
    }
    return browser;
  } catch (err) {
    releaseOnce();
    throw err;
  }
}

/** Server tĩnh tạm thời cho renderer/validator khi CLI chạy không kèm UI. */
export async function startStaticServer(cfg) {
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!staticRoutes(cfg, req, res, url)) { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, close: () => new Promise(r => srv.close(r)) };
}

export function pageUrl(base, projectId, extra = {}, cfg = null) {
  const mix = {}; if (cfg?.mix?.music) mix.mg = cfg.mix.music; if (cfg?.mix?.vo) mix.vg = cfg.mix.vo; if (cfg?.mix?.duck) mix.duck = cfg.mix.duck;
  const q = new URLSearchParams({ base: `/projects/${projectId}`, ...mix, ...extra });
  return `${base}/web/render.html?${q}`;
}
