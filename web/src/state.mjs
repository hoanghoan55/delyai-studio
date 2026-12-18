import { useSyncExternalStore } from 'react';
import { api, getLastProjectsSync } from './api.mjs';
import { buildCompletionNotice, mergePendingStepEvent } from './tokenStreamFormat.mjs';
import { probeAudioDuration } from './media-upload.mjs';
import { CAPTION_STYLES } from '../../src/caption-styles.mjs';
import { detectExplicitLanguageDirective, detectNaturalPromptLanguage, normalizeLanguage, ELEVENLABS_DEFAULT_EN_VOICE_ID } from '../../src/language.mjs';
import { inferNotificationCategory, inferNotificationTone } from '../../src/compatibility.mjs';
import { findStylePreset } from './stylePresets.mjs';

const canDesktopCapture = () => (
  typeof window !== 'undefined' &&
  typeof window.motionDesktop?.captureWebTargetStart === 'function' &&
  typeof window.motionDesktop?.onCaptureWebFrame === 'function' &&
  typeof window.motionDesktop?.ackCaptureWebFrame === 'function' &&
  typeof VideoEncoder === 'function' &&
  typeof VideoFrame === 'function'
);

export const NAMES = {
  research: 'Đọc nguồn & tư liệu',
  narrative: 'Kịch bản nội dung',
  creative_brief: 'Định hướng sáng tạo',
  audio_plan: 'Thiết kế âm thanh',
  timing: 'Cân chỉnh nhịp thoại',
  timing_edit: 'Tinh chỉnh nhịp điệu',
  editorial: 'Cần duyệt nội dung',
  storyboard: 'Thiết kế phân cảnh',
  voice: 'Khởi tạo giọng đọc',
  analyze: 'Đồng bộ nhịp điệu',
  timeline: 'Khởi tạo timeline',
  code: 'Dựng hoạt họa & đồ họa',
  validate: 'Kiểm tra & hoàn thiện',
  critic: 'Kiểm tra chất lượng thị giác',
  edit: 'Chỉnh sửa hoạt họa',
  repair: 'Tự sửa & tối ưu lỗi',
  render_ready: 'Sẵn sàng xuất video',
  render: 'Xuất bản video',
  agent: 'Creative Agent',
  orchestrator: 'Điều phối kế hoạch',
  thinking: 'Phân tích & suy nghĩ',
  qa: 'Kiểm chuẩn kỹ thuật',
  error: 'Thông báo'
};

/* Port tu web/index.html (Task 2): S dong 118 + baseline/log them cho store.
   S.live duoc cap nhat theo logic that: job start/end reset, stage dat `${NAMES[...]}: ${message}`,
   tokens dat "Model đang viết… N ký tự" (index.html:168) — khong phai chi stage. */
const EMPTY_PROJECT_STATE = {
  collectionId: null,
  designVersion: null,
  hasStoryboard: false,
  meta: null,
  visualAssets: [],
  documents: [],
  timeline: null,
  storyboard: null,
  reelPlan: null,
  audioPlan: null,
  cues: null,
  creativeBrief: null,
  narrative: null,
  projectLoadError: '',
  duration: 15,
  chat: [],
  actions: [],
  live: '',
  baseline: 0,
  log: '',
  think: '',
  skills: [],
  thinkOpen: false,
  busy: false,
  renderPct: undefined,
  renderTxt: '',
  streamError: '',
  fallback: null,
  hasCode: false,
  hasVideo: false,
  hasPreview: false,
  renderGate: null,
  jump: null,
  targetScene: null,
  codeLive: '',
  streamChars: 0,
  liveCodePreview: null,
  sendError: '',
  tabReq: null,
  streamSteps: [],
  nextVideoMode: null,
  lastVideoId: null,
  selectedBgm: null,
  lastActiveBgm: null,
  sfxMode: 'auto',
  captions: true,
  captionStyle: '',
  customVoDraft: null,
  language: 'vi',
  languagePinned: false,
  ttsSpeedSel: 0,
  scriptGenre: '',
  projectLoading: false,
  buildNotice: null,
  uploadProgress: null,
};
export const STUDIO_ACCENTS = ['minimal', 'mono', 'sage', 'rose'];

const initialTheme = (() => {
  try {
    const saved = localStorage.getItem('delyai:studio-theme');
    return saved === 'light' ? 'light' : 'dark';
  } catch { return 'dark'; }
})();
const initialAccent = (() => {
  try {
    const saved = localStorage.getItem('delyai:studio-accent');
    return STUDIO_ACCENTS.includes(saved) ? saved : 'minimal';
  } catch { return 'minimal'; }
})();
const initialLiveCode = (() => {
  try { return localStorage.getItem('delyai:studio-live-code') !== '0'; }
  catch { return true; }
})();
const initialUiLang = (() => {
  let resolved = 'en';
  try {
    if (typeof location !== 'undefined' && location.search) {
      const q = new URLSearchParams(location.search).get('lang');
      if (q === 'en' || q === 'vi') {
        try { localStorage.setItem('ma_ui_lang', q); } catch { /* ignore */ }
        resolved = q;
        try { if (typeof document !== 'undefined') document.documentElement.lang = resolved; } catch { /* ignore */ }
        return resolved;
      }
    }
    const saved = localStorage.getItem('ma_ui_lang');
    if (saved === 'en' || saved === 'vi') resolved = saved;
  } catch { /* ignore */ }
  try { if (typeof document !== 'undefined') document.documentElement.lang = resolved; } catch { /* ignore */ }
  return resolved;
})();
const NOTIF_STORAGE_KEY = 'delyai:studio-notifications-v1';
const MAX_NOTIFICATIONS = 40;
const MAX_TOASTS = 4;
const DEFAULT_BRAND_KIT_OVERRIDES = { voiceDna: true, mascot: true, lockPalette: true };

function sanitizeNotifAction(action) {
  if (!action || typeof action !== 'object' || !action.label) return null;
  return {
    label: String(action.label).slice(0, 60),
    kind: String(action.kind || 'custom'),
    ...(action.projectId ? { projectId: String(action.projectId) } : {}),
    ...(action.tab ? { tab: String(action.tab) } : {}),
  };
}

function loadStoredNotifications() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_NOTIFICATIONS)
      .filter(n => n && typeof n.id === 'string' && typeof n.title === 'string');
  } catch {
    return [];
  }
}

function persistNotifications(list) {
  try {
    if (typeof localStorage === 'undefined') return;
    const compact = (list || []).slice(0, MAX_NOTIFICATIONS).map(item => ({
      id: item.id,
      tone: item.tone || 'info',
      category: item.category || 'system',
      title: item.title,
      ...(item.detail ? { detail: item.detail } : {}),
      createdAt: item.createdAt,
      read: Boolean(item.read),
      ...(item.projectId ? { projectId: item.projectId } : {}),
      ...(item.action ? { action: sanitizeNotifAction(item.action) } : {}),
    }));
    localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    /* ignore quota/SSR */
  }
}

let notifSeq = 0;
let lastDedupedToast = { key: '', at: 0 };

let S = { id: null, ...EMPTY_PROJECT_STATE, theme: initialTheme, accent: initialAccent, liveCodeEnabled: initialLiveCode, uiLang: initialUiLang, settingsModalOpen: false, byokConfigured: true, llmModel: '', collections: [], collectionsLoading: true, collectionsError: '', collectionsErrorStatus: 0, projectsLoading: true, projectsError: '', projectsErrorStatus: 0, projectsSyncing: false, projectsSyncProgress: null, templatesLoading: true, userTemplates: [], userTemplatesLoading: false, userTemplateModalOpen: false, userTemplateSaveTarget: null, selectedUserTemplate: null, userTemplateMode: 'strict', brandKits: [], brandKitsLoading: false, brandKitModalOpen: false, selectedBrandKit: null, brandKitClearedByUser: false, brandKitOverrides: { ...DEFAULT_BRAND_KIT_OVERRIDES }, configError: '', bootstrapRetry: 0, appVersion: '', buildId: '', cloudUpdateAvailable: false, cloudUpdateBuildId: '', nativeUpdateStatus: null, stylePreset: 'modern', exportSize: 'auto', exportQuality: 'smooth', format: 'youtube', mute: { music: false, vo: false }, toast: '', toasts: [], notifications: loadStoredNotifications(), notificationCenterOpen: false, drafts: {}, draftVersion: 0, view: 'explore', templates: [], projectIntakeOpen: false, showProjectsOverview: false, aud: 'operator', autoPilot: true, ttsProviders: [], ttsProvider: null, ttsProviderSel: '', ttsVoiceSel: '', ttsSpeedSel: 0, ttsVoices: [], defaultTtsVoice: 'Hải Đăng', voicesRefreshing: false, bgmLibrary: { builtin: [], user: [] }, bgmUploading: false, bgmUploadPct: 0, customVoUploading: false, customVoUploadPct: 0 };
const subs = new Set();

function buildNotificationRecord(input) {
  const obj = typeof input === 'string' ? { title: input } : (input && typeof input === 'object' ? input : {});
  const title = String(obj.title || obj.text || '').trim();
  if (!title) return null;
  const detail = obj.detail ? String(obj.detail).trim() : '';
  const tone = ['error', 'warning', 'success', 'info'].includes(obj.tone)
    ? obj.tone
    : inferNotificationTone(`${title} ${detail}`);
  const category = ['build', 'export', 'credits', 'brand', 'compatibility', 'media', 'system'].includes(obj.category)
    ? obj.category
    : inferNotificationCategory(`${title} ${detail}`);
  const durationMs = Number.isFinite(Number(obj.durationMs)) && Number(obj.durationMs) > 0
    ? Number(obj.durationMs)
    : (tone === 'error' ? 7000 : tone === 'warning' ? 5600 : 4200);
  const id = `ntf-${Date.now()}-${++notifSeq}`;
  const createdAt = new Date().toISOString();
  const dedupeKey = obj.dedupeKey ? String(obj.dedupeKey) : `${tone}:${title}:${detail}`;
  return {
    id,
    tone,
    category,
    title,
    detail,
    createdAt,
    durationMs,
    sticky: Boolean(obj.sticky),
    read: false,
    dedupeKey,
    projectId: obj.projectId || null,
    action: obj.action ? { ...obj.action } : null,
    recordHistory: obj.recordHistory !== false,
  };
}

function enqueueRichNotification(record) {
  if (!record) return null;
  const now = Date.now();
  if (lastDedupedToast.key === record.dedupeKey && (now - lastDedupedToast.at) < 1500) {
    return null;
  }
  lastDedupedToast = { key: record.dedupeKey, at: now };

  const curToasts = Array.isArray(S.toasts) ? S.toasts : [];
  const filteredToasts = record.dedupeKey
    ? curToasts.filter(t => t.dedupeKey !== record.dedupeKey)
    : curToasts;
  const nextToasts = [...filteredToasts, record].slice(-MAX_TOASTS);

  let nextNotifications = Array.isArray(S.notifications) ? S.notifications : [];
  if (record.recordHistory) {
    const dedupedHist = record.dedupeKey
      ? nextNotifications.filter((n, idx) => !(idx === 0 && n.dedupeKey === record.dedupeKey))
      : nextNotifications;
    nextNotifications = [record, ...dedupedHist].slice(0, MAX_NOTIFICATIONS);
    persistNotifications(nextNotifications);
  }
  return { nextToasts, nextNotifications };
}

/* setS PHẢI tạo object MỚI: useSyncExternalStore so tham chiếu bằng Object.is —
   mutate tại chỗ thì () => S luôn trả cùng tham chiếu, React coi state đứng yên và KHÔNG re-render
   (đo thật: sidebar 0 project sau fetch, chữ gõ vào textarea bị reset về rỗng). */
export const getState = () => S;
export const setS = patch => {
  const safePatch = patch && typeof patch === 'object' ? { ...patch } : {};
  const fromNotify = Boolean(safePatch._fromNotify);
  delete safePatch._fromNotify;
  let nextPatch = safePatch;
  if (!fromNotify && typeof safePatch.toast === 'string' && safePatch.toast.trim()) {
    const rec = buildNotificationRecord({ title: safePatch.toast });
    const enq = enqueueRichNotification(rec);
    if (enq) {
      nextPatch = {
        ...safePatch,
        toasts: enq.nextToasts,
        notifications: enq.nextNotifications,
      };
    }
  }
  S = { ...S, ...nextPatch };
  syncBusyWatchdog();
  subs.forEach(f => f());
};

export function notify(input) {
  const rec = buildNotificationRecord(input);
  if (!rec) return null;
  const enq = enqueueRichNotification(rec);
  if (!enq) return null;
  setS({
    _fromNotify: true,
    toast: rec.title,
    toasts: enq.nextToasts,
    notifications: enq.nextNotifications,
  });
  return rec.id;
}
export const pushNotification = notify;

export function dismissToast(id) {
  const next = (S.toasts || []).filter(t => t.id !== id);
  setS({
    _fromNotify: true,
    toasts: next,
    ...(next.length === 0 && S.toast ? { toast: '' } : {}),
  });
}

export function clearToasts() {
  setS({ _fromNotify: true, toasts: [], toast: '' });
}

export function openNotificationCenter() {
  setS({ notificationCenterOpen: true });
}

export function closeNotificationCenter() {
  setS({ notificationCenterOpen: false });
}

export function toggleNotificationCenter() {
  setS({ notificationCenterOpen: !S.notificationCenterOpen });
}

export function markNotificationRead(id) {
  const next = (S.notifications || []).map(n => (n.id === id ? { ...n, read: true } : n));
  persistNotifications(next);
  setS({ notifications: next });
}

export function markAllNotificationsRead() {
  const next = (S.notifications || []).map(n => (n.read ? n : { ...n, read: true }));
  persistNotifications(next);
  setS({ notifications: next });
}

export function clearNotifications() {
  persistNotifications([]);
  setS({ notifications: [] });
}

export function toggleBrandKitOverride(key, nextVal) {
  if (!['voiceDna', 'mascot', 'lockPalette'].includes(key)) return;
  const cur = S.brandKitOverrides || DEFAULT_BRAND_KIT_OVERRIDES;
  const val = typeof nextVal === 'boolean' ? nextVal : !cur[key];
  setS({
    brandKitOverrides: { ...cur, [key]: val },
  });
}

export function resetBrandKitOverrides() {
  setS({ brandKitOverrides: { ...DEFAULT_BRAND_KIT_OVERRIDES } });
}
export function setUiLang(nextLang) {
  const target = nextLang === 'en' ? 'en' : 'vi';
  try { localStorage.setItem('ma_ui_lang', target); } catch { /* ignore */ }
  try { document.documentElement.lang = target; } catch { /* ignore */ }
  setS({ uiLang: target });
  return target;
}
export function toggleTheme(nextTheme) {
  const target = nextTheme === 'dark' || nextTheme === 'light' ? nextTheme : (S.theme === 'dark' ? 'light' : 'dark');
  try { localStorage.setItem('delyai:studio-theme', target); } catch { /* ignore */ }
  try { document.documentElement.dataset.theme = target; } catch { /* ignore */ }
  setS({ theme: target });
  return target;
}
export function setAccent(nextAccent) {
  const target = STUDIO_ACCENTS.includes(nextAccent) ? nextAccent : 'minimal';
  try { localStorage.setItem('delyai:studio-accent', target); } catch { /* ignore */ }
  try { document.documentElement.dataset.accent = target; } catch { /* ignore */ }
  setS({ accent: target });
  return target;
}
export function setLiveCodeEnabled(next) {
  const enabled = typeof next === 'boolean' ? next : !S.liveCodeEnabled;
  try { localStorage.setItem('delyai:studio-live-code', enabled ? '1' : '0'); } catch { /* ignore */ }
  setS({
    liveCodeEnabled: enabled,
    toast: enabled
      ? 'Đã bật Live Code: tự động xem trước khung hình khi AI đang viết code.'
      : 'Đã tắt Live Code (chế độ nhẹ máy): không dựng canvas khi AI đang code.',
    ...(!enabled && S.liveCodePreview?.code
      ? { liveCodePreview: { ...S.liveCodePreview, code: '' } }
      : {}),
  });
  return enabled;
}
export const dismissBuildNotice = () => setS({ buildNotice: null });

let uploadDoneTimer = null;
function clearUploadDoneTimer() {
  if (uploadDoneTimer) { clearTimeout(uploadDoneTimer); uploadDoneTimer = null; }
}
export const dismissUploadProgress = () => {
  clearUploadDoneTimer();
  setS({ uploadProgress: null });
};
function scheduleUploadDoneClear(ms = 2600) {
  clearUploadDoneTimer();
  uploadDoneTimer = setTimeout(() => {
    uploadDoneTimer = null;
    if (S.uploadProgress?.phase === 'done') setS({ uploadProgress: null });
  }, ms);
  uploadDoneTimer?.unref?.();
}

