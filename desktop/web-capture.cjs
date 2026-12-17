/**
 * Offscreen Headless Browser Capture Engine for Electron Desktop GPU.
 * Runs entirely in a sandboxed, ephemeral hidden BrowserWindow (`show: false, skipTaskbar: true, offscreen: true`)
 * so NO visible Chrome window or taskbar item ever pops up on the user's computer.
 *
 * Security invariants match `src/browser-capture.mjs`:
 * - Ephemeral in-memory session partition (no shared user cookies/tokens/storage).
 * - Blocks popups, permissions, file downloads, private/loopback sub-requests (unless allowPrivate for localhost brief URL).
 * - Strict SSRF DNS lookup for public research targets and anti-bot/login detection.
 * - Read-only plan execution: only `[role="tab"][aria-controls]` (not submit) may be clicked; never CTA buttons.
 */
const net = require('node:net');
const dns = require('node:dns/promises');
const crypto = require('node:crypto');

function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1') return true;
  if (net.isIP(h) === 4) {
    const [a, b] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (net.isIP(h) === 6) return h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:') || h === '::';
  return false;
}

function captureURL(raw, { allowPrivate = false } = {}) {
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !u.hostname) {
    throw new Error('Capture requires an HTTP(S) URL without embedded credentials');
  }
  if (!allowPrivate && isPrivateHost(u.hostname)) {
    throw new Error('Discovered private/local URL is not capturable');
  }
  u.hash = '';
  return u.toString();
}

function isBlockedCapturePage(finalUrl, content = {}) {
  try {
    const u = new URL(finalUrl);
    const pathAndQuery = (u.pathname + u.search).toLowerCase();
    if (/\/(verify\/traffic|verify\/captcha|buyer\/login|accounts\/login|account\/login|login|signin|sign-in|checkpoint|challenge|security\/check|captcha)(\/|$|\?)/i.test(u.pathname)) {
      return `Trang đích yêu cầu đăng nhập hoặc chặn bot (${u.hostname}${u.pathname})`;
    }
    if (pathAndQuery.includes('is_logged_in=false') && pathAndQuery.includes('verify')) {
      return `Trang đích yêu cầu xác thực truy cập (${u.hostname}${u.pathname})`;
    }
    const title = String(content.title || '').trim();
    const quotes = Array.isArray(content.quotes) ? content.quotes : [];
    const anchors = Array.isArray(content.anchors) ? content.anchors : [];
    if (/^(just a moment|attention required|verify you are human|security check|access denied|403 forbidden)/i.test(title) && quotes.length <= 1) {
      return `Trang đích bị tường lửa chặn tự động (${title})`;
    }
    const genericLabels = /^(log\s*in|sign\s*in|back to home\s*page|đăng nhập|quay lại trang chủ|trang chủ|thử lại|retry)$/i;
    if (anchors.length > 0 && anchors.every((a) => genericLabels.test(String(a.label || '').trim())) && quotes.length === 0) {
      return `Trang đích chỉ hiển thị màn hình đăng nhập/báo lỗi (${u.hostname})`;
    }
  } catch { /* ignore URL parse failure */ }
  return null;
}

function normalizeCapturePlan(input) {
  if (input == null) {
    return {
      version: 1,
      duration: 6,
      steps: [
        { at: 0, kind: 'hold', duration: 1 },
        { at: 1, kind: 'scrollTo', duration: 2, target: null },
        { at: 3, kind: 'hold', duration: 3 },
      ],
    };
  }
  if (input.version !== 1 || input.duration !== 6 || !Array.isArray(input.steps) || input.steps.length > 4 || !input.steps.length) {
    throw new Error('Capture plan requires version 1, duration 6 and 1..4 steps');
  }
  let end = 0;
  const steps = input.steps.map((s) => {
    if (!['hold', 'scrollTo', 'tab'].includes(s.kind) || !Number.isFinite(s.at) || s.at < end || s.at < 0 || s.at >= 6) {
      throw new Error('Invalid/overlapping capture step');
    }
    const duration = s.kind === 'tab' ? 0 : s.duration;
    if (!Number.isFinite(duration) || duration < 0 || (s.kind !== 'tab' && duration === 0) || s.at + duration > 6) {
      throw new Error('Invalid capture duration');
    }
    end = s.at + duration;
    const out = { at: s.at, kind: s.kind, ...(s.kind !== 'tab' ? { duration } : {}) };
    if (s.kind !== 'hold') {
      const role = s.kind === 'tab' ? 'tab' : 'heading';
      const t = s.target;
      if (t?.role !== role || typeof t.name !== 'string' || !t.name.trim() || t.name.length > 160) {
        throw new Error('Capture target requires exact heading/tab name');
      }
      out.target = { role, name: t.name.trim() };
    }
    return out;
  });
  return { version: 1, duration: 6, steps };
}

