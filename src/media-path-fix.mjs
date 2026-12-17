/**
 * Deterministic media asset path resolver & code normalizer.
 * Fixes LLM confusion between visualAssets[].id (e.g. "upload-...-image")
 * and visualAssets[].file (e.g. "media/upload-....webp").
 */

const SAFE_REL_PATH_RE = /^[a-zA-Z0-9_./ -]+$/;

export function isSafeProjectRelPath(p) {
  return (
    typeof p === 'string' &&
    SAFE_REL_PATH_RE.test(p) &&
    !p.startsWith('/') &&
    !p.split('/').some(seg => seg === '..' || !seg)
  );
}

/**
 * Extract a clean relative candidate path from malformed/prefixed LLM outputs
 * without ever allowing path traversal (`..`) or arbitrary external URLs.
 */
function extractCandidateRelPath(rawPath) {
  let raw = String(rawPath || '').trim();
  if (!raw || /\0/.test(raw)) return null;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const m = u.pathname.match(/\/projects\/[^/]+\/(.+)$/);
      if (!m || !m[1]) return null;
      raw = m[1];
    } catch {
      return null;
    }
  }

  raw = raw.split(/[?#]/)[0].replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (raw.includes('%')) {
    try {
      const decoded = decodeURIComponent(raw);
      if (decoded && !decoded.split('/').some(seg => seg === '..')) {
        raw = decoded;
      }
    } catch { /* keep raw */ }
  }

  if (raw.split('/').some(seg => seg === '..')) return null;

  const projMatch = raw.match(/^\/?projects\/[^/]+\/(.+)$/);
  if (projMatch?.[1]) raw = projMatch[1];

  raw = raw.replace(/^\/+/, '');
  while (raw.startsWith('./')) raw = raw.slice(2);
  if (!raw || raw.split('/').some(seg => !seg || seg === '..')) return null;
  return raw;
}

/**
 * Resolve an invalid/ID-shaped/prefixed path in codegen/runtime to a verified asset.file path.
 * Returns null when rawPath is already canonical, unsafe, unmatched, or ambiguous.
 */
export function resolveMediaAssetFile(rawPath, assets = [], expectedKind = '') {
  const original = String(rawPath || '').trim();
  if (!original || !Array.isArray(assets) || !assets.length) return null;

  const valid = assets.filter(a => a && isSafeProjectRelPath(a.file));
  if (!valid.length) return null;

  // Canonical path already exists in manifest: leave untouched.
  if (isSafeProjectRelPath(original) && valid.some(a => a.file === original)) return null;

  const raw = extractCandidateRelPath(original);
  if (!raw || !isSafeProjectRelPath(raw)) return null;

  const wantKind = ['image', 'video', 'lottie'].includes(expectedKind) ? expectedKind : '';
  const kindOk = a => !wantKind || !a.kind || a.kind === wantKind;

  // 0. Stripped/decoded path matches a canonical verified asset.file (e.g. "/media/a.mp4" -> "media/a.mp4").
  const byFile = valid.find(a => kindOk(a) && a.file === raw);
  if (byFile) return byFile.file;

  const rawBase = raw.split('/').pop() || '';
  const rawStem = rawBase.replace(/\.[^.]+$/, '');
  const rawStemNoKind = rawStem.replace(/-(?:image|video|lottie)$/i, '');

  // 1. Exact asset.id match (supports bare "id", "media/<id>.ext", or "<id>.ext"; never cross-map image <-> video).
  const byId = valid.find(a => {
    const aid = String(a.id || '').trim();
    return Boolean(aid && (aid === raw || (rawBase && aid === rawBase) || (rawStem && aid === rawStem)));
  });
  if (byId) return kindOk(byId) ? byId.file : null;

  // 2. Unambiguous basename match (e.g. "upload-2d6da4216d07.webp").
  const byBase = valid.filter(a => kindOk(a) && rawBase && a.file.split('/').pop() === rawBase);
  if (byBase.length === 1) return byBase[0].file;

  // 3. Unambiguous stem match without extension (including stripping hallucinated -image/-video/-lottie suffixes).
  const byStem = valid.filter(a => {
    if (!kindOk(a)) return false;
    const base = a.file.split('/').pop() || '';
    const stem = base.replace(/\.[^.]+$/, '');
    return Boolean(stem && (stem === rawStem || (rawStemNoKind && stem === rawStemNoKind)));
  });
  if (byStem.length === 1) return byStem[0].file;

  return null;
}