let prevTabTitleBeforeNotice = '';
let tabTitleListenerAttached = false;

function playBuildDoneChime() {
  if (typeof window === 'undefined' || S.mute?.music) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [
      { freq: 587.33, start: 0, dur: 0.14 },
      { freq: 880, start: 0.11, dur: 0.22 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.045, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
    window.setTimeout(() => {
      try { ctx.close?.(); } catch { /* ignore */ }
    }, 520);
  } catch { /* ignore */ }
}

function notifyTabTitleDone(titleText) {
  if (typeof document === 'undefined' || !document.hidden) return;
  try {
    const curTitle = String(document.title || 'Delyai Studio');
    if (!curTitle.startsWith('[Xong]')) {
      prevTabTitleBeforeNotice = curTitle;
    }
    document.title = `[Xong] ${titleText} · Delyai Studio`;
    if (!tabTitleListenerAttached) {
      tabTitleListenerAttached = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          tabTitleListenerAttached = false;
          if (prevTabTitleBeforeNotice) {
            document.title = prevTabTitleBeforeNotice;
            prevTabTitleBeforeNotice = '';
          }
        }
      }, { once: true });
    }
  } catch { /* ignore */ }
}
if (typeof document !== 'undefined') {
  try {
    document.documentElement.dataset.theme = initialTheme;
    document.documentElement.dataset.accent = initialAccent;
  } catch { /* ignore */ }
}
if (typeof window !== 'undefined') { window.__setS = setS; window.__getS = () => S; }
export const setDraftFor = (key, text) => setS({ drafts: { ...(S.drafts || {}), [key]: text }, draftVersion: (S.draftVersion || 0) + 1, sendError: '' });
export const syncDraftSilent = (key, text) => { S.drafts = { ...(S.drafts || {}), [key]: text }; };
export const subscribe = f => (subs.add(f), () => subs.delete(f));
export const useS = () => useSyncExternalStore(
  cb => subscribe(cb), () => S);

let es = null;
let reconnectTimer = null;
let sseRetryTimer = null;
let busySyncTimer = null;
let hadStreamError = false;
const bgStreams = new Map();
let desktopEs = null;
let desktopEsToken = null;
let desktopRetryTimer = null;
const handledCaptureRequests = new Set();
let selectionVersion = 0;
let chatEventSeq = 0;

function syncBusyWatchdog() {
  if (S.busy && S.id) {
    if (!busySyncTimer) {
      busySyncTimer = setInterval(() => {
        if (S.busy && S.id) {
          reload(S.id).catch(() => {});
        } else {
          clearInterval(busySyncTimer);
          busySyncTimer = null;
        }
      }, 25000);
      busySyncTimer?.unref?.();
    }
  } else if (busySyncTimer) {
    clearInterval(busySyncTimer);
    busySyncTimer = null;
  }
}

const MAX_PROJECT_CACHE = 25;
const projectCache = new Map();
const hasCacheableState = state => !!(state?.id && (
  state.meta || state.chat?.length || state.busy || state.streamSteps?.length
  || state.hasStoryboard || state.hasCode || state.hasVideo
));
function saveProjectCache(state) {
  if (!hasCacheableState(state)) return;
  const entry = {
    collectionId: state.collectionId,
    designVersion: state.designVersion,
    hasStoryboard: state.hasStoryboard,
    hasCode: state.hasCode,
    hasVideo: state.hasVideo,
    hasPreview: state.hasPreview,
    meta: state.meta,
    visualAssets: state.visualAssets,
    timeline: state.timeline,
    storyboard: state.storyboard,
    creativeBrief: state.creativeBrief,
    narrative: state.narrative,
    renderGate: state.renderGate,
    fallback: state.fallback,
    duration: state.duration,
    format: state.format,
    language: state.language,
    languagePinned: !!state.languagePinned,
    ttsProviderSel: state.ttsProviderSel,
    ttsVoiceSel: state.ttsVoiceSel,
    ttsSpeedSel: state.ttsSpeedSel,
    selectedBgm: state.selectedBgm,
    chat: state.chat,
    actions: state.actions,
    live: state.live,
    baseline: state.baseline,
    log: state.log,
    think: state.think,
    skills: state.skills,
    thinkOpen: state.thinkOpen,
    busy: state.busy,
    renderPct: state.renderPct,
    renderTxt: state.renderTxt,
    codeLive: state.codeLive,
    streamChars: state.streamChars || 0,
    liveCodePreview: state.liveCodePreview,
    streamSteps: state.streamSteps,
    nextVideoMode: state.nextVideoMode,
  };
  projectCache.delete(state.id);
  projectCache.set(state.id, entry);
  if (projectCache.size > MAX_PROJECT_CACHE) {
    const oldest = projectCache.keys().next().value;
    if (oldest !== undefined) projectCache.delete(oldest);
  }
}
function getCachedProject(id) {
  if (!id || !projectCache.has(id)) return null;
  const entry = projectCache.get(id);
  projectCache.delete(id);
  projectCache.set(id, entry);
  return entry;
}
export function isProjectBusy(id) {
  if (!id) return false;
  if (S.id === id) return !!S.busy;
  const cached = projectCache.get(id);
  if (cached && typeof cached.busy === 'boolean') return cached.busy;
  const item = (S.projects || []).find(p => p && p.id === id);
  return !!(item?.running);
}
function upsertProjectInList(id, patch = {}) {
  if (!id) return;
  const list = Array.isArray(S.projects) ? [...S.projects] : [];
  const idx = list.findIndex(p => p && p.id === id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...patch };
  } else {
    list.unshift({
      id,
      title: patch.title || patch.brief?.slice(0, 48) || id,
      brief: patch.brief || '',
      duration: patch.duration || S.duration || 30,
      format: patch.format || S.format || 'youtube',
      status: patch.status || 'running',
      running: patch.running !== undefined ? patch.running : 'chat',
      collectionId: patch.collectionId || id,
      createdAt: new Date().toISOString(),
      ...patch,
    });
  }
  setS({ projects: list });
}
function mergeChatWithSse(serverChat, prevChat, sseBeforeCount) {
  const merged = [...(serverChat || [])];
  for (const msg of (prevChat || []).slice(sseBeforeCount)) {
    const kind = msg.kind || 'say';
    if (kind !== 'exported_video' && kind !== 'session_break') {
      const idx = merged.findIndex(m => m.role === msg.role && m.text === msg.text);
      if (idx >= 0) {
        if (msg.role !== 'user' && (msg.qid || msg.options)) merged[idx] = { ...merged[idx], ...msg };
        continue;
      }
    }
    merged.push(msg);
  }
  return merged;
}
const UI_TOOL_LABELS = {
  ask_user: 'Hỏi bạn để hoàn thiện yêu cầu',
  build_video: 'Chuẩn bị dựng video',
  write_storyboard: 'Chia cảnh và viết lời',
  make_voice: 'Tạo giọng đọc',
  build_timeline: 'Căn nhịp lời đọc',
  write_code: 'Dựng cảnh hoạt họa',
  check_project: 'Kiểm tra và hoàn thiện',
  render_video: 'Xuất video',
  revise_project: 'Chỉnh sửa theo yêu cầu',
  finish: 'Hoàn tất',
};
const sanitizeUiText = (raw) => {
  if (!raw) return '';
  return String(raw)
    .replace(/\b9router\b|\(\s*Exa\s*\)|\bExa(?:\s+Research)?\b|\bpipeline(?:\s+tuần tự)?\b|\bOrchestrator\b|model\s+[^\s·]+|WAV\s*thật|\bFFmpeg(?:\s+Server)?\b|\bGPU\s*(?:trên\s*)?máy\s*khách\b|\bDesktop\s*\(GPU\)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s·:;,-]+/, '')
    .trim();
};

/* Hai hàm định dạng TIẾN ĐỘ đặt ở đây vì cả event trực tiếp lẫn snapshot kết nối lại phải in ra GIỐNG
   hệt nhau — hai bản sao logic là hai cách hiển thị cho cùng một trạng thái. */
export const liveLine = ev => {
  if (!ev) return '';
  const name = NAMES[ev.stage] || ev.stage;
  let msg = sanitizeUiText(ev.message);
  const pctSuffix = ev.stage === 'render' && Number.isFinite(ev.pct)
    ? `${Math.round(Math.max(0, Math.min(1, ev.pct)) * 100)}%${Number.isFinite(ev.eta) && ev.eta >= 1 ? ` · ~${Math.round(ev.eta)}s` : ''}`
    : '';
  if (ev.status === 'start' || ev.status === 'progress') {
    if (pctSuffix && msg) return `${name}: ${pctSuffix} (${msg})`;
    if (pctSuffix) return `${name}: ${pctSuffix}`;
    return msg ? `${name}: ${msg}` : name;
  }
  return name;
};
export const renderPatch = ev => {
  if (!ev || ev.stage !== 'render') return null;
  if (Number.isFinite(ev.pct)) {
    const pct = Math.max(0, Math.min(1, ev.pct));
    const pctLabel = `${Math.round(pct * 100)}%`;
    const etaTxt = Number.isFinite(ev.eta) && ev.eta >= 1 ? ` · còn ~${Math.round(ev.eta)}s` : '';
    const msgTxt = ev.message ? ` · ${ev.message}` : '';
    return { renderPct: pct, renderTxt: `${pctLabel}${etaTxt || msgTxt}` };
  }
  if (ev.status === 'start') {
    return { renderPct: 0.01, renderTxt: ev.message || 'Đang chuẩn bị xuất video…' };
  }
  if (ev.status === 'done') {
    return { renderPct: 1, renderTxt: ev.message || '100%' };
  }
  return null;
};

const STRUCTURED_STAGES = new Set(['code', 'repair', 'edit', 'storyboard', 'narrative', 'creative_brief', 'audio_plan']);

export function updateStreamSteps(steps = [], ev) {
  if (!ev) return steps;
  const list = [...(steps || [])];
  const now = Date.now();
  const getStageName = (stg) => NAMES[stg] || (stg ? stg.charAt(0).toUpperCase() + stg.slice(1) : 'Xử lý');

  if (ev.type === 'stage') {
    const stage = ev.stage;
    const status = ev.status;
    const msg = sanitizeUiText(ev.message);

    // Special handling for agent tool execution
    if (stage === 'agent' && (status === 'progress' || (status === 'error' && /→\s*\w+/.test(msg || '')))) {
      const toolMatch = /→\s*(\w+)/.exec(msg || '');
      const toolName = toolMatch ? toolMatch[1] : 'agent';
      const cleanMsg = (msg || '').replace(/^→\s*\S+\s*—?\s*/, '').trim();
      const isStepErr = status === 'error' || /(?:^|—\s*)(?:LỖI|RAIL|CHƯA ĐỦ|ĐÃ DỪNG):/i.test(cleanMsg);
      const isToolCrash = status === 'error' || /(?:^|—\s*)LỖI:/i.test(cleanMsg);
      if (ev.replay) {
        const dupIdx = list.findIndex(s => s.stage === 'agent' && s.tool === toolName && s.detail === (cleanMsg || 'Đang thực thi…'));
        if (dupIdx >= 0) return list;
      }

      // Close previous active step: mark as error on tool crash so real failure stage is visible
      const activeIdx = list.findIndex(s => s.status === 'active');
      if (activeIdx >= 0) {
        const prevText = list[activeIdx].text || '';
        const errSuffix = isToolCrash && cleanMsg && !prevText.includes(cleanMsg)
          ? (prevText ? `${prevText}\n\n${cleanMsg}` : cleanMsg)
          : prevText;
        list[activeIdx] = {
          ...list[activeIdx],
          status: isToolCrash ? 'error' : 'done',
          endedAt: now,
          durationSec: Math.max(0.3, Number(((now - (list[activeIdx].startedAt || now)) / 1000).toFixed(1))),
          ...(isToolCrash ? { text: errSuffix } : {}),
        };
      }

      list.push({
        id: `step-${toolName}-${now}-${list.length}`,
        stage: 'agent',
        tool: toolName,
        title: UI_TOOL_LABELS[toolName] || 'Xử lý tác vụ',
        detail: cleanMsg || 'Đang thực thi…',
        status: isStepErr ? 'error' : 'active',
        text: isStepErr ? cleanMsg : '',
        code: '',
        isCode: false,
        startedAt: now,
        endedAt: isStepErr ? now : null,
        durationSec: isStepErr ? 0.3 : null
      });
      return list;
    }

    if (status === 'start' || status === 'progress') {
      const stepPct = Number.isFinite(ev.pct)
        ? Math.max(0, Math.min(1, ev.pct))
        : (stage === 'render' && status === 'start' ? 0.01 : undefined);
      const etaSuffix = stage === 'render' && Number.isFinite(ev.eta) && ev.eta >= 1
        ? ` · còn ~${Math.round(ev.eta)}s`
        : '';
      const stepDetail = stage === 'render' && stepPct !== undefined
        ? `${Math.round(stepPct * 100)}%${etaSuffix}${msg ? ` · ${msg}` : ''}`
        : msg;

      if (ev.fromStateSnapshot && status !== 'done' && status !== 'error') {
        const lastIdx = list.length - 1;
        if (lastIdx >= 0 && list[lastIdx].stage === stage) {
          list[lastIdx] = {
            ...list[lastIdx],
            status: 'active',
            detail: stepDetail || list[lastIdx].detail,
            endedAt: null,
            durationSec: null,
            ...(stepPct !== undefined ? { pct: stepPct } : {}),
          };
          return list;
        }
        for (let i = 0; i < list.length; i++) {
          if (list[i].status === 'active') {
            list[i] = {
              ...list[i],
              status: 'done',
              endedAt: now,
              durationSec: Math.max(0.3, Number(((now - (list[i].startedAt || now)) / 1000).toFixed(1))),
            };
          }
        }
        list.push({
          id: `step-${stage}-${now}-${list.length}`,
          stage,
          title: getStageName(stage),
          detail: stepDetail || 'Đang xử lý…',
          status: 'active',
          text: '',
          code: '',
          isCode: STRUCTURED_STAGES.has(stage),
          ...(stepPct !== undefined ? { pct: stepPct } : {}),
          startedAt: now,
          endedAt: null,
          durationSec: null,
        });
        return list;
      }

      if (ev.replay) {
        let lastIdx = -1;
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].stage === stage) { lastIdx = i; break; }
        }
        if (lastIdx >= 0 && (lastIdx === list.length - 1 || list[lastIdx].detail === stepDetail)) {
          list[lastIdx] = {
            ...list[lastIdx],
            detail: stepDetail || list[lastIdx].detail,
            ...(stepPct !== undefined ? { pct: stepPct } : {}),
          };
          return list;
        }
      }

      const hasActiveSame = list.some(s => s.stage === stage && s.status === 'active');
      if (status === 'start' || !hasActiveSame) {
        // Close any previously active step of a different stage
        const activeIdx = list.findIndex(s => s.status === 'active');
        if (activeIdx >= 0 && list[activeIdx].stage !== stage) {
          list[activeIdx] = {
            ...list[activeIdx],
            status: 'done',
            endedAt: now,
            durationSec: Math.max(0.3, Number(((now - (list[activeIdx].startedAt || now)) / 1000).toFixed(1)))
          };
        }
      }

      const existingIdx = list.findIndex(s => s.stage === stage && s.status === 'active');
      if (existingIdx >= 0) {
        list[existingIdx] = {
          ...list[existingIdx],
          detail: stepDetail || list[existingIdx].detail,
          ...(stepPct !== undefined ? { pct: stepPct } : {})
        };
      } else {
        list.push({
          id: `step-${stage}-${now}-${list.length}`,
          stage,
          title: getStageName(stage),
          detail: stepDetail || 'Đang xử lý…',
          status: 'active',
          text: '',
          code: '',
          isCode: STRUCTURED_STAGES.has(stage),
          ...(stepPct !== undefined ? { pct: stepPct } : {}),
          startedAt: now,
          endedAt: null,
          durationSec: null
        });
      }
      return list;
    }

    if (status === 'done') {
      let idx = list.findIndex(s => s.stage === stage && s.status === 'active');
      if (idx === -1) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].stage === stage) { idx = i; break; }
        }
      }
      if (idx >= 0) {
        const start = list[idx].startedAt || (now - 1000);
        list[idx] = {
          ...list[idx],
          status: 'done',
          detail: msg || list[idx].detail || 'Hoàn tất',
          endedAt: now,
          durationSec: Math.max(0.3, Number(((now - start) / 1000).toFixed(1)))
        };
      } else {
        list.push({
          id: `step-${stage}-${now}-${list.length}`,
          stage,
          title: getStageName(stage),
          detail: msg || 'Hoàn tất',
          status: 'done',
          text: '',
          code: '',
          isCode: STRUCTURED_STAGES.has(stage),
          startedAt: now - 800,
          endedAt: now,
          durationSec: 0.8
        });
      }
      return list;
    }

    if (status === 'error') {
      let idx = list.findIndex(s => s.stage === stage && s.status === 'active');
      if (idx === -1) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].stage === stage) { idx = i; break; }
        }
      }
      const errMsg = msg || 'Lỗi xử lý';
      if (idx >= 0) {
        const prevText = list[idx].text || '';
        list[idx] = {
          ...list[idx],
          status: 'error',
          detail: errMsg,
          text: prevText ? (prevText.includes(errMsg) ? prevText : `${prevText}\n\n${errMsg}`) : errMsg,
          endedAt: now,
          durationSec: Math.max(0.3, Number(((now - (list[idx].startedAt || now)) / 1000).toFixed(1)))
        };
      } else {
        const activeIdx = list.findIndex(s => s.status === 'active');
        if (activeIdx >= 0) {
          const prevText = list[activeIdx].text || '';
          list[activeIdx] = {
            ...list[activeIdx],
            status: 'error',
            detail: msg || list[activeIdx].detail || 'Lỗi xử lý',
            text: msg ? (prevText ? (prevText.includes(msg) ? prevText : `${prevText}\n\n${msg}`) : msg) : prevText,
            endedAt: now,
            durationSec: Math.max(0.3, Number(((now - (list[activeIdx].startedAt || now)) / 1000).toFixed(1)))
          };
        } else {
          const tail = list[list.length - 1];
          const sameAsTail = tail && tail.status === 'error' && (tail.detail === msg || (msg && String(tail.text || '').includes(msg)));
          if (msg && !sameAsTail) {
            list.push({
              id: `step-${stage}-${now}-${list.length}`,
              stage,
              title: getStageName(stage),
              detail: msg,
              status: 'error',
              text: msg,
              code: '',
              isCode: false,
              startedAt: now,
              endedAt: now,
              durationSec: 0.3
            });
          }
        }
      }
      return list;
    }
  }

  if (ev.type === 'tokens') {
    const stage = ev.stage || 'creative';
    const delta = ev.delta || ev.text || '';
    if (!delta) return list;

    let idx = list.findIndex(s => s.stage === stage && s.status === 'active');
    if (idx === -1) {
      const otherActive = list.findIndex(s => s.status === 'active');
      if (otherActive >= 0) {
        list[otherActive] = {
          ...list[otherActive],
          status: 'done',
          endedAt: now,
          durationSec: Math.max(0.3, Number(((now - (list[otherActive].startedAt || now)) / 1000).toFixed(1)))
        };
      }
      idx = list.length;
      list.push({
        id: `step-${stage}-${now}-${list.length}`,
        stage,
        title: getStageName(stage),
        detail: stage === 'code' ? 'Đang viết mã hoạt họa...' : 'Đang xử lý nội dung...',
        status: 'active',
        text: '',
        code: '',
        isCode: STRUCTURED_STAGES.has(stage),
        startedAt: now,
        endedAt: null,
        durationSec: null
      });
    }

    const cur = list[idx];
    const newText = (cur.text + delta).slice(-20000);
    const newCode = (cur.isCode || stage === 'code') ? (cur.code + delta).slice(-35000) : cur.code;
    list[idx] = {
      ...cur,
      text: newText,
      code: newCode
    };
    return list;
  }

  if (ev.type === 'thinking') {
    const delta = ev.text || '';
    if (!delta) return list;
    let idx = list.findIndex(s => s.status === 'active');
    if (idx === -1) {
      idx = list.length;
      list.push({
        id: `step-thinking-${now}-${list.length}`,
        stage: 'thinking',
        title: 'Suy nghĩ & Phân tích',
        detail: 'Đang suy nghĩ...',
        status: 'active',
        text: '',
        code: '',
        isCode: false,
        startedAt: now,
        endedAt: null,
        durationSec: null
      });
    }
    const cur = list[idx];
    list[idx] = {
      ...cur,
      text: (cur.text + delta).slice(-20000)
    };
    return list;
  }

  if (ev.type === 'job') {
    if (ev.status === 'done' || ev.status === 'error') {
      for (let i = 0; i < list.length; i++) {
        if (list[i].status === 'active') {
          list[i] = {
            ...list[i],
            status: ev.status === 'done' ? 'done' : 'error',
            endedAt: now,
            durationSec: Math.max(0.3, Number(((now - (list[i].startedAt || now)) / 1000).toFixed(1)))
          };
        }
      }
    }
  }

  return list;
}
/* Refresh giữa một build: `?p=<id>` giữ lại ĐÚNG project đang chạy. Trước đây F5 đưa về trang "chưa
   mở project" trong khi server vẫn đang dựng — mất sạch tiến độ mà người dùng nhìn thấy được. */
