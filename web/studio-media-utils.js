export function normalizeLocalMediaPath(raw, assetBase = '') {
  if (raw && typeof raw === 'object' && typeof raw.file === 'string') raw = raw.file;
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  if (!s || /\0/.test(s)) return s;
  const baseClean = typeof assetBase === 'string' ? assetBase.trim().replace(/\/+$/, '') : '';
  const baseRel = baseClean.replace(/^\/+/, '');
  if (/^https?:\/\//i.test(s)) {
    if (!baseClean) return s;
    try {
      const u = new URL(s);
      const p = u.pathname || '';
      if (p.startsWith(baseClean + '/')) s = p.slice(baseClean.length + 1);
      else return s;
    } catch {
      return s;
    }
  }
  s = s.split(/[?#]/)[0].replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  if (s.split('/').some(seg => seg === '..')) return raw.trim();
  if (baseClean && s.startsWith(baseClean + '/')) s = s.slice(baseClean.length + 1);
  else if (baseRel && s.startsWith(baseRel + '/')) s = s.slice(baseRel.length + 1);
  while (s.startsWith('./')) s = s.slice(2);
  if (s.startsWith('/')) {
    const stripped = s.replace(/^\/+/, '');
    if (/^(?:media|logos|assets|vo)\//i.test(stripped)) s = stripped;
  }
  if (s.includes('%')) {
    try {
      const decoded = decodeURIComponent(s);
      if (decoded && !decoded.split('/').some(seg => seg === '..')) s = decoded;
    } catch { /* keep undecoded */ }
  }
  return s;
}
export function localURL(base, file) {
  const clean = normalizeLocalMediaPath(file, base);
  if (!base || typeof clean !== 'string' || !/^[a-zA-Z0-9_./ -]+$/.test(clean) || clean.startsWith('/') || clean.split('/').some(s => s === '..' || !s))
    throw new Error('Media path must be a relative file inside this project');
  return String(base).replace(/\/+$/, '') + '/' + clean.split('/').map(encodeURIComponent).join('/');
}
export function dimensions(width, height) {
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096) || width * height > 8388608)
    throw new Error('Layer dimensions must be 1..4096, at most 8 megapixels');
}
export function base64(bytes) {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function imageFromURL(url) {
  return new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('HTML image decode failed')); img.src = url; });
}
export function drawSurface(R, image, o = {}) {
  const sw = image.videoWidth || image.naturalWidth || image.width, sh = image.videoHeight || image.naturalHeight || image.height;
  const x = o.x ?? 0, y = o.y ?? 0;
  const w = o.w ?? (o.h == null ? sw : o.h * sw / sh), h = o.h ?? (o.w == null ? sh : o.w * sh / sw);
  const alpha = o.alpha ?? 1, rotation = o.rotation ?? 0;
  if (![x,y,w,h,alpha,rotation].every(Number.isFinite) || w <= 0 || h <= 0) throw new Error('Invalid media viewport');
  const fit = o.fit || 'stretch'; if (!['cover','contain','stretch'].includes(fit)) throw new Error('fit must be cover, contain or stretch');
  const px = Math.max(0,Math.min(1,o.positionX ?? .5)), py = Math.max(0,Math.min(1,o.positionY ?? .5));
  if (![px,py].every(Number.isFinite)) throw new Error('Invalid media position');
  const c = R.ctx; c.save();
  try {
    c.globalAlpha *= Math.max(0,Math.min(1,alpha)); c.translate(x,y); c.rotate(rotation);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    if (o.sourceRect) {
      const r=o.sourceRect;
      if(!['x','y','w','h'].every(k=>Number.isFinite(r[k]))||r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>sw+.01||r.y+r.h>sh+.01)throw new Error('Invalid media source rectangle');
      c.drawImage(image,r.x,r.y,r.w,r.h,0,0,w,h);
    } else if (fit === 'cover') {
      const scale = Math.max(w/sw,h/sh), cw = w/scale, ch = h/scale;
      c.drawImage(image,(sw-cw)*px,(sh-ch)*py,cw,ch,0,0,w,h);
    } else if (fit === 'contain') {
      const scale = Math.min(w/sw,h/sh), dw = sw*scale, dh = sh*scale;
      c.drawImage(image,(w-dw)*px,(h-dh)*py,dw,dh);
    } else c.drawImage(image,0,0,w,h);
  } finally { c.restore(); }
}
