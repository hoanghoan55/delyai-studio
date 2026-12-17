export const ACCEPT_VISUAL_MEDIA = 'image/png,image/jpeg,image/webp,image/svg+xml,video/mp4,video/webm,video/quicktime,video/x-matroska,.png,.jpg,.jpeg,.webp,.svg,.mp4,.webm,.mov,.m4v,.mkv';
export const ACCEPT_DOCS = 'application/pdf,.pdf,.md,.markdown,text/markdown,text/plain,.txt,.text,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,text/csv,.csv,.tsv,text/tab-separated-values,application/json,.json';
export const ACCEPT_MEDIA = `${ACCEPT_VISUAL_MEDIA},${ACCEPT_DOCS}`;
export const ACCEPT_AUDIO = '.mp3,.wav,.m4a,.aac,.ogg,.flac,audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/flac,audio/webm';
export const ACCEPT_COMPOSER_MEDIA = `${ACCEPT_MEDIA},${ACCEPT_AUDIO}`;
export const MAX_MEDIA_FILES = 6;
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_PROJECT_MEDIA_BYTES = 150 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

const AUDIO_EXTS = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']);

const IMAGE_EXTS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };
const VIDEO_EXTS = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska' };
const DOC_EXTS = {
  pdf: { format: 'pdf', mime: 'application/pdf' },
  md: { format: 'md', mime: 'text/markdown' },
  markdown: { format: 'md', mime: 'text/markdown' },
  txt: { format: 'txt', mime: 'text/plain' },
  text: { format: 'txt', mime: 'text/plain' },
  docx: { format: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  csv: { format: 'csv', mime: 'text/csv' },
  tsv: { format: 'csv', mime: 'text/tab-separated-values' },
  json: { format: 'json', mime: 'application/json' },
};

export function isAudioFile(file) {
  if (!file) return false;
  const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
  if (mime.startsWith('audio/')) return true;
  const name = String(file.name || '');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  return AUDIO_EXTS.has(ext);
}

export function probeAudioDuration(file) {
  if (!file || typeof document === 'undefined' || typeof URL === 'undefined') return Promise.resolve(0);
  return new Promise(resolve => {
    let url = '';
    try {
      url = URL.createObjectURL(file);
    } catch {
      resolve(0);
      return;
    }
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    let done = false;
    const finish = dur => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { audio.removeAttribute('src'); audio.load(); } catch { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      resolve(Number.isFinite(dur) && dur > 0 ? +dur.toFixed(1) : 0);
    };
    const timer = setTimeout(() => finish(0), 3000);
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function inferMediaInfo(file) {
  const mime = String(file?.type || '').split(';')[0].trim().toLowerCase();
  const name = String(file?.name || 'media');
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (IMAGE_EXTS[ext]) return { kind: 'image', mime: mime.startsWith('image/') ? mime : IMAGE_EXTS[ext] };
  if (VIDEO_EXTS[ext]) return { kind: 'video', mime: mime.startsWith('video/') ? mime : VIDEO_EXTS[ext] };
  if (DOC_EXTS[ext]) return { kind: 'document', format: DOC_EXTS[ext].format, mime: DOC_EXTS[ext].mime };
  if (mime.startsWith('image/')) {
    if (mime.includes('svg')) return { kind: 'image', mime: 'image/svg+xml' };
    if (mime.includes('png') || mime.includes('jpeg') || mime.includes('jpg') || mime.includes('webp')) {
      return { kind: 'image', mime };
    }
    return null;
  }
  if (mime.startsWith('video/')) {
    if (mime.includes('mp4') || mime.includes('webm') || mime.includes('quicktime') || mime.includes('matroska') || mime.includes('m4v')) {
      return { kind: 'video', mime };
    }
    return null;
  }
  if (mime === 'application/pdf' || mime === 'application/x-pdf') return { kind: 'document', format: 'pdf', mime: 'application/pdf' };
  if (mime === 'text/markdown' || mime === 'text/x-markdown') return { kind: 'document', format: 'md', mime: 'text/markdown' };
  if (mime === 'text/plain') return { kind: 'document', format: 'txt', mime: 'text/plain' };
  if (mime.includes('wordprocessingml.document')) return { kind: 'document', format: 'docx', mime };
  if (mime === 'text/csv' || mime === 'application/csv') return { kind: 'document', format: 'csv', mime: 'text/csv' };
  if (mime === 'text/tab-separated-values') return { kind: 'document', format: 'csv', mime };
  if ((mime === 'application/json' || mime === 'text/json') && !ext) return { kind: 'document', format: 'json', mime: 'application/json' };
  return null;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Không đọc được tệp "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

function probeImage(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1080, height: img.naturalHeight || 1080 });
    img.onerror = () => resolve({ width: 1080, height: 1080 });
    img.src = src;
  });
}

function probeVideo(src) {
  return new Promise(resolve => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    const timer = setTimeout(() => resolve({ width: 1080, height: 1920, duration: 5 }), 5000);
    v.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve({
        width: v.videoWidth || 1080,
        height: v.videoHeight || 1920,
        duration: Number.isFinite(v.duration) && v.duration > 0 ? +v.duration.toFixed(2) : 5,
      });
    };
    v.onerror = () => {
      clearTimeout(timer);
      resolve({ width: 1080, height: 1920, duration: 5 });
    };
    v.src = src;
  });
}