export function buildAppUrl(params = null) {
  try {
    const cur = new URLSearchParams(location.search);
    const next = new URLSearchParams();
    if (cur.get('desktop') === '1') next.set('desktop', '1');
    if (cur.get('admin') === '1') next.set('admin', '1');
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v != null && v !== '') next.set(k, String(v));
      }
    }
    const qs = next.toString();
    return qs ? `${location.pathname}?${qs}` : location.pathname;
  } catch {
    return '/';
  }
}
const syncUrl = id => {
  try {
    sessionStorage.setItem('ma_last_project_id', id ? String(id) : '');
    const keep = buildAppUrl().split('?')[1];
    history.replaceState(null, '', id ? `?p=${encodeURIComponent(id)}${keep ? '&' + keep : ''}` : buildAppUrl());
  } catch { /* không có history (mở file trực tiếp) */ }
};
export const projectFromUrl = () => { try { return new URLSearchParams(location.search).get('p') || new URLSearchParams(location.search).get('id') || null; } catch { return null; } };
export const collectionFromUrl = () => { try { return new URLSearchParams(location.search).get('c') || null; } catch { return null; } };
export function setView(view) {
  const next = ['explore', 'projects', 'video'].includes(view) ? view : 'video';
  if (next === 'projects') { openCollection(S.collectionId); return; }
  if (next === 'explore' && (S.id || S.collectionId)) selectProject(null);
  setS({ view: next, showProjectsOverview: false });
  const url = next === 'explore' ? buildAppUrl() : S.id ? buildAppUrl({ p: S.id })
    : S.collectionId ? buildAppUrl({ c: S.collectionId, design: S.designVersion ?? 'new' }) : buildAppUrl({ view: next });
  try { history.replaceState(null, '', url); } catch { /* tests */ }
}

export async function refreshAuth() {
  if (canDesktopCapture()) {
    connectDesktopCapture();
  }
  return null;
}

export async function refreshProjects() {
  const [projects, collections] = await Promise.all([api.projects(), api.collections().catch(error => {
    setS({ collectionsError: error.message || 'Không tải được project.', collectionsErrorStatus: Number(error?.status || 0) });
    return S.collections;
  })]);
  const syncHdr = getLastProjectsSync?.();
  const incoming = Array.isArray(projects) ? [...projects] : [];
  const seen = new Set(incoming.map(p => p?.id).filter(Boolean));
  for (const prev of (S.projects || [])) {
    if (prev?.id && !seen.has(prev.id) && isProjectBusy(prev.id)) {
      incoming.unshift(prev);
      seen.add(prev.id);
    }
  }
  const merged = incoming.map(p => {
    if (!p?.id) return p;
    const busyNow = isProjectBusy(p.id);
    return busyNow && !p.running ? { ...p, running: 'chat' } : p;
  });
  const syncPatch = syncHdr?.status && syncHdr.status !== 'idle'
    ? {
        projectsSyncing: syncHdr.status === 'syncing',
        projectsSyncProgress: {
          ...(S.projectsSyncProgress || {}),
          status: syncHdr.status,
          totalRemote: syncHdr.totalRemote,
          syncedProjects: syncHdr.syncedProjects,
        },
      }
    : {};
  setS({ projects: merged, collections, projectsError: '', projectsErrorStatus: 0, collectionsError: '', collectionsErrorStatus: 0, projectsLoading: false, collectionsLoading: false, ...syncPatch });
  if (canDesktopCapture()) connectDesktopCapture();
  return { projects: merged, collections };
}
const cleanProvider = p => (p && String(p).toLowerCase() !== 'omnivoice' ? p : '');

export function canUseElevenLabsVoices() {
  return true;
}

export async function refreshVoices(refresh = true, { silent = false } = {}) {
  setS({ voicesRefreshing: true });
  try {
    const res = await api.voices(refresh);
    const nextVoices = res.voices || [];
    setS({
      ...(nextVoices.length ? { ttsVoices: nextVoices } : {}),
      defaultTtsVoice: res.defaultVoice || S.defaultTtsVoice || 'Hải Đăng',
      voicesRefreshing: false,
      ...(!silent ? (res.warning ? { toast: res.warning } : refresh ? { toast: `Đã cập nhật ${nextVoices.length} giọng đọc.` } : {}) : {}),
    });
    return res;
  } catch (error) {
    setS({
      voicesRefreshing: false,
      ...(!silent ? { toast: error.message || 'Không tải được danh sách giọng đọc.' } : {}),
    });
    return null;
  }
}

export function buildTtsSelectionPayload(s = S, text = '') {
  const msgWantsNoTts = /(?:không\s*(?:cần\s*)?(?:thoại|lời(?:\s*bình)?|giọng(?:\s*đọc)?|voice(?:over)?|tts)|no[\s-]*tts|chỉ\s*(?:nhạc|bgm|sfx)|thuần\s*thị\s*giác)/iu.test(String(text || ''));
  if (s.ttsProviderSel === 'none' || msgWantsNoTts) return { noTts: true, ttsProvider: 'none' };
  return {
    ...(s.ttsProviderSel || s.ttsVoiceSel || s.ttsSpeedSel ? { noTts: false } : {}),
    ...(s.ttsProviderSel ? { ttsProvider: s.ttsProviderSel } : {}),
    ...(s.ttsVoiceSel ? { ttsVoiceId: s.ttsVoiceSel } : s.meta?.tts?.voiceId ? { ttsVoiceId: '' } : {}),
    ...(s.ttsSpeedSel ? { ttsSpeed: s.ttsSpeedSel } : {}),
  };
}

export async function pickTtsSpeed(nextSpeed) {
  const clean = Number(nextSpeed) > 0
    ? Math.min(1.3, Math.max(0.85, +Number(nextSpeed).toFixed(2)))
    : 0;
  if (S.id && S.busy) {
    setS({ toast: 'Đang chạy — đợi xong lượt hiện tại rồi đổi tốc độ đọc.' });
    return false;
  }
  const prevSpeed = Number(S.ttsSpeedSel || 0);
  setS({
    ttsSpeedSel: clean,
    ...(S.meta ? {
      meta: {
        ...S.meta,
        tts: clean > 0
          ? { ...(S.meta.tts || { provider: 'vieneu' }), speed: clean }
          : (S.meta.tts ? { ...S.meta.tts, speed: undefined } : null),
      },
    } : {}),
  });
  saveProjectCache(S);
  if (S.id && !S.meta?.customVo && !S.meta?.noTts) {
    try {
      const r = await api.setProjectVoiceSpeed(S.id, clean);
      setS({
        toast: clean > 0
          ? `Đã cập nhật tốc độ đọc ${clean}×${r?.rebuiltVoice ? ` (~${Math.round(r.duration || S.duration)}s)` : ''}.`
          : `Đã đặt tốc độ đọc Tự động${r?.rebuiltVoice ? ` (~${Math.round(r.duration || S.duration)}s)` : ''}.`,
      });
      if (r?.rebuiltVoice) await reload(S.id);
    } catch (err) {
      setS({ ttsSpeedSel: prevSpeed, toast: err?.message || 'Không đổi được tốc độ đọc.' });
      return false;
    }
  } else {
    setS({ toast: clean > 0 ? `Đã chọn tốc độ đọc ${clean}×.` : 'Đã đặt tốc độ đọc Tự động.' });
  }
  return true;
}

export async function pickLanguageSelection(nextLang) {
  const lang = normalizeLanguage(nextLang, 'vi');
  const prevLang = S.language || 'vi';
  const prevPinned = !!S.languagePinned;
  const prevProv = S.ttsProviderSel;
  const prevVoice = S.ttsVoiceSel;
  const targetId = S.id;
  const ver = selectionVersion;

  if (targetId && S.busy) {
    setS({ toast: 'Đang chạy, đợi xong lượt hiện tại rồi đổi ngôn ngữ.' });
    return false;
  }
  if (targetId && S.hasStoryboard) {
    setS({ toast: 'Kịch bản đã tạo, hãy tạo video mới để đổi ngôn ngữ.' });
    return false;
  }

  const hasCustomVo = !!activeCustomVoForState(S);
  const isNoTts = S.ttsProviderSel === 'none' || !!S.meta?.noTts;

  let nextProv = prevProv;
  let nextVoice = prevVoice;
  if (lang === 'en') {
    if (isNoTts) {
      nextProv = 'none';
      nextVoice = '';
    } else if (!hasCustomVo) {
      const curVoiceObj = (S.ttsVoices || []).find(item => item.id === prevVoice);
      if (curVoiceObj?.provider === 'elevenlabs' && curVoiceObj?.language === 'en') {
        nextProv = 'elevenlabs';
        nextVoice = curVoiceObj.id;
      } else {
        nextProv = 'elevenlabs';
        nextVoice = ELEVENLABS_DEFAULT_EN_VOICE_ID;
      }
    }
  } else {
    const curVoiceObj = (S.ttsVoices || []).find(item => item.id === prevVoice);
    if (curVoiceObj?.language === 'en') {
      nextProv = '';
      nextVoice = '';
    }
  }

  setS({
    language: lang,
    languagePinned: true,
    ttsProviderSel: nextProv,
    ttsVoiceSel: nextVoice,
    ...(targetId && S.meta ? { meta: { ...S.meta, language: lang } } : {}),
  });
  saveProjectCache(S);

  if (targetId) {
    const payload = isNoTts
      ? { language: lang, noTts: true, ttsProvider: 'none' }
      : { language: lang, noTts: false, ttsProvider: nextProv, ttsVoiceId: nextVoice };
    try {
      const r = await api.setProjectTts(targetId, payload);
      if (selectionVersion !== ver || S.id !== targetId) return false;
      const resolvedLang = r.language || lang;
      setS({
        language: resolvedLang,
        meta: S.meta ? { ...S.meta, tts: r.tts ?? null, noTts: !!r.noTts, language: resolvedLang } : S.meta,
        toast: resolvedLang === 'en' ? 'Đã chuyển sang Tiếng Anh (English).' : 'Đã chuyển sang Tiếng Việt.',
      });
      return true;
    } catch (e) {
      if (selectionVersion === ver && S.id === targetId) {
        setS({
          language: prevLang,
          languagePinned: prevPinned,
          ttsProviderSel: prevProv,
          ttsVoiceSel: prevVoice,
          meta: S.meta ? { ...S.meta, language: prevLang } : S.meta,
          toast: 'Không lưu được ngôn ngữ: ' + (e?.message || 'Lỗi kết nối'),
        });
      }
      return false;
    }
  }
  setS({ toast: lang === 'en' ? 'Đã chuyển sang Tiếng Anh (English).' : 'Đã chuyển sang Tiếng Việt.' });
  return true;
}

