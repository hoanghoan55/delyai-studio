export function getLastProjectsSync() {
  return { status: 'disabled', totalRemote: 0, syncedProjects: 0, at: 0 };
}
const captureSyncHeaders = (r) => r;
export function syncAuthToken() {
  return '';
}

const authHeaders = (extra = {}) => extra;
const j = async r => {
  const text = await r.text();
  let b = null;
  try { b = text ? JSON.parse(text) : {}; } catch { b = null; }
  if (!r.ok) {
    const fallbackMsg = r.status >= 500
      ? 'Máy chủ đang khởi động lại, vui lòng thử lại sau giây lát.'
      : (r.statusText || `Lỗi HTTP ${r.status}`);
    throw Object.assign(new Error((b && b.error) || fallbackMsg), { status: r.status, code: b?.code });
  }
  return b ?? {};
};
function resolveDirectUploadBase() {
  return '';
}
function uploadBinaryXhr(pathUrl, body, extraHeaders = {}, { onProgress } = {}) {
  const url = pathUrl.startsWith('http') ? pathUrl : `${resolveDirectUploadBase()}${pathUrl}`;
  const headers = authHeaders({
    'content-type': 'application/octet-stream',
    ...extraHeaders,
  });
  if (typeof XMLHttpRequest !== 'undefined') {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.withCredentials = true;
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() !== 'content-type' && v != null) xhr.setRequestHeader(k, String(v));
      }
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = e => {
        if (e.lengthComputable && e.total > 0) {
          onProgress?.({ loaded: e.loaded, total: e.total, pct: Math.min(1, e.loaded / e.total) });
        }
      };
      xhr.onload = () => {
        let parsed = null;
        try { parsed = JSON.parse(xhr.responseText || '{}'); } catch { parsed = null; }
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.({ loaded: 1, total: 1, pct: 1 });
          resolve(parsed || {});
        } else {
          reject(Object.assign(new Error(parsed?.error || xhr.statusText || 'Tải tệp thất bại.'), {
            status: xhr.status,
            code: parsed?.code,
          }));
        }
      };
      xhr.onerror = () => reject(Object.assign(new Error('Lỗi kết nối khi tải tệp lên máy chủ.'), { status: 0 }));
      xhr.onabort = () => reject(Object.assign(new Error('Đã hủy tải tệp.'), { status: 0 }));
      xhr.send(body);
    });
  }
  return fetch(url, { method: 'POST', headers, body }).then(j);
}
function postJsonXhr(pathUrl, payload, { onProgress, onUploadComplete } = {}) {
  const headers = authHeaders({ 'content-type': 'application/json' });
  const body = JSON.stringify(payload);
  if (typeof XMLHttpRequest !== 'undefined') {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', pathUrl, true);
      xhr.withCredentials = true;
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() !== 'content-type' && v != null) xhr.setRequestHeader(k, String(v));
      }
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.upload.onprogress = e => {
        if (e.lengthComputable && e.total > 0) {
          onProgress?.({ loaded: e.loaded, total: e.total, pct: Math.min(1, e.loaded / e.total) });
        }
      };
      xhr.upload.onload = () => {
        onProgress?.({ loaded: 1, total: 1, pct: 1 });
        onUploadComplete?.();
      };
      xhr.onload = () => {
        let parsed = null;
        try { parsed = JSON.parse(xhr.responseText || '{}'); } catch { parsed = null; }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed || {});
        } else {
          const fallbackMsg = xhr.status >= 500
            ? 'Máy chủ đang khởi động lại, vui lòng thử lại sau giây lát.'
            : (xhr.statusText || `Lỗi HTTP ${xhr.status}`);
          reject(Object.assign(new Error(parsed?.error || fallbackMsg), {
            status: xhr.status,
            code: parsed?.code,
          }));
        }
      };
      xhr.onerror = () => reject(Object.assign(new Error('Lỗi kết nối khi tải dữ liệu lên máy chủ.'), { status: 0 }));
      xhr.onabort = () => reject(Object.assign(new Error('Đã hủy tải dữ liệu.'), { status: 0 }));
      xhr.send(body);
    });
  }
  return fetch(pathUrl, { method: 'POST', headers, body }).then(j);
}
export const api = {
  renderQueueStatus: () => fetch('/api/render-queue', { headers: authHeaders() }).then(j),
  desktopInfo: () => fetch('/api/desktop/info', { headers: authHeaders() }).then(j),
  openProjectsFolder: () => fetch('/api/desktop/open-projects', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: '{}' }).then(j),
  openProjectFolder: id => fetch(`/api/projects/${encodeURIComponent(id)}/open-folder`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: '{}' }).then(j),
  openProjectMp4: id => fetch(`/api/projects/${encodeURIComponent(id)}/open-mp4`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: '{}' }).then(j),
  submitResearchCapture: (id, payload) => fetch(`/api/projects/${encodeURIComponent(id)}/research-capture`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(payload || {}) }).then(j),
  config: () => fetch('/api/config', { headers: authHeaders(), cache: 'no-store' }).then(j),
  getSettings: () => fetch('/api/settings', { headers: authHeaders(), cache: 'no-store' }).then(j),
  saveSettings: body => fetch('/api/settings', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  testSettings: body => fetch('/api/settings/test', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  voices: (refresh = false) => fetch('/api/voices' + (refresh ? '?refresh=1' : ''), { headers: authHeaders(), cache: 'no-store' }).then(j),
  previewVoice: async (voiceId, text = '', signal, provider = '') => {
    const res = await fetch('/api/voices/preview', {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ voiceId, text, ...(provider ? { provider } : {}) }),
      signal,
    });
    if (!res.ok) {
      let msg = res.statusText || 'Không phát được mẫu giọng đọc';
      let code;
      try { const err = await res.json(); if (err?.error) msg = err.error; code = err?.code; } catch { /* ignore */ }
      throw Object.assign(new Error(msg), { status: res.status, ...(code ? { code } : {}) });
    }
    const blob = await res.blob();
    return {
      blob,
      cached: res.headers.get('x-voice-preview-cached') === '1',
      voiceId: decodeURIComponent(res.headers.get('x-voice-id') || voiceId || ''),
      provider: res.headers.get('x-voice-provider') || provider || '',
    };
  },
  templates: () => fetch('/api/templates', { headers: authHeaders() }).then(j),
  collections: () => fetch('/api/collections', { headers: authHeaders(), cache: 'no-store' }).then(captureSyncHeaders).then(j),
  createCollection: name => fetch('/api/collections', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ name }) }).then(j),
  createCollectionVideo: (id, body) => fetch(`/api/collections/${encodeURIComponent(id)}/videos`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  renameCollection: (id, name) => fetch(`/api/collections/${id}`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ name }) }).then(j),
  captureDesign: (id, sourceVideoId) => fetch(`/api/collections/${id}/designs`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ sourceVideoId }) }).then(j),
  projects: () => fetch('/api/projects', { headers: authHeaders(), cache: 'no-store' }).then(captureSyncHeaders).then(j),
  project: id => fetch(`/api/projects/${id}`, { headers: authHeaders(), cache: 'no-store' }).then(j),
  projectMedia: id => fetch(`/api/projects/${encodeURIComponent(id)}/media`, { headers: authHeaders() }).then(j),
  uploadProjectMedia: (id, attachments, opts) => (opts?.onProgress || opts?.onUploadComplete)
    ? postJsonXhr(`/api/projects/${encodeURIComponent(id)}/media`, { attachments }, opts)
    : fetch(`/api/projects/${encodeURIComponent(id)}/media`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ attachments }) }).then(j),
  uploadProjectMediaRaw: (id, item, { onProgress } = {}) => uploadBinaryXhr(
    `/api/projects/${encodeURIComponent(id)}/media/raw`,
    item?.rawFile || item,
    {
      'x-file-name': encodeURIComponent(item?.name || 'media'),
      'x-mime-type': String(item?.mime || 'application/octet-stream'),
      ...(item?.width ? { 'x-media-width': String(Math.round(item.width)) } : {}),
      ...(item?.height ? { 'x-media-height': String(Math.round(item.height)) } : {}),
      ...(item?.duration ? { 'x-media-duration': String(item.duration) } : {}),
    },
    { onProgress },
  ),
  bgmLibrary: () => fetch('/api/audio/bgm', { headers: authHeaders(), cache: 'no-store' }).then(j),
  uploadBgm: (file, { name, onProgress } = {}) => uploadBinaryXhr(
    '/api/audio/bgm',
    file,
    {
      'x-file-name': encodeURIComponent(file?.name || 'bgm.wav'),
      'x-mime-type': String(file?.type || 'application/octet-stream'),
      ...(name ? { 'x-bgm-name': encodeURIComponent(name) } : {}),
    },
    { onProgress },
  ),
  deleteBgm: trackId => fetch(`/api/audio/bgm/${encodeURIComponent(trackId)}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  setProjectBgm: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/bgm`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  setProjectSfxMode: (id, sfxMode) => fetch(`/api/projects/${encodeURIComponent(id)}/sfx-mode`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ sfxMode }) }).then(j),
  setProjectCaptions: (id, payload) => fetch(`/api/projects/${encodeURIComponent(id)}/captions`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(payload && typeof payload === 'object' ? payload : { captions: payload !== false }) }).then(j),
  uploadVoDraft: (file, { transcript, language, onProgress } = {}) => uploadBinaryXhr(
    '/api/audio/vo-upload',
    file,
    {
      'x-file-name': encodeURIComponent(file?.name || 'voiceover.wav'),
      'x-mime-type': String(file?.type || 'application/octet-stream'),
      ...(transcript ? { 'x-transcript': encodeURIComponent(transcript) } : {}),
      ...(language ? { 'x-language': String(language) } : {}),
    },
    { onProgress },
  ),
  updateVoDraft: (voId, transcript) => fetch(`/api/audio/vo-upload/${encodeURIComponent(voId)}`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ transcript }) }).then(j),
  deleteVoDraft: voId => fetch(`/api/audio/vo-upload/${encodeURIComponent(voId)}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  uploadProjectVo: (id, file, { transcript, language, onProgress } = {}) => uploadBinaryXhr(
    `/api/projects/${encodeURIComponent(id)}/custom-vo`,
    file,
    {
      'x-file-name': encodeURIComponent(file?.name || 'voiceover.wav'),
      'x-mime-type': String(file?.type || 'application/octet-stream'),
      ...(transcript ? { 'x-transcript': encodeURIComponent(transcript) } : {}),
      ...(language ? { 'x-language': String(language) } : {}),
    },
    { onProgress },
  ),
  updateProjectVo: (id, transcript) => fetch(`/api/projects/${encodeURIComponent(id)}/custom-vo`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ transcript }) }).then(j),
  deleteProjectVo: id => fetch(`/api/projects/${encodeURIComponent(id)}/custom-vo`, { method: 'DELETE', headers: authHeaders() }).then(j),
  updateProjectMedia: (id, assetId, patch) => fetch(`/api/projects/${encodeURIComponent(id)}/media/${encodeURIComponent(assetId)}`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(patch) }).then(j),
  analyzeProjectMedia: (id, assetId) => fetch(`/api/projects/${encodeURIComponent(id)}/media/${encodeURIComponent(assetId)}/analyze`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: '{}' }).then(j),
  deleteProjectMedia: (id, assetId) => fetch(`/api/projects/${encodeURIComponent(id)}/media/${encodeURIComponent(assetId)}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  projectDocuments: id => fetch(`/api/projects/${encodeURIComponent(id)}/documents`, { headers: authHeaders() }).then(j),
  deleteProjectDocument: (id, docId) => fetch(`/api/projects/${encodeURIComponent(id)}/documents/${encodeURIComponent(docId)}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  editor: id => fetch(`/api/projects/${encodeURIComponent(id)}/editor`, { headers: authHeaders() }).then(j),
  editorCommands: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/editor`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  editorHistory: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/editor/history`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  editorClearProtection: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/editor/protection`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  editorAsset: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/editor/assets`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  editorProposal: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/editor/proposals`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  editorApplyProposal: (id, proposalId, body) => fetch(`/api/projects/${encodeURIComponent(id)}/editor/proposals/${encodeURIComponent(proposalId)}/apply`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  chat: (body, opts) => (opts?.onProgress || opts?.onUploadComplete)
    ? postJsonXhr('/api/chat', body, opts)
    : fetch('/api/chat', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  editPreflight: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/edit/preflight`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  edit: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/edit`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body) }).then(j),
  cancelPendingEdit: id => fetch(`/api/projects/${encodeURIComponent(id)}/edit/cancel-pending`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: '{}' }).then(j),
  cancel: id => fetch(`/api/projects/${encodeURIComponent(id)}/cancel`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: '{}' }).then(j),
  cancelKeepalive: id => {
    if (!id) return;
    const url = `/api/projects/${encodeURIComponent(id)}/cancel`;
    try {
      fetch(url, {
        method: 'POST',
        headers: authHeaders({ 'content-type': 'application/json' }),
        body: '{}',
        keepalive: true,
      }).catch(() => {});
    } catch { /* ignore */ }
  },
  render: (id, size, force, quality = 'smooth') => fetch(`/api/projects/${id}/render`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ size, force: !!force, quality }) }).then(j),
  rebuild: (id, from) => fetch(`/api/projects/${id}/rebuild`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ from: from === 'code' ? 'code' : 'tts' }) }).then(j),
  projectCode: id => fetch(`/projects/${id}/project.js`, { headers: authHeaders() }).then(r => r.text()),
  remove: id => fetch(`/api/projects/${id}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  setProjectTts: (id, body) => fetch(`/api/projects/${encodeURIComponent(id)}/tts`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  setProjectVoiceSpeed: (id, speed) => fetch(`/api/projects/${encodeURIComponent(id)}/tts-speed`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ speed }) }).then(j),
  userTemplates: () => fetch('/api/user-templates', { headers: authHeaders(), cache: 'no-store' }).then(j),
  userTemplateDetail: id => fetch(`/api/user-templates/${encodeURIComponent(id)}`, { headers: authHeaders(), cache: 'no-store' }).then(j),
  saveUserTemplate: body => fetch('/api/user-templates', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  updateUserTemplate: (id, body) => fetch(`/api/user-templates/${encodeURIComponent(id)}`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  deleteUserTemplate: id => fetch(`/api/user-templates/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  brandKits: () => fetch('/api/brand-kits', { headers: authHeaders(), cache: 'no-store' }).then(j),
  brandKitDetail: id => fetch(`/api/brand-kits/${encodeURIComponent(id)}`, { headers: authHeaders(), cache: 'no-store' }).then(j),
  createBrandKit: body => fetch('/api/brand-kits', { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  updateBrandKit: (id, body) => fetch(`/api/brand-kits/${encodeURIComponent(id)}`, { method: 'PATCH', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify(body || {}) }).then(j),
  deleteBrandKit: id => fetch(`/api/brand-kits/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() }).then(j),
  /* Server TỰ chọn điểm nối theo artefact (body rỗng) — UI không biết project chết ở pha nào. */
  resume: (id, from, extra) => fetch(`/api/projects/${id}/resume`, { method: 'POST', headers: authHeaders({ 'content-type': 'application/json' }), body: JSON.stringify({ ...(from ? { from } : {}), ...(extra && typeof extra === 'object' ? extra : {}) }) }).then(j),
};
