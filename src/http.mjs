import fs from 'node:fs';
import path from 'node:path';
import { createGzip } from 'node:zlib';
import { browserAudio, browserVideo } from './browser-video.mjs';
import { userBgmDir, userVoStagingDir } from './audio-uploads.mjs';

const COMPRESSIBLE_EXTS = new Set(['.js', '.mjs', '.css', '.html', '.json', '.svg', '.txt', '.csv']);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.csv': 'text/csv; charset=utf-8', '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
};

/** Ghép đường dẫn an toàn: không cho thoát khỏi thư mục gốc.
    `root` PHẢI được resolve như vế trái: PROJECTS_DIR ghi gạch chéo (`D:/tmp/x`, kiểu đường dẫn
    trong `.env` Windows và trong container Linux) thì `path.join/normalize` đổi hết sang gạch ngược,
    còn `root` thô vẫn mang gạch chéo ⇒ `startsWith(root + path.sep)` sai với MỌI file thật, và
    server trả 403 cho preview.jpg/out.mp4/project.js của mọi project (đo 13/10: `safeJoin('D:/tmp/…',
    'abc/project.js') === null`). Resolve cả hai bên thì so sánh đúng trên mọi kiểu đường dẫn. */
export function safeJoin(root, rel) {
  if (typeof rel !== 'string' || /\0/.test(rel)) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return null;
  }
  if (/\0/.test(decoded)) return null;
  const r = path.resolve(root);
  const p = path.resolve(r, decoded);
  return p === r || p.startsWith(r + path.sep) ? p : null;
}

/** Gửi file có hỗ trợ Range (cần cho <video> tua được). */
export function sendFile(req, res, file, { cacheControl = 'no-store', frameOptions = null } = {}) {
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
  if (st.isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const etag = cacheControl !== 'no-store' ? `W/"${st.size}-${Math.trunc(st.mtimeMs)}"` : null;
  const base = {
    'content-type': type,
    'cache-control': cacheControl,
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    ...(etag ? { etag } : {}),
    ...(frameOptions ? { 'x-frame-options': frameOptions } : {}),
  };
  if (
    etag
    && !req.headers.range
    && String(req.headers['if-none-match'] || '').split(',').some(t => t.trim() === etag)
  ) {
    res.writeHead(304, {
      'cache-control': cacheControl,
      etag,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      ...(frameOptions ? { 'x-frame-options': frameOptions } : {}),
    });
    return res.end();
  }
  const pipeSafe = (stream, gzip = false) => {
    const out = gzip ? createGzip({ level: 6 }) : null;
    const fail = () => {
      stream.destroy();
      if (out) out.destroy();
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end('Read error');
      } else if (!res.destroyed) {
        res.destroy();
      }
    };
    stream.on('error', fail);
    if (out) out.on('error', fail);
    res.on('close', () => {
      if (!res.writableEnded) {
        stream.destroy();
        if (out) out.destroy();
      }
    });
    if (out) stream.pipe(out).pipe(res);
    else stream.pipe(res);
  };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    let a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]);
    let b = m[1] && m[2] ? +m[2] : st.size - 1;
    b = Math.min(b, st.size - 1);
    if (a > b) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...base, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 });
    return pipeSafe(fs.createReadStream(file, { start: a, end: b }));
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, { ...base, 'content-length': st.size });
    return res.end();
  }
  const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  if (acceptsGzip && COMPRESSIBLE_EXTS.has(ext) && st.size >= 1024) {
    res.writeHead(200, { ...base, 'content-encoding': 'gzip', vary: 'Accept-Encoding' });
    return pipeSafe(fs.createReadStream(file), true);
  }
  res.writeHead(200, { ...base, 'content-length': st.size });
  pipeSafe(fs.createReadStream(file));
}

/** Gửi app.html kèm query ?v= theo mtime/size của runtime scripts để trình duyệt không dùng cache cũ 24h. */
function sendStudioHtml(req, res, file, rootDir) {
  let html;
  try { html = fs.readFileSync(file, 'utf8'); } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found');
  }
  const scripts = [
    ['/assets/vendor/studio-libs.js', 'assets/vendor/studio-libs.js'],
    ['/web/studio.js', 'web/studio.js'],
    ['/web/runtime.js', 'web/runtime.js'],
  ];
  for (const [srcPath, relFile] of scripts) {
    try {
      const st = fs.statSync(path.join(rootDir, relFile));
      const ver = `${Math.trunc(st.mtimeMs)}-${st.size}`;
      html = html.replaceAll(`src="${srcPath}"`, `src="${srcPath}?v=${ver}"`);
    } catch {}
  }
  const buf = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-frame-options': 'SAMEORIGIN',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'content-length': buf.length,
  });
  if (req.method === 'HEAD') return res.end();
  res.end(buf);
}