export async function pickVoiceSelection(val) {
  const prevProv = S.ttsProviderSel;
  const prevVoice = S.ttsVoiceSel;
  const prevLang = S.language || 'vi';
  const prevPinned = !!S.languagePinned;
  const targetId = S.id;
  const ver = selectionVersion;

  const v = (S.ttsVoices || []).find(item => item.id === val);
  let nextProv = '';
  let nextVoice = '';
  if (val === 'none') {
    nextProv = 'none';
  } else if (val) {
    if (v?.provider === 'elevenlabs') {
      nextProv = 'elevenlabs';
      nextVoice = val;
    } else {
      const hasVieneu = (S.ttsProviders || []).some(p => p.id === 'vieneu');
      nextProv = hasVieneu ? 'vieneu' : 'default';
      nextVoice = val;
    }
  }

  if (targetId && S.busy) {
    setS({ toast: 'Đang chạy — đợi xong lượt hiện tại rồi đổi giọng đọc.' });
    return false;
  }

  const nextLang = !S.hasStoryboard && (v?.language === 'en' || v?.language === 'vi') ? v.language : prevLang;
  const syncLang = nextLang !== prevLang;

  setS({
    ttsProviderSel: nextProv,
    ttsVoiceSel: nextVoice,
    ...(syncLang ? { language: nextLang, languagePinned: true } : {}),
    ...(val === 'none' && !targetId && S.duration !== 15 && S.duration !== 30 ? { duration: 15 } : {}),
  });
  const voiceLabel = val === 'none'
    ? 'Không thoại · Motion Graphics (chỉ BGM + SFX)'
    : v
      ? `${v.name}${v.description ? ` (${v.description})` : ''}`
      : `VieNeu mặc định (${S.defaultTtsVoice || 'Hải Đăng'})`;

  if (targetId) {
    const payload = val === 'none'
      ? { noTts: true, ttsProvider: 'none' }
      : { noTts: false, ttsProvider: nextProv, ttsVoiceId: nextVoice, ...(syncLang ? { language: nextLang } : {}) };
    try {
      const r = await api.setProjectTts(targetId, payload);
      if (selectionVersion !== ver || S.id !== targetId) return false;
      setS({
        ...(r.language ? { language: r.language } : {}),
        meta: S.meta ? { ...S.meta, tts: r.tts ?? null, noTts: !!r.noTts, ...(r.language ? { language: r.language } : {}) } : S.meta,
        chat: [
          ...S.chat,
          { role: 'agent', kind: 'status', text: `Đổi chế độ âm thanh sang ${voiceLabel}`, at: new Date().toISOString() },
        ],
      });
      return true;
    } catch (e) {
      if (selectionVersion === ver && S.id === targetId) {
        setS({
          ttsProviderSel: prevProv,
          ttsVoiceSel: prevVoice,
          ...(syncLang ? { language: prevLang, languagePinned: prevPinned } : {}),
          toast: 'Không lưu được giọng đọc: ' + (e?.message || 'Lỗi kết nối'),
        });
      }
      return false;
    }
  }
  return true;
}

export function activeCustomVoForState(state = S) {
  return state?.id ? (state?.meta?.customVo || null) : (state?.customVoDraft || null);
}

export async function refreshBgmLibrary() {
  const lib = await api.bgmLibrary();
  const normalized = {
    builtin: Array.isArray(lib?.builtin) ? lib.builtin : [],
    user: Array.isArray(lib?.user) ? lib.user : [],
  };
  setS({ bgmLibrary: normalized });
  return normalized;
}

export async function pickBgmSelection(next) {
  const norm = !next || next.mode === 'auto'
    ? null
    : next.mode === 'none'
      ? { mode: 'none' }
      : {
        mode: next.mode === 'user' ? 'user' : 'builtin',
        ...(next.id ? { id: String(next.id) } : {}),
        ...(next.file ? { file: String(next.file) } : {}),
        ...(next.name ? { name: String(next.name) } : {}),
        gain: Number.isFinite(Number(next.gain))
          ? Math.max(0.05, Math.min(0.8, Number(next.gain)))
          : 0.25,
      };
  setS({
    selectedBgm: norm,
    ...(norm?.mode !== 'none' ? { lastActiveBgm: norm } : {}),
    ...(S.meta ? { meta: { ...S.meta, customBgm: norm } } : {}),
  });
  saveProjectCache(S);
  if (!S.id) {
    setS({
      toast: norm?.mode === 'none'
        ? 'Đã tắt nhạc nền (chỉ giữ giọng đọc & SFX).'
        : norm
          ? `Đã chọn nhạc nền "${norm.name || norm.id}".`
          : 'Đã bật nhạc nền (AI phối tự động).',
    });
    return { ok: true, customBgm: norm, rebuiltAudio: false };
  }
  const r = await api.setProjectBgm(S.id, norm || { mode: 'auto' });
  const resolved = r?.customBgm || null;
  setS({
    selectedBgm: resolved,
    ...(resolved?.mode !== 'none' ? { lastActiveBgm: resolved } : {}),
    ...(S.meta ? { meta: { ...S.meta, customBgm: resolved } } : {}),
    toast: resolved?.mode === 'none'
      ? `Đã tắt nhạc nền${r?.rebuiltAudio ? ' (đã phối lại âm thanh)' : ''}.`
      : resolved
        ? `Đã áp dụng nhạc nền "${resolved.name || resolved.id}"${r?.rebuiltAudio ? ' (đã phối lại âm thanh)' : ''}.`
        : `Đã chuyển nhạc nền về chế độ tự động${r?.rebuiltAudio ? ' (đã phối lại âm thanh)' : ''}.`,
  });
  if (r?.rebuiltAudio) {
    await reload(S.id);
  }
  return r;
}

export async function toggleBgmEnabled() {
  const cur = S.selectedBgm || S.meta?.customBgm || null;
  if (cur?.mode === 'none') {
    const restore = S.lastActiveBgm && S.lastActiveBgm.mode !== 'none' ? S.lastActiveBgm : { mode: 'auto' };
    return pickBgmSelection(restore);
  }
  return pickBgmSelection({ mode: 'none' });
}

export async function pickSfxMode(mode) {
  const clean = String(mode || '').trim().toLowerCase();
  const nextMode = clean === 'off' ? 'off' : clean === 'minimal' ? 'minimal' : 'auto';
  const label = nextMode === 'off' ? 'Tắt SFX' : nextMode === 'minimal' ? 'Tối giản' : 'Tự động';
  setS({
    sfxMode: nextMode,
    ...(S.meta ? { meta: { ...S.meta, sfxMode: nextMode === 'auto' ? null : nextMode } } : {}),
  });
  saveProjectCache(S);
  if (!S.id) {
    setS({ toast: `Đã đặt mật độ hiệu ứng âm thanh (SFX): ${label}.` });
    return { ok: true, sfxMode: nextMode, rebuiltAudio: false };
  }
  const r = await api.setProjectSfxMode(S.id, nextMode);
  const resolved = r?.sfxMode || nextMode;
  setS({
    sfxMode: resolved,
    ...(S.meta ? { meta: { ...S.meta, sfxMode: resolved === 'auto' ? null : resolved } } : {}),
    toast: `Đã cập nhật SFX: ${label}${r?.rebuiltAudio ? ' (đã phối lại âm thanh)' : ''}.`,
  });
  if (r?.rebuiltAudio) {
    await reload(S.id);
  }
  return r;
}

export async function pickCaptionsSelection(selection) {
  let nextVal;
  let nextStyle;
  if (typeof selection === 'boolean') {
    nextVal = selection;
    nextStyle = selection ? (S.captionStyle === 'off' ? '' : (S.captionStyle || '')) : 'off';
  } else {
    const raw = String(selection || '').trim().toLowerCase();
    if (raw === 'off') {
      nextVal = false;
      nextStyle = 'off';
    } else {
      nextVal = true;
      nextStyle = raw === 'auto' ? '' : raw;
    }
  }
  const styleLabel = CAPTION_STYLES.find(cs => cs.id === nextStyle)?.shortLabel || 'Tự động';
  setS({
    captions: nextVal,
    captionStyle: nextStyle,
    ...(S.meta ? { meta: { ...S.meta, captions: nextVal, captionStyle: nextStyle } } : {}),
  });
  saveProjectCache(S);
  if (!S.id) {
    setS({
      toast: !nextVal
        ? 'Đã tắt phụ đề cho video.'
        : nextStyle
          ? `Đã chọn phụ đề: ${styleLabel}.`
          : 'Đã bật phụ đề tự động theo thể loại video.',
    });
    return { ok: true, captions: nextVal, captionStyle: nextStyle, rebuiltHeader: false };
  }
  const r = await api.setProjectCaptions(S.id, { captions: nextVal, captionStyle: nextStyle });
  const resolved = r?.captions !== false;
  const resolvedStyle = resolved ? (r?.captionStyle ?? nextStyle) : 'off';
  const resolvedLabel = CAPTION_STYLES.find(cs => cs.id === resolvedStyle)?.shortLabel || 'Tự động';
  setS({
    captions: resolved,
    captionStyle: resolvedStyle,
    ...(S.meta ? { meta: { ...S.meta, captions: resolved, captionStyle: resolvedStyle } } : {}),
    toast: resolved
      ? `Phụ đề: ${resolvedLabel}${r?.rebuiltHeader ? ' (đã cập nhật khung xem trước)' : ''}.`
      : `Đã tắt phụ đề${r?.rebuiltHeader ? ' (đã cập nhật khung xem trước)' : ''}.`,
  });
  if (r?.rebuiltHeader) {
    await reload(S.id);
  }
  return r;
}

export async function uploadAndSelectBgm(file, opts = {}) {
  if (!file) return null;
  setS({ bgmUploading: true, bgmUploadPct: 0 });
  try {
    const r = await api.uploadBgm(file, {
      ...opts,
      onProgress: p => setS({ bgmUploadPct: Math.round((p?.pct || 0) * 100) }),
    });
    setS({
      bgmLibrary: {
        builtin: Array.isArray(r?.builtin) ? r.builtin : (S.bgmLibrary?.builtin || []),
        user: Array.isArray(r?.user) ? r.user : (S.bgmLibrary?.user || []),
      },
      bgmUploading: false,
      bgmUploadPct: 0,
    });
    if (r?.track) {
      await pickBgmSelection({
        mode: 'user',
        id: r.track.id,
        file: r.track.file,
        name: r.track.name,
        gain: S.selectedBgm?.gain ?? 0.25,
      });
      const bpmNote = r.track.rhythm?.bpm ? ` (~${Math.round(r.track.rhythm.bpm)} BPM · bám nhịp)` : '';
      setS({ toast: `Đã tải lên và chọn nhạc nền "${r.track.name || file.name}"${bpmNote}.` });
    }
    return r;
  } finally {
    setS({ bgmUploading: false, bgmUploadPct: 0 });
  }
}

export async function removeBgmFromLibrary(trackId) {
  const r = await api.deleteBgm(trackId);
  setS({
    bgmLibrary: {
      builtin: Array.isArray(r?.builtin) ? r.builtin : (S.bgmLibrary?.builtin || []),
      user: Array.isArray(r?.user) ? r.user : (S.bgmLibrary?.user || []),
    },
  });
  if (S.selectedBgm?.mode === 'user' && S.selectedBgm?.id === trackId) {
    await pickBgmSelection(null);
  }
  setS({ toast: 'Đã xóa nhạc nền khỏi thư viện dùng chung.' });
  return r;
}

export async function uploadCustomVo(file, opts = {}) {
  if (!file) return null;
  const maxAllowedSec = 120;
  const probedDur = await probeAudioDuration(file).catch(() => 0);
  if (probedDur > maxAllowedSec + 0.5) {
    const msg = `File giọng đọc dài ~${Math.round(probedDur)}s, vượt giới hạn tối đa ${maxAllowedSec}s của hệ thống. Vui lòng cắt ngắn ≤ ${maxAllowedSec}s trước khi tải lên.`;
    setS({ toast: msg });
    throw Object.assign(new Error(msg), {
      status: 400,
      code: 'VO_TOO_LONG',
      maxDurationSec: maxAllowedSec,
      duration: probedDur,
    });
  }
  setS({ customVoUploading: true, customVoUploadPct: 0 });
  try {
    const onProgress = p => setS({ customVoUploadPct: Math.round((p?.pct || 0) * 100) });
    if (S.id) {
      const r = await api.uploadProjectVo(S.id, file, { ...opts, language: S.language || 'vi', onProgress });
      const nextDur = r?.duration || Math.max(5, Math.min(120, Math.round(r?.customVo?.duration || S.duration || 30)));
      const voBgmNote = r?.customVo?.rhythm?.hasEmbeddedMusic
        ? ` · phát hiện nhạc nền${r.customVo.rhythm.bpm ? ` ~${Math.round(r.customVo.rhythm.bpm)} BPM` : ''}, tự bám nhịp`
        : '';
      setS({
        meta: { ...(S.meta || {}), customVo: r.customVo, duration: nextDur, noTts: false, voiceId: 'custom-vo' },
        duration: nextDur,
        ...(S.ttsProviderSel === 'none' ? { ttsProviderSel: '' } : {}),
        customVoUploading: false,
        customVoUploadPct: 0,
        toast: r?.customVo?.warning
          ? `Đã tải giọng "${r.customVo.originalName}" (${r.customVo.segments?.length || 0} đoạn${voBgmNote}). ${r.customVo.warning}`
          : `Đã tải giọng đọc "${r.customVo.originalName}" (${Number(r.customVo.duration || 0).toFixed(1)}s · ${r.customVo.segments?.length || 0} đoạn${voBgmNote}).`,
      });
      saveProjectCache(S);
      reload(S.id).catch(() => {});
      return r;
    }
    const r = await api.uploadVoDraft(file, { ...opts, language: S.language || 'vi', onProgress });
    const nextDur = Math.max(5, Math.min(120, Math.round(r?.customVo?.duration || S.duration || 30)));
    const draft = r?.customVo ? { ...r.customVo, audioUrl: r.audioUrl || `/user-vo-staging/${encodeURIComponent(r.customVo.id)}/uploaded-vo.wav` } : null;
    const draftBgmNote = draft?.rhythm?.hasEmbeddedMusic
      ? ` · phát hiện nhạc nền${draft.rhythm.bpm ? ` ~${Math.round(draft.rhythm.bpm)} BPM` : ''}, tự bám nhịp`
      : '';
    setS({
      customVoDraft: draft,
      duration: nextDur,
      ...(S.ttsProviderSel === 'none' ? { ttsProviderSel: '' } : {}),
      customVoUploading: false,
      customVoUploadPct: 0,
      toast: draft?.warning
        ? `Đã tách ${draft.segments?.length || 0} đoạn từ "${draft.originalName}"${draftBgmNote}. ${draft.warning}`
        : `Đã tải giọng đọc "${draft?.originalName || file.name}" (${Number(draft?.duration || 0).toFixed(1)}s · ${draft?.segments?.length || 0} đoạn${draftBgmNote}).`,
    });
    return r;
  } catch (err) {
    throw err;
  } finally {
    setS({ customVoUploading: false, customVoUploadPct: 0 });
  }
}

export async function saveCustomVoTranscript(transcript) {
  if (S.id) {
    const r = await api.updateProjectVo(S.id, transcript);
    setS({
      meta: { ...(S.meta || {}), customVo: r.customVo },
      toast: 'Đã lưu lời phụ đề cho giọng đọc tải lên.',
    });
    saveProjectCache(S);
    return r;
  }
  if (S.customVoDraft?.id) {
    const r = await api.updateVoDraft(S.customVoDraft.id, transcript);
    setS({
      customVoDraft: {
        ...r.customVo,
        audioUrl: S.customVoDraft.audioUrl || `/user-vo-staging/${encodeURIComponent(r.customVo.id)}/uploaded-vo.wav`,
      },
      toast: 'Đã lưu lời phụ đề cho giọng đọc tải lên.',
    });
    return r;
  }
  return null;
}

export async function clearCustomVo() {
  if (S.id && S.meta?.customVo) {
    await api.deleteProjectVo(S.id);
    setS({
      meta: {
        ...S.meta,
        customVo: null,
        ...(S.meta.voiceId === 'custom-vo' ? { voiceId: null } : {}),
      },
      toast: 'Đã gỡ giọng đọc tải lên, quay lại giọng AI.',
    });
    saveProjectCache(S);
    return true;
  }
  if (S.customVoDraft?.id) {
    try { await api.deleteVoDraft(S.customVoDraft.id); } catch { /* ignore */ }
    setS({ customVoDraft: null, toast: 'Đã gỡ giọng đọc tải lên.' });
    return true;
  }
  return false;
}