function redactUrl(rawUrl) {
  const displayURL = new URL(rawUrl);
  displayURL.username = '';
  displayURL.password = '';
  for (const name of [...displayURL.searchParams.keys()]) {
    if (/token|key|auth|secret|password|code/i.test(name)) {
      displayURL.searchParams.set(name, '[redacted]');
    }
  }
  return displayURL;
}

const EXTRACT_PAGE_CONTENT_SCRIPT = `(() => {
  const metaOf = sel => document.querySelector(sel)?.content?.trim() || '';
  const ogTitle = metaOf('meta[property="og:title"]') || metaOf('meta[name="twitter:title"]');
  const title = (document.title?.trim() || ogTitle).slice(0, 240);
  const description = (metaOf('meta[name="description"]') || metaOf('meta[property="og:description"]')).slice(0, 450);
  const productQuotes = [];
  try {
    const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
    for (const s of scripts) {
      const raw = JSON.parse(s.textContent || '{}');
      const items = Array.isArray(raw) ? raw : raw?.['@graph'] ? raw['@graph'] : [raw];
      for (const item of items) {
        const t = item?.['@type'];
        if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) {
          const pName = String(item.name || '').trim();
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          const price = offer?.price ?? offer?.lowPrice ?? '';
          const currency = offer?.priceCurrency || 'VND';
          const rating = item.aggregateRating?.ratingValue || '';
          const reviewCount = item.aggregateRating?.reviewCount || item.aggregateRating?.ratingCount || '';
          const brand = typeof item.brand === 'string' ? item.brand : item.brand?.name || '';
          const parts = [
            pName ? 'Sản phẩm: ' + pName : '',
            brand ? 'Thương hiệu: ' + brand : '',
            price ? 'Giá: ' + price + ' ' + currency : '',
            rating ? 'Đánh giá: ' + rating + '/5' + (reviewCount ? ' (' + reviewCount + ' đánh giá)' : '') : ''
          ].filter(Boolean);
          if (parts.length) productQuotes.push(parts.join(' | ').slice(0, 360));
          if (item.description && typeof item.description === 'string') {
            const cleanDesc = item.description.replace(/\\s+/g, ' ').trim().slice(0, 360);
            if (cleanDesc.length >= 24) productQuotes.push(cleanDesc);
          }
        }
      }
    }
  } catch {}
  const ogPrice = metaOf('meta[property="product:price:amount"]') || metaOf('meta[property="og:price:amount"]');
  const ogCurrency = metaOf('meta[property="product:price:currency"]') || metaOf('meta[property="og:price:currency"]') || 'VND';
  if (ogPrice && !productQuotes.some(q => q.includes('Giá:'))) {
    productQuotes.push(('Sản phẩm: ' + (ogTitle || title) + ' | Giá: ' + ogPrice + ' ' + ogCurrency).slice(0, 360));
  }
  const main = document.querySelector('main, [role="main"], article') || document.body;
  const lines = (main?.innerText || '').slice(0, 30000).split(/\\n+/).map(s => s.replace(/\\s+/g, ' ').trim())
    .filter(s => s.length >= 24 && s.length <= 360);
  const quotes = [...new Set([...productQuotes, description, ...lines].filter(Boolean))].slice(0, 10);
  const vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
  const round4 = n => Math.round(n * 10000) / 10000;
  const anchors = [];
  const candidates = [
    ...Array.from(document.querySelectorAll('h1, h2, h3, [role="heading"]')).map(el => ({ el, kind: 'heading' })),
    ...Array.from(document.querySelectorAll('[role="tab"]')).map(el => ({ el, kind: 'tab' })),
    ...Array.from(document.querySelectorAll('button, [role="button"], a[href]')).map(el => ({ el, kind: 'cta' })),
    ...Array.from(document.querySelectorAll('pre, code')).map(el => ({ el, kind: 'code' })),
    ...Array.from(document.querySelectorAll('.hero, [role="region"], article, section, table, figure')).map(el => ({ el, kind: 'panel' })),
    ...Array.from(document.querySelectorAll('img')).filter(el => {
      const r = el.getBoundingClientRect();
      return r.width >= 180 && r.height >= 180;
    }).map(el => ({ el, kind: 'panel', fallbackLabel: el.getAttribute('alt') || title || 'Ảnh sản phẩm' })),
  ];
  for (const { el, kind, fallbackLabel } of candidates) {
    if (anchors.length >= 8) break;
    const r = el.getBoundingClientRect();
    if (!(r.width >= 24 && r.height >= 16 && r.left >= 0 && r.top >= 0 && r.right <= vw && r.bottom <= vh)) continue;
    if ((r.width * r.height) / (vw * vh) > 0.9) continue;
    const label = (el.innerText || el.textContent || el.getAttribute('aria-label') || fallbackLabel || '').replace(/\\s+/g, ' ').trim().slice(0, 100);
    if (!label) continue;
    const rect = { x: round4(r.left / vw), y: round4(r.top / vh), w: round4(r.width / vw), h: round4(r.height / vh) };
    if (rect.w <= 0 || rect.h <= 0 || rect.x + rect.w > 1 || rect.y + rect.h > 1) continue;
    if (anchors.some(a => Math.abs(a.rect.x - rect.x) < 0.02 && Math.abs(a.rect.y - rect.y) < 0.02 && Math.abs(a.rect.w - rect.w) < 0.02)) continue;
    anchors.push({ id: kind + '-' + (anchors.length + 1), kind, label, rect });
  }
  return { title, quotes, anchors };
})()`;