export function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

export async function readBody(req, limit = 2e6) {
  const declaredLen = Number(req.headers?.['content-length']);
  if (Number.isFinite(declaredLen) && declaredLen > limit) {
    throw Object.assign(new Error('Body quá lớn'), { status: 413 });
  }
  let n = 0; const chunks = [];
  for await (const c of req) {
    n += c.length;
    if (n > limit) throw Object.assign(new Error('Body quá lớn'), { status: 413 });
    chunks.push(c);
  }
  const s = Buffer.concat(chunks).toString('utf8');
  chunks.length = 0;
  if (!s) return {};
  try {
    return JSON.parse(s);
  } catch {
    throw Object.assign(new Error('Dữ liệu JSON không hợp lệ.'), { status: 400 });
  }
}

/** Route tĩnh dùng chung cho server UI và renderer: /web, /assets, /projects. Trả true nếu đã xử lý. */
export function staticRoutes(cfg, req, res, url) {
  if(url.pathname.startsWith('/media-video/')){
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return true;}
    let parts;try{parts=url.pathname.slice('/media-video/'.length).split('/').map(decodeURIComponent);}catch{res.writeHead(400);res.end('Invalid media path');return true;}
    browserVideo(cfg,parts.shift(),parts.join('/')).then(file=>{if(!res.destroyed)sendFile(req,res,file);}).catch(e=>{if(!res.destroyed){res.writeHead(422,{'content-type':'text/plain'});res.end(e.message);}});return true;
  }
  if(url.pathname.startsWith('/media-audio/')){
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return true;}
    let parts;try{parts=url.pathname.slice('/media-audio/'.length).split('/').map(decodeURIComponent);}catch{res.writeHead(400);res.end('Invalid media path');return true;}
    browserAudio(cfg,parts.shift(),parts.join('/')).then(file=>{
      if(res.destroyed)return;
      if(!file){res.writeHead(204,{'cache-control':'no-store'});res.end();return;}
      sendFile(req,res,file);
    }).catch(e=>{if(!res.destroyed){res.writeHead(422,{'content-type':'text/plain'});res.end(e.message);}});return true;
  }
  const dist = path.join(cfg.root, 'web', 'dist');
  const roots = {
    '/app/': dist,
    '/web/': path.join(cfg.root, 'web'),
    '/assets/': path.join(cfg.root, 'assets'),
    '/user-bgm/': userBgmDir(cfg),
    '/user-vo-staging/': userVoStagingDir(cfg),
    '/projects/': cfg.projectsDir,
  };
  const isStudioPath = url.pathname === '/' || url.pathname === '/studio' || url.pathname.startsWith('/studio/');
  if (isStudioPath) {
    const f = path.join(dist, 'app.html');
    if (fs.existsSync(f)) sendStudioHtml(req, res, f, cfg.root);
    else { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Chưa build UI — chạy: npm run build'); }
    return true;
  }
  for (const [prefix, root] of Object.entries(roots)) {
    if (url.pathname.startsWith(prefix)) {
      const rel = url.pathname.slice(prefix.length);
      // Block access to hidden dot-files/folders (e.g. .collections, etc.)
      if (rel.split('/').some(seg => seg.startsWith('.'))) {
        res.writeHead(403, { 'content-type': 'text/plain' });
        res.end('Forbidden');
        return true;
      }
      let f; try { f = safeJoin(root, rel); } catch { f = null; }
      if (!f) { res.writeHead(403); res.end('Forbidden'); return true; }
      const relFromRoot = path.relative(path.resolve(root), f);
      if (!relFromRoot || relFromRoot.split(path.sep).some(seg => seg.startsWith('.'))) {
        res.writeHead(403, { 'content-type': 'text/plain' });
        res.end('Forbidden');
        return true;
      }
      let cacheControl = 'no-store';
      if (prefix === '/app/' && rel.startsWith('assets/')) cacheControl = 'public, max-age=31536000, immutable';
      else if ((prefix === '/assets/' || prefix === '/web/') && url.searchParams.has('v')) cacheControl = 'public, max-age=31536000, immutable';
      else if (prefix === '/assets/' && rel.startsWith('vendor/')) cacheControl = 'no-store';
      else if (prefix === '/app/' || prefix === '/assets/') cacheControl = 'public, max-age=86400';
      sendFile(req, res, f, { cacheControl }); return true;
    }
  }
  return false;
}