export function chooseDesign(version, { preserveUserSelections = false } = {}) {
  if (S.id) return;
  if (version == null || version === '') {
    setS({ designVersion: null });
    if (S.collectionId) {
      try { history.replaceState(null, '', buildAppUrl({ c: S.collectionId, design: 'new' })); } catch { /* tests */ }
    }
    return;
  }
  const group = S.collections.find(g => g.id === S.collectionId);
  const d = group?.designs.find(item => Number(item.version) === Number(version));
  if (!d) {
    setS({ designVersion: null });
    if (S.collectionId) {
      try { history.replaceState(null, '', buildAppUrl({ c: S.collectionId, design: 'new' })); } catch { /* tests */ }
    }
    return;
  }
  const defaults = d.defaults || {};
  const rawProv = cleanProvider(defaults.tts?.provider);
  const prov = rawProv === 'elevenlabs' && !canUseElevenLabsVoices(S) ? '' : rawProv;
  const hasExplicitVoice = Boolean(S.ttsVoiceSel) || S.ttsProviderSel === 'none';
  const hasSavedTts = Boolean(prov && defaults.tts?.voiceId);
  const applySavedTts = preserveUserSelections ? (!hasExplicitVoice && hasSavedTts) : Boolean(defaults.tts);
  setS({
    designVersion: d.version ?? null,
    ...(!preserveUserSelections ? {
      format: defaults.format || 'youtube',
      language: defaults.language || 'vi',
    } : {}),
    ...(applySavedTts ? {
      ttsProviderSel: prov,
      ttsVoiceSel: prov ? (defaults.tts?.voiceId || '') : '',
    } : {}),
  });
  if (S.collectionId) {
    try { history.replaceState(null, '', buildAppUrl({ c: S.collectionId, design: d.version ?? 'new' })); } catch { /* tests */ }
  }
}
const clampFreeDuration = d => d;
export function newVideoDraft(collectionId, version) {
  selectProject(null);
  setS({ collectionId, duration: clampFreeDuration(90), view: 'video' });
  chooseDesign(version === undefined ? S.collections.find(g => g.id === collectionId)?.designs.at(-1)?.version : version);
}
export async function startNewVideoInProject() {
  const prevVideoId = S.id || null;
  const colId = S.collectionId || S.id || null;
  const curFormat = S.format || S.meta?.format || 'youtube';
  const curDuration = clampFreeDuration(S.duration || S.meta?.duration || 30);
  const rawTts = cleanProvider(S.ttsProviderSel || S.meta?.tts?.provider || '');
  const curTts = rawTts === 'elevenlabs' && !canUseElevenLabsVoices(S) ? '' : rawTts;
  const curVoice = S.ttsProviderSel === 'none' ? '' : (curTts || !S.meta?.tts?.provider ? (S.ttsVoiceSel || S.meta?.tts?.voiceId || '') : '');
  const curSpeed = Number(S.ttsSpeedSel || S.meta?.tts?.speed || 0);
  const curBgm = S.selectedBgm || S.meta?.customBgm || null;
  const curLang = S.language || S.meta?.language || 'vi';
  const curPinned = !!S.languagePinned;
  if (S.id && S.hasStoryboard && !S.busy) {
    try {
      await api.captureDesign(colId, S.id);
      await refreshProjects();
    } catch {}
  }
  const latestVer = S.collections.find(g => g.id === colId)?.designs?.at(-1)?.version ?? null;
  selectProject(null);
  setS({
    collectionId: colId,
    designVersion: latestVer,
    lastVideoId: prevVideoId,
    format: curFormat,
    duration: curDuration,
    language: curLang,
    languagePinned: curPinned,
    ttsProviderSel: curTts,
    ttsVoiceSel: curVoice,
    ttsSpeedSel: curSpeed,
    selectedBgm: curBgm,
    stylePreset: latestVer != null ? 'project:latest' : S.stylePreset,
    toast: 'Đã chuyển sang tạo video mới trong cùng Project (giữ nguyên phong cách)!',
  });
}
function closeBackgroundStream(id) {
  if (!id || !bgStreams.has(id)) return;
  const s = bgStreams.get(id);
  bgStreams.delete(id);
  try { s.close(); } catch { /* ignore */ }
}

function applyEventToEntry(entry, ev) {
  if (!entry || !ev) return entry;
  const next = { ...entry };
  if (ev.type === 'state') {
    const st = ev.stage || null;
    const isRunning = !!ev.running;
    next.busy = isRunning;
    next.live = isRunning ? (liveLine(st) || next.live || 'Creative Agent: Đang phân tích và xử lý yêu cầu…') : '';
    const rp = renderPatch(st);
    if (rp) Object.assign(next, rp);
    let steps = next.streamSteps || [];
    if (isRunning && st && st.stage) {
      steps = updateStreamSteps(steps, {
        ...st,
        type: 'stage',
        replay: true,
        ...(st.status !== 'done' && st.status !== 'error' ? { fromStateSnapshot: true } : {}),
      });
    } else if (!isRunning && steps.some(s => s.status === 'active')) {
      steps = updateStreamSteps(steps, { type: 'job', status: 'done', replay: true });
    }
    next.streamSteps = steps;
  } else if (ev.type === 'chat') {
    const k = ev.kind || 'say';
    const cleanEvText = (k === 'status' || k === 'error') ? (sanitizeUiText(ev.text) || ev.text) : ev.text;
    const allowMultiple = k === 'exported_video' || k === 'session_break';
    const chatList = [...(next.chat || [])];
    const i = allowMultiple ? -1 : chatList.findIndex(c => c.role !== 'user' && (c.text === cleanEvText || c.text === ev.text));
    const extraChatFields = {
      ...('options' in ev ? { options: ev.options } : {}),
      ...('multi' in ev ? { multi: ev.multi } : {}),
      ...('max' in ev ? { max: ev.max } : {}),
      ...('qid' in ev ? { qid: ev.qid } : {}),
      ...('videoProjectId' in ev ? { videoProjectId: ev.videoProjectId } : {}),
      ...('render' in ev ? { render: ev.render } : {}),
      ...('collectionId' in ev ? { collectionId: ev.collectionId } : {}),
      ...('sourceVideoId' in ev ? { sourceVideoId: ev.sourceVideoId } : {}),
      ...('designVersion' in ev ? { designVersion: ev.designVersion } : {}),
      ...('creditCost' in ev ? { creditCost: ev.creditCost } : {}),
    };
    if (i >= 0) chatList[i] = { ...chatList[i], kind: k, role: ev.role || 'agent', text: cleanEvText, at: new Date().toISOString(), ...extraChatFields };
    else chatList.push({ role: ev.role || 'agent', text: cleanEvText, kind: k, at: new Date().toISOString(), ...extraChatFields });
    next.chat = chatList;
  } else if (ev.type === 'job') {
    if (ev.status === 'start') {
      next.busy = true;
      next.live = next.live || 'Creative Agent: Đang phân tích và xử lý yêu cầu…';
    } else if (ev.status === 'error') {
      next.renderPct = undefined;
      next.renderTxt = '✘ ' + (ev.error || 'job lỗi');
      next.log = ((next.log || '') + '\n✘ ' + (ev.error || '')).slice(-4000);
      next.streamSteps = updateStreamSteps(next.streamSteps, ev);
    } else {
      next.busy = false;
      next.actions = [];
      next.live = '';
      next.streamSteps = updateStreamSteps(next.streamSteps, ev);
    }
  } else if (ev.type === 'stage') {
    const rp = renderPatch(ev);
    if (rp) Object.assign(next, rp);
    if (ev.stage === 'agent' && (ev.status === 'progress' || (ev.status === 'error' && /→\s*\w+/.test(ev.message || '')))) {
      const m = /→\s*(\w+)/.exec(ev.message || ''), n = +(/\(bước (\d+)\//.exec(ev.message || '')?.[1] || 0);
      if (m && n > (next.baseline || 0)) {
        next.actions = [...(next.actions || []), { tool: m[1], why: (ev.message || '').replace(/^→\s*\S+\s*—?\s*/, ''), ok: ev.status === 'error' ? false : null, at: Date.now() }];
      }
      if (ev.status === 'error') next.live = liveLine(ev);
    } else {
      next.live = liveLine(ev);
    }
    if (ev.stage === 'code' && ev.status === 'done') {
      next.hasCode = true;
      if (next.liveCodePreview) {
        next.liveCodePreview = { ...next.liveCodePreview, codingScenes: [] };
      }
    }
    if (ev.stage === 'render_ready' && ev.status === 'done') { next.hasCode = true; next.hasPreview = true; }
    next.streamSteps = updateStreamSteps(next.streamSteps, ev);
  } else if (ev.type === 'code_live_preview') {
    const allowLive = S.liveCodeEnabled !== false;
    if (allowLive) next.hasCode = true;
    next.liveCodePreview = {
      liveRevision: ev.liveRevision || Date.now(),
      readyScenes: Array.isArray(ev.readyScenes) ? ev.readyScenes : [],
      codingScenes: Array.isArray(ev.codingScenes) ? ev.codingScenes : [],
      totalScenes: Number(ev.totalScenes) || 0,
      activeSceneIndex: Number.isInteger(ev.activeSceneIndex) ? ev.activeSceneIndex : 0,
      code: allowLive ? (ev.code || '') : '',
    };
  } else if (ev.type === 'tokens') {
    const stageDesc = ev.stage === 'code' ? 'Đang dựng hoạt họa và chuyển động…' :
      ev.stage === 'storyboard' ? 'Đang thiết kế các phân cảnh…' :
      ev.stage === 'narrative' ? 'Đang hoàn thiện kịch bản lời kể…' :
      ev.stage === 'creative_brief' ? 'Đang xây dựng định hướng sáng tạo…' :
      ev.stage === 'orchestrator' ? 'Đang phân tích và xử lý yêu cầu…' :
      'Đang xử lý nội dung sáng tạo…';
    next.live = stageDesc;
    const delta = ev.delta || ev.text || '';
    if (delta) next.streamChars = (next.streamChars || 0) + delta.length;
    if (ev.stage === 'code') {
      if (delta) next.codeLive = (next.codeLive || '') + delta;
    } else if (delta) {
      next.think = ((next.think || '') + delta).slice(-12000);
      next.thinkOpen = true;
    }
    next.streamSteps = updateStreamSteps(next.streamSteps, ev);
  } else if (ev.type === 'thinking') {
    const tDelta = ev.text || '';
    if (tDelta) next.streamChars = (next.streamChars || 0) + tDelta.length;
    next.think = ((next.think || '') + tDelta).slice(-12000);
    next.thinkOpen = true;
    next.streamSteps = updateStreamSteps(next.streamSteps, ev);
  } else if (ev.type === 'skill') {
    next.skills = ev.skills || [];
  } else if (ev.type === 'log') {
    next.log = (next.log || '') + ev.message + '\n';
  }
  return next;
}

function moveToBackgroundStream(prevId, stream) {
  if (!prevId || !stream) return;
  closeBackgroundStream(prevId);
  bgStreams.set(prevId, stream);
  stream.onmessage = m => {
    try {
      const ev = JSON.parse(m.data);
      if (ev.id !== prevId) return;
      const cur = projectCache.get(prevId);
      if (!cur) return;
      const updated = applyEventToEntry(cur, ev);
      projectCache.set(prevId, updated);
      if (ev.type === 'job' && ev.status !== 'start') {
        closeBackgroundStream(prevId);
        upsertProjectInList(prevId, { running: null, ...(ev.status === 'error' ? { status: 'error' } : { status: 'ready' }) });
      } else if (ev.type === 'job' || (ev.type === 'stage' && (ev.status === 'start' || ev.status === 'error' || ev.status === 'done'))) {
        setS({});
      }
    } catch { /* ignore */ }
  };
  stream.onerror = () => {
    closeBackgroundStream(prevId);
  };
}

function connect(id) {
  clearPendingStream();
  closeBackgroundStream(id);
  if (es) es.close();
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
  hadStreamError = false;
  const sseUrl = `/api/projects/${encodeURIComponent(id)}/events`;
  es = new EventSource(sseUrl);
  /* index.html:145 — bo qua event khong dung project dang mo */
  es.onmessage = m => {
    try {
      const ev = JSON.parse(m.data);
      if (ev.id !== S.id) return;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
      hadStreamError = false;
      if (S.streamError) setS({ streamError: '' });
      onEvent(ev);
    }
    catch (error) { if (S.id === id) setS({ streamError: `Dữ liệu tiến trình không đọc được: ${error.message}` }); }
  };
  es.onopen = () => {
    if (S.id === id) {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
      const recovering = hadStreamError;
      hadStreamError = false;
      if (S.streamError) setS({ streamError: '' });
      if (recovering && S.busy) reload(id).catch(() => {});
    }
  };
  es.onerror = () => {
    if (S.id !== id) return;
    hadStreamError = true;
    setS({ streamError: 'Mất kết nối tiến trình; đang thử lại.' });
    if (!sseRetryTimer && (!es || es.readyState === EventSource.CLOSED)) {
      sseRetryTimer = setTimeout(() => {
        sseRetryTimer = null;
        if (S.id === id) connect(id);
      }, 3000);
    }
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => { if (S.id === id && S.streamError) setS({ streamError: 'Chưa kết nối lại được. Có thể tải lại trang hoặc dừng bước xuất.', renderTxt: S.renderPct != null ? 'Tiến độ xuất chưa cập nhật.' : S.renderTxt }); }, 20000);
    }
  };
}

function closeDesktopCapture() {
  if (desktopRetryTimer) {
    clearTimeout(desktopRetryTimer);
    desktopRetryTimer = null;
  }
  if (desktopEs) {
    try { desktopEs.close(); } catch { /* ignore */ }
    desktopEs = null;
  }
  desktopEsToken = null;
}

async function handleDesktopCaptureRequest(ev) {
  const { requestId, projectId, targets = [], viewport, fps = 30, duration = 6 } = ev || {};
  if (!requestId || !projectId) return;
  if (handledCaptureRequests.has(requestId)) return;
  handledCaptureRequests.add(requestId);
  if (handledCaptureRequests.size > 100) {
    const oldest = handledCaptureRequests.values().next().value;
    if (oldest) handledCaptureRequests.delete(oldest);
  }

  try {
    if (S.id === projectId) {
      setS({ live: 'Đang ghi hình trang web tham khảo…' });
    }
    const { captureTargetsInDesktop } = await import('./client-capture.mjs');
    const result = await captureTargetsInDesktop({
      targets,
      viewport,
      fps,
      duration,
      onProgress: ({ targetIndex = 0, totalTargets = 1, frameIndex = 0, totalFrames = 1 }) => {
        if (S.id === projectId && S.busy) {
          const pct = Math.min(99, Math.round((frameIndex / Math.max(1, totalFrames)) * 100));
          setS({ live: `Đang ghi hình trang web (${targetIndex + 1}/${totalTargets}): ${pct}%…` });
        }
      },
    });
    if (S.id === projectId && !result.fallbackToServer) {
      setS({ live: 'Đang tải tư liệu quay màn hình lên dự án…' });
    }
    await api.submitResearchCapture(projectId, {
      requestId,
      captures: result.captures,
      warnings: result.warnings,
      fallbackToServer: !!result.fallbackToServer,
    });
  } catch (err) {
    await api.submitResearchCapture(projectId, {
      requestId,
      fallbackToServer: true,
      warnings: [err?.message || 'Lỗi quay màn hình trên ứng dụng Desktop'],
    }).catch(() => {});
  }
}

function connectDesktopCapture() {
  if (!canDesktopCapture() || typeof EventSource === 'undefined') return;
  if (desktopEs && desktopEs.readyState !== EventSource.CLOSED) {
    return;
  }
  closeDesktopCapture();
  desktopEsToken = 'local';
  const sseUrl = '/api/desktop/events';
  desktopEs = new EventSource(sseUrl);
  desktopEs.onmessage = (m) => {
    try {
      const ev = JSON.parse(m.data);
      if (ev?.type === 'capture_request') {
        handleDesktopCaptureRequest(ev);
      }
    } catch { /* ignore malformed SSE message */ }
  };
  desktopEs.onerror = () => {
    if (!desktopEs || desktopEs.readyState !== EventSource.CLOSED) return;
    closeDesktopCapture();
    if (!desktopRetryTimer && canDesktopCapture()) {
      desktopRetryTimer = setTimeout(() => {
        desktopRetryTimer = null;
        connectDesktopCapture();
      }, 5000);
    }
  };
}
let pendingStream = null;
let pendingStreamTimer = null;

function clearPendingStream() {
  if (pendingStreamTimer) {
    clearTimeout(pendingStreamTimer);
    pendingStreamTimer = null;
  }
  pendingStream = null;
}

function flushPendingStream() {
  if (pendingStreamTimer) {
    clearTimeout(pendingStreamTimer);
    pendingStreamTimer = null;
  }
  const pending = pendingStream;
  pendingStream = null;
  if (!pending || pending.id !== S.id) return;
  const patch = {};
  if (pending.hasLive) patch.live = pending.live;
  if (pending.hasThink) {
    patch.think = ((S.think || '') + pending.think).slice(-12000);
    patch.thinkOpen = true;
  }
  if (pending.codeLive) patch.codeLive = (S.codeLive || '') + pending.codeLive;
  if (pending.streamChars > 0) patch.streamChars = (S.streamChars || 0) + pending.streamChars;
  if (pending.log) patch.log = (S.log || '') + pending.log;
  if (pending.stepEvs.size) {
    let steps = S.streamSteps;
    for (const stepEv of pending.stepEvs.values()) {
      steps = updateStreamSteps(steps, stepEv);
    }
    patch.streamSteps = steps;
  }
  if (Object.keys(patch).length) {
    setS(patch);
    saveProjectCache(S);
  }
}

