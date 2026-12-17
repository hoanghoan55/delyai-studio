import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { launchBrowser } from './browser.mjs';
import { normalizeCapturePlan } from './capture-plan.mjs';

const VIEWPORT = { width: 1280, height: 720 };
// Include in both file identity and research cache identity when capture quality changes.
export const CAPTURE_PROFILE = Object.freeze({ version: 3, pixelRatio: 2, fps: 30, duration: 6, videoScale: 1.5 });
const hashOf = s => createHash('sha256').update(s).digest('hex').slice(0, 12);

export function redactDisplayUrl(rawUrl) {
  const displayURL = new URL(rawUrl);
  displayURL.username = '';
  displayURL.password = '';
  for (const name of [...displayURL.searchParams.keys()]) {
    if (/token|key|auth|secret|password|code/i.test(name)) displayURL.searchParams.set(name, '[redacted]');
  }
  return displayURL;
}

export function buildCapturedPageRecords({
  key,
  displayURL,
  content = {},
  actions = [],
  viewport = VIEWPORT,
  shotFile = null,
  shotSize = null,
  videoFile = null,
  videoSize = null,
  fps = CAPTURE_PROFILE.fps,
  duration = CAPTURE_PROFILE.duration,
  origin = null,
} = {}) {
  const host = displayURL.hostname;
  const title = content.title || host;
  const anchors = Array.isArray(content.anchors) && content.anchors.length ? { anchors: content.anchors } : {};
  const orientTag = viewport.width < viewport.height ? 'portrait' : 'landscape';
  const originTag = origin === 'brief' ? 'brief-url' : (origin === 'search' ? 'auto-search' : null);
  const source = {
    id: `page-${key}`,
    kind: 'page',
    url: displayURL.toString(),
    title,
    quotes: Array.isArray(content.quotes) ? content.quotes : [],
    actions,
    observedAt: new Date().toISOString(),
  };
  const assets = [];
  if (shotFile) {
    assets.push({
      id: `research-${key}-image`,
      kind: 'image',
      file: shotFile,
      width: shotSize?.width ?? viewport.width * CAPTURE_PROFILE.pixelRatio,
      height: shotSize?.height ?? viewport.height * CAPTURE_PROFILE.pixelRatio,
      role: 'screenshot',
      sourceId: `page-${key}`,
      sourceURL: displayURL.toString(),
      ...anchors,
      tags: ['screenshot', 'website', host, orientTag, ...(originTag ? [originTag] : [])],
      description: `Ảnh chụp ${title}`,
    });
  }
  if (videoFile && videoSize) {
    assets.push({
      id: `research-${key}-video`,
      kind: 'video',
      file: videoFile,
      width: videoSize.width,
      height: videoSize.height,
      fps,
      duration,
      role: 'screen-recording',
      sourceId: `page-${key}`,
      sourceURL: displayURL.toString(),
      capture: { version: 1, viewport, actions },
      ...anchors,
      tags: ['screen recording', 'website', host, orientTag, ...(originTag ? [originTag] : [])],
      description: `Quay cuộn trang ${title}`,
    });
  }
  return { source, assets };
}

async function settlePage(page) {
  await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
  // Analytics/live sockets must not keep capture waiting for networkidle indefinitely.
  await page.evaluate(async () => {
    const visible = [...document.images].filter(img => {
      const r = img.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight;
    });
    await Promise.race([
      Promise.all([document.fonts.ready, ...visible.map(img => img.decode().catch(() => {}))]),
      new Promise(resolve => setTimeout(resolve, 3000))
    ]);
  });
  await page.waitForTimeout(200);
}

function encodeCapture(cfg, dir, file, size) {
  return new Promise((resolve, reject) => {
    const child = spawn(cfg.ffmpeg || 'ffmpeg', ['-hide_banner','-loglevel','error','-y',
      '-framerate',String(CAPTURE_PROFILE.fps),'-i',path.join(dir,'frame-%04d.jpg'),
      '-vf',`scale=${size.width}:${size.height}:flags=lanczos,setsar=1`,
      '-an','-c:v','libvpx-vp9','-threads','2','-row-mt','1','-deadline','realtime','-cpu-used','5',
      '-crf','16','-b:v','0','-pix_fmt','yuv420p','-g',String(CAPTURE_PROFILE.fps),file],
      { stdio: ['ignore','ignore','pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-4000); });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Screen capture encoding timed out')); }, 120000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('Screen capture encoding: ' + stderr.trim())); });
  });
}

