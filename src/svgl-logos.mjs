import fs from 'node:fs';
import path from 'node:path';

const SVGL_API_URL = 'https://api.svgl.app';
const MAX_SVG_BYTES = 200 * 1024;
const VALID_ID = /^[a-z0-9-]+$/;
const DEFAULT_TTL_MS = 6 * 3600 * 1000;

let inflightCatalog = null;

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, filePath);
  } finally {
    if (fs.existsSync(tmp)) {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function sanitizeSvgMarkup(markup, name = 'logo.svg') {
  const raw = String(markup || '')
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .trim();
  if (!raw || raw.length > MAX_SVG_BYTES) throw new Error(`${name}: kích thước SVG không hợp lệ (> 200 KB hoặc rỗng)`);
  if (!/<svg[\s>]/i.test(raw) || !/<\/svg>\s*$/i.test(raw)) throw new Error(`${name}: nội dung không phải SVG hoàn chỉnh`);
  if (/<script[\s>]/i.test(raw)) throw new Error(`${name}: có thẻ <script>`);
  if (/<foreignObject[\s>]/i.test(raw)) throw new Error(`${name}: có <foreignObject>`);
  if (/\son[a-z]+\s*=/i.test(raw)) throw new Error(`${name}: có event on*`);
  if (/(?:href|src)\s*=\s*["'](?!\s*#)/i.test(raw)) throw new Error(`${name}: trỏ tài nguyên ngoài`);
  if (/url\(\s*["']?(?!\s*#)/i.test(raw)) throw new Error(`${name}: có CSS url() ngoài #fragment`);
  return raw;
}

export function parseSvgMetadata(svgMarkup = '') {
  const src = String(svgMarkup || '');
  const rootMatch = /<svg\b([^>]*)>/i.exec(src);
  const attrs = rootMatch ? rootMatch[1] : '';

  let viewBox = null;
  const vbMatch = /\bviewBox\s*=\s*["']\s*([^"']+)\s*["']/i.exec(attrs);
  if (vbMatch) {
    const nums = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      viewBox = nums;
    }
  }

  const readDimAttr = attr => {
    const m = new RegExp(`\\b${attr}\\s*=\\s*["']\\s*([0-9.]+)(?:px)?\\s*["']`, 'i').exec(attrs);
    const val = m ? Number(m[1]) : NaN;
    return Number.isFinite(val) && val > 0 ? val : null;
  };
  const attrW = readDimAttr('width');
  const attrH = readDimAttr('height');
  const width = viewBox ? viewBox[2] : (attrW || 512);
  const height = viewBox ? viewBox[3] : (attrH || 512);
  if (!viewBox) viewBox = [0, 0, width, height];

  const colors = [];
  const seen = new Set();
  const colorRe = /\b(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-f]{6})\b/gi;
  let cm;
  while ((cm = colorRe.exec(src)) !== null) {
    const hex = cm[1].toUpperCase();
    if (hex === '#000000' || hex === '#FFFFFF' || seen.has(hex)) continue;
    seen.add(hex);
    colors.push(hex);
    if (colors.length >= 4) break;
  }

  return { width, height, viewBox, colors };
}

export function slugifyLogoId(title, subTitle = '') {
  const combined = subTitle && !/^(wordmark|monochrome)$/i.test(subTitle)
    ? `${title}-${subTitle}`
    : String(title || '');
  const id = combined
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\+/g, 'plus')
    .replace(/#/g, 'sharp')
    .replace(/\./g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return VALID_ID.test(id) ? id : '';
}

export function registerUploadedSvgLogo(projectDir, { slug = '', svgMarkup = '', name = '' } = {}) {
  if (!projectDir) throw new Error('projectDir is required');
  const id = slugifyLogoId(slug || name || 'custom-svg') || 'custom-svg';
  const file = `${id}.svg`;
  const cleanSvg = sanitizeSvgMarkup(svgMarkup, file);
  const logosDir = path.join(projectDir, 'logos');
  const manPath = path.join(logosDir, 'manifest.json');
  writeAtomic(path.join(logosDir, file), cleanSvg);

  const existing = readJsonSafe(manPath);
  const existingList = Array.isArray(existing?.logos) ? existing.logos : [];
  const byId = new Map(existingList.filter(l => l && VALID_ID.test(l.id || '')).map(l => [l.id, l]));
  const displayName = String(name || id).slice(0, 80);
  byId.set(id, {
    id,
    file,
    name: displayName,
    brand: displayName,
    source: 'user-upload',
    license: 'Tệp SVG do người dùng tải lên.',
  });
  const logos = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  writeAtomic(manPath, JSON.stringify({ version: 1, logos }, null, 2) + '\n');
  return { id, file };
}

function inferThemeFromPalette(sb) {
  const bg = String(sb?.palette?.paper || sb?.palette?.bg || '').trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(bg);
  if (!hex) return 'dark';
  const v = parseInt(hex[1], 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.45 ? 'light' : 'dark';
}

export async function fetchSvglCatalog({ cacheDir = null, ttlMs = DEFAULT_TTL_MS, fetchFn = fetch } = {}) {
  const cacheFile = cacheDir ? path.join(cacheDir, 'svgl-catalog.json') : null;
  if (cacheFile) {
    const cached = readJsonSafe(cacheFile);
    if (cached && Array.isArray(cached.items) && Number(cached.fetchedAt) > 0 && Date.now() - cached.fetchedAt < ttlMs) {
      return cached.items;
    }
  }

  const run = async () => {
    try {
      const res = await fetchFn(SVGL_API_URL, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`SVGL HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('Invalid SVGL catalog response');
      if (cacheFile) {
        try { writeAtomic(cacheFile, JSON.stringify({ fetchedAt: Date.now(), items: data })); } catch { /* ignore cache write err */ }
      }
      return data;
    } catch {
      const stale = cacheFile ? readJsonSafe(cacheFile) : null;
      return Array.isArray(stale?.items) ? stale.items : [];
    }
  };

  if (fetchFn === fetch) {
    if (!inflightCatalog) {
      inflightCatalog = run().finally(() => { inflightCatalog = null; });
    }
    return inflightCatalog;
  }
  return run();
}

const AMBIGUOUS_SHORT_WORDS = new Set([
  'ai', 'go', 'pi', 'x', 'c', 'r', 'v', 'in', 'on', 'at', 'by', 'to', 'of',
  'la', 'va', 'co', 'ra', 'di', 'vi', 'vo', 'tu', 've', 'do', 'an', 'en', 'ui',
]);

const BRAND_ECOSYSTEM_EXPANSIONS = [
  { pattern: /\b(?:gemini|deepmind|veo|notebooklm|alphafold)\b/i, extraTerms: ['google', 'gemini'] },
  { pattern: /\b(?:android|chrome|youtube|waymo)\b/i, extraTerms: ['google'] },
  { pattern: /\b(?:chatgpt|gpt[-\s]?\d|sora|dall[-\s]?e|whisper)\b/i, extraTerms: ['openai'] },
  { pattern: /\b(?:claude|sonnet|opus|haiku|anthropic)\b/i, extraTerms: ['claude', 'anthropic'] },
  { pattern: /\b(?:copilot|bing|azure)\b/i, extraTerms: ['microsoft', 'github'] },
  { pattern: /\b(?:llama|threads|whatsapp|instagram|facebook)\b/i, extraTerms: ['meta'] },
  { pattern: /\b(?:iphone|ipad|macbook|ios|macos|siri)\b/i, extraTerms: ['apple'] },
  { pattern: /\b(?:cuda|geforce|rtx|tensorrt)\b/i, extraTerms: ['nvidia'] },
];

export function extractCodeLogoIds(code = '') {
  if (!code || typeof code !== 'string') return [];
  const ids = new Set();
  for (const re of [
    /\.logo\(\s*['"][^'"]+['"]\s*,\s*['"]([a-z0-9-]+)['"]\s*\)/g,
    /\blogo\s*:\s*['"]([a-z0-9-]+)['"]/g,
  ]) {
    let m;
    while ((m = re.exec(code)) !== null) {
      if (m[1] && VALID_ID.test(m[1])) ids.add(m[1]);
    }
  }
  return [...ids];
}

export function findSvglItemById(id, catalog = []) {
  if (!id || !VALID_ID.test(id) || !Array.isArray(catalog)) return null;
  let secondary = null;
  for (let idx = 0; idx < catalog.length; idx++) {
    const item = catalog[idx];
    if (!item || typeof item.title !== 'string') continue;
    const baseId = slugifyLogoId(item.title, '');
    const fullId = slugifyLogoId(item.title, item.subTitle || '');
    if (fullId === id || baseId === id) {
      if (!item.subTitle && baseId === id) return { item, id, score: 100, idx };
      if (!secondary) secondary = { item, id, score: 90, idx };
    }
  }
  if (secondary) return secondary;
  // Fallback prefix match (e.g. id="google" matching first Google entry if exact base doesn't exist)
  for (let idx = 0; idx < catalog.length; idx++) {
    const item = catalog[idx];
    if (!item || typeof item.title !== 'string') continue;
    const baseId = slugifyLogoId(item.title, '');
    if (baseId.startsWith(id + '-') || id.startsWith(baseId + '-')) {
      return { item, id, score: 80, idx };
    }
  }
  return null;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function foldAscii(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function matchSvglLogos({ brief = '', sb = null } = {}, catalog = [], { limit = 12 } = {}) {
  if (!Array.isArray(catalog) || !catalog.length) return [];
  const parts = [brief, sb?.title];
  if (Array.isArray(sb?.scenes)) {
    for (const sc of sb.scenes) {
      parts.push(sc?.name, sc?.visual, sc?.beat);
      if (Array.isArray(sc?.lines)) {
        for (const ln of sc.lines) parts.push(ln?.say || ln?.text);
      }
    }
  }
  const baseText = parts.filter(Boolean).join('\n').slice(0, 12000);
  if (!baseText.trim()) return [];
  const expandedTerms = [];
  for (const rule of BRAND_ECOSYSTEM_EXPANSIONS) {
    if (rule.pattern.test(baseText)) expandedTerms.push(...rule.extraTerms);
  }
  const rawText = expandedTerms.length ? `${baseText}\n${expandedTerms.join(' ')}` : baseText;
  const foldedLower = foldAscii(rawText).toLowerCase();

  const candidates = [];
  for (let idx = 0; idx < catalog.length; idx++) {
    const item = catalog[idx];
    if (!item || typeof item.title !== 'string') continue;
    const title = item.title.trim();
    if (!title) continue;
    const id = slugifyLogoId(title, item.subTitle || '');
    if (!id) continue;

    // Skip sub-variants like "Monochrome" unless we still need more matches; prioritize main brand entries
    const isSecondaryVariant = Boolean(item.subTitle);
    const normTitle = foldAscii(title).toLowerCase().trim();
    const compactTitle = normTitle.replace(/[^a-z0-9]+/g, '');
    if (!compactTitle || compactTitle.length < 2) continue;

    let score = 0;
    if (compactTitle.length <= 2 || AMBIGUOUS_SHORT_WORDS.has(normTitle)) {
      // Short or ambiguous words require exact ASCII word match with uppercase initial (e.g. "Go", "Pi", "C++")
      const exactRe = new RegExp(`(?<![A-Za-z0-9_])${escapeRegex(title)}(?![A-Za-z0-9_])`);
      if (title.length >= 2 && exactRe.test(rawText)) score += 6;
    } else {
      const variants = new Set([normTitle, id.replace(/-/g, ' '), compactTitle]);
      for (const v of variants) {
        if (v.length < 3) continue;
        const re = new RegExp(`(?<![a-z0-9])${escapeRegex(v)}(?![a-z0-9])`);
        if (re.test(foldedLower)) {
          score += v === normTitle ? 10 : 8;
        }
      }
    }

    if (score > 0) {
      score += Math.min(3, title.length * 0.15) - (isSecondaryVariant ? 2.5 : 0);
      candidates.push({ item, id, score, idx });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked = [];
  const seenBase = new Set();
  for (const c of candidates) {
    const baseKey = slugifyLogoId(c.item.title, '');
    if (seenBase.has(baseKey)) continue;
    seenBase.add(baseKey);
    picked.push(c);
    if (picked.length >= Math.max(1, limit)) break;
  }
  return picked;
}

function buildFallbackWordmarkSvg(id) {
  const label = String(id || 'brand')
    .split('-')
    .filter(Boolean)
    .map(w => (w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/[&<>'"]/g, '')
    .slice(0, 18) || 'BRAND';
  const initial = label.charAt(0).toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80" width="240" height="80"><rect x="2" y="8" width="64" height="64" rx="16" fill="#1e293b" stroke="#38bdf8" stroke-width="2.5"/><text x="34" y="51" text-anchor="middle" fill="#f8fafc" font-family="system-ui,-apple-system,sans-serif" font-weight="800" font-size="32">${initial}</text><text x="80" y="49" fill="#f8fafc" font-family="system-ui,-apple-system,sans-serif" font-weight="700" font-size="26">${label}</text></svg>`;
}

export async function ensureProjectSvglLogos(
  projectDir,
  { rootDir = null, brief = '', sb = null, code = '', explicitIds = [], limit = 12, preferTheme = 'auto', fetchFn = fetch, log = () => {} } = {}
) {
  if (!projectDir) return { installed: [], logos: [] };
  const theme = preferTheme === 'auto' ? inferThemeFromPalette(sb) : preferTheme;
  const cacheDir = rootDir ? path.join(rootDir, '.cache') : path.join(projectDir, '.cache');
  const catalog = await fetchSvglCatalog({ cacheDir, fetchFn });

  let diskCode = code || '';
  if (!diskCode) {
    for (const fname of ['body.js', 'project.js']) {
      const fpath = path.join(projectDir, fname);
      if (fs.existsSync(fpath)) {
        try { diskCode += '\n' + fs.readFileSync(fpath, 'utf8'); } catch { /* ignore */ }
      }
    }
  }
  const codeIds = [...new Set([...(Array.isArray(explicitIds) ? explicitIds : []), ...extractCodeLogoIds(diskCode)])];
  const matched = matchSvglLogos({ brief, sb }, catalog, { limit });
  const matchedById = new Map(matched.map(m => [m.id, m]));
  for (const cid of codeIds) {
    if (!matchedById.has(cid)) {
      const found = findSvglItemById(cid, catalog);
      if (found) matchedById.set(cid, found);
    }
  }
  const allTargets = [...matchedById.values()];
  if (!allTargets.length && !codeIds.length) return { installed: [], logos: [] };

  const logosDir = path.join(projectDir, 'logos');
  const manPath = path.join(logosDir, 'manifest.json');
  const existing = readJsonSafe(manPath);
  const existingList = Array.isArray(existing?.logos) ? existing.logos : [];
  const byId = new Map(existingList.filter(l => l && VALID_ID.test(l.id || '')).map(l => [l.id, l]));

  const newlyInstalled = [];
  for (const { item, id } of allTargets) {
    const file = `${id}.svg`;
    const destFile = path.join(logosDir, file);
    if (byId.has(id) && fs.existsSync(destFile)) continue;

    const routeUrl = typeof item.route === 'string'
      ? item.route
      : (item.route?.[theme] || item.route?.dark || item.route?.light || null);
    if (!routeUrl || typeof routeUrl !== 'string') continue;

    try {
      const res = await fetchFn(routeUrl, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const rawSvg = await res.text();
      const cleanSvg = sanitizeSvgMarkup(rawSvg, file);
      writeAtomic(destFile, cleanSvg);
      byId.set(id, {
        id,
        file,
        name: String(item.title || id).slice(0, 80),
        brand: String(item.title || '').slice(0, 80),
        ...(item.url ? { url: String(item.url).slice(0, 200) } : {}),
        source: 'svgl.app',
        license: 'Nhãn hiệu của chủ sở hữu qua svgl.app. Chỉ dùng nội bộ/minh họa.',
      });
      newlyInstalled.push(id);
    } catch {
      /* Skip broken or unsafe SVGs cleanly so builds never block */
    }
  }

  for (const cid of codeIds) {
    if (!VALID_ID.test(cid)) continue;
    const file = `${cid}.svg`;
    const destFile = path.join(logosDir, file);
    if (byId.has(cid) && fs.existsSync(destFile)) continue;
    try {
      const fallbackSvg = sanitizeSvgMarkup(buildFallbackWordmarkSvg(cid), file);
      writeAtomic(destFile, fallbackSvg);
      byId.set(cid, {
        id: cid,
        file,
        name: cid,
        brand: cid,
        source: 'auto-wordmark-fallback',
        license: 'Wordmark tự động thay thế khi logo chưa có trên SVGL.',
      });
      newlyInstalled.push(cid);
    } catch { /* ignore */ }
  }

  const logos = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  if (logos.length) {
    try { writeAtomic(manPath, JSON.stringify({ version: 1, logos }, null, 2) + '\n'); } catch { /* ignore */ }
  }
  if (newlyInstalled.length) {
    log(`SVGL: đã nạp ${newlyInstalled.length} logo thương hiệu gốc (${newlyInstalled.join(', ')})`);
  }
  return { installed: newlyInstalled, logos };
}