function tokenStageDesc(stage) {
  return stage === 'code' ? 'Đang dựng hoạt họa và chuyển động…' :
    stage === 'storyboard' ? 'Đang thiết kế các phân cảnh…' :
    stage === 'narrative' ? 'Đang hoàn thiện kịch bản lời kể…' :
    stage === 'creative_brief' ? 'Đang xây dựng định hướng sáng tạo…' :
    stage === 'orchestrator' ? 'Đang phân tích và xử lý yêu cầu…' :
    'Đang xử lý nội dung sáng tạo…';
}

function onEvent(ev) {
  if (!ev.replay && (ev.type === 'thinking' || ev.type === 'tokens' || ev.type === 'log')) {
    const activeId = ev.id || S.id;
    if (pendingStream && pendingStream.id !== activeId) clearPendingStream();
    if (!pendingStream) {
      pendingStream = {
        id: activeId,
        hasLive: false,
        live: '',
        hasThink: false,
        think: '',
        codeLive: '',
        streamChars: 0,
        log: '',
        stepEvs: new Map(),
      };
    }
    if (ev.type === 'tokens') {
      pendingStream.hasLive = true;
      pendingStream.live = tokenStageDesc(ev.stage);
      const delta = ev.delta || ev.text || '';
      if (delta) pendingStream.streamChars += delta.length;
      if (ev.stage === 'code') {
        if (delta) pendingStream.codeLive += delta;
      } else if (delta) {
        pendingStream.hasThink = true;
        pendingStream.think = (pendingStream.think + delta).slice(-12000);
      }
      mergePendingStepEvent(pendingStream.stepEvs, ev);
    } else if (ev.type === 'thinking') {
      const tDelta = ev.text || '';
      if (tDelta) pendingStream.streamChars += tDelta.length;
      pendingStream.hasThink = true;
      pendingStream.think = (pendingStream.think + tDelta).slice(-12000);
      mergePendingStepEvent(pendingStream.stepEvs, ev);
    } else if (ev.type === 'log') {
      pendingStream.log += `${ev.message}\n`;
    }
    if (!pendingStreamTimer) {
      pendingStreamTimer = setTimeout(flushPendingStream, 75);
      pendingStreamTimer?.unref?.();
    }
    return;
  }
  flushPendingStream();
  if (ev.type === 'state') {
    /* Server nói thẳng HIỆN TẠI là gì thay để client suy từ vòng đệm: `live` + % xuất được dựng lại
       bằng đúng các hàm mà event trực tiếp dùng, nên không có hai phiên bản sự thật. */
    const st = ev.stage || null;
    const isRunning = !!ev.running;
    const nextLive = isRunning
      ? (liveLine(st) || S.live || 'Creative Agent: Đang phân tích và xử lý yêu cầu…')
      : '';
    let nextSteps = S.streamSteps || [];
    if (isRunning && st && st.stage) {
      nextSteps = updateStreamSteps(nextSteps, {
        ...st,
        type: 'stage',
        replay: true,
        ...(st.status !== 'done' && st.status !== 'error' ? { fromStateSnapshot: true } : {}),
      });
    } else if (isRunning && nextSteps.length === 0) {
      nextSteps = updateStreamSteps(nextSteps, {
        type: 'stage',
        stage: 'agent',
        status: 'start',
        message: 'Đang phân tích và xử lý yêu cầu…',
        replay: true,
      });
    } else if (!isRunning && nextSteps.some(s => s.status === 'active')) {
      nextSteps = updateStreamSteps(nextSteps, { type: 'job', status: 'done', replay: true });
    }
    setS({ busy: isRunning, live: nextLive, streamSteps: nextSteps, ...(renderPatch(st) || {}) });
    saveProjectCache(S);
  }
  else if (ev.type === 'chat') {
    chatEventSeq++;
    /* index.html:148–152 — dedup voi moi tin agent da co. So CHU cua tin, khong so (kind + chu):
       server nang mot bong bong "say" thanh "question" co options (agent.chatAsk) va phat lai cung
       chu — gop theo kind se in bong bong thu hai dung mot cau. */
    const k = ev.kind || 'say';
    const cleanEvText = (k === 'status' || k === 'error') ? (sanitizeUiText(ev.text) || ev.text) : ev.text;
    const allowMultiple = k === 'exported_video' || k === 'session_break';
    const i = allowMultiple ? -1 : S.chat.findIndex(c => c.role !== 'user' && (c.text === cleanEvText || c.text === ev.text));
    const extraChatFields = {
      ...('options' in ev ? { options: ev.options } : {}),
      ...('multi' in ev ? { multi: ev.multi } : {}),
      ...('max' in ev ? { max: ev.max } : {}),
      ...('qid' in ev ? { qid: ev.qid } : {}),
      ...('videoProjectId' in ev ? { videoProjectId: ev.videoProjectId } : {}),
      ...('render' in ev ? { render: ev.render } : {}),
      ...('collectionId' in ev ? { collectionId: ev.collectionId } : {}),
      ...('sourceVideoId' in ev ? { sourceVideoId: ev.sourceVideoId } : {}),
      ...('designVersion' in ev ? { designVersion: ev.designVersion } : {}),
      ...('creditCost' in ev ? { creditCost: ev.creditCost } : {}),
    };
    if (i >= 0) { const next = [...S.chat]; next[i] = { ...next[i], kind: k, role: ev.role || 'agent', text: cleanEvText, at: new Date().toISOString(), ...extraChatFields };
      setS({ chat: next }); }
    else setS({ chat: [...S.chat, { role: ev.role || 'agent', text: cleanEvText, kind: k, at: new Date().toISOString(), ...extraChatFields }] });
    saveProjectCache(S);
  }
  else if (ev.type === 'job') {
    /* index.html:153–156 — start: reset actions/baseline/live; end: tat busy, refresh project */
    /* start: project mới tạo qua chat phải xuất hiện NGAY trong danh sách — không đợi job end */
    if (ev.status === 'start') {
      if (ev.replay) {
        setS({
          busy: true,
          live: S.live || 'Creative Agent: Đang phân tích và xử lý yêu cầu…',
          sendError: '',
        });
      } else {
        setS({
          busy: true,
          actions: [],
          baseline: 0,
          live: 'Creative Agent: Đang phân tích và xử lý yêu cầu…',
          log: '',
          think: '',
          skills: [],
          thinkOpen: false,
          codeLive: '',
          streamChars: 0,
          liveCodePreview: null,
          buildNotice: null,
          sendError: '',
          streamSteps: []
        });
        refreshProjects().catch(error => setS({ projectsError: error.message || 'Không cập nhật được danh sách video.', projectsErrorStatus: Number(error?.status || 0) }));
      }
      saveProjectCache(S);
    }
    else if (ev.status === 'error') {
      const errMsg = ev.error || 'Quá trình dựng gặp lỗi';
      setS({
        renderPct: undefined,
        renderTxt: '✘ ' + errMsg,
        log: (S.log + '\n✘ ' + (ev.error || '')).slice(-4000),
        streamSteps: updateStreamSteps(S.streamSteps, ev)
      });
      if (!ev.replay) {
        notify({
          tone: 'error',
          category: 'build',
          title: 'Quá trình dựng gặp lỗi',
          detail: errMsg,
          projectId: S.id,
          durationMs: 8000,
          action: S.id ? { label: 'Mở dự án', kind: 'open-project', projectId: S.id } : null,
        });
      }
      saveProjectCache(S);
    }
    else {
      const completedId = S.id;
      const stepsAtEnd = updateStreamSteps(S.streamSteps, ev);
      setS({
        busy: false,
        actions: [],
        live: '',
        liveCodePreview: null,
        streamSteps: stepsAtEnd
      });
      upsertProjectInList(S.id, { running: null });
      saveProjectCache(S);
      if (!ev.replay) {
        Promise.resolve(reload(completedId)).then((d) => {
          if (!completedId || S.id !== completedId) return;
          const notice = buildCompletionNotice({
            projectId: completedId,
            streamSteps: stepsAtEnd.length ? stepsAtEnd : (S.streamSteps || []),
            hasCode: !!(d?.hasCode || S.hasCode),
            hasVideo: !!(d?.hasVideo || S.hasVideo),
            awaiting: !!(d?.meta?.awaiting || S.meta?.awaiting),
            status: d?.meta?.status || S.meta?.status || '',
            pendingReason: d?.meta?.editBudget?.pending?.reason || S.meta?.editBudget?.pending?.reason || '',
            sceneCount: d?.timeline?.scenes?.length || d?.storyboard?.scenes?.length || 0,
            durationSec: Number(d?.timeline?.duration || d?.meta?.duration || S.meta?.duration || 0) || 0,
            lawLeft: Number(d?.meta?.validation?.lawLeft || S.meta?.validation?.lawLeft || 0) || 0,
          });
          if (notice) {
            setS({ buildNotice: notice });
            notify({
              tone: notice.hasWarn ? 'warning' : 'success',
              category: 'build',
              title: notice.title,
              detail: notice.summary || notice.detail || 'Sẵn sàng xem trước & Xuất MP4.',
              projectId: completedId,
              dedupeKey: `build-done:${completedId}`,
              durationMs: 6500,
              action: { label: 'Xem trước', kind: 'open-preview', projectId: completedId },
            });
            playBuildDoneChime();
            notifyTabTitleDone(notice.title);
          }
        }).catch(() => {});
        refreshProjects().catch(error => setS({ projectsError: error.message || 'Không cập nhật được danh sách video.', projectsErrorStatus: Number(error?.status || 0) }));
      }
    }
  }
  else if (ev.type === 'stage') {
    /* index.html:157–166 — parse tool chi khi stage 'agent' + status 'progress', chen khi step > baseline;
       why = message bo phan dau "→ tool —?" */
    const patch = renderPatch(ev) || {};
    if (ev.stage === 'agent' && (ev.status === 'progress' || (ev.status === 'error' && /→\s*\w+/.test(ev.message || '')))) {
      const m = /→\s*(\w+)/.exec(ev.message || ''), n = +(/\(bước (\d+)\//.exec(ev.message || '')?.[1] || 0);
      if (m && n > S.baseline) {
        const why = (ev.message || '').replace(/^→\s*\S+\s*—?\s*/, '');
        const dupAct = ev.replay && (S.actions || []).some(a => a.tool === m[1] && a.why === why);
        if (!dupAct) patch.actions = [...S.actions, { tool: m[1], why, ok: ev.status === 'error' ? false : null, at: Date.now() }];
      }
      if (ev.status === 'error') patch.live = liveLine(ev);
    }
    else patch.live = liveLine(ev);
    if ((ev.stage === 'code' || ev.stage === 'render_ready') && ev.status === 'done') {
      patch.hasCode = true;
      if (ev.stage === 'code' && S.liveCodePreview) {
        patch.liveCodePreview = { ...S.liveCodePreview, codingScenes: [] };
      }
      if (ev.stage === 'render_ready') {
        patch.hasPreview = true;
        patch.liveCodePreview = null;
      }
    }
    patch.streamSteps = updateStreamSteps(S.streamSteps, ev);
    setS(patch);
    saveProjectCache(S);
  }
  else if (ev.type === 'code_live_preview') {
    const allowLive = S.liveCodeEnabled !== false;
    setS({
      ...(allowLive ? { hasCode: true } : {}),
      liveCodePreview: {
        liveRevision: ev.liveRevision || Date.now(),
        readyScenes: Array.isArray(ev.readyScenes) ? ev.readyScenes : [],
        codingScenes: Array.isArray(ev.codingScenes) ? ev.codingScenes : [],
        totalScenes: Number(ev.totalScenes) || 0,
        activeSceneIndex: Number.isInteger(ev.activeSceneIndex) ? ev.activeSceneIndex : 0,
        code: allowLive ? (ev.code || '') : '',
      },
    });
    saveProjectCache(S);
  }
  else if (ev.type === 'background_review') {
    if (!ev.replay) {
      if (ev.status === 'running') {
        if (S.meta) {
          setS({ meta: { ...S.meta, reviewBackground: { status: 'running', version: ev.version } } });
          saveProjectCache(S);
        }
      } else if (ev.status === 'done' || ev.status === 'error') {
        if (S.meta) {
          setS({ meta: { ...S.meta, reviewBackground: { status: ev.status, version: ev.version } } });
          saveProjectCache(S);
        }
        const reviewPid = ev.id || S.id;
        if (S.id && (!ev.id || ev.id === S.id)) {
          Promise.resolve(reload(S.id)).then((d) => {
            const probs = Array.isArray(d?.meta?.critique?.problems) ? d.meta.critique.problems : [];
            if (ev.status === 'done' && probs.length > 0) {
              const title = d?.meta?.title ? `"${d.meta.title}"` : 'video vừa dựng';
              const nextHistory = [
                {
                  id: `ntf-${Date.now()}-${++notifSeq}`,
                  tone: 'warning',
                  category: 'build',
                  title: `QA phát hiện ${probs.length} lưu ý trên ${title}`,
                  detail: 'Mở tab Kiểm tra để xem chi tiết bố cục / mỹ thuật và sửa nhanh từng cảnh.',
                  createdAt: new Date().toISOString(),
                  read: false,
                  dedupeKey: `qa-done:${reviewPid}`,
                  projectId: reviewPid,
                  action: { label: 'Mở Kiểm tra', kind: 'open-checks', projectId: reviewPid },
                },
                ...(S.notifications || []).filter(n => n.dedupeKey !== `qa-done:${reviewPid}`),
              ].slice(0, MAX_NOTIFICATIONS);
              persistNotifications(nextHistory);
              setS({ notifications: nextHistory });
            }
          }).catch(() => {});
        }
      }
    }
  }
  else if (ev.type === 'tokens') {
    const patch = { live: tokenStageDesc(ev.stage) };
    const delta = ev.delta || ev.text || '';
    if (delta) patch.streamChars = (S.streamChars || 0) + delta.length;
    if (ev.stage === 'code') {
      if (delta) patch.codeLive = (S.codeLive || '') + delta;
    } else if (delta) {
      patch.think = ((S.think || '') + delta).slice(-12000);
      patch.thinkOpen = true;
    }
    patch.streamSteps = updateStreamSteps(S.streamSteps, ev);
    setS(patch);
    saveProjectCache(S);
  }
  else if (ev.type === 'thinking') {
    const tDelta = ev.text || '';
    setS({
      think: ((S.think || '') + tDelta).slice(-12000),
      thinkOpen: true,
      streamChars: (S.streamChars || 0) + tDelta.length,
      streamSteps: updateStreamSteps(S.streamSteps, ev)
    });
    saveProjectCache(S);
  }
  else if (ev.type === 'skill') { setS({ skills: ev.skills || [] }); saveProjectCache(S); }  /* event moi (spec §13.1) */
  else if (ev.type === 'log') { setS({ log: S.log + ev.message + '\n' }); saveProjectCache(S); }  /* index.html:169 — append, khong ghi de */
}

/* index.html:194–208 refresh — nap lai meta/chat/actions; baseline = so action lich su;
   busy = d.running; format tu meta */
export async function reload(id) {
  if (!id) return;
  const version = selectionVersion;
  const sseSeqAtStart = chatEventSeq;
  const chatStartLen = S.id === id ? (S.chat || []).length : 0;
  try {
    const d = await api.project(id);
    // A previous project's response must never overwrite a new selection or draft.
    if (S.id !== id || version !== selectionVersion) return;
    const diskActions = d.meta.agent?.actions || [];
    const isRunning = !!d.running;
    const actions = (isRunning && !diskActions.length && (S.actions || []).length) ? S.actions : diskActions;
    const restoredProv = d.meta.noTts ? 'none' : cleanProvider(d.meta.tts?.provider);
    const restoredVoice = d.meta.noTts ? '' : (cleanProvider(d.meta.tts?.provider) || !d.meta.tts?.provider ? (d.meta.tts?.voiceId || '') : '');
    let nextChat = d.chat || [];
    if (chatEventSeq > sseSeqAtStart && (S.chat || []).length > chatStartLen) {
      nextChat = mergeChatWithSse(nextChat, S.chat, chatStartLen);
    }
    const nextLive = isRunning ? (S.live || 'Creative Agent: Đang phân tích và xử lý yêu cầu…') : '';
    const nextSteps = (isRunning && (!S.streamSteps || S.streamSteps.length === 0))
      ? updateStreamSteps([], { type: 'stage', stage: 'agent', status: 'start', message: 'Đang phân tích và xử lý yêu cầu…', replay: true })
      : (!isRunning && (S.streamSteps || []).some(st => st.status === 'active'))
        ? updateStreamSteps(S.streamSteps, { type: 'job', status: 'done', replay: true })
        : S.streamSteps;
    /* index.html:203 setChip — nap duration/format/language tu meta; hasPreview cho ResultCard (index.html:239) */
    setS({ meta: d.meta, visualAssets: d.visualAssets || [], documents: d.documents || [], timeline: d.timeline || null, storyboard: d.storyboard || null, reelPlan: d.reelPlan || null, audioPlan: d.audioPlan || null, cues: d.cues || null, creativeBrief: d.creativeBrief || null, narrative: d.narrative || null, projectLoadError: '', projectLoading: false, collectionId: d.meta.collectionId || id, designVersion: d.meta.sharedDesign?.version ?? null, hasStoryboard: !!(d.storyboard || d.reelPlan), chat: nextChat, actions, baseline: diskActions.length, busy: isRunning, live: nextLive, streamSteps: nextSteps, renderGate: d.renderGate || null, format: d.meta.format || 'youtube', duration: d.meta.duration || S.duration, language: d.meta.language || S.language || 'vi', languagePinned: !!(d.meta.language && d.meta.language !== 'vi'), scriptGenre: d.meta.scriptGenre || '', ttsProviderSel: restoredProv, ttsVoiceSel: restoredVoice, ttsSpeedSel: Number(d.meta.tts?.speed || 0), selectedBgm: d.meta.customBgm || null, sfxMode: d.meta.sfxMode || 'auto', ...(d.meta.customBgm && d.meta.customBgm.mode !== 'none' ? { lastActiveBgm: d.meta.customBgm } : {}), captions: d.meta.captions !== false, captionStyle: d.meta.captions === false ? 'off' : (d.meta.captionStyle || ''), customVoDraft: null, hasCode: !!d.hasCode, hasVideo: !!d.hasVideo, hasPreview: !!d.hasPreview, fallback: d.meta.fallback || null });
    upsertProjectInList(id, {
      title: d.meta.title || d.meta.brief?.slice(0, 48) || id,
      brief: d.meta.brief || '',
      duration: d.meta.duration || S.duration || 30,
      format: d.meta.format || 'youtube',
      status: isRunning ? 'running' : (d.meta.status || 'ready'),
      running: d.running || null,
      collectionId: d.meta.collectionId || id,
    });
    saveProjectCache(S);
    return d;
  } catch (error) { if (S.id === id && version === selectionVersion) setS({ projectLoading: false, projectLoadError: error.message || 'Không tải được video.' }); }
}
export const selectProject = id => {
  flushPendingStream();
  clearUploadDoneTimer();
  const prevId = S.id;
  const prevBusy = S.busy;
  if (prevId) saveProjectCache(S);
  selectionVersion++;
  if (es) {
    if (prevId && prevId !== id && prevBusy) {
      moveToBackgroundStream(prevId, es);
    } else {
      es.close();
    }
    es = null;
  }
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
  const cached = id ? getCachedProject(id) : null;
  if (cached) {
    setS({
      ...EMPTY_PROJECT_STATE,
      ...cached,
      id,
      projectLoading: false,
      view: 'video',
      projectIntakeOpen: false,
      showProjectsOverview: false,
      ...(id && id === S.lastVideoId ? { lastVideoId: null } : {}),
    });
  } else {
    /* index.html:133–137 — reset toan bo state thread khi doi project (chưa có cache) */
    setS({
      ...EMPTY_PROJECT_STATE,
      id,
      collectionId: id ? S.projects?.find(p => p.id === id)?.collectionId || id : null,
      projectLoading: !!id,
      view: 'video',
      projectIntakeOpen: false,
      showProjectsOverview: false,
      ...(id && id === S.lastVideoId ? { lastVideoId: null } : {}),
    });
  }
  syncUrl(id);
  if (id) { connect(id); reload(id); }
};
export function openCollection(id = null, { create = false, designVersion } = {}) {
  selectProject(null);
  const project = S.collections?.find(item => item.id === id);
  const collectionId = project?.id || id || null;
  const selected = designVersion === undefined ? project?.designs?.at(-1)?.version ?? null : designVersion;
  setS({ collectionId, designVersion: selected, view: 'projects', showProjectsOverview: true, projectIntakeOpen: !!collectionId && create });
  try { history.replaceState(null, '', buildAppUrl(collectionId ? { c: collectionId, view: 'projects', design: selected ?? 'new' } : { view: 'projects' })); } catch { /* tests */ }
}
export function chooseProjectDesign(version) {
  if (!S.collectionId || S.id) return;
  const selected = version === '' || version == null ? '' : Number(version);
  setS({ designVersion: selected });
  try { history.replaceState(null, '', buildAppUrl({ c: S.collectionId, view: 'projects', design: selected === '' ? 'new' : selected })); } catch { /* tests */ }
}
export async function send(text, extra) {
  const version = selectionVersion, sendingId = S.id;
  const { attachmentPreviews, rawAttachments, ...apiExtra } = extra || {};
  const isPostExportEdit = !!S.hasVideo && (!!S.targetScene || S.nextVideoMode === 'edit');
  const shouldBranchAfterExport = (!!S.hasVideo && !S.targetScene && S.nextVideoMode !== 'edit') || S.nextVideoMode === 'new';
  const isFreshVideo = !S.id || shouldBranchAfterExport;
  const usedTpl = isFreshVideo && S.selectedUserTemplate?.id ? S.selectedUserTemplate : null;
  const activeBrandKit = isFreshVideo && S.selectedBrandKit?.id ? S.selectedBrandKit : null;
  let effectiveLang = normalizeLanguage(apiExtra.language || S.language || 'vi', 'vi');
  if (isFreshVideo && !apiExtra.language) {
    const explicitDir = detectExplicitLanguageDirective(text);
    if (explicitDir) effectiveLang = explicitDir;
    else if (!S.languagePinned && detectNaturalPromptLanguage(text) === 'en') effectiveLang = 'en';
  }
  const ttsPrecheck = buildTtsSelectionPayload(S, text);
  const hasActiveVo = !!activeCustomVoForState(S);
  const explicitNoTts = apiExtra.noTts != null ? !!apiExtra.noTts : !!ttsPrecheck.noTts;
  if (isFreshVideo && effectiveLang !== (S.language || 'vi')) {
    const curVoiceObj = (S.ttsVoices || []).find(item => item.id === S.ttsVoiceSel);
    if (effectiveLang === 'en') {
      const keepEnVoice = curVoiceObj?.provider === 'elevenlabs' && curVoiceObj?.language === 'en';
      setS({
        language: 'en',
        ...(!hasActiveVo && !explicitNoTts && !keepEnVoice ? { ttsProviderSel: 'elevenlabs', ttsVoiceSel: ELEVENLABS_DEFAULT_EN_VOICE_ID } : {}),
      });
    } else {
      setS({
        language: 'vi',
        ...(curVoiceObj?.language === 'en' ? { ttsProviderSel: '', ttsVoiceSel: '' } : {}),
      });
    }
  }
  const pickedPreset = S.stylePreset && S.stylePreset.startsWith('preset:') ? findStylePreset(S.stylePreset) : null;
  const baseBody = {
    id: S.id || undefined,
    ...(!S.id && S.collectionId ? { collectionId: S.collectionId, designVersion: S.designVersion, ...(S.designVersion != null && S.view !== 'projects' ? { skipBriefIntake: true } : {}) } : {}),
    ...(shouldBranchAfterExport && apiExtra.editExistingVideo == null ? { newVideoInProject: true } : {}),
    ...(isPostExportEdit && apiExtra.editExistingVideo == null ? { editExistingVideo: true } : {}),
    message: text,
    duration: !S.id ? clampFreeDuration(S.duration || 30) : (S.duration || 30),
    format: S.format,
    language: effectiveLang,
    autoPilot: !!S.autoPilot,
    ...(S.scriptGenre ? { scriptGenre: S.scriptGenre } : {}),
    ...(pickedPreset?.presentationMode ? { visualPresentation: pickedPreset.presentationMode } : {}),
    ...(S.targetScene ? { targetScene: { index: S.targetScene.index, hash: S.targetScene.hash } } : {}),
    ...buildTtsSelectionPayload(S, text),
    captions: S.captions !== false && S.captionStyle !== 'off',
    ...(S.captionStyle ? { captionStyle: S.captionStyle } : {}),
    ...(S.selectedBgm ? { customBgm: S.selectedBgm } : {}),
    ...(S.sfxMode && S.sfxMode !== 'auto' ? { sfxMode: S.sfxMode } : {}),
    ...((!S.id || shouldBranchAfterExport) && S.customVoDraft?.id ? {
      customVoId: S.customVoDraft.id,
      ...(S.customVoDraft.transcript ? { customVoTranscript: S.customVoDraft.transcript } : {}),
    } : {}),
    ...(usedTpl ? {
      userTemplateId: usedTpl.id,
      userTemplateMode: S.userTemplateMode === 'remix' ? 'remix' : 'strict',
    } : {}),
    ...(activeBrandKit ? { brandKitId: activeBrandKit.id, brandKitOverrides: S.brandKitOverrides || DEFAULT_BRAND_KIT_OVERRIDES } : {}),
    ...apiExtra,
  };
  try {
    let r;
    const rawList = Array.isArray(rawAttachments) ? rawAttachments : [];
    if (rawList.length) {
      clearUploadDoneTimer();
      const small = [];
      const smallIndices = [];
      const large = [];
      const largeIndices = [];
      let base64Budget = 2.5 * 1024 * 1024;
      const fileStates = rawList.map((item, idx) => ({
        id: item?.id || `${item?.name || 'file'}-${idx}`,
        name: item?.name || `Tệp ${idx + 1}`,
        kind: item?.kind || 'image',
        status: 'pending',
        pct: 0,
      }));
      for (let i = 0; i < rawList.length; i++) {
        const item = rawList[i];
        const entry = { name: item.name, kind: item.kind, mime: item.mime, width: item.width, height: item.height, duration: item.duration, sizeBytes: item.sizeBytes, data: item.data };
        if (item?.data && item.data.length <= base64Budget) {
          small.push(entry);
          smallIndices.push(i);
          base64Budget -= item.data.length;
        } else if (item?.rawFile) {
          large.push({ item, index: i });
          largeIndices.push(i);
        } else if (item?.data) {
          small.push(entry);
          smallIndices.push(i);
        }
      }
      const totalFiles = fileStates.length;
      const stillSameTarget = extraId => version === selectionVersion && (S.id === sendingId || (extraId && S.id === extraId));
      const publishUpload = (patch, guardId = null) => {
        if (!stillSameTarget(guardId)) return;
        const files = fileStates.map(f => ({ ...f }));
        const doneCount = files.filter(f => f.status === 'done').length;
        setS({
          uploadProgress: {
            doneCount,
            totalCount: totalFiles,
            files,
            ...patch,
          },
        });
      };
      let targetId = S.id;
      let lastPct = 0;
      let currentName = fileStates[0]?.name || 'tệp';
      try {
        if (large.length) {
          for (const idx of smallIndices) fileStates[idx].status = 'uploading';
          publishUpload({
            phase: 'uploading',
            pct: 0,
            currentName: smallIndices.length ? fileStates[smallIndices[0]].name : large[0].item.name,
            label: smallIndices.length
              ? `Đang tải (${fileStates[smallIndices[0]].name})…`
              : `Đang chuẩn bị tải "${large[0].item.name}"…`,
          });
          let deferredMeta = null;
          if (!S.id || shouldBranchAfterExport) {
            const smallShare = totalFiles ? Math.round((small.length / totalFiles) * 100) : 0;
            deferredMeta = await api.chat(
              { ...baseBody, attachments: small, deferRun: true },
              small.length ? {
                onProgress: p => {
                  const pct = Math.min(95, Math.round(p.pct * 95));
                  for (const idx of smallIndices) fileStates[idx].pct = pct;
                  lastPct = Math.round(p.pct * Math.max(5, smallShare));
                  publishUpload({
                    phase: 'uploading',
                    pct: lastPct,
                    currentName: fileStates[smallIndices[0]]?.name || '',
                    label: totalFiles === 1 ? `Đang tải "${fileStates[0].name}"…` : `Đang tải ${small.length} tệp đầu lên máy chủ…`,
                  });
                },
                onUploadComplete: () => {
                  for (const idx of smallIndices) { fileStates[idx].status = 'done'; fileStates[idx].pct = 100; }
                  lastPct = Math.max(lastPct, smallShare);
                  publishUpload({
                    phase: 'uploading',
                    pct: lastPct,
                    currentName: large[0].item.name,
                    label: `Đang chuẩn bị tải "${large[0].item.name}"…`,
                  });
                },
              } : undefined,
            );
            targetId = deferredMeta.id;
            for (const idx of smallIndices) { fileStates[idx].status = 'done'; fileStates[idx].pct = 100; }
          }
          const uploadedIds = [];
          const baseDoneCount = smallIndices.length && (!S.id || shouldBranchAfterExport) ? small.length : 0;
          const stepSpan = totalFiles ? 1 / totalFiles : 1;
          for (let idx = 0; idx < large.length; idx++) {
            const { item, index: fileIdx } = large[idx];
            currentName = item.name;
            fileStates[fileIdx].status = 'uploading';
            fileStates[fileIdx].pct = 0;
            lastPct = Math.round(((baseDoneCount + idx) * stepSpan) * 100);
            publishUpload({
              phase: 'uploading',
              pct: lastPct,
              currentName: item.name,
              label: `Đang tải "${item.name}"…`,
            }, targetId);
            const up = await api.uploadProjectMediaRaw(targetId, item, {
              onProgress: p => {
                const filePct = Math.round(p.pct * 100);
                fileStates[fileIdx].pct = filePct;
                lastPct = Math.min(99, Math.round(((baseDoneCount + idx + p.pct) / totalFiles) * 100));
                publishUpload({
                  phase: 'uploading',
                  pct: lastPct,
                  currentName: item.name,
                  label: `Đang tải "${item.name}"…`,
                }, targetId);
              },
            });
            fileStates[fileIdx].status = 'done';
            fileStates[fileIdx].pct = 100;
            for (const addedItem of (Array.isArray(up?.added) ? up.added : [])) {
              if (addedItem?.id) uploadedIds.push(addedItem.id);
            }
          }
          const allAttachmentIds = [...new Set([...(Array.isArray(deferredMeta?.addedIds) ? deferredMeta.addedIds : []), ...uploadedIds])];
          const sendSmallOnFinal = !(!S.id || shouldBranchAfterExport);
          if (sendSmallOnFinal && smallIndices.length) {
            for (const idx of smallIndices) { fileStates[idx].status = 'uploading'; fileStates[idx].pct = 0; }
          }
          lastPct = Math.max(lastPct, sendSmallOnFinal && smallIndices.length ? Math.round((large.length / totalFiles) * 100) : 100);
          publishUpload({
            phase: sendSmallOnFinal && smallIndices.length ? 'uploading' : 'processing',
            pct: lastPct,
            currentName,
            label: sendSmallOnFinal && smallIndices.length
              ? `Đang tải ${smallIndices.length} tệp đính kèm còn lại…`
              : 'Đang lưu và phân tích tư liệu…',
          }, targetId);
          const started = await api.chat({
            ...baseBody,
            id: targetId,
            ...(!S.id || shouldBranchAfterExport ? { newVideoInProject: false, editExistingVideo: false, initialGeneration: true, attachments: [] } : { attachments: small }),
            attachmentAssetIds: allAttachmentIds,
          }, {
            onProgress: p => {
              if (!sendSmallOnFinal || !smallIndices.length) return;
              const pct = Math.min(95, Math.round(p.pct * 95));
              for (const idx of smallIndices) fileStates[idx].pct = pct;
              lastPct = Math.min(99, Math.round(((large.length + p.pct * smallIndices.length) / totalFiles) * 100));
              publishUpload({
                phase: 'uploading',
                pct: lastPct,
                currentName: fileStates[smallIndices[0]]?.name || currentName,
                label: `Đang tải ${smallIndices.length} tệp đính kèm còn lại…`,
              }, targetId);
            },
            onUploadComplete: () => {
              for (const idx of smallIndices) { fileStates[idx].status = 'done'; fileStates[idx].pct = 100; }
              lastPct = 100;
              publishUpload({
                phase: 'processing',
                pct: 100,
                currentName: '',
                label: 'Đang lưu và phân tích tư liệu…',
              }, targetId);
            },
          });
          r = { ...(deferredMeta || {}), ...started, id: started?.id || targetId };
        } else {
          for (const f of fileStates) { f.status = 'uploading'; f.pct = 0; }
          publishUpload({
            phase: 'uploading',
            pct: 0,
            currentName,
            label: totalFiles === 1 ? `Đang tải "${fileStates[0].name}"…` : `Đang tải ${totalFiles} tệp lên máy chủ…`,
          });
          r = await api.chat({ ...baseBody, attachments: small }, {
            onProgress: p => {
              const uiPct = Math.min(95, Math.round(p.pct * 95));
              lastPct = uiPct;
              for (const f of fileStates) f.pct = uiPct;
              publishUpload({
                phase: 'uploading',
                pct: uiPct,
                currentName,
                label: totalFiles === 1 ? `Đang tải "${fileStates[0].name}"…` : `Đang tải ${totalFiles} tệp lên máy chủ…`,
              });
            },
            onUploadComplete: () => {
              lastPct = 100;
              for (const f of fileStates) { f.status = 'done'; f.pct = 100; }
              publishUpload({
                phase: 'processing',
                pct: 100,
                currentName: '',
                label: 'Đang lưu và phân tích tư liệu…',
              });
            },
          });
        }
        for (const f of fileStates) { f.status = 'done'; f.pct = 100; }
        publishUpload({
          phase: 'done',
          pct: 100,
          currentName: '',
          label: totalFiles === 1 ? `Đã tải lên "${fileStates[0].name}"` : `Đã tải lên ${totalFiles} tệp thành công`,
        }, r?.id || targetId);
        if (stillSameTarget(r?.id || targetId)) scheduleUploadDoneClear(2600);
      } catch (uploadErr) {
        let markedError = false;
        for (const f of fileStates) {
          if (f.status === 'uploading') { f.status = 'error'; markedError = true; }
        }
        if (!markedError && fileStates.length) fileStates[0].status = 'error';
        publishUpload({
          phase: 'error',
          pct: lastPct,
          currentName,
          label: 'Tải tư liệu lên thất bại',
          error: uploadErr?.message || 'Không thể tải tệp lên máy chủ.',
        }, targetId);
        throw uploadErr;
      }
    } else {
      r = await api.chat(baseBody);
    }
    const body = baseBody;
    const targetProjectId = r.id || sendingId;
    if (targetProjectId) {
      upsertProjectInList(targetProjectId, {
        title: text.slice(0, 60) || targetProjectId,
        brief: text,
        duration: body.duration,
        format: body.format,
        status: 'running',
        running: 'chat',
        collectionId: r.collectionId || body.collectionId || targetProjectId,
      });
    }
    if (version !== selectionVersion || S.id !== sendingId) {
      if (targetProjectId) {
        const prevEntry = projectCache.get(targetProjectId) || { ...EMPTY_PROJECT_STATE, duration: body.duration, format: body.format, language: body.language };
        const att = Array.isArray(attachmentPreviews) && attachmentPreviews.length ? { attachments: attachmentPreviews } : {};
        saveProjectCache({
          ...prevEntry,
          id: targetProjectId,
          collectionId: r.collectionId || body.collectionId || targetProjectId,
          chat: [...(prevEntry.chat || []), { role: 'user', text, kind: 'say', at: new Date().toISOString(), ...att }],
          busy: true,
          live: 'Creative Agent: Đang phân tích và xử lý yêu cầu…',
          streamSteps: updateStreamSteps(prevEntry.streamSteps || [], {
            type: 'stage',
            stage: 'agent',
            status: 'start',
            message: 'Đang phân tích và xử lý yêu cầu…',
            replay: true,
          }),
        });
      }
      refreshProjects().catch(error => setS({ projectsError: error.message || 'Không cập nhật được danh sách video.', projectsErrorStatus: Number(error?.status || 0) }));
      return true;
    }
    const branched = !!(S.id && r.id && r.id !== S.id);
    if (branched) saveProjectCache(S);
    if (!S.id || branched) {
      setS({
        id: r.id,
        collectionId: r.collectionId || S.collectionId || r.id,
        ...(body.customVoId ? { customVoDraft: null } : {}),
        ...(usedTpl ? { selectedUserTemplate: null } : {}),
        ...(branched ? { meta: null, visualAssets: [], documents: [], timeline: null, storyboard: null, creativeBrief: null, narrative: null, hasStoryboard: false, hasCode: false, hasVideo: false, hasPreview: false, renderGate: null, streamSteps: [], streamChars: 0, stylePreset: 'project:latest', nextVideoMode: null, lastVideoId: sendingId } : {}),
      });
      syncUrl(r.id);
      connect(r.id);
      if (branched) {
        refreshProjects().catch(() => {});
      }
    }
    /* Cờ answered phải bật tại client NGAY LÚC BẤM: server ghi vào meta nhưng thread chỉ reload khi
       job end, còn suốt lượt chạy `busy` làm nút tắt — không có cờ thì câu vừa được trả lời tự nhận
       "Chưa trả lời". */
    const aid = !branched && S.meta && S.meta.awaiting && S.meta.awaiting.qid;
    let chatNow;
    if (branched) {
      const prevChat = [...(S.chat || [])];
      const hasBreak = prevChat.some(c => c.kind === 'session_break');
      chatNow = [
        ...prevChat,
        ...(hasBreak ? [] : [{ role: 'agent', kind: 'session_break', text: 'Đã kết thúc video trước · Tạo video tiếp theo với thiết kế cũ', collectionId: r.collectionId || S.collectionId || sendingId, sourceVideoId: sendingId, designVersion: r.designVersion ?? null, at: new Date().toISOString() }]),
        { role: 'agent', text: '✨ Đã tách sang video mới trong cùng Project và kế thừa phong cách thiết kế cũ.', kind: 'status', at: new Date().toISOString() },
      ];
    } else {
      chatNow = (S.chat || []).map(c => aid && c.kind === 'question' && c.qid === aid && !c.answered ? { ...c, answered: true } : c);
    }
    const att = Array.isArray(attachmentPreviews) && attachmentPreviews.length ? { attachments: attachmentPreviews } : {};
    chatEventSeq++;
    const initialLive = S.live || 'Creative Agent: Đang phân tích và xử lý yêu cầu…';
    const initialSteps = (S.streamSteps && S.streamSteps.length && !branched)
      ? S.streamSteps
      : updateStreamSteps([], {
          type: 'stage',
          stage: 'agent',
          status: 'start',
          message: 'Đang phân tích và xử lý yêu cầu…',
          replay: true,
        });
    setS({ chat: [...chatNow, { role: 'user', text, kind: 'say', at: new Date().toISOString(), ...(S.targetScene ? { targetScene: S.targetScene.index + 1 } : {}), ...att }], projectLoading: false, targetScene: null, live: initialLive, streamSteps: initialSteps, actions: [], baseline: 0, busy: true, think: '', skills: [], thinkOpen: false, codeLive: '', streamChars: 0, buildNotice: null, sendError: '' });
    saveProjectCache(S);
    if (Array.isArray(attachmentPreviews) && attachmentPreviews.length && (r.id || S.id)) {
      reload(r.id || S.id).catch(() => {});
    }
    return true;   /* Composer chỉ xóa draft khi gửi thật — 409 thì giữ textarea (index.html:258) */
  }
  catch (e) {
    if (version !== selectionVersion || S.id !== sendingId) return false;
    /* Lỗi hiện NGAY PHÍA TRÊN ô nhập, nội dung giữ nguyên (mục 4 — không toast chung chung) */
    if (e.status === 409 || /409|đang chạy/i.test(e.message)) setS({ sendError: 'Agent đang làm — đợi xong rồi gửi.' });
    else setS({ sendError: e.message || 'Không gửi được — thử lại.' });
    return false;
  }
}

/* Trả lời một câu hỏi có lựa chọn. Chữ của phương án đi vào hội thoại (model đọc như câu trả lời
   bình thường), còn phần kèm là đường CÓ CẤU TRÚC: server ghi thẳng meta, không bắt model suy ra từ
   câu chữ. Phương án kỹ thuật dựng gửi `engines`; phương án thời lượng mang `apply:'duration'` thì
   gửi `choice` để harness đổi duration + đếm lại ngân sách lời luôn tại chỗ. */
export function answerQuestion(m, picked) {
  const raw = m.options || [];
  const chosen = (Array.isArray(picked) ? picked : [picked]).map(i => raw[i]).filter(x => x != null);
  if (!chosen.length) return false;
  const label = o => (typeof o === 'string' ? o : o.label || o.id);
  const ids = chosen.map(o => (o && typeof o === 'object' ? o.id : null)).filter(Boolean);
  const dur = chosen.find(o => o && typeof o === 'object' && o.apply === 'duration');
  return send(`Chọn: ${chosen.map(label).join(' + ')}`, dur ? { choice: dur.id } : ids.length ? { engines: ids } : {});
}

/* Xóa project: thư mục biến mất thật (đã assert trong selftest), nên list phải rơi ngay —
   không đợi refresh. Đang xem project nào thì đóng thread về "Video mới". */
export async function refreshUserTemplates() {
  setS({ userTemplatesLoading: true });
  try {
    const r = await api.userTemplates();
    setS({ userTemplates: Array.isArray(r?.templates) ? r.templates : [], userTemplatesLoading: false });
    return r?.templates || [];
  } catch {
    setS({ userTemplatesLoading: false });
    return S.userTemplates || [];
  }
}

export function openSaveUserTemplateModal(projectId, defaultTitle = '') {
  if (!projectId) return;
  setS({
    userTemplateModalOpen: true,
    userTemplateSaveTarget: { projectId, title: String(defaultTitle || '').trim() },
  });
  refreshUserTemplates().catch(() => {});
}

export function openUserTemplateGallery() {
  setS({ userTemplateModalOpen: true, userTemplateSaveTarget: null });
  refreshUserTemplates().catch(() => {});
}

export function closeUserTemplateModal() {
  setS({ userTemplateModalOpen: false, userTemplateSaveTarget: null });
}

export function pickUserTemplate(tpl, mode) {
  if (!tpl?.id) return;
  if (S.id) selectProject(null);
  const resolvedMode = mode === 'remix'
    ? 'remix'
    : (mode === 'strict'
        ? 'strict'
        : (tpl.compatibility?.recommendedMode === 'remix' ? 'remix' : 'strict'));
  const fmtRaw = String(tpl.format || '').trim().toLowerCase();
  const validFmt = (fmtRaw === 'tiktok' || fmtRaw === '9:16')
    ? 'tiktok'
    : (fmtRaw === 'square' || fmtRaw === 'instagram' || fmtRaw === '1:1')
      ? 'square'
      : (fmtRaw === 'youtube' || fmtRaw === '16:9')
        ? 'youtube'
        : S.format;
  setS({
    selectedUserTemplate: tpl,
    userTemplateMode: resolvedMode,
    userTemplateModalOpen: false,
    userTemplateSaveTarget: null,
    view: 'video',
    showProjectsOverview: false,
    showPromptGuide: false,
    ...(validFmt ? { format: validFmt } : {}),
  });
  notify({
    tone: tpl.compatibility?.tier === 'remix_recommended' && resolvedMode === 'strict' ? 'warning' : 'success',
    category: 'brand',
    title: `Đã chọn khuôn "${tpl.name}"`,
    detail: resolvedMode === 'remix'
      ? 'Đang bật chế độ Co giãn linh hoạt — nhập chủ đề mới và bấm Gửi để tạo video.'
      : 'Đang bật chế độ Giữ khung 100% — nhập chủ đề mới và bấm Gửi để nhân bản nhanh.',
    dedupeKey: `pick-tpl:${tpl.id}`,
    durationMs: 4200,
    recordHistory: false,
  });
}

export function clearSelectedUserTemplate() {
  setS({ selectedUserTemplate: null });
}

export function setUserTemplateMode(mode) {
  setS({ userTemplateMode: mode === 'remix' ? 'remix' : 'strict' });
}

export async function refreshBrandKits() {
  setS({ brandKitsLoading: true });
  try {
    const r = await api.brandKits();
    const list = Array.isArray(r?.brandKits) ? r.brandKits : [];
    const cur = S.selectedBrandKit;
    const syncedSelected = cur?.id ? (list.find(x => x.id === cur.id) || null) : null;
    const autoDefault = (!syncedSelected && !S.brandKitClearedByUser) ? (list.find(x => x.isDefault) || null) : null;
    setS({
      brandKits: list,
      brandKitsLoading: false,
      ...(syncedSelected ? { selectedBrandKit: syncedSelected } : (autoDefault ? { selectedBrandKit: autoDefault } : {})),
    });
    return list;
  } catch {
    setS({ brandKitsLoading: false });
    return S.brandKits || [];
  }
}

export function openBrandKitModal() {
  setS({ brandKitModalOpen: true });
  refreshBrandKits().catch(() => {});
}

export function closeBrandKitModal() {
  setS({ brandKitModalOpen: false });
}

export function pickBrandKit(kit) {
  if (!kit?.id) return;
  setS({
    selectedBrandKit: kit,
    brandKitClearedByUser: false,
    brandKitOverrides: { ...DEFAULT_BRAND_KIT_OVERRIDES },
    brandKitModalOpen: false,
  });
  notify({
    tone: 'success',
    category: 'brand',
    title: `Đang áp dụng Brand Kit "${kit.name}"`,
    detail: 'Bạn có thể bật/tắt nhanh Văn phong, Mascot hoặc Khóa màu ngay trên thanh Composer.',
    dedupeKey: `pick-brand:${kit.id}`,
    durationMs: 4200,
    recordHistory: false,
  });
}

export function clearSelectedBrandKit() {
  setS({
    selectedBrandKit: null,
    brandKitClearedByUser: true,
    brandKitOverrides: { ...DEFAULT_BRAND_KIT_OVERRIDES },
  });
  notify({
    tone: 'info',
    category: 'brand',
    title: 'Đã tắt Brand Kit cho video tiếp theo',
    durationMs: 3200,
    recordHistory: false,
  });
}

export function openSettingsModal() {
  setS({ settingsModalOpen: true });
}

export function closeSettingsModal() {
  setS({ settingsModalOpen: false });
}

export async function removeProject(id) {
  closeBackgroundStream(id);
  await api.remove(id);
  setS({ projects: (S.projects || []).filter(p => p.id !== id) });
  if (S.id === id) selectProject(null);
  projectCache.delete(id);
  if (api.collections) await refreshProjects();
}

/* Chạy tiếp một project kẹt giữa pha. ĐIỂM NỐI DO SERVER CHỌN (resumeFrom đọc artefact) — UI chỉ hiển thị
   cái server đã trả về, không tự đoán: hai chỗ đoán sẽ thành hai quyết định khác nhau trên cùng một project.
   selectProject(id) là để người dùng thấy tiến độ thật (SSE) ngay sau khi bấm, thay vì một nút im lặng. */
export async function resumeProject(id) {
  const extra = id === S.id ? buildTtsSelectionPayload() : undefined;
  const r = await api.resume(id, undefined, extra);
  /* selectProject RESET toàn bộ state của thread (kể cả `live`) — nên nó phải chạy TRƯỚC, nếu không dòng
     "đang chạy tiếp từ bước X" bị xóa ngay vừa hiện (đo trên browser: innerText không còn chữ nào sau bấm). */
  if (S.id !== id) selectProject(id);
  /* SSE 'job start' cũng xóa `live` ngay sau khi job nhận việc — nên điểm nối phải đi cả hai chỗ:
     live (thanh tiến độ) và toast (Chat.jsx:77 giữ 2,2 s, job start KHÔNG đụng tới). Đo trên browser thật:
     bản chỉ setS({live}) biến mất trước khi người dùng kịp đọc. */
  setS({ busy: true, live: 'Đang chạy tiếp từ bước ' + r.from, toast: 'Chạy tiếp từ bước: ' + r.from });
  return r;
}

export function cancelAllActiveJobs() {
  const activeIds = new Set();
  if (S.id && S.busy) activeIds.add(S.id);
  for (const id of bgStreams.keys()) {
    if (id) activeIds.add(id);
  }
  for (const [id, entry] of projectCache.entries()) {
    if (id && entry?.busy) activeIds.add(id);
  }
  for (const id of activeIds) {
    try { api.cancelKeepalive(id); } catch { /* ignore */ }
  }
  return [...activeIds];
}

if (typeof window !== 'undefined') {
  window.__cancelAllActiveJobs = cancelAllActiveJobs;
  let reloadingPage = false;
  window.addEventListener('keydown', (e) => {
    const key = String(e.key || '').toLowerCase();
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && key === 'r')) {
      reloadingPage = true;
      setTimeout(() => { reloadingPage = false; }, 2500);
    }
  }, { capture: true });
  const handleAppClose = () => {
    if (reloadingPage || window.__maReloading) return;
    cancelAllActiveJobs();
  };
  window.addEventListener('pagehide', handleAppClose);
  window.addEventListener('beforeunload', handleAppClose);
}