/** Fixed output-frame steps, rather than wall-clock wheel events that drop frames on busy pages. */
async function recordPage(page, tempDir, actions, plan, warnings) {
  await page.addStyleTag({ content: 'html,body,*{scroll-behavior:auto!important;scroll-snap-type:none!important;caret-color:transparent!important}' });
  const fps = CAPTURE_PROFILE.fps, frames = fps * CAPTURE_PROFILE.duration;
  let active=null, origin=null, distance=0;
  const started=new Set();
  const ease = p => { p = Math.max(0,Math.min(1,p)); return p*p*(3-2*p); };
  for (let i = 0; i < frames; i++) {
    const t = i / fps;
    for(const [index,step] of plan.steps.entries())if(!started.has(index)&&t+1e-7>=step.at){
      started.add(index);active=step;
      origin=await page.evaluate(()=>({x:scrollX,y:scrollY}));distance=0;
      try {
        if(step.kind==='hold')actions.push({at:t,kind:'hold'});
        else if(step.kind==='scrollTo') {
          if(step.target){const heading=page.getByRole('heading',{name:step.target.name,exact:true});
            if(await heading.count()!==1)throw new Error('Heading is missing or ambiguous');
            const box=await heading.boundingBox();if(!box)throw new Error('Heading is hidden');
            distance=await page.evaluate(({top})=>Math.max(0,Math.min(document.scrollingElement.scrollHeight-innerHeight,scrollY+top-innerHeight*.25))-scrollY,{top:box.y});
          } else distance=await page.evaluate(()=>Math.min(450,Math.max(0,document.scrollingElement.scrollHeight-innerHeight-scrollY)));
          actions.push({at:t,kind:'scroll'});
        } else {
          const tab=page.getByRole('tab',{name:step.target.name,exact:true});
          if(await tab.count()!==1||!await tab.isVisible()||!await tab.getAttribute('aria-controls')||await tab.getAttribute('type')==='submit')throw new Error('Tab is not a unique read-only navigation target');
          const before=await tab.boundingBox(),vp=page.viewportSize();
          if(!before||before.x<0||before.y<0||before.x+before.width>vp.width||before.y+before.height>vp.height)throw new Error('Tab is outside capture viewport');
          // trial disallows scrolling to an off-screen target before the encoded action frame.
          await tab.click({trial:true,timeout:1500});await tab.click({timeout:1500});await settlePage(page);
          const box=await tab.boundingBox();const rect=box?{x:box.x/vp.width,y:box.y/vp.height,w:box.width/vp.width,h:box.height/vp.height}:null;
          actions.push({at:t,kind:'tab',...(rect&&rect.x>=0&&rect.y>=0&&rect.x+rect.w<=1&&rect.y+rect.h<=1?{rect}:{})});
        }
      }catch(e){warnings.push('Capture step skipped: '+e.message);active=null;}
    }
    const file = path.join(tempDir,`frame-${String(i).padStart(4,'0')}.jpg`);
    // Hold frames are still sampled: real page animations retain their visible states.
    if(active?.kind==='scrollTo')await page.evaluate(({x,y}) => window.scrollTo({left:x,top:y,behavior:'instant'}), {x:origin.x,y:origin.y+distance*ease((t-active.at)/active.duration)});
    await page.screenshot({ path:file, type:'jpeg', quality:95, fullPage:false, scale:'device', timeout:10000 });
  }
}

export function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1') return true;
  if (net.isIP(h) === 4) {
    const [a,b] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168;
  }
  if (net.isIP(h) === 6) return h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:') || h === '::';
  return false;
}

export function captureURL(raw, { allowPrivate = false } = {}) {
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !u.hostname)
    throw new Error('Capture requires an HTTP(S) URL without embedded credentials');
  if (!allowPrivate && isPrivateHost(u.hostname)) throw new Error('Discovered private/local URL is not capturable');
  u.hash = '';
  return u.toString();
}