const SETTLE_PAGE_SCRIPT = `(async () => {
  const visible = [...document.images].filter(img => {
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight;
  });
  await Promise.race([
    Promise.all([document.fonts.ready, ...visible.map(img => img.decode().catch(() => {}))]),
    new Promise(resolve => setTimeout(resolve, 3000))
  ]);
})()`;

function loadUrlWithTimeout(win, url, timeoutMs = 18000, getNavError = () => null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      win.webContents.removeListener('did-finish-load', onFinish);
      win.webContents.removeListener('did-fail-load', onFail);
      if (err) reject(err);
      else resolve();
    };
    const onFinish = () => finish(getNavError());
    const onFail = (_ev, errorCode, errorDesc, _validatedUrl, isMainFrame) => {
      if (!isMainFrame) return;
      const blockedErr = getNavError();
      if (blockedErr) return finish(blockedErr);
      if (errorCode === -3) return; // ERR_ABORTED from client-side replacement
      finish(new Error(errorDesc || `Page load error (${errorCode})`));
    };
    const timer = setTimeout(() => {
      finish(getNavError());
    }, timeoutMs);
    win.webContents.once('did-finish-load', onFinish);
    win.webContents.on('did-fail-load', onFail);
    win.loadURL(url).catch((e) => {
      if (!String(e?.message || '').includes('ERR_ABORTED')) finish(e);
    });
  });
}

async function waitRaf(wc) {
  await wc.executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))', true).catch(() => {});
}