// Captures: 1=prefix, 2=image|video|lottie, 3=keyQuote, 4=keyRaw, 5=pathQuote, 6=rawPath, 7=tail
const MEDIA_REG_CALL_RE = /\b(V\.(image|video|lottie)\(\s*(['"`])((?:\\.|(?!\3)[^\\\r\n])*)\3\s*,\s*)(['"`])((?:\\.|(?!\5)[^\\\r\n])*)\5(\s*[\),])/g;
// Captures V.image/video(key, { file: '...' }) object mistakes
const MEDIA_OBJ_CALL_RE = /\b(V\.(image|video)\(\s*(['"`])((?:\\.|(?!\3)[^\\\r\n])*)\3\s*,\s*)\{\s*file\s*:\s*(['"`])((?:\\.|(?!\5)[^\\\r\n])*)\5[^}]*\}(\s*[\),])/g;
// Captures <img src="..."> attributes inside V.html strings (unescaped or 1-level escaped quotes)
const HTML_IMG_SRC_RE = /(<img\b[^>]*?\bsrc\s*=\s*)(\\?["'])([^"'\\\r\n]+)(\2)/gi;
// Captures svgRig { image: '...' } fields
const RIG_IMAGE_PROP_RE = /(\bimage\s*:\s*)(['"`])((?:\\.|(?!\2)[^\\\r\n])*)\2/g;

/**
 * Rewrite V.image(key, path), V.video(key, path), V.lottie(key, path),
 * V.kit.svgRig image properties, and <img src="..."> literals when path is malformed/prefixed or references an asset ID/stem.
 */
export function normalizeMediaAssetPaths(code, assets = []) {
  if (typeof code !== 'string' || !code || !Array.isArray(assets) || !assets.length) {
    return { code: typeof code === 'string' ? code : '', fixes: [] };
  }
  const fixes = [];
  let nextCode = code.replace(
    MEDIA_REG_CALL_RE,
    (full, prefix, call, _keyQuote, keyRaw, pathQuote, rawPath, tail) => {
      if (pathQuote === '`' && rawPath.includes('${')) return full;
      const expectedKind = call === 'video' ? 'video' : call === 'lottie' ? 'lottie' : 'image';
      const resolved = resolveMediaAssetFile(rawPath, assets, expectedKind);
      if (!resolved || resolved === rawPath) return full;
      if (resolved.includes(pathQuote) || resolved.includes('\\')) return full;
      fixes.push({ call, key: keyRaw, from: rawPath, to: resolved });
      return `${prefix}${pathQuote}${resolved}${pathQuote}${tail}`;
    },
  );
  nextCode = nextCode.replace(
    MEDIA_OBJ_CALL_RE,
    (full, prefix, call, _keyQuote, keyRaw, pathQuote, rawPath, tail) => {
      if (pathQuote === '`' && rawPath.includes('${')) return full;
      const expectedKind = call === 'video' ? 'video' : 'image';
      const resolved = resolveMediaAssetFile(rawPath, assets, expectedKind);
      const cleanRel = resolved || extractCandidateRelPath(rawPath);
      const validFiles = new Set(assets.filter(a => a && isSafeProjectRelPath(a.file)).map(a => a.file));
      if (!cleanRel || !validFiles.has(cleanRel)) return full;
      if (cleanRel.includes(pathQuote) || cleanRel.includes('\\')) return full;
      fixes.push({ call, key: keyRaw, from: `{file:${rawPath}}`, to: cleanRel });
      return `${prefix}${pathQuote}${cleanRel}${pathQuote}${tail}`;
    },
  );
  nextCode = nextCode.replace(
    HTML_IMG_SRC_RE,
    (full, prefix, quote, rawPath, endQuote) => {
      if (!rawPath || rawPath.includes('${') || /^data:/i.test(rawPath)) return full;
      const resolved = resolveMediaAssetFile(rawPath, assets, 'image');
      if (!resolved || resolved === rawPath) return full;
      fixes.push({ call: 'html-img', key: 'src', from: rawPath, to: resolved });
      return `${prefix}${quote}${resolved}${endQuote}`;
    },
  );
  nextCode = nextCode.replace(
    RIG_IMAGE_PROP_RE,
    (full, prefix, quote, rawPath) => {
      if (quote === '`' && rawPath.includes('${')) return full;
      const resolved = resolveMediaAssetFile(rawPath, assets, 'image');
      if (!resolved || resolved === rawPath) return full;
      if (resolved.includes(quote) || resolved.includes('\\')) return full;
      fixes.push({ call: 'svgRig-image', key: 'image', from: rawPath, to: resolved });
      return `${prefix}${quote}${resolved}${quote}`;
    },
  );
  return { code: nextCode, fixes };
}