export function isBlockedCapturePage(finalUrl, content = {}) {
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
    if (anchors.length > 0 && anchors.every(a => genericLabels.test(String(a.label || '').trim())) && quotes.length === 0) {
      return `Trang đích chỉ hiển thị màn hình đăng nhập/báo lỗi (${u.hostname})`;
    }
  } catch { /* ignore URL parse failure */ }
  return null;
}

function cleanTemp(dir) {
  if (!dir || !fs.existsSync(dir)) return;
  // This directory is created by mkdtemp directly below the project. Only unlink its immediate files.
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isFile()) fs.unlinkSync(file);
  }
  fs.rmdirSync(dir);
}

/** Read and record only user-given URLs or the two bounded public search hits. */
export async function capturePages(cfg, projectDir, targets, { browserFactory = launchBrowser, viewport = VIEWPORT } = {}) {
  if(![viewport.width,viewport.height].every(n=>Number.isInteger(n)&&n>=320&&n<=1920))throw new Error('Invalid browser capture viewport');
  const sources = [], assets = [], warnings = [];
  if (!targets.length) return { sources, assets, warnings };
  const mediaDir = path.join(projectDir, 'media'); fs.mkdirSync(mediaDir, { recursive: true });
  let browser;
  try { browser = await browserFactory(cfg); }
  catch (e) { return { sources, assets, warnings: ['Chromium capture unavailable: ' + e.message] }; }
  try {
    for (const target of targets.slice(0, 2)) {
      let context, page, tempDir;
      const original = target.url;
      try {
        const allowPrivate = target.origin === 'brief' && isPrivateHost(new URL(original).hostname);
        const url = captureURL(original, { allowPrivate });
        const targetOrigin=new URL(url).origin,dnsCache=new Map();
        const capturePlan=normalizeCapturePlan(target.capturePlan);
        const key = hashOf(url+'|'+JSON.stringify({viewport,...CAPTURE_PROFILE,capturePlan})), shotFile = `media/research-${key}.png`, videoFile = `media/research-${key}.webm`;
        const shotPath = path.join(projectDir, shotFile), videoPath = path.join(projectDir, videoFile);
        tempDir = fs.mkdtempSync(path.join(projectDir, '.capture-tmp-'));
        context = await browser.newContext({ viewport, deviceScaleFactor: CAPTURE_PROFILE.pixelRatio, acceptDownloads: false });
        page = await context.newPage();
        await page.route('**/*', async route => {
          const requestURL = route.request().url();
          try {
            const u = new URL(requestURL);
            if (['http:', 'https:'].includes(u.protocol)) {
              captureURL(requestURL, { allowPrivate });
              if(isPrivateHost(u.hostname)&&u.origin!==targetOrigin)throw new Error('Unexpected private origin');
              if(target.origin!=='brief'&&!isPrivateHost(u.hostname)){
                if(!dnsCache.has(u.hostname))dnsCache.set(u.hostname,dns.lookup(u.hostname,{all:true}));
                const addresses=await dnsCache.get(u.hostname);
                if(addresses.some(a=>isPrivateHost(a.address)))throw new Error('Search target resolves to private network');
              }
            }
            return route.continue();
          } catch { return route.abort(); }
        });
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 18000 });
        captureURL(page.url(), { allowPrivate }); // Do not keep a redirected private page.
        await settlePage(page);
        const content = await page.evaluate(() => {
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
                    pName ? `Sản phẩm: ${pName}` : '',
                    brand ? `Thương hiệu: ${brand}` : '',
                    price ? `Giá: ${price} ${currency}` : '',
                    rating ? `Đánh giá: ${rating}/5${reviewCount ? ` (${reviewCount} đánh giá)` : ''}` : ''
                  ].filter(Boolean);
                  if (parts.length) productQuotes.push(parts.join(' | ').slice(0, 360));
                  if (item.description && typeof item.description === 'string') {
                    const cleanDesc = item.description.replace(/\s+/g, ' ').trim().slice(0, 360);
                    if (cleanDesc.length >= 24) productQuotes.push(cleanDesc);
                  }
                }
              }
            }
          } catch { /* ignore malformed json-ld */ }
          const ogPrice = metaOf('meta[property="product:price:amount"]') || metaOf('meta[property="og:price:amount"]');
          const ogCurrency = metaOf('meta[property="product:price:currency"]') || metaOf('meta[property="og:price:currency"]') || 'VND';
          if (ogPrice && !productQuotes.some(q => q.includes('Giá:'))) {
            productQuotes.push(`Sản phẩm: ${ogTitle || title} | Giá: ${ogPrice} ${ogCurrency}`.slice(0, 360));
          }
          const main = document.querySelector('main, [role="main"], article') || document.body;
          const lines = (main?.innerText || '').slice(0,30000).split(/\n+/).map(s => s.replace(/\s+/g, ' ').trim())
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
            const label = (el.innerText || el.textContent || el.getAttribute('aria-label') || fallbackLabel || '').replace(/\s+/g, ' ').trim().slice(0, 100);
            if (!label) continue;
            const rect = { x: round4(r.left / vw), y: round4(r.top / vh), w: round4(r.width / vw), h: round4(r.height / vh) };
            if (rect.w <= 0 || rect.h <= 0 || rect.x + rect.w > 1 || rect.y + rect.h > 1) continue;
            if (anchors.some(a => Math.abs(a.rect.x - rect.x) < 0.02 && Math.abs(a.rect.y - rect.y) < 0.02 && Math.abs(a.rect.w - rect.w) < 0.02)) continue;
            anchors.push({ id: `${kind}-${anchors.length + 1}`, kind, label, rect });
          }
          return { title, quotes, anchors };
        });
        const blockedReason = isBlockedCapturePage(page.url(), content);
        if (blockedReason) throw new Error(blockedReason);
        if (!fs.existsSync(shotPath)) await page.screenshot({ path: shotPath, fullPage: false, animations: 'disabled', scale:'device' });
        const sidecar=path.join(projectDir,`media/research-${key}.capture.json`);
        let actions=[],cacheValid=false;
        try{const saved=JSON.parse(fs.readFileSync(sidecar,'utf8'));if(saved.version===1&&saved.profileVersion===CAPTURE_PROFILE.version&&saved.viewport?.width===viewport.width&&saved.viewport?.height===viewport.height&&Array.isArray(saved.actions)&&saved.actions.length<=32&&saved.actions.every(a=>Number.isFinite(a.at)&&a.at>=0&&a.at<6&&['hold','scroll','tab'].includes(a.kind))){actions=saved.actions;cacheValid=true;}}catch{/* A missing or malformed sidecar requires recapture. */}
        let videoReady=fs.existsSync(videoPath)&&cacheValid;
        const videoSize={width:2*Math.round(viewport.width*CAPTURE_PROFILE.videoScale/2),height:2*Math.round(viewport.height*CAPTURE_PROFILE.videoScale/2)};
        if (!fs.existsSync(videoPath)||!cacheValid) try {
          actions=[];await recordPage(page,tempDir,actions,capturePlan,warnings);
          const encoded=path.join(tempDir,'capture.webm');
          await encodeCapture(cfg,tempDir,encoded,videoSize);
          fs.renameSync(encoded,videoPath);
          fs.writeFileSync(sidecar,JSON.stringify({version:1,profileVersion:CAPTURE_PROFILE.version,viewport,actions}));
          videoReady=true;
        } catch(e) { warnings.push('Screen recording unavailable; screenshot preserved: '+e.message); }
        const displayURL = redactDisplayUrl(page.url());
        await context.close(); context = null;
        const record = buildCapturedPageRecords({
          key,
          displayURL,
          content,
          actions,
          viewport,
          shotFile: fs.existsSync(shotPath) ? shotFile : null,
          shotSize: { width: viewport.width * CAPTURE_PROFILE.pixelRatio, height: viewport.height * CAPTURE_PROFILE.pixelRatio },
          videoFile: videoReady ? videoFile : null,
          videoSize,
          fps: CAPTURE_PROFILE.fps,
          duration: CAPTURE_PROFILE.duration,
          origin: target.origin || null,
        });
        sources.push(record.source);
        assets.push(...record.assets);
      } catch (e) {
        let label;try{const u=new URL(original);label=u.origin+u.pathname;}catch{label='invalid URL';}
        warnings.push(`Capture ${label}: ${e.message}`);
      }
      finally {
        if (context) await context.close().catch(() => {});
        if (tempDir) try { cleanTemp(tempDir); } catch (e) { warnings.push(`Capture temp cleanup: ${e.message}`); }
      }
    }
  } finally { await browser.close(); }
  return { sources, assets, warnings };
}