export async function readMediaFiles(fileList, { existingCount = 0, maxFiles = MAX_MEDIA_FILES, maxBytes = MAX_MEDIA_BYTES, skipBase64AboveBytes = null, onProgress = null } = {}) {
  const incoming = Array.from(fileList || []);
  const slots = Math.max(0, maxFiles - existingCount);
  const items = [];
  const errors = [];
  if (!incoming.length) return { items, errors };
  if (slots <= 0) {
    return { items, errors: [`Tối đa ${maxFiles} tệp mỗi lần đính kèm.`] };
  }
  if (incoming.length > slots) {
    errors.push(`Chỉ giữ ${slots} tệp đầu (tối đa ${maxFiles} tệp mỗi lần).`);
  }
  const selected = incoming.slice(0, slots);
  const total = selected.length;
  let done = 0;
  for (const file of selected) {
    onProgress?.({ done, total, currentName: file.name || 'tệp', pct: total ? Math.round((done / total) * 100) : 0 });
    const info = inferMediaInfo(file);
    if (!info) {
      errors.push(`"${file.name}": chỉ hỗ trợ ảnh (PNG, JPG, WebP, SVG), video (MP4, WebM, MOV, MKV) và tài liệu (PDF, MD, TXT, DOCX, CSV, JSON).`);
      done++;
      onProgress?.({ done, total, currentName: file.name || 'tệp', pct: total ? Math.round((done / total) * 100) : 100 });
      continue;
    }
    if (!file.size) {
      errors.push(`"${file.name}": tệp rỗng.`);
      done++;
      onProgress?.({ done, total, currentName: file.name || 'tệp', pct: total ? Math.round((done / total) * 100) : 100 });
      continue;
    }
    const sizeLimit = info.kind === 'document' ? Math.min(maxBytes, MAX_DOCUMENT_BYTES) : maxBytes;
    if (file.size > sizeLimit) {
      errors.push(`"${file.name}" quá lớn (${(file.size / 1024 / 1024).toFixed(1)} MB, tối đa ${Math.round(sizeLimit / 1024 / 1024)} MB).`);
      done++;
      onProgress?.({ done, total, currentName: file.name || 'tệp', pct: total ? Math.round((done / total) * 100) : 100 });
      continue;
    }
    try {
      const skipBase64 = skipBase64AboveBytes != null && file.size > skipBase64AboveBytes;
      const dataUrl = skipBase64 ? null : await readAsDataUrl(file);
      const b64 = dataUrl ? dataUrl.replace(/^data:[^;]+;base64,/i, '') : null;
      const id = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (info.kind === 'document') {
        items.push({
          id,
          name: file.name || `document.${info.format || 'txt'}`,
          mime: info.mime,
          kind: 'document',
          format: info.format,
          sizeBytes: file.size,
          data: b64,
          rawFile: file,
          previewUrl: null,
        });
      } else if (info.kind === 'image') {
        const objectUrl = dataUrl ? null : URL.createObjectURL(file);
        const src = dataUrl || objectUrl;
        const dims = await probeImage(src);
        items.push({
          id,
          name: file.name || 'image.png',
          mime: info.mime,
          kind: 'image',
          width: dims.width,
          height: dims.height,
          data: b64,
          rawFile: file,
          previewUrl: src,
          ...(objectUrl ? { isObjectUrl: true } : {}),
        });
      } else {
        const objectUrl = URL.createObjectURL(file);
        const vMeta = await probeVideo(objectUrl);
        items.push({
          id,
          name: file.name || 'video.mp4',
          mime: info.mime,
          kind: 'video',
          width: vMeta.width,
          height: vMeta.height,
          duration: vMeta.duration,
          data: b64,
          rawFile: file,
          previewUrl: objectUrl,
          isObjectUrl: true,
        });
      }
    } catch (err) {
      errors.push(err?.message || `Không đọc được "${file.name}".`);
    }
    done++;
    onProgress?.({ done, total, currentName: file.name || 'tệp', pct: total ? Math.round((done / total) * 100) : 100 });
  }
  return { items, errors };
}

export function revokeMediaItem(item) {
  if (item?.isObjectUrl && item.previewUrl) {
    try { URL.revokeObjectURL(item.previewUrl); } catch { /* ignore */ }
  }
}