async function captureWebTargetOffscreen({
  url: rawUrl,
  origin = 'search',
  viewport = { width: 1280, height: 720 },
  capturePlan = null,
  fps = 30,
  duration = 6,
  sessionId = '',
  onFrame = async () => {},
} = {}) {
  const { BrowserWindow, session } = require('electron');

  const vpWidth = Number(viewport?.width) || 1280;
  const vpHeight = Number(viewport?.height) || 720;
  if (![vpWidth, vpHeight].every((n) => Number.isInteger(n) && n >= 320 && n <= 1920)) {
    throw new Error('Invalid browser capture viewport');
  }

  const outWidth = Math.max(320, Math.floor(vpWidth / 2) * 2);
  const outHeight = Math.max(240, Math.floor(vpHeight / 2) * 2);
  const safeFps = Math.max(5, Math.min(60, Math.round(Number(fps) || 30)));
  const safeDuration = Math.max(1, Math.min(12, Number(duration) || 6));

  const allowPrivate = origin === 'brief' && isPrivateHost(new URL(rawUrl).hostname);
  const url = captureURL(rawUrl, { allowPrivate });
  const targetOrigin = new URL(url).origin;
  const plan = normalizeCapturePlan(capturePlan);
  const sid = sessionId || crypto.randomBytes(6).toString('hex');
  const partitionName = `capture-${sid}`;
  const capSession = session.fromPartition(partitionName);
  const dnsCache = new Map();

  capSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  capSession.on('will-download', (ev) => {
    try { ev.preventDefault(); } catch {}
  });
  capSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, async (details, cb) => {
    try {
      const u = new URL(details.url);
      captureURL(details.url, { allowPrivate });
      if (isPrivateHost(u.hostname) && u.origin !== targetOrigin) {
        return cb({ cancel: true });
      }
      if (origin !== 'brief' && !isPrivateHost(u.hostname)) {
        if (!dnsCache.has(u.hostname)) dnsCache.set(u.hostname, dns.lookup(u.hostname, { all: true }));
        const addrs = await dnsCache.get(u.hostname);
        if (addrs.some((a) => isPrivateHost(a.address))) {
          return cb({ cancel: true });
        }
      }
      return cb({ cancel: false });
    } catch {
      return cb({ cancel: true });
    }
  });

  let win = null;
  try {
    win = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      width: vpWidth,
      height: vpHeight,
      useContentSize: true,
      enableLargerThanScreen: true,
      frame: false,
      backgroundColor: '#10141c',
      webPreferences: {
        partition: partitionName,
        offscreen: true,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        autoplayPolicy: 'user-gesture-required',
        webgl: true,
      },
    });
    const wc = win.webContents;
    let navErr = null;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (ev, nextUrl) => {
      try { captureURL(nextUrl, { allowPrivate }); } catch (e) { navErr = e; ev.preventDefault(); }
    });
    wc.on('will-redirect', (ev, nextUrl) => {
      try { captureURL(nextUrl, { allowPrivate }); } catch (e) { navErr = e; ev.preventDefault(); }
    });
    try { wc.setFrameRate(60); } catch {}

    await loadUrlWithTimeout(win, url, 18000, () => navErr);
    const loadedUrl = wc.getURL() || url;
    captureURL(loadedUrl, { allowPrivate });
    await wc.executeJavaScript(SETTLE_PAGE_SCRIPT, true).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));

    const content = await wc.executeJavaScript(EXTRACT_PAGE_CONTENT_SCRIPT, true);
    const blockedReason = isBlockedCapturePage(loadedUrl, content);
    if (blockedReason) throw new Error(blockedReason);

    // Screenshot at rest before smooth scroll/tab actions
    const shotImage = await wc.capturePage();
    const shotSize = shotImage.getSize();
    const normShotImage = (shotSize.width !== outWidth || shotSize.height !== outHeight)
      ? shotImage.resize({ width: outWidth, height: outHeight, quality: 'good' })
      : shotImage;
    const shotPng = normShotImage.toPNG();

    // Disable smooth scrolling/snap/caret during stepped offscreen capture
    await wc.insertCSS('html,body,*{scroll-behavior:auto!important;scroll-snap-type:none!important;caret-color:transparent!important}');

    const totalFrames = Math.max(1, Math.round(safeFps * safeDuration));
    const planDuration = Number(plan.duration) || 6;
    const timeScale = safeDuration / planDuration;
    const actions = [];
    const warnings = [];
    const started = new Set();
    let active = null;
    let scrollOrigin = { x: 0, y: 0 };
    let distance = 0;
    const ease = (p) => {
      const c = Math.max(0, Math.min(1, p));
      return c * c * (3 - 2 * c);
    };

    for (let i = 0; i < totalFrames; i++) {
      const t = i / safeFps;
      const planT = t / timeScale;
      for (const [index, step] of plan.steps.entries()) {
        if (!started.has(index) && planT + 1e-7 >= step.at) {
          started.add(index);
          active = step;
          scrollOrigin = await wc.executeJavaScript('({ x: window.scrollX || 0, y: window.scrollY || 0 })', true);
          distance = 0;
          try {
            if (step.kind === 'hold') {
              actions.push({ at: Math.round(t * 1000) / 1000, kind: 'hold' });
            } else if (step.kind === 'scrollTo') {
              if (step.target?.name) {
                const resScroll = await wc.executeJavaScript(`(() => {
                  const want = ${JSON.stringify(step.target.name)};
                  const els = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'));
                  const matches = els.filter(el => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim() === want);
                  if (matches.length !== 1) return { err: 'Heading is missing or ambiguous' };
                  const box = matches[0].getBoundingClientRect();
                  if (!(box.width > 0 && box.height > 0)) return { err: 'Heading is hidden' };
                  const se = document.scrollingElement || document.documentElement;
                  const maxY = Math.max(0, se.scrollHeight - window.innerHeight);
                  const targetY = Math.max(0, Math.min(maxY, window.scrollY + box.top - window.innerHeight * 0.25));
                  return { distance: targetY - window.scrollY };
                })()`, true);
                if (resScroll?.err) throw new Error(resScroll.err);
                distance = Number(resScroll?.distance) || 0;
              } else {
                distance = await wc.executeJavaScript(`(() => {
                  const se = document.scrollingElement || document.documentElement;
                  return Math.min(450, Math.max(0, se.scrollHeight - window.innerHeight - window.scrollY));
                })()`, true);
              }
              actions.push({ at: Math.round(t * 1000) / 1000, kind: 'scroll' });
            } else if (step.kind === 'tab') {
              const resTab = await wc.executeJavaScript(`(() => {
                const want = ${JSON.stringify(step.target.name)};
                const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
                const matches = tabs.filter(el => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim() === want);
                if (matches.length !== 1) return { err: 'Tab is not a unique read-only navigation target' };
                const tab = matches[0];
                if (!tab.getAttribute('aria-controls') || tab.getAttribute('type') === 'submit') {
                  return { err: 'Tab is not a unique read-only navigation target' };
                }
                const r = tab.getBoundingClientRect();
                const vw = window.innerWidth, vh = window.innerHeight;
                if (!(r.width > 0 && r.height > 0) || r.left < 0 || r.top < 0 || r.right > vw || r.bottom > vh) {
                  return { err: 'Tab is outside capture viewport' };
                }
                tab.click();
                const r2 = tab.getBoundingClientRect();
                const rect = (r2.width > 0 && r2.height > 0 && r2.left >= 0 && r2.top >= 0 && r2.right <= vw && r2.bottom <= vh)
                  ? { x: r2.left / vw, y: r2.top / vh, w: r2.width / vw, h: r2.height / vh }
                  : null;
                return { ok: true, rect };
              })()`, true);
              if (resTab?.err) throw new Error(resTab.err);
              await wc.executeJavaScript(SETTLE_PAGE_SCRIPT, true).catch(() => {});
              await waitRaf(wc);
              actions.push({ at: Math.round(t * 1000) / 1000, kind: 'tab', ...(resTab?.rect ? { rect: resTab.rect } : {}) });
            }
          } catch (e) {
            warnings.push('Capture step skipped: ' + (e?.message || String(e)));
            active = null;
          }
        }
      }

      if (active?.kind === 'scrollTo' && distance !== 0) {
        const y = scrollOrigin.y + distance * ease((planT - active.at) / active.duration);
        await wc.executeJavaScript(`window.scrollTo({ left: ${scrollOrigin.x}, top: ${y}, behavior: 'instant' })`, true);
        await waitRaf(wc);
      }

      const img = await wc.capturePage();
      const sz = img.getSize();
      const norm = (sz.width !== outWidth || sz.height !== outHeight)
        ? img.resize({ width: outWidth, height: outHeight, quality: 'good' })
        : img;
      const bgra = norm.toBitmap();

      await onFrame({
        sessionId: sid,
        frameIndex: i,
        totalFrames,
        bgra,
        width: outWidth,
        height: outHeight,
      });
    }

    const displayURL = redactUrl(wc.getURL() || loadedUrl);
    return {
      originalUrl: rawUrl,
      finalUrl: displayURL.toString(),
      title: content.title || displayURL.hostname,
      quotes: content.quotes || [],
      anchors: content.anchors || [],
      actions,
      viewport: { width: outWidth, height: outHeight },
      width: outWidth,
      height: outHeight,
      fps: safeFps,
      duration: safeDuration,
      screenshotPng: shotPng,
      frameCount: totalFrames,
      warnings,
    };
  } finally {
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch {}
    try {
      capSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, null);
    } catch {}
    try {
      await capSession.clearStorageData();
    } catch {}
  }
}

module.exports = {
  isPrivateHost,
  captureURL,
  isBlockedCapturePage,
  normalizeCapturePlan,
  captureWebTargetOffscreen,
};
