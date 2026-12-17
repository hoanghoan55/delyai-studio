/* Server giao diện web: REST + SSE tiến độ + file tĩnh. Mặc định chỉ lắng nghe 127.0.0.1 (khoá API nằm trong .env của máy bạn). */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Agent, MAX_DURATION, chatHistory, availableFonts, clampDuration, renderBlock } from './agent.mjs';
import { detectContainerMemoryGb, getBrowserPoolStats } from './browser.mjs';
import { wantsNoTts } from './narrative.mjs';
import { normalizeScriptGenre } from './script-genres.mjs';
import { normalizeCaptionStyle } from './caption-styles.mjs';
import { normalizeSfxMode } from './theme-audio.mjs';
import { pickEngines } from './engines.mjs';
import { staticRoutes, json, readBody } from './http.mjs';
import { FORMATS, getFormat } from './presets.mjs';
import { applyBrandKitOverrides } from './compatibility.mjs';
import { ProjectCollections } from './project-collections.mjs';
import { getTemplate, listTemplates } from './templates/catalog.mjs';
import { ManifestEditorStore } from './editor/manifest-store.mjs';
import { ingestProjectMedia, removeProjectMedia, ingestClientResearchCaptures } from './research.mjs';
import { ingestProjectDocuments, readProjectDocuments, removeProjectDocument } from './documents.mjs';
import { enrichProjectAssets, syncAssetToStoryboard, updateProjectMediaMetadata } from './media-vision.mjs';
import { readVisualAssets } from './representation.mjs';

async function ingestProjectAttachments(projectDir, rawList = [], { ffmpeg } = {}) {
  const list = Array.isArray(rawList) ? rawList.slice(0, 8).filter(Boolean) : [];
  const addedMedia = [];
  const docCandidates = [];
  for (const raw of list) {
    const mediaAdded = ingestProjectMedia(projectDir, [raw], { ffmpeg });
    if (mediaAdded.length) addedMedia.push(...mediaAdded);
    else docCandidates.push(raw);
  }
  const { added: addedDocs, warnings } = docCandidates.length
    ? await ingestProjectDocuments(projectDir, docCandidates)
    : { added: [], warnings: [] };
  return {
    addedMedia,
    addedDocs,
    addedAll: [...addedMedia, ...addedDocs],
    warnings,
  };
}
import { RenderQueue } from './render-queue.mjs';
import { applyByokSettings, getPublicSettings, isByokConfigured, testLlmConnection } from './byok-settings.mjs';
import { exportsDirFor, resolveOrSyncExportedMp4 } from './export-dir.mjs';
import { ELEVENLABS_DEFAULT_EN_VOICE_ID, findElevenLabsVoice, findStaticVoicePreview, getVoiceCatalog, isElevenLabsVoiceId, isRemovedTtsProvider, listVisibleTtsProviders, synthesizeVoicePreview } from './vieneu-voices.mjs';
import { detectExplicitLanguageDirective, isEnglishLanguage, normalizeLanguage } from './language.mjs';
import { ensureProjectSvglLogos } from './svgl-logos.mjs';
import {
  listBgmLibrary,
  getUserBgmTrack,
  ingestUserBgm,
  deleteUserBgm,
  ingestCustomVo,
  updateCustomVoTranscript,
  attachStagedCustomVoToProject,
  ensureCustomVoRhythm,
  readStagedVoOwner,
  pruneStaleVoStaging,
  userVoStagingDir,
  MAX_AUDIO_UPLOAD_BYTES,
} from './audio-uploads.mjs';

function readPackageVersion(rootDir) {
  try {
    const raw = fs.readFileSync(path.join(rootDir || process.cwd(), 'package.json'), 'utf8');
    return String(JSON.parse(raw)?.version || '0.3.0');
  } catch {
    return '0.3.0';
  }
}

const buildIdCache = { key: '', id: '' };
function computeBuildId(rootDir, pkgVersion) {
  const appHtmlPath = path.join(rootDir || process.cwd(), 'web', 'dist', 'app.html');
  let mtimeMs = 0;
  try {
    if (fs.existsSync(appHtmlPath)) mtimeMs = fs.statSync(appHtmlPath).mtimeMs || 0;
  } catch { /* ignore */ }
  const envStamp = `${String(pkgVersion || '0.3.0')}|${String(process.env.APP_BUILD_ID || '')}|${mtimeMs}`;
  if (buildIdCache.key === envStamp && buildIdCache.id) return buildIdCache.id;

  const hash = createHash('sha1');
  hash.update(String(pkgVersion || '0.3.0'));
  hash.update('|' + String(process.env.APP_BUILD_ID || ''));
  try {
    if (mtimeMs > 0 && fs.existsSync(appHtmlPath)) {
      hash.update('|' + fs.readFileSync(appHtmlPath));
      hash.update('|' + String(mtimeMs));
    }
  } catch { /* ignore */ }
  const out = hash.digest('hex').slice(0, 10);
  buildIdCache.key = envStamp;
  buildIdCache.id = out;
  return out;
}

export async function startServer(cfg) {
  /* `live` = stage CUỐI CÙNG mà agent vừa báo, giữ riêng vì một lý do: vòng đệm 400 event bị
     stream `tokens`/`thinking` lấn áp trong pha code, nên khi client kết nối lại, event stage mới
     nhất TRONG VÒNG ĐỆM có thể là của hàng phút trước. Trạng thái "bây giờ đang gì" phải lấy từ bộ
     nhớ server, không suy từ lịch sử. */
  const buffers = new Map(), clients = new Map(), running = new Map(), live = new Map(), orphanTimers = new Map();
  const desktopCaptureClients = new Map(), pendingCaptureRequests = new Map();
  const MAX_BUFFERED_PROJECTS = 60;
  const safeSseWrite = (resObj, chunk, setRef = null) => {
    if (!resObj || resObj.writableEnded || resObj.destroyed) {
      if (setRef) setRef.delete(resObj);
      return false;
    }
    try {
      resObj.write(chunk);
      return true;
    } catch {
      if (setRef) setRef.delete(resObj);
      return false;
    }
  };
  const bus = ev => {
    const b = buffers.get(ev.id) || [];
    if (ev.type === 'code_live_preview') {
      const prevLiveIdx = b.findIndex(x => x.type === 'code_live_preview');
      if (prevLiveIdx >= 0) b.splice(prevLiveIdx, 1);
    }
    b.push(ev);
    if (b.length > 400) {
      const dropIdx = b.findIndex(x => x.type === 'tokens' || x.type === 'thinking' || x.type === 'log' || x.type === 'code_live_preview');
      if (dropIdx >= 0) b.splice(dropIdx, 1);
      else b.shift();
    }
    buffers.set(ev.id, b);
    if (buffers.size > MAX_BUFFERED_PROJECTS) {
      for (const oldId of buffers.keys()) {
        if (!running.has(oldId) && !(clients.get(oldId)?.size > 0)) {
          buffers.delete(oldId);
          if (buffers.size <= MAX_BUFFERED_PROJECTS) break;
        }
      }
    }
    if (ev.type === 'stage') live.set(ev.id, ev);
    const clientSet = clients.get(ev.id);
    if (clientSet && clientSet.size) {
      const frame = `data: ${JSON.stringify(ev)}\n\n`;
      for (const res of [...clientSet]) safeSseWrite(res, frame, clientSet);
    }
  };
  const base = `http://127.0.0.1:${cfg.port}`;
  const remoteCaptureForProject = async (projectId, req) => {
    const meta = agent.meta(projectId);
    const userId = meta.ownerId || 'local-admin';
    const desktopSet = desktopCaptureClients.get(userId);
    if (!desktopSet || desktopSet.size === 0 || !Array.isArray(req?.targets) || !req.targets.length) {
      return null;
    }
    const targetRes = [...desktopSet].reverse().find((r) => !r.writableEnded && !r.destroyed);
    if (!targetRes) return null;

    const requestId = 'capreq_' + randomBytes(12).toString('hex');
    const targets = req.targets.slice(0, 2);
    const viewport = req.viewport || { width: 1280, height: 720 };
    const eventPayload = {
      type: 'capture_request',
      requestId,
      projectId,
      targets,
      viewport,
      fps: req.profile?.fps || 30,
      duration: req.profile?.duration || 6,
    };

    agent.log(projectId, 'Đang gửi yêu cầu ghi hình trang web…');
    bus({ id: projectId, type: 'stage', stage: 'research', status: 'progress', message: 'Đang ghi hình trang web tham khảo…' });

    return new Promise((resolve) => {
      let settled = false;
      const finish = (out) => {
        if (settled) return;
        settled = true;
        pendingCaptureRequests.delete(requestId);
        clearTimeout(timer);
        clearInterval(cancelCheckTimer);
        resolve(out);
      };
      const timer = setTimeout(() => {
        finish({ sources: [], assets: [], warnings: ['Desktop capture quá thời gian chờ — chuyển sang server'], fallbackToServer: true });
      }, 90_000);
      timer.unref?.();
      const cancelCheckTimer = setInterval(() => {
        if (agent._cancel?.has(projectId)) {
          finish({ sources: [], assets: [], warnings: ['Đã hủy khi đang quay web'], fallbackToServer: false });
        }
      }, 500);
      cancelCheckTimer.unref?.();

      pendingCaptureRequests.set(requestId, {
        projectId,
        projectDir: req.projectDir || agent.dir(projectId),
        userId,
        targets,
        viewport,
        resolve: finish,
      });

      try {
        targetRes.write(`data: ${JSON.stringify(eventPayload)}\n\n`);
      } catch (err) {
        finish({ sources: [], assets: [], warnings: [`Gửi lệnh Desktop thất bại: ${err.message}`], fallbackToServer: true });
      }
    });
  };
  const agent = new Agent(cfg, {
    emit: bus,
    base,
    log: m => console.log('  ' + m),
    remoteCapture: remoteCaptureForProject,
  });
  const editor = new ManifestEditorStore(agent, availableFonts(cfg));
  const userTemplates = agent.userTemplates;
  const brandKits = agent.brandKits;
  for (const project of agent.list()) { if (project.id) { try { editor.recover(project.id); } catch (error) { console.error(`[${project.id}] studio editor recovery:`, error.message); } } }
  const collections = new ProjectCollections(agent);
  const chatRateMap = new Map();
  const renderRateMap = new Map();
  const requestIp = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  const checkRateLimit = (map, key, limit, winMs, msg) => {
    const now = Date.now();
    if (map.size > 500) {
      for (const [k, v] of map.entries()) if (now > v.resetAt) map.delete(k);
    }
    const entry = map.get(key) || { count: 0, resetAt: now + winMs };
    if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + winMs; }
    entry.count++;
    map.set(key, entry);
    if (entry.count > limit) throw Object.assign(new Error(msg), { status: 429 });
  };
  const isLoopbackIp = (addr) => {
    const clean = String(addr || '').trim().toLowerCase();
    return clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1';
  };
  const isLocalDirectRequest = (req) => (
    isLoopbackIp(req.socket?.remoteAddress) &&
    !req.headers['cf-connecting-ip'] &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['x-real-ip']
  );
  const explicitCorsEntries = (process.env.CORS_ORIGINS || '').split(',')
    .map((s) => s.trim().toLowerCase().replace(/\/+$/, ''))
    .filter(Boolean);

  const matchesExplicitCors = (normalizedOrigin, hostname) => explicitCorsEntries.some((entry) => {
    if (entry === '*') return false;
    if (entry.startsWith('*.')) return hostname.endsWith(entry.slice(1)) && hostname.length > entry.length - 1;
    if (entry.includes('://')) return normalizedOrigin === entry;
    return hostname === entry;
  });

  const isAllowedOrigin = (origin) => {
    if (!origin) return false;
    try {
      const u = new URL(origin);
      const h = u.hostname.toLowerCase();
      const normalizedOrigin = `${u.protocol}//${u.host}`.toLowerCase();
      if (['localhost', '127.0.0.1', '[::1]'].includes(h)) return true;
      if (matchesExplicitCors(normalizedOrigin, h)) return true;
      return Boolean(cfg.allowedHosts?.includes('*') || cfg.allowedHosts?.includes(h));
    } catch {
      return false;
    }
  };
  const isAllowedHost = (host) => {
    const h = String(host || '').toLowerCase();
    if (!h || ['localhost', '127.0.0.1', '[::1]'].includes(h)) return true;
    if (cfg.host !== '127.0.0.1') return true;
    if (cfg.allowedHosts?.includes('*') || cfg.allowedHosts?.includes(h)) return true;
    return false;
  };
  const { gb: containerMemGb, cgroupLimited } = detectContainerMemoryGb();
  const isContainerEnv = Boolean(cgroupLimited);
  const defaultAiConcurrency = isContainerEnv
    ? (containerMemGb <= 2.2 ? 2 : containerMemGb <= 4.5 ? 4 : 6)
    : 3;
  const defaultRenderConcurrency = isContainerEnv && containerMemGb > 4.5 ? 2 : 1;
  const renderQueue = new RenderQueue({
    maxConcurrent: Number(process.env.RENDER_CONCURRENCY) || defaultRenderConcurrency,
    maxPerUser: 0,
    onQueueUpdate: (jobItem, pos, total) => {
      bus({
        id: jobItem.id,
        type: 'stage',
        stage: 'render',
        status: 'progress',
        message: `Đang chờ trong hàng đợi xuất MP4 (vị trí #${pos}/${total})…`,
      });
    },
  });
  const aiQueue = new RenderQueue({
    maxConcurrent: Number(process.env.AI_CONCURRENCY) || defaultAiConcurrency,
    maxPerUser: 0,
    onQueueUpdate: (jobItem, pos, total) => {
      const stageName = jobItem.stage === 'edit' ? 'edit' : 'storyboard';
      const actionLabel = jobItem.stage === 'edit'
        ? 'chỉnh sửa video'
        : jobItem.stage === 'rebuild'
          ? 'dựng lại video'
          : jobItem.stage === 'resume'
            ? 'chạy tiếp pipeline'
            : jobItem.stage === 'chat'
              ? 'xử lý yêu cầu AI'
              : 'dựng kịch bản';
      bus({
        id: jobItem.id,
        type: 'stage',
        stage: stageName,
        status: 'progress',
        message: `Đang xếp hàng đợi AI ${actionLabel} (vị trí #${pos}/${total})…`,
      });
    },
  });
  /* Dọn xác job TRƯỚC khi có client nào kết nối: nếu không, F5 vào một project kẹt sẽ hiện "đang chạy"
     cả ngày và người dùng bấm lại những bước đã xong. */
  const orphans = agent.reconcileInterrupted();
  if (orphans.length) console.log(`  Đã mở ${orphans.length} project kẹt "đang chạy" do server trước chết giữa build: ${orphans.map(o => `${o.id}→${o.from || 'xong'}`).join(', ')}`);

  function readStagedCustomVoDuration(reqCustomVoId = '') {
    if (!reqCustomVoId) return NaN;
    const stagedVoPath = path.join(userVoStagingDir(cfg), reqCustomVoId, 'custom-vo.json');
    if (!fs.existsSync(stagedVoPath)) return NaN;
    try {
      return Number(JSON.parse(fs.readFileSync(stagedVoPath, 'utf8'))?.duration);
    } catch { /* ignore malformed staging file */ }
    return NaN;
  }

  function parseTtsPatchRequest(b, { inheritNoTts = false } = {}) {
    const rawReqProvider = typeof b?.ttsProvider === 'string' ? b.ttsProvider.trim().toLowerCase() : '';
    const reqRemovedProvider = isRemovedTtsProvider(rawReqProvider);
    const hasSpeedField = Boolean(b && 'ttsSpeed' in b);
    const rawSpeed = Number(b?.ttsSpeed);
    const cleanSpeed = Number.isFinite(rawSpeed) && rawSpeed >= 0.85 && rawSpeed <= 1.35 ? +rawSpeed.toFixed(2) : 0;
    const hasLanguageField = Boolean(b && typeof b.language === 'string' && b.language.trim());
    const reqLanguage = hasLanguageField ? normalizeLanguage(b.language, 'vi') : '';
    const hasExplicitTtsInput = Boolean(b && ('ttsProvider' in b || 'ttsVoiceId' in b || 'noTts' in b || hasSpeedField));
    const hasVoiceField = !reqRemovedProvider && typeof b?.ttsVoiceId === 'string';
    const rawVoiceId = hasVoiceField ? b.ttsVoiceId.normalize('NFC').trim().slice(0, 160).replace(/[\u0000-\u001f\u007f]/g, '') : '';
    const isNoTts = Boolean(b?.noTts === true || rawReqProvider === 'none' || (b?.noTts !== false && !rawReqProvider && !rawVoiceId && inheritNoTts));
    const wantsEleven = !isNoTts && (rawReqProvider === 'elevenlabs' || isElevenLabsVoiceId(rawVoiceId));
    const pickedEleven = wantsEleven && rawVoiceId ? findElevenLabsVoice(rawVoiceId) : null;
    const invalidElevenVoice = Boolean(wantsEleven && rawVoiceId && !pickedEleven);
    const safeProvider = !reqRemovedProvider && cfg.ttsProviders?.[rawReqProvider]
      ? rawReqProvider
      : (!reqRemovedProvider && wantsEleven && cfg.ttsProviders?.elevenlabs ? 'elevenlabs' : '');
    const ttsOk = !isNoTts && !invalidElevenVoice && (
      wantsEleven
        ? Boolean(safeProvider && (pickedEleven || !hasVoiceField || (hasSpeedField && cleanSpeed > 0)))
        : (Boolean(safeProvider) || Boolean(rawVoiceId) || (hasSpeedField && cleanSpeed > 0))
    );
    const defaultProvider = cfg.ttsProviders?.vieneu ? 'vieneu' : 'default';
    const nextTts = ttsOk
      ? (wantsEleven
        ? {
            provider: 'elevenlabs',
            ...(pickedEleven ? { voiceId: pickedEleven.id, voiceName: pickedEleven.name } : {}),
            ...(cleanSpeed > 0 ? { speed: cleanSpeed } : {}),
          }
        : {
            provider: safeProvider || defaultProvider,
            ...(rawVoiceId ? { voiceId: rawVoiceId, voiceName: rawVoiceId } : {}),
            ...(cleanSpeed > 0 ? { speed: cleanSpeed } : {}),
          })
      : null;
    return { hasExplicitTtsInput, rawReqProvider, reqRemovedProvider, hasVoiceField, rawVoiceId, isNoTts, wantsEleven, pickedEleven, invalidElevenVoice, safeProvider, ttsOk, nextTts, defaultProvider, hasSpeedField, cleanSpeed, hasLanguageField, reqLanguage };
  }

  function applyProjectTtsPatch(id, b, parsed = null) {
    const p = parsed || parseTtsPatchRequest(b);
    const cur = agent.meta(id);
    const hasStoryboard = fs.existsSync(path.join(agent.dir(id), 'storyboard.json'));
    const syncLang = !hasStoryboard
      ? (p.reqLanguage || (p.hasVoiceField && p.pickedEleven?.language && !b?.preserveLanguage ? p.pickedEleven.language : ''))
      : '';
    if (syncLang && syncLang !== cur.language) {
      agent.saveMeta(id, { language: syncLang });
    }
    if (!p.hasExplicitTtsInput) {
      if (syncLang === 'en' && !cur.noTts && !cur.customVo && !cur.tts?.voiceId && cfg.ttsProviders?.elevenlabs) {
        const pickedEn = findElevenLabsVoice(ELEVENLABS_DEFAULT_EN_VOICE_ID);
        if (pickedEn) agent.saveMeta(id, { tts: { provider: 'elevenlabs', voiceId: pickedEn.id, voiceName: pickedEn.name } });
      } else if (syncLang === 'vi' && cur.tts?.provider === 'elevenlabs' && findElevenLabsVoice(cur.tts.voiceId)?.language === 'en') {
        const defProv = cfg.ttsProviders?.vieneu ? 'vieneu' : 'default';
        agent.saveMeta(id, { tts: { provider: defProv } });
      }
      return;
    }
    if ((p.reqRemovedProvider || p.invalidElevenVoice) && !p.isNoTts) return;
    if (p.isNoTts) {
      agent.saveMeta(id, { noTts: true, tts: null });
      return;
    }
    if (p.nextTts) {
      const canReuseCurVoice = !p.hasVoiceField && cur.tts?.voiceId && (
        p.nextTts.provider === 'elevenlabs'
          ? isElevenLabsVoiceId(cur.tts.voiceId)
          : !isElevenLabsVoiceId(cur.tts.voiceId)
      );
      const mergedTts = {
        ...p.nextTts,
        ...(canReuseCurVoice ? { voiceId: cur.tts.voiceId, ...(cur.tts.voiceName ? { voiceName: cur.tts.voiceName } : {}) } : {}),
        ...(!p.hasSpeedField && cur.tts?.speed ? { speed: cur.tts.speed } : {}),
      };
      if (p.hasSpeedField && !p.cleanSpeed) delete mergedTts.speed;
      agent.saveMeta(id, {
        tts: mergedTts,
        noTts: false,
        ...(cur.mode === 'reel' ? { mode: null } : {}),
      });
      return;
    }
    const curTts = cur.tts;
    if (p.hasVoiceField && p.rawVoiceId === '' && (curTts?.voiceId || curTts?.voiceName || p.hasSpeedField)) {
      const nextProv = curTts?.provider && !isRemovedTtsProvider(curTts.provider) && curTts.provider !== 'elevenlabs'
        ? curTts.provider
        : p.defaultProvider;
      const nextObj = { provider: nextProv };
      if (!p.hasSpeedField && curTts?.speed) nextObj.speed = curTts.speed;
      if (p.cleanSpeed > 0) nextObj.speed = p.cleanSpeed;
      agent.saveMeta(id, {
        noTts: false,
        tts: nextObj,
        ...(cur.mode === 'reel' ? { mode: null } : {}),
      });
    } else if (p.hasSpeedField && !p.cleanSpeed && curTts) {
      const nextObj = { ...curTts };
      delete nextObj.speed;
      agent.saveMeta(id, { tts: nextObj });
    } else if (cur.noTts && (b?.noTts === false || p.hasVoiceField || b?.ttsProvider === '' || p.rawReqProvider === 'default')) {
      agent.saveMeta(id, {
        noTts: false,
        ...(cur.mode === 'reel' ? { mode: null } : {}),
      });
    }
  }

  async function readRawAudioStream(reqObj) {
    let totalBytes = 0;
    const chunks = [];
    const maxBytes = MAX_AUDIO_UPLOAD_BYTES + 2 * 1024 * 1024;
    for await (const chunk of reqObj) {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        throw Object.assign(new Error('Tệp âm thanh vượt quá giới hạn 50 MB.'), { status: 413 });
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  function decodeHeaderText(rawVal, fallback = '') {
    if (!rawVal) return fallback;
    try { return decodeURIComponent(String(rawVal)); } catch { return String(rawVal); }
  }

  function resolveCustomBgmPayload(raw, scope = {}) {
    if (raw === undefined) return undefined;
    if (!raw || typeof raw !== 'object' || raw.mode === 'auto' || !raw.mode) return null;
    if (raw.mode === 'none') return { mode: 'none' };
    const lib = listBgmLibrary(cfg, scope);
    const gainRaw = Number(raw.gain);
    const gain = Number.isFinite(gainRaw) ? Math.max(0.05, Math.min(0.8, +gainRaw.toFixed(2))) : 0.35;
    if (raw.mode === 'user') {
      const targetId = String(raw.id || '').trim();
      const track = (targetId ? getUserBgmTrack(cfg, targetId, scope) : null)
        || (typeof raw.file === 'string' ? lib.user.find(t => t.file === raw.file) : null);
      if (!track) throw Object.assign(new Error('Không tìm thấy nhạc nền trong thư viện tải lên.'), { status: 400 });
      return {
        mode: 'user',
        id: track.id,
        file: track.file,
        name: track.name,
        gain,
        ...(track.rhythm ? { rhythm: track.rhythm } : {}),
      };
    }
    if (raw.mode === 'builtin') {
      const targetId = String(raw.id || '').trim();
      const loop = lib.builtin.find(b => b.id === targetId);
      if (!loop) throw Object.assign(new Error(`Không tìm thấy nhạc nền có sẵn "${targetId}".`), { status: 400 });
      return {
        mode: 'builtin',
        id: loop.id,
        file: loop.file,
        name: loop.mood || loop.id,
        gain,
        ...(loop.bpm ? { rhythm: { bpm: loop.bpm, offset: 0, barSec: +(240 / loop.bpm).toFixed(4) } } : {}),
      };
    }
    return null;
  }

  /** Chạy một việc dài ở nền, mỗi project một việc tại một thời điểm. */
  function job(id, name, fn) {
    if (running.has(id)) { const e = new Error('Project đang chạy: ' + running.get(id)); e.status = 409; throw e; }
    buffers.set(id, []); live.delete(id); running.set(id, name); bus({ id, type: 'job', name, status: 'start' });
    fn()
      .catch(e => {
        console.error(`[${id}] ${name}:`, e.message);
        bus({ id, type: 'job', name, status: 'error', error: e.message });
      })
      .finally(() => {
        running.delete(id);
        live.delete(id);
        const ot = orphanTimers.get(id);
        if (ot) { clearTimeout(ot); orphanTimers.delete(id); }
        bus({ id, type: 'job', name, status: 'end' });
      });
  }
  const cancelOtherRunningForUser = (_userId, _exceptId = null) => {
    /* Giữ nguyên các session đang chạy ở nền: aiQueue / renderQueue đã điều phối hàng đợi an toàn,
       không tự hủy agent của session trước khi người dùng chuyển sang session khác hoặc tạo video mới. */
  };
  /** Media Policy verdict (used / skipped / reference / unused + reason) per asset, from meta.mediaDecisions. */
  const attachMediaDecisions = (assets, decisions) => {
    if (!Array.isArray(assets) || !Array.isArray(decisions) || !decisions.length) return assets;
    const byId = new Map(decisions.filter(x => x && x.assetId).map(x => [x.assetId, x]));
    return assets.map(a => {
      const dec = a && byId.get(a.id);
      return dec ? { ...a, mediaDecision: { decision: dec.decision, role: dec.role, reason: dec.reason || '', mandatory: Boolean(dec.mandatory) } } : a;
    });
  };
  const annotateVisualAssetUsage = (projectDir, assets, sb) => {
    const list = Array.isArray(assets) ? assets : [];
    if (!list.length) return [];
    let codeText = '';
    try {
      const pj = path.join(projectDir, 'project.js');
      if (fs.existsSync(pj)) codeText = fs.readFileSync(pj, 'utf8');
    } catch { /* ignore */ }
    const scenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
    return list.map(a => {
      if (!a || !a.id) return a;
      const usedSet = new Set();
      scenes.forEach((sc, idx) => {
        if (!sc || typeof sc !== 'object') return;
        const rep = sc.render_plan?.representation;
        const shotMatch = Array.isArray(sc.shots) && sc.shots.some(sh =>
          sh?.representation?.assetId === a.id || (a.file && sh?.representation?.file === a.file)
        );
        if (
          rep?.assetId === a.id
          || (a.file && rep?.file === a.file)
          || sc.render_plan?.mediaShot?.assetId === a.id
          || sc.mediaShot?.assetId === a.id
          || (Array.isArray(sc.mediaIds) && sc.mediaIds.includes(a.id))
          || shotMatch
        ) {
          usedSet.add(idx + 1);
        }
      });
      const usedInScenes = [...usedSet].sort((x, y) => x - y);
      const usedInCode = Boolean(codeText && a.file && codeText.includes(a.file));
      return { ...a, usedInScenes, usedInCode };
    });
  };
  const full = id => {
    const d = agent.dir(id);
    let mt = agent.meta(id);
    if (mt.customVo && (!mt.customVo.rhythm || !fs.existsSync(path.join(d, 'vo', 'vo-rhythm.json'))) && fs.existsSync(path.join(d, 'vo', 'uploaded-vo.wav'))) {
      try {
        const enrichedVo = ensureCustomVoRhythm(d, mt.customVo);
        if (enrichedVo?.rhythm) {
          mt = agent.saveMeta(id, { customVo: enrichedVo });
        }
      } catch {}
    }
    const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { return null; } };
    const sbData = rd('storyboard.json');
    const storyboardFile = path.join(d, 'storyboard.json');
    const storyboardHash = fs.existsSync(storyboardFile) ? createHash('sha256').update(fs.readFileSync(storyboardFile)).digest('hex') : null;
    /* renderGate = cổng xuất tính bằng ĐÚNG hàm mà Agent.render dùng, hỏi trước cho UI. Lý do phải là
       một field chứ không để Panel tự so số: ngưỡng thời lượng sống trong renderBlock/OVER_ALLOW, nhân
       bản nó sang JavaScript là source of truth thứ hai — và nếu không có field này thì nút "vẫn xuất"
       cho video vượt dải 50 % chỉ tới được bằng curl, tức là chưa ship. */
    const gate = renderBlock(mt, { force: false });
    return {
      meta: mt,
      mode: mt.mode || null,
      reelPlan: rd('reel-plan.json'),
      storyboard: sbData,
      storyboardHash,
      narrative: rd('narrative.json'),
      creativeBrief: rd('creative-brief.json')?.brief || rd('creative-brief.json'),
      research: rd('research.json'),
      eventPlan: rd('event-plan.json'),
      timeline: rd('timeline.json'),
      chat: chatHistory(mt),
      running: running.get(id) || null,
      renderGate: gate ? { code: gate.code, msg: gate.msg, ...(gate.left != null ? { left: gate.left } : {}) } : null,
      visualAssets: attachMediaDecisions(annotateVisualAssetUsage(d, readVisualAssets(d).assets, sbData), mt.mediaDecisions),
      documents: readProjectDocuments(d).documents,
      hasCode: fs.existsSync(path.join(d, 'project.js')),
      hasVideo: fs.existsSync(path.join(d, 'out.mp4')),
      hasPreview: fs.existsSync(path.join(d, 'preview.jpg'))
    };
  };

  const srv = http.createServer(async (req, res) => {
    let url;
    try {
      const raw = String(req.url || '');
      if (raw.startsWith('//') || /\0/.test(raw)) {
        return json(res, 400, { error: 'Đường dẫn yêu cầu không hợp lệ.' });
      }
      url = new URL(raw, 'http://x');
    } catch {
      return json(res, 400, { error: 'Đường dẫn yêu cầu không hợp lệ.' });
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        const origin = req.headers.origin;
        if (origin && isAllowedOrigin(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Vary', 'Origin');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-File-Name, X-Mime-Type, X-Bgm-Name, X-Transcript, X-Media-Width, X-Media-Height, X-Media-Duration');
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

        const host = (req.headers.host || '').split(':')[0]; // chống DNS-rebinding nhưng cho phép localhost / ALLOWED_HOSTS
        if (!isAllowedHost(host)) return json(res, 403, { error: 'Host không hợp lệ' });
        const isRawUpload = req.method === 'POST' && (
          /^\/api\/projects\/[^/]+\/media\/raw$/.test(url.pathname) ||
          /^\/api\/projects\/[^/]+\/custom-vo$/.test(url.pathname) ||
          url.pathname === '/api/audio/bgm' ||
          url.pathname === '/api/audio/vo-upload'
        );
        const isCancelRoute = req.method === 'POST' && /^\/api\/projects\/[^/]+\/cancel$/.test(url.pathname);
        if (req.method === 'POST' && !isRawUpload && !isCancelRoute && !(req.headers['content-type'] || '').includes('application/json')) return json(res, 415, { error: 'Cần content-type: application/json' });
        const seg = url.pathname.split('/').filter(Boolean).slice(1); // sau /api
        const localDirect = isLocalDirectRequest(req);
        const ip = requestIp(req);
        const localUserId = 'local';

        if (seg[0] === 'health' && (req.method === 'GET' || req.method === 'HEAD')) {
          if (req.method === 'HEAD') {
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
            return res.end();
          }
          return json(res, 200, {
            ok: true,
            status: 'ok',
            uptimeSec: Math.round(process.uptime()),
            memRssMb: Math.round(process.memoryUsage().rss / 1048576),
            runningJobs: running.size,
            aiQueue: { active: aiQueue.active.size, queued: aiQueue.waiting.length },
            renderQueue: { active: renderQueue.active.size, queued: renderQueue.waiting.length },
            browserPool: getBrowserPoolStats(),
            limits: {
              aiConcurrency: aiQueue.maxConcurrent,
              renderConcurrency: renderQueue.maxConcurrent,
            },
          });
        }

        if (seg[0] === 'render-queue' && req.method === 'GET') {
          return json(res, 200, renderQueue.status());
        }

        if (seg[0] === 'desktop') {
          if (seg[1] === 'events' && req.method === 'GET') {
            const desktopUserId = localUserId;
            res.writeHead(200, {
              'content-type': 'text/event-stream',
              'cache-control': 'no-cache, no-transform',
              'x-accel-buffering': 'no',
              connection: 'keep-alive',
            });
            res.flushHeaders?.();
            res.write(`data: ${JSON.stringify({ type: 'desktop_ready', userId: desktopUserId })}\n\n`);
            const set = desktopCaptureClients.get(desktopUserId) || new Set();
            set.add(res);
            desktopCaptureClients.set(desktopUserId, set);
            const ping = setInterval(() => {
              if (!safeSseWrite(res, ': ping\n\n', set)) clearInterval(ping);
            }, 15000);
            ping.unref?.();
            req.on('close', () => {
              clearInterval(ping);
              set.delete(res);
              if (set.size === 0) {
                desktopCaptureClients.delete(desktopUserId);
                const grace = setTimeout(() => {
                  if ((desktopCaptureClients.get(desktopUserId)?.size || 0) === 0) {
                    for (const pending of [...pendingCaptureRequests.values()]) {
                      if (pending.userId === desktopUserId) {
                        pending.resolve({ sources: [], assets: [], warnings: ['Desktop ngắt kết nối khi đang quay web'], fallbackToServer: true });
                      }
                    }
                  }
                }, 1500);
                grace.unref?.();
              }
            });
            return;
          }
          if (seg[1] === 'info' && req.method === 'GET') {
            const cpus = os.cpus() || [];
            return json(res, 200, {
              platform: process.platform,
              cpuModel: cpus[0]?.model ? cpus[0].model.trim() : 'Desktop GPU/CPU',
              cpuCores: cpus.length || 4,
              ramGb: Math.round(os.totalmem() / (1024 ** 3)),
              projectsDir: cfg.projectsDir,
              exportsDir: exportsDirFor(cfg),
              ffmpegThreads: cfg.ffmpegThreads || 4,
            });
          }
          if (seg[1] === 'open-projects' && req.method === 'POST') {
            if (!localDirect) return json(res, 403, { error: 'Chỉ khả dụng trên ứng dụng cục bộ.' });
            const dir = exportsDirFor(cfg);
            fs.mkdirSync(dir, { recursive: true });
            if (process.platform === 'win32') {
              spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
            } else if (process.platform === 'darwin') {
              spawn('open', [dir], { detached: true, stdio: 'ignore' }).unref();
            } else {
              spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
            }
            return json(res, 200, { opened: dir });
          }
        }

        if (seg[0] === 'voices' && seg.length === 1 && req.method === 'GET') {
          const refresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
          const catalog = await getVoiceCatalog(cfg, { refresh });
          return json(res, 200, { ok: true, ...catalog });
        }

        if (seg[0] === 'voices' && seg[1] === 'preview' && req.method === 'POST') {
          const b = await readBody(req);
          const reqVoiceId = typeof b.voiceId === 'string' ? b.voiceId : '';
          const reqProvider = typeof b.provider === 'string' ? b.provider.trim().toLowerCase() : '';
          const preview = await synthesizeVoicePreview(cfg, {
            voiceId: reqVoiceId,
            provider: reqProvider,
            text: typeof b.text === 'string' ? b.text : '',
          });
          const bodyBuf = preview.audio || preview.wav;
          res.writeHead(200, {
            'content-type': preview.contentType || 'audio/wav',
            'content-length': bodyBuf.length,
            'cache-control': preview.static ? 'public, max-age=86400' : 'private, max-age=3600',
            'x-voice-preview-cached': preview.cached ? '1' : '0',
            'x-voice-preview-source': preview.static ? 'static' : 'live',
            'x-voice-id': encodeURIComponent(preview.voiceId),
            ...(preview.provider ? { 'x-voice-provider': preview.provider } : {}),
            'x-content-type-options': 'nosniff',
          });
          return res.end(bodyBuf);
        }

        if (seg[0] === 'settings') {
          if (!localDirect) {
            return json(res, 403, { error: 'Chỉ cho phép cấu hình API Key trực tiếp khi chạy trên máy cục bộ (localhost).' });
          }
          if (seg.length === 1 && req.method === 'GET') {
            return json(res, 200, { ok: true, settings: getPublicSettings(cfg) });
          }
          if (seg.length === 1 && req.method === 'POST') {
            const b = await readBody(req);
            const settings = applyByokSettings(cfg, b || {});
            const catalog = await getVoiceCatalog(cfg, { refresh: false });
            return json(res, 200, {
              ok: true,
              settings,
              ttsProviders: listVisibleTtsProviders(cfg),
              ttsVoices: catalog.voices,
              defaultTtsVoice: catalog.defaultVoice,
            });
          }
          if (seg[1] === 'test' && req.method === 'POST') {
            const b = await readBody(req);
            const result = await testLlmConnection(cfg, b || {});
            return json(res, 200, result);
          }
          return json(res, 405, { error: 'Phương thức không hỗ trợ.' });
        }

        if (seg[0] === 'config' && req.method === 'GET') {
          const pkgVersion = readPackageVersion(cfg.root);
          const buildId = computeBuildId(cfg.root, pkgVersion);
          const catalog = await getVoiceCatalog(cfg);
          const safeDefaultProvider = cfg.ttsProvider && !isRemovedTtsProvider(cfg.ttsProvider) ? cfg.ttsProvider : null;
          return json(res, 200, {
            ok: true,
            version: pkgVersion,
            buildId,
            studioEditorUI: !!cfg.studioEditorUI,
            ttsProviders: listVisibleTtsProviders(cfg),
            ttsProvider: safeDefaultProvider,
            ttsVoices: catalog.voices,
            defaultTtsVoice: catalog.defaultVoice,
            ttsVoicesSource: catalog.source,
            bgmLibrary: listBgmLibrary(cfg, { ownerId: null, isAdmin: true }),
            formats: Object.values(FORMATS).map(f => ({ key: f.key, label: f.label, w: f.w, h: f.h, aspect: f.aspect })),
            fonts: availableFonts(cfg),
            language: cfg.tts.language,
            router: cfg.router.url,
            tts: cfg.tts.url,
            model: cfg.router.model || null,
            hasRouterKey: !!cfg.router.key,
            hasTtsKey: !!cfg.tts.key,
            byokConfigured: isByokConfigured(cfg),
            sceneEditScopedEnabled: !!cfg.sceneEditScopedEnabled,
            studioManualEdit: !!cfg.studioManualEdit,
          });
        }
        if (seg[0] === 'templates' && req.method === 'GET') {
          if (seg.length === 1) return json(res, 200, listTemplates());
          if (seg.length === 2) { const template = getTemplate(seg[1]); return template ? json(res, 200, template) : json(res, 404, { error: 'Không có mẫu này' }); }
          return json(res, 404, { error: 'Không có mẫu này' });
        }
        if (seg[0] === 'user-templates') {
          const tplScope = { ownerId: localUserId, isAdmin: true };
          if (seg.length === 1 && req.method === 'GET') {
            return json(res, 200, { templates: await userTemplates.list(tplScope) });
          }
          if (seg.length === 1 && req.method === 'POST') {
            const b = await readBody(req);
            const projectId = String(b?.projectId || '').trim();
            if (!projectId) return json(res, 400, { error: 'Thiếu projectId để lưu thành khuôn video' });
            const saved = await userTemplates.saveFromProject(agent, projectId, {
              ...tplScope,
              name: typeof b.name === 'string' ? b.name : '',
              description: typeof b.description === 'string' ? b.description : '',
            });
            return json(res, 201, {
              template: saved.summary,
              details: { id: saved.template.id, slots: saved.template.slots, sceneGuides: saved.template.sceneGuides },
            });
          }
          if (seg.length === 2) {
            const tplId = decodeURIComponent(seg[1]);
            if (req.method === 'GET') {
              const tpl = await userTemplates.get(tplId, tplScope);
              if (!tpl) return json(res, 404, { error: 'Không tìm thấy khuôn video này' });
              return json(res, 200, {
                template: userTemplates.summarize(tpl),
                slots: tpl.slots,
                sceneGuides: tpl.sceneGuides,
              });
            }
            if (req.method === 'PATCH') {
              const b = await readBody(req);
              const updated = await userTemplates.update(tplId, b || {}, tplScope);
              if (!updated) return json(res, 404, { error: 'Không tìm thấy khuôn video này' });
              return json(res, 200, { template: updated });
            }
            if (req.method === 'DELETE') {
              const deleted = await userTemplates.delete(tplId, tplScope);
              if (!deleted) return json(res, 404, { error: 'Không tìm thấy khuôn video này' });
              return json(res, 200, { ok: true, id: tplId });
            }
          }
          return json(res, 404, { error: 'Không có endpoint khuôn video này' });
        }
        if (seg[0] === 'brand-kits') {
          const bkScope = { ownerId: localUserId, isAdmin: true };
          if (seg.length === 1 && req.method === 'GET') {
            return json(res, 200, { brandKits: await brandKits.list(bkScope) });
          }
          if (seg.length === 1 && req.method === 'POST') {
            const b = await readBody(req);
            const created = await brandKits.create(b || {}, { ownerId: localUserId });
            return json(res, 201, { brandKit: created });
          }
          if (seg.length === 2) {
            const bkId = decodeURIComponent(seg[1]);
            if (req.method === 'GET') {
              const kit = await brandKits.get(bkId, bkScope);
              if (!kit) return json(res, 404, { error: 'Không tìm thấy Brand Kit này' });
              return json(res, 200, { brandKit: brandKits.summarize(kit) });
            }
            if (req.method === 'PATCH') {
              const b = await readBody(req);
              const updated = await brandKits.update(bkId, b || {}, bkScope);
              if (!updated) return json(res, 404, { error: 'Không tìm thấy Brand Kit này' });
              return json(res, 200, { brandKit: updated });
            }
            if (req.method === 'DELETE') {
              const deleted = await brandKits.delete(bkId, bkScope);
              if (!deleted) return json(res, 404, { error: 'Không tìm thấy Brand Kit này' });
              return json(res, 200, { ok: true, id: bkId });
            }
          }
          return json(res, 404, { error: 'Không có endpoint Brand Kit này' });
        }
        if (seg[0] === 'audio') {
          const audioScope = { ownerId: null, isAdmin: true };
          if (seg[1] === 'bgm' && seg.length === 2 && req.method === 'GET') {
            return json(res, 200, listBgmLibrary(cfg, audioScope));
          }
          if (seg[1] === 'bgm' && seg.length === 2 && req.method === 'POST') {
            let buffer;
            try { buffer = await readRawAudioStream(req); }
            catch (err) { return json(res, err.status || 400, { error: err.message }); }
            const originalName = decodeHeaderText(req.headers['x-file-name'], 'bgm.mp3');
            const name = decodeHeaderText(req.headers['x-bgm-name'], '');
            const mime = String(req.headers['x-mime-type'] || req.headers['content-type'] || '').split(';')[0].trim();
            try {
              const out = await ingestUserBgm(cfg, { buffer, originalName, name, mime, ownerId: localUserId });
              return json(res, 201, out);
            } catch (err) {
              return json(res, err.status || 400, { error: err.message });
            }
          }
          if (seg[1] === 'bgm' && seg[2] && seg.length === 3 && req.method === 'DELETE') {
            try {
              const out = deleteUserBgm(cfg, decodeURIComponent(seg[2]), audioScope);
              return json(res, 200, out);
            } catch (err) {
              return json(res, err.status || 400, { error: err.message });
            }
          }
          if (seg[1] === 'vo-upload' && seg.length === 2 && req.method === 'POST') {
            let buffer;
            try { buffer = await readRawAudioStream(req); }
            catch (err) { return json(res, err.status || 400, { error: err.message }); }
            const originalName = decodeHeaderText(req.headers['x-file-name'], 'voiceover.mp3');
            const mime = String(req.headers['x-mime-type'] || req.headers['content-type'] || '').split(';')[0].trim();
            const transcript = decodeHeaderText(req.headers['x-transcript'], '');
            const voLang = decodeHeaderText(req.headers['x-language'], '').trim();
            const stagedId = `st-${randomBytes(5).toString('hex')}`;
            const targetDir = path.join(userVoStagingDir(cfg), stagedId);
            try {
              const customVo = await ingestCustomVo(cfg, { buffer, originalName, mime, transcript }, targetDir, { id: stagedId, maxDurationSec: MAX_DURATION, ownerId: localUserId, language: voLang });
              return json(res, 201, { customVo, audioUrl: `/user-vo-staging/${stagedId}/uploaded-vo.wav` });
            } catch (err) {
              try { fs.rmSync(targetDir, { recursive: true, force: true }); } catch {}
              return json(res, err.status || 400, {
                error: err.message,
                ...(err.code ? { code: err.code } : {}),
                ...(err.maxDurationSec ? { maxDurationSec: err.maxDurationSec } : {}),
              });
            }
          }
          if (seg[1] === 'vo-upload' && seg[2] && seg.length === 3 && req.method === 'PATCH') {
            const stagedId = decodeURIComponent(seg[2]).trim();
            if (!/^[a-z0-9-]+$/.test(stagedId)) return json(res, 400, { error: 'Mã giọng đọc tạm không hợp lệ.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            try {
              const customVo = updateCustomVoTranscript(path.join(userVoStagingDir(cfg), stagedId), b?.transcript ?? '');
              return json(res, 200, { customVo });
            } catch (err) {
              return json(res, err.status || 400, { error: err.message });
            }
          }
          if (seg[1] === 'vo-upload' && seg[2] && seg.length === 3 && req.method === 'DELETE') {
            const stagedId = decodeURIComponent(seg[2]).trim();
            if (!/^[a-z0-9-]+$/.test(stagedId)) return json(res, 400, { error: 'Mã giọng đọc tạm không hợp lệ.' });
            try { fs.rmSync(path.join(userVoStagingDir(cfg), stagedId), { recursive: true, force: true }); } catch {}
            return json(res, 200, { ok: true });
          }
          return json(res, 404, { error: 'Không có API audio này' });
        }
        if (seg[0] === 'collections') {
          if (seg.length === 1 && req.method === 'GET') {
            return json(res, 200, collections.list());
          }
          if (seg.length === 1 && req.method === 'POST') return json(res, 201, collections.create((await readBody(req)).name, { ownerId: localUserId }));
          if (seg.length === 2 && req.method === 'GET') {
            return json(res, 200, collections.detail(seg[1]));
          }
          if (seg.length === 2 && req.method === 'POST') {
            return json(res, 200, collections.rename(seg[1], (await readBody(req)).name));
          }
          if (seg.length === 3 && seg[2] === 'designs' && req.method === 'POST') {
            const b = await readBody(req);
            return json(res, 201, collections.capture(seg[1], String(b.sourceVideoId || ''), { running: running.has(b.sourceVideoId) }));
          }
          if (seg.length === 3 && seg[2] === 'videos' && req.method === 'POST') {
            const b = await readBody(req);
            const reqDuration = clampDuration(Number(b.duration || 90));
            const id = collections.createVideo(seg[1], { ...b, duration: reqDuration, ownerId: localUserId });
            cancelOtherRunningForUser(localUserId, id);
            return json(res, 201, { id, collectionId: seg[1] });
          }
          return json(res, 404, { error: 'Không có thao tác project này' });
        }
        /* POST /api/chat = MỘT endpoint cho cả hai: không id -> lập project từ câu nói rồi mở MỘT
           lượt hội thoại (intake: agent hỏi lại cho đủ 3 mảnh ghép, hoặc tự gọi build_video khi đã đủ
           — KHÔNG dựng ngay); có id -> thêm một lượt hội thoại vào project đã có.
           Message user: Agent.chat() ghi ở CẢ HAI nhánh — server ghi nữa là đúp bong bóng. */
        if (seg[0] === 'chat' && req.method === 'POST') {
          checkRateLimit(chatRateMap, ip, 60, 60_000, 'Quá nhiều tin nhắn chat. Vui lòng đợi rồi thử lại.');
          let b;
          try { b = await readBody(req, 160e6); }
          catch (err) { return json(res, /Body quá lớn/i.test(err.message) ? 413 : 400, { error: err.message }); }
          const message = String(b.message || '').trim();
          const attachments = Array.isArray(b.attachments) ? b.attachments : [];
          const attachmentAssetIds = Array.isArray(b.attachmentAssetIds)
            ? [...new Set(b.attachmentAssetIds.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 8)
            : [];
          if (!message && !attachments.length && !attachmentAssetIds.length) return json(res, 400, { error: 'Thiếu message' });
          const effectiveMessage = message || `Đính kèm ${attachments.length || attachmentAssetIds.length} tư liệu (${attachments.map(a => a.name || 'file').join(', ') || attachmentAssetIds.join(', ')})`;
          /* Đợt 3-provider: ttsProvider tuỳ chọn ở CẢ HAI nhánh — provider lạ bỏ qua im lặng.
             Nhánh tạo mới: chảy vào agent.create → meta.tts. Nhánh project đã có: ghi meta TRƯỚC
             khi job chạy để make_voice/render lượt này đã dùng provider mới (saveMeta merge nên
             không đụng phần khác của meta). */
          const isNewVideoIntent = (text, { sourceHasBuiltVideo = false } = {}) => {
            const s = String(text || '').trim();
            if (/(?:^|\b)(?:làm|tạo|dựng|viết|ra|bắt\s+đầu|chuyển\s+sang|sang)\s+(?:cho\s+(?:tôi|mình|anh|em|bạn|kênh)\s+)?(?:thêm\s+)?(?:một\s+|1\s+)?(?:video|clip|tập|showreel|motion\s+graphics)\s+(?:(?:\d+\s*(?:s|sec|giây)\s+)?(?:không\s*(?:cần\s*)?(?:thoại|lời|giọng)|mới|khác|nữa|tiếp(?:\s+theo)?|kế(?:\s+tiếp)?|thứ\s+\d+|số\s+\d+))\b/iu.test(s)
              || /(?:^|\b)(?:làm|tạo|dựng|viết)\s+thêm\s+(?:cho\s+(?:tôi|mình|anh|em|bạn|kênh)\s+)?(?:một\s+|1\s+)?(?:video|clip|tập)\b/iu.test(s)
              || /^(?:video|tập|clip|showreel)\s+(?:mới|tiếp(?:\s+theo)?|kế(?:\s+tiếp)?|thứ\s+\d+|số\s+\d+|\d+\s*(?:s|sec|giây)\s+không\s*(?:cần\s*)?(?:thoại|lời|giọng))\s*[:\-–—,]?\s+\S+/iu.test(s)) {
              return true;
            }
            if (!sourceHasBuiltVideo) return false;
            const targetsExistingWork = /(?:cảnh\s*\d+|scene\s*\d+|video\s+(?:này|trên|vừa|cũ|hiện\s+tại)|(?:làm|tạo|dựng|viết|chỉnh|sửa)\s+lại)/iu.test(s);
            if (targetsExistingWork) return false;
            const looksEdit = /(?:^|\b)(?:sửa|chỉnh\s*sửa|chỉnh|đổi\s+(?:màu|chữ|nền|giọng|nhạc|font|cỡ)|cắt|rút\s+ngắn|kéo\s+dài|thay\s+(?:ảnh|video|chữ|lời)|xuất\s+(?:lại|mp4|video)|render(?:\s+lại)?|lỗi)\b/iu.test(s);
            if (looksEdit) return false;
            return /(?:^|\b)(?:làm|tạo|dựng|viết)\s+(?:cho\s+(?:tôi|mình|anh|em|bạn|kênh)\s+)?(?:một\s+|1\s+)?(?:video|clip|tập|showreel|motion\s+graphics)\b/iu.test(s);
          };
          const isExplicitEditIntent = text => {
            const t = String(text || '').trim();
            return /(?:^|\b)(?:sửa|chỉnh\s*sửa|chỉnh|đổi\s+(?:màu|chữ|nền|giọng|nhạc|font|cỡ)|cắt|rút\s+ngắn|kéo\s+dài|thay\s+(?:ảnh|video|chữ|lời)|xuất\s+lại|render\s+lại|lỗi)\b/iu.test(t)
              && !isNewVideoIntent(t);
          };
          let branchedFrom = null;
          let branchedSourceMeta = null;
          let branchedHasVideo = false;
          let branchedDesignVersion = null;
          if (b.id && fs.existsSync(agent.metaPath(String(b.id)))) {
            const sourceId = String(b.id);
            const sourceMeta = agent.meta(sourceId);
            const sourceHasMp4 = fs.existsSync(path.join(agent.dir(sourceId), 'out.mp4')) || !!sourceMeta.render?.verified;
            const sourceHasBuiltVideo = fs.existsSync(path.join(agent.dir(sourceId), 'storyboard.json'))
              || fs.existsSync(path.join(agent.dir(sourceId), 'project.js'));
            const shouldBranch = !(b.initialGeneration === true && !(sourceMeta.chat || []).some(item => item.role === 'user')) && (
              b.newVideoInProject === true
              || isNewVideoIntent(effectiveMessage, { sourceHasBuiltVideo })
              || (sourceHasMp4 && !b.targetScene && b.editExistingVideo !== true && !isExplicitEditIntent(effectiveMessage))
            );
            if (shouldBranch) {
              const sourceSbPath = path.join(agent.dir(sourceId), 'storyboard.json');
              const hasExistingWork = (Array.isArray(sourceMeta.chat) && sourceMeta.chat.length > 0)
                || fs.existsSync(sourceSbPath)
                || fs.existsSync(path.join(agent.dir(sourceId), 'project.js'));
              if (hasExistingWork) {
                const targetColId = String(b.collectionId || sourceMeta.collectionId || sourceId);
                if (fs.existsSync(sourceSbPath) && !running.has(sourceId)) {
                  try {
                    const sbRaw = fs.readFileSync(sourceSbPath, 'utf8');
                    const sbHash = createHash('sha256').update(sbRaw).digest('hex');
                    const col = collections.get(targetColId);
                    const alreadyCaptured = (col.designs || []).some(d => {
                      try { return collections.design(targetColId, d.version)?.sourceHash === sbHash; } catch { return false; }
                    });
                    if (!alreadyCaptured) {
                      collections.capture(targetColId, sourceId, { running: false });
                    }
                  } catch {}
                }
                try {
                  const colNow = collections.get(targetColId);
                  branchedDesignVersion = (colNow.designs || []).at(-1)?.version ?? b.designVersion ?? sourceMeta.designVersion ?? null;
                } catch {}
                b.collectionId = targetColId;
                b.designVersion = branchedDesignVersion ?? b.designVersion;
                b.duration = b.duration ?? sourceMeta.duration ?? 30;
                b.format = b.format || sourceMeta.format || 'youtube';
                b.language = b.language || sourceMeta.language || 'vi';
                const sameBranchedLang = normalizeLanguage(b.language, 'vi') === normalizeLanguage(sourceMeta.language, 'vi');
                const sourceProv = String(sourceMeta.tts?.provider || '').trim().toLowerCase();
                const canInheritSourceTts = sameBranchedLang && sourceProv && !isRemovedTtsProvider(sourceProv);
                if (!b.ttsProvider && canInheritSourceTts) b.ttsProvider = sourceMeta.tts.provider;
                if (b.ttsVoiceId === undefined && canInheritSourceTts && sourceMeta.tts?.voiceId) b.ttsVoiceId = sourceMeta.tts.voiceId;
                branchedFrom = sourceId;
                branchedSourceMeta = sourceMeta;
                branchedHasVideo = sourceHasMp4;
                b.id = null;
              }
            }
          }
          const parsedTts = parseTtsPatchRequest(b, { inheritNoTts: Boolean(branchedSourceMeta?.noTts) });
          const { isNoTts, nextTts } = parsedTts;
          const msgExplicitNoTts = wantsNoTts(effectiveMessage);
          const customBgm = resolveCustomBgmPayload(b.customBgm, { ownerId: null, isAdmin: true });
          const reqCaptions = typeof b.captions === 'boolean' ? b.captions : undefined;
          const reqCaptionStyle = typeof b.captionStyle === 'string'
            ? ((b.captionStyle.trim() === '' || b.captionStyle.trim().toLowerCase() === 'auto') ? '' : normalizeCaptionStyle(b.captionStyle, ''))
            : undefined;
          const cleanScriptGenre = normalizeScriptGenre(b.scriptGenre);
          const cleanVisualPresentation = ['world_action', 'editorial_slide'].includes(String(b.visualPresentation || '').trim())
            ? String(b.visualPresentation).trim()
            : '';
          const reqSfxMode = b.sfxMode !== undefined ? normalizeSfxMode(b.sfxMode) : undefined;
          const reqCustomVoId = typeof b.customVoId === 'string' && /^[a-z0-9-]+$/.test(b.customVoId.trim()) ? b.customVoId.trim() : '';
          if (!b.id) {
            const silentCreate = reqCustomVoId
              ? false
              : Boolean(isNoTts || msgExplicitNoTts || (b.noTts !== false && !nextTts && wantsNoTts(effectiveMessage, nextTts)));
            const explicitDirectiveLang = detectExplicitLanguageDirective(effectiveMessage);
            const reqLang = explicitDirectiveLang || normalizeLanguage(
              b.language || (!explicitDirectiveLang && parsedTts.pickedEleven?.language === 'en' ? 'en' : ''),
              b.collectionId ? '' : (cfg.tts.language || 'vi'),
            );
            const needsEnEleven = isEnglishLanguage(reqLang)
              && !silentCreate
              && !reqCustomVoId
              && b.ttsProvider !== 'vieneu'
              && (!nextTts || nextTts.provider === 'elevenlabs');
            const autoEnTts = needsEnEleven && !nextTts && cfg.ttsProviders?.elevenlabs
              ? (() => {
                  const pickedEn = findElevenLabsVoice(ELEVENLABS_DEFAULT_EN_VOICE_ID);
                  return pickedEn ? { provider: 'elevenlabs', voiceId: pickedEn.id, voiceName: pickedEn.name } : null;
                })()
              : null;
            const resolvedCreateTts = nextTts || autoEnTts;
            const msgDurMatch = silentCreate ? /\b(15|30|45|60)\s*(?:s|sec|giây)\b/i.exec(effectiveMessage) : null;
            const defaultDuration = silentCreate ? 15 : (b.collectionId ? 90 : 30);
            const resolvedDuration = msgDurMatch ? Number(msgDurMatch[1]) : clampDuration(b.duration ?? defaultDuration);
            const finalDuration = silentCreate && ![15, 30, 45, 60].includes(resolvedDuration) ? 15 : resolvedDuration;
            const stagedVoDur = reqCustomVoId ? readStagedCustomVoDuration(reqCustomVoId) : NaN;
            if (Number.isFinite(stagedVoDur) && stagedVoDur > MAX_DURATION + 0.5) {
              return json(res, 400, {
                error: `Giọng đọc tải lên vượt quá giới hạn tối đa ${MAX_DURATION}s. Vui lòng cắt ngắn ≤ ${MAX_DURATION}s.`,
                code: 'VO_TOO_LONG',
                maxDurationSec: MAX_DURATION,
              });
            }
            const reqUserTemplateId = typeof b.userTemplateId === 'string' && b.userTemplateId.trim() ? b.userTemplateId.trim() : '';
            const reqUserTemplateMode = b.userTemplateMode === 'remix' ? 'remix' : 'strict';
            let resolvedUserTemplate = null;
            if (reqUserTemplateId) {
              resolvedUserTemplate = await userTemplates.get(reqUserTemplateId, { ownerId: localUserId, isAdmin: true });
              if (!resolvedUserTemplate) {
                return json(res, 404, { error: 'Không tìm thấy khuôn video đã chọn.' });
              }
            }
            const reqBrandKitId = typeof b.brandKitId === 'string' && b.brandKitId.trim() ? b.brandKitId.trim() : '';
            const rawBrandKitOverrides = b.brandKitOverrides && typeof b.brandKitOverrides === 'object' ? b.brandKitOverrides : null;
            let resolvedBrandKit = null;
            if (reqBrandKitId) {
              resolvedBrandKit = await brandKits.get(reqBrandKitId, { ownerId: localUserId, isAdmin: true });
              if (!resolvedBrandKit) {
                return json(res, 404, { error: 'Không tìm thấy Brand Kit đã chọn.' });
              }
            }
            const effectiveBrandKit = resolvedBrandKit ? applyBrandKitOverrides(resolvedBrandKit, rawBrandKitOverrides) : null;
            const opts = {
              brief: effectiveMessage,
              duration: (b.duration == null && resolvedUserTemplate?.duration) ? clampDuration(Math.max(5, Math.round(resolvedUserTemplate.duration))) : finalDuration,
              ...(reqLang ? { language: reqLang } : {}),
              title: b.title, format: b.format || resolvedUserTemplate?.format, ownerId: localUserId, autoPilot: !!b.autoPilot,
              ...(cleanScriptGenre ? { scriptGenre: cleanScriptGenre } : {}),
              ...(cleanVisualPresentation ? { visualPresentation: cleanVisualPresentation } : {}),
              ...(silentCreate ? { noTts: true } : b.noTts === false || reqCustomVoId ? { noTts: false } : {}),
              ...(!silentCreate && !reqCustomVoId && resolvedCreateTts ? { tts: resolvedCreateTts } : {}),
              ...(customBgm ? { customBgm } : {}),
              ...(reqSfxMode && reqSfxMode !== 'auto' ? { sfxMode: reqSfxMode } : {}),
              ...(reqCaptions !== undefined ? { captions: reqCaptions } : {}),
              ...(reqCaptionStyle !== undefined ? { captionStyle: reqCaptionStyle } : {}),
              ...(resolvedUserTemplate ? {
                userTemplateId: resolvedUserTemplate.id,
                userTemplateMode: reqUserTemplateMode,
                userTemplateSnapshot: resolvedUserTemplate,
                ...(resolvedUserTemplate.sharedDesignSnapshot && !b.collectionId ? {
                  sharedDesign: {
                    version: 0,
                    visual: resolvedUserTemplate.sharedDesignSnapshot,
                    defaults: { format: b.format || resolvedUserTemplate.format || 'youtube' },
                  },
                } : {}),
              } : {}),
              ...(effectiveBrandKit ? {
                brandKitId: effectiveBrandKit.id,
                brandKitSnapshot: effectiveBrandKit,
              } : {}),
            };
            if (b.templateRef && !b.collectionId) return json(res, 400, { error: 'Video theo mẫu cần nằm trong một project' });
            const skipBriefIntake = Boolean(branchedFrom || b.newVideoInProject === true || resolvedUserTemplate || (b.skipBriefIntake === true && !b.briefParts));
            const id = b.collectionId ? collections.createVideo(String(b.collectionId), { ...opts, briefParts: b.briefParts, designVersion: b.designVersion, skipBriefIntake, templateRef: b.templateRef, templateInputs: b.templateInputs, ownerId: localUserId, autoPilot: !!b.autoPilot }) : agent.create(effectiveMessage, opts);
            if (customBgm && !agent.meta(id).customBgm) {
              agent.saveMeta(id, { customBgm });
            }
            if (reqCaptions !== undefined && agent.meta(id).captions !== reqCaptions) {
              agent.saveMeta(id, { captions: reqCaptions });
            }
            if (reqCaptionStyle !== undefined && agent.meta(id).captionStyle !== reqCaptionStyle) {
              agent.saveMeta(id, { captionStyle: reqCaptionStyle, ...(reqCaptionStyle === 'off' ? { captions: false } : {}) });
            }
            if (reqSfxMode !== undefined && normalizeSfxMode(agent.meta(id).sfxMode) !== reqSfxMode) {
              agent.saveMeta(id, { sfxMode: reqSfxMode === 'auto' ? null : reqSfxMode });
            }
            if (reqCustomVoId && fs.existsSync(path.join(userVoStagingDir(cfg), reqCustomVoId, 'custom-vo.json'))) {
              const attachedVo = attachStagedCustomVoToProject(cfg, reqCustomVoId, agent.dir(id), { transcript: b.customVoTranscript });
              const syncedDur = clampDuration(Math.max(5, Math.round(attachedVo.duration)));
              agent.saveMeta(id, {
                customVo: attachedVo,
                duration: syncedDur,
                noTts: false,
                mode: null,
                voiceId: 'custom-vo',
                tts: null,
              });
              agent.log(id, `Đã gắn giọng đọc tải lên "${attachedVo.originalName}" (${Number(attachedVo.duration).toFixed(1)}s · ${attachedVo.segments.length} phân đoạn).`);
            }
            if (branchedFrom) {
              if (branchedHasVideo) {
                agent.chatAppend(id, {
                  role: 'agent',
                  kind: 'exported_video',
                  text: `Video MP4 trước đã xuất xong${branchedSourceMeta?.render?.width ? ` (${branchedSourceMeta.render.width}×${branchedSourceMeta.render.height})` : ''}.`,
                  videoProjectId: branchedFrom,
                  render: branchedSourceMeta?.render || { file: 'out.mp4' },
                });
              }
              agent.chatAppend(id, {
                role: 'agent',
                kind: 'session_break',
                text: 'Đã kết thúc video trước · Tạo video tiếp theo với thiết kế cũ',
                collectionId: b.collectionId || id,
                sourceVideoId: branchedFrom,
                designVersion: branchedDesignVersion,
              });
              const verTxt = branchedDesignVersion != null ? ` v${branchedDesignVersion}` : '';
              agent.chatAppend(id, {
                role: 'agent',
                kind: 'status',
                text: `✨ Tạo video tiếp theo trong cùng Project (đang áp dụng Thiết kế cũ${verTxt}).`,
              });
              agent.saveMeta(id, { branchedFrom, inheritedDesignVersion: branchedDesignVersion });
            }
            let addedMedia = [];
            let docWarnings = [];
            if (attachments.length) {
              const ingested = await ingestProjectAttachments(agent.dir(id), attachments, { ffmpeg: cfg.ffmpeg });
              addedMedia = ingested.addedAll;
              docWarnings = ingested.warnings;
              if (ingested.addedMedia.length) agent.log(id, `Đã đính kèm ${ingested.addedMedia.length} tư liệu: ${ingested.addedMedia.map(a => a.file).join(', ')}`);
              if (ingested.addedDocs.length) agent.log(id, `Đã trích xuất ${ingested.addedDocs.length} tài liệu: ${ingested.addedDocs.map(d => `${d.name} (${d.wordCount} từ)`).join(', ')}`);
              for (const w of docWarnings) agent.log(id, w);
            }
            cancelOtherRunningForUser(localUserId, id);
            if (b.deferRun === true) {
              return json(res, 201, {
                id,
                collectionId: b.collectionId || id,
                deferred: true,
                addedIds: addedMedia.map(a => a.id).filter(Boolean),
                ...(branchedFrom ? { branchedFrom, designVersion: branchedDesignVersion } : {}),
              });
            }
            agent.appendUserChat(id, effectiveMessage, { attachments: addedMedia });
            for (const w of docWarnings) agent.chatSay(id, w, 'status');
            job(id, 'chat', () => aiQueue.enqueue({
              id,
              userId: localUserId,
              stage: 'chat',
              run: async () => agent.chat(id, effectiveMessage, { initialGeneration: true, attachments: addedMedia, userChatRecorded: true }),
            }));
            return json(res, 202, {
              id,
              collectionId: b.collectionId || id,
              ...(branchedFrom ? { branchedFrom, designVersion: branchedDesignVersion } : {}),
            });
          }
          const id = String(b.id);
          if (!fs.existsSync(agent.metaPath(id))) return json(res, 404, { error: 'Không có project' });
          let targetScene = null;
          if (b.targetScene) {
            const file = path.join(agent.dir(id), 'storyboard.json');
            if (!fs.existsSync(file)) return json(res, 409, { error: 'Video chưa có cảnh để chọn' });
            const raw = fs.readFileSync(file), sb = JSON.parse(raw), hash = createHash('sha256').update(raw).digest('hex'), index = Number(b.targetScene.index);
            if (!Number.isInteger(index) || index < 0 || index >= sb.scenes.length || b.targetScene.hash !== hash) return json(res, 409, { error: 'Kịch bản đã thay đổi; chọn lại cảnh rồi gửi yêu cầu.' });
            targetScene = { index, hash };
          }
          applyProjectTtsPatch(id, b, parsedTts);
          if (customBgm !== undefined) agent.saveMeta(id, { customBgm });
          if (reqSfxMode !== undefined && normalizeSfxMode(agent.meta(id).sfxMode) !== reqSfxMode) {
            agent.saveMeta(id, { sfxMode: reqSfxMode === 'auto' ? null : reqSfxMode });
          }
          if ((reqCaptions !== undefined && reqCaptions !== agent.meta(id).captions)
            || (reqCaptionStyle !== undefined && reqCaptionStyle !== (agent.meta(id).captionStyle || ''))) {
            agent.applyCaptions(id, {
              ...(reqCaptions !== undefined ? { captions: reqCaptions } : {}),
              ...(reqCaptionStyle !== undefined ? { captionStyle: reqCaptionStyle } : {}),
            });
          }
          if (cleanScriptGenre && !fs.existsSync(path.join(agent.dir(id), 'storyboard.json'))) {
            agent.saveMeta(id, { scriptGenre: cleanScriptGenre });
          }
          if (cleanVisualPresentation && !fs.existsSync(path.join(agent.dir(id), 'storyboard.json'))) {
            agent.saveMeta(id, { visualPresentation: cleanVisualPresentation });
          }
          if (reqCustomVoId && fs.existsSync(path.join(userVoStagingDir(cfg), reqCustomVoId, 'custom-vo.json'))) {
            const attachedVo = attachStagedCustomVoToProject(cfg, reqCustomVoId, agent.dir(id), { transcript: b.customVoTranscript });
            const syncedDur = clampDuration(Math.max(5, Math.round(attachedVo.duration)));
            agent.saveMeta(id, { customVo: attachedVo, duration: syncedDur, noTts: false, mode: null, voiceId: 'custom-vo', tts: null });
          }
          let addedMedia = [];
          let docWarnings = [];
          if (attachments.length) {
            const ingested = await ingestProjectAttachments(agent.dir(id), attachments, { ffmpeg: cfg.ffmpeg });
            addedMedia = ingested.addedAll;
            docWarnings = ingested.warnings;
            if (ingested.addedMedia.length) agent.log(id, `Đã đính kèm ${ingested.addedMedia.length} tư liệu: ${ingested.addedMedia.map(a => a.file).join(', ')}`);
            if (ingested.addedDocs.length) agent.log(id, `Đã trích xuất ${ingested.addedDocs.length} tài liệu: ${ingested.addedDocs.map(d => `${d.name} (${d.wordCount} từ)`).join(', ')}`);
            for (const w of docWarnings) agent.log(id, w);
            if (!addedMedia.length && !message && !attachmentAssetIds.length) {
              return json(res, 400, { error: docWarnings[0] || 'Không có tệp hợp lệ (hỗ trợ ảnh PNG/JPG/WebP/SVG, video MP4/WebM/MOV và tài liệu PDF/MD/TXT/DOCX/CSV/JSON).' });
            }
          }
          if (attachmentAssetIds.length) {
            const existingAssets = readVisualAssets(agent.dir(id)).assets;
            const existingDocs = readProjectDocuments(agent.dir(id)).documents;
            const seenIds = new Set(addedMedia.map(a => a.id));
            for (const aid of attachmentAssetIds) {
              if (seenIds.has(aid)) continue;
              const match = existingAssets.find(a => a.id === aid) || existingDocs.find(d => d.id === aid);
              if (match) {
                addedMedia.push(match);
                seenIds.add(aid);
              }
            }
          }
          /* Lựa chọn kỹ thuật dựng từ NÚT BẤM trên UI ghi THẲNG vào meta, không bắt model "đọc ra"
             từ câu chữ: đáp án của người dùng đi đường có cấu trúc, text chỉ là lời dẫn vào hội thoại. */
          const eng = pickEngines(b.engines);
          if (eng.length) agent.saveMeta(id, { engines: eng, enginesFrom: 'choice' });
          /* Quyết định thời lượng bấm trên UI cũng đi đường CÓ CẤU TRÚC: durationChoice đổi duration
             thật + đếm lại ngân sách lời, không để model tự suy ra con số từ câu chữ. */
          const dec = agent.durationChoice(id, b.choice);
          if (dec) {
            agent.chatSay(id, dec.choice === 'extend' ? `Đã chốt: mục tiêu ~${dec.duration}s, ngân sách lời đếm lại ${dec.wordBudget ? `${dec.wordBudget.got}/${dec.wordBudget.want} đơn vị` : 'chưa có'}.`
              : dec.choice === 'accept' ? `Đã chốt: giữ nguyên nội dung, chấp nhận video dài hơn (${dec.waiver.units} đơn vị).`
                : 'Đã chốt: cắt lời cho vào ngân sách — cổng thời lượng vẫn đóng tới khi kịch bản đủ ngắn.', 'status');
          }
          const isDeferredInitial = b.initialGeneration === true && !(agent.meta(id).chat || []).some(item => item.role === 'user');
          if (running.has(id)) { const e = new Error('Project đang chạy: ' + running.get(id)); e.status = 409; throw e; }
          agent.appendUserChat(id, effectiveMessage, { targetScene, attachments: addedMedia });
          for (const w of docWarnings) agent.chatSay(id, w, 'status');
          job(id, 'chat', () => aiQueue.enqueue({
            id,
            userId: localUserId,
            stage: 'chat',
            run: async () => agent.chat(
              id,
              effectiveMessage,
              isDeferredInitial
                ? { initialGeneration: true, attachments: addedMedia, userChatRecorded: true }
                : { targetScene, attachments: addedMedia, userChatRecorded: true }
            ),
          }));
          return json(res, 202, { id });
        }
        if (seg[0] === 'projects') {
          if (seg.length === 1 && req.method === 'GET') {
            return json(res, 200, agent.list().map(p => ({
              ...p,
              running: running.get(p.id) || null,
              hasPreview: Boolean(typeof p.id === 'string' && p.id && fs.existsSync(path.join(agent.dir(p.id), 'preview.jpg'))),
            })));
          }
          if (seg.length === 1 && req.method === 'POST') {
            const b = await readBody(req); if (!String(b.brief || '').trim()) return json(res, 400, { error: 'Thiếu brief' });
            const parsedTts = parseTtsPatchRequest(b);
            const { isNoTts, nextTts } = parsedTts;
            const customBgm = resolveCustomBgmPayload(b.customBgm, { ownerId: null, isAdmin: true });
            const reqSfxMode = b.sfxMode !== undefined ? normalizeSfxMode(b.sfxMode) : undefined;
            const reqCaptions = typeof b.captions === 'boolean' ? b.captions : undefined;
            const reqCaptionStyle = typeof b.captionStyle === 'string'
              ? ((b.captionStyle.trim() === '' || b.captionStyle.trim().toLowerCase() === 'auto') ? '' : normalizeCaptionStyle(b.captionStyle, ''))
              : undefined;
            const reqCustomVoId = typeof b.customVoId === 'string' && /^[a-z0-9-]+$/.test(b.customVoId.trim()) ? b.customVoId.trim() : '';
            const briefText = String(b.brief).trim();
            const silentCreate = reqCustomVoId ? false : Boolean(isNoTts || (b.noTts !== false && !nextTts && wantsNoTts(briefText, nextTts)));
            const explicitDirectiveLang = detectExplicitLanguageDirective(briefText);
            const reqLang = explicitDirectiveLang || normalizeLanguage(
              b.language || (!explicitDirectiveLang && parsedTts.pickedEleven?.language === 'en' ? 'en' : ''),
              cfg.tts.language || 'vi',
            );
            const needsEnEleven = isEnglishLanguage(reqLang)
              && !silentCreate
              && !reqCustomVoId
              && b.ttsProvider !== 'vieneu'
              && (!nextTts || nextTts.provider === 'elevenlabs');
            const autoEnTts = needsEnEleven && !nextTts && cfg.ttsProviders?.elevenlabs
              ? (() => {
                  const pickedEn = findElevenLabsVoice(ELEVENLABS_DEFAULT_EN_VOICE_ID);
                  return pickedEn ? { provider: 'elevenlabs', voiceId: pickedEn.id, voiceName: pickedEn.name } : null;
                })()
              : null;
            const resolvedCreateTts = nextTts || autoEnTts;
            const targetDuration = clampDuration(b.duration ?? (silentCreate ? 15 : 30));
            const stagedVoDur = reqCustomVoId ? readStagedCustomVoDuration(reqCustomVoId) : NaN;
            if (Number.isFinite(stagedVoDur) && stagedVoDur > MAX_DURATION + 0.5) {
              return json(res, 400, {
                error: `Giọng đọc tải lên vượt quá giới hạn tối đa ${MAX_DURATION}s. Vui lòng cắt ngắn ≤ ${MAX_DURATION}s.`,
                code: 'VO_TOO_LONG',
                maxDurationSec: MAX_DURATION,
              });
            }
            const id = agent.create(briefText, {
              duration: targetDuration,
              language: reqLang,
              title: b.title,
              format: b.format,
              ownerId: localUserId,
              ...(isNoTts && !reqCustomVoId ? { noTts: true } : b.noTts === false || reqCustomVoId ? { noTts: false } : {}),
              ...(!reqCustomVoId && resolvedCreateTts ? { tts: resolvedCreateTts } : {}),
              ...(customBgm ? { customBgm } : {}),
              ...(reqSfxMode && reqSfxMode !== 'auto' ? { sfxMode: reqSfxMode } : {}),
              ...(reqCaptions !== undefined ? { captions: reqCaptions } : {}),
              ...(reqCaptionStyle !== undefined ? { captionStyle: reqCaptionStyle } : {}),
            });
            if (reqCustomVoId && fs.existsSync(path.join(userVoStagingDir(cfg), reqCustomVoId, 'custom-vo.json'))) {
              const attachedVo = attachStagedCustomVoToProject(cfg, reqCustomVoId, agent.dir(id), { transcript: b.customVoTranscript });
              agent.saveMeta(id, {
                customVo: attachedVo,
                duration: clampDuration(Math.max(5, Math.round(attachedVo.duration))),
                noTts: false,
                mode: null,
                voiceId: 'custom-vo',
                tts: null,
              });
            }
            cancelOtherRunningForUser(localUserId, id);
            job(id, 'generate', () => aiQueue.enqueue({
              id,
              userId: localUserId,
              stage: 'generate',
              run: async () => agent.generate(id),
            }));
            return json(res, 202, { id });
          }
          const id = seg[1];
          if (!id || !/^[\w.-]+$/.test(id) || id === '.' || id === '..') {
            return json(res, 404, { error: 'Không có project' });
          }
          if (!fs.existsSync(agent.metaPath(id))) return json(res, 404, { error: 'Không có project' });
          /* XÓA: HTTP chỉ có DELETE cho route này; SSE client phải bị đóng trước khi thư mục biến mất,
             nếu không EventSource reconnect sẽ gọi meta() trên project đã mất và in lỗi lạ lên UI. */
          if (seg.length === 2 && req.method === 'DELETE') {
            try { agent.remove(id, { running: running.has(id) }); }
            catch (e) { return json(res, e.status || 500, { error: e.message }); }
            for (const r of clients.get(id) || []) r.end();
            clients.delete(id); buffers.delete(id);
            return json(res, 200, { removed: id });
          }
          if (seg.length === 2 && req.method === 'GET') return json(res, 200, full(id));
          if (seg[2] === 'reel-block' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy chỉnh khối sau khi hoàn tất.', code: 'VIDEO_BUSY' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const resBlock = agent.updateReelBlock(id, b || {});
            return json(res, 200, { ok: true, reelPlan: resBlock.plan, timeline: resBlock.timeline });
          }
          if (seg[2] === 'tts' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi đổi giọng đọc.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const parsedTts = parseTtsPatchRequest(b);
            applyProjectTtsPatch(id, b, parsedTts);
            const updated = agent.meta(id);
            return json(res, 200, { ok: true, tts: updated.tts || null, noTts: !!updated.noTts, language: updated.language || 'vi' });
          }
          if (seg[2] === 'bgm' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi đổi nhạc nền.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const nextBgm = resolveCustomBgmPayload(b, { ownerId: null, isAdmin: true });
            const out = await agent.applyCustomBgm(id, nextBgm);
            return json(res, 200, { ok: true, ...out });
          }
          if (seg[2] === 'sfx-mode' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi đổi mật độ SFX.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const out = await agent.applySfxMode(id, b?.sfxMode ?? 'auto');
            return json(res, 200, { ok: true, ...out });
          }
          if (seg[2] === 'captions' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi đổi phụ đề.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const payload = (b && typeof b === 'object' && ('captionStyle' in b))
              ? { captions: b.captions, captionStyle: b.captionStyle }
              : (b?.captions !== false);
            const out = agent.applyCaptions(id, payload);
            return json(res, 200, { ok: true, ...out });
          }
          if (seg[2] === 'tts-speed' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi đổi tốc độ đọc.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const out = await agent.applyVoiceSpeed(id, b?.speed ?? 0);
            return json(res, 200, { ok: true, ...out });
          }
          if (seg[2] === 'custom-vo' && seg.length === 3 && req.method === 'POST') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi tải giọng đọc.' });
            let buffer;
            try { buffer = await readRawAudioStream(req); }
            catch (err) { return json(res, err.status || 400, { error: err.message }); }
            const originalName = decodeHeaderText(req.headers['x-file-name'], 'voiceover.mp3');
            const mime = String(req.headers['x-mime-type'] || req.headers['content-type'] || '').split(';')[0].trim();
            const transcript = decodeHeaderText(req.headers['x-transcript'], '');
            const voLang = decodeHeaderText(req.headers['x-language'], '').trim() || agent.meta(id)?.language || '';
            const voDir = path.join(agent.dir(id), 'vo');
            let customVo;
            try {
              customVo = await ingestCustomVo(cfg, { buffer, originalName, mime, transcript }, voDir, { id: `proj-${id.slice(0, 12)}`, maxDurationSec: MAX_DURATION, language: voLang });
            } catch (err) {
              return json(res, err.status || 400, {
                error: err.message,
                ...(err.code ? { code: err.code } : {}),
                ...(err.maxDurationSec ? { maxDurationSec: err.maxDurationSec } : {}),
              });
            }
            const syncedDur = clampDuration(Math.max(5, Math.round(customVo.duration)));
            agent.saveMeta(id, {
              customVo,
              duration: syncedDur,
              noTts: false,
              mode: null,
              voiceId: 'custom-vo',
              tts: null,
            });
            agent.log(
              id,
              `Đã tải giọng đọc thay TTS AI: "${customVo.originalName}" (${Number(customVo.duration).toFixed(1)}s · ${customVo.segments.length} phân đoạn${customVo.rhythm?.hasEmbeddedMusic ? ` · phát hiện nhạc nền ~${Math.round(customVo.rhythm.bpm || 0)} BPM` : ''}).`
            );
            return json(res, 201, { customVo, duration: syncedDur });
          }
          if (seg[2] === 'custom-vo' && seg.length === 3 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi cập nhật lời.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            const customVo = updateCustomVoTranscript(path.join(agent.dir(id), 'vo'), b?.transcript ?? '');
            agent.saveMeta(id, { customVo });
            return json(res, 200, { customVo });
          }
          if (seg[2] === 'custom-vo' && seg.length === 3 && req.method === 'DELETE') {
            if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi gỡ giọng tải lên.' });
            const voJsonPath = path.join(agent.dir(id), 'vo', 'custom-vo.json');
            const voRhythmPath = path.join(agent.dir(id), 'vo', 'vo-rhythm.json');
            try { if (fs.existsSync(voJsonPath)) fs.unlinkSync(voJsonPath); } catch {}
            try { if (fs.existsSync(voRhythmPath)) fs.unlinkSync(voRhythmPath); } catch {}
            const cur = agent.meta(id);
            agent.saveMeta(id, { customVo: null, ...(cur.voiceId === 'custom-vo' ? { voiceId: null } : {}) });
            return json(res, 200, { ok: true });
          }
          if (seg[2] === 'media' && seg.length === 3 && req.method === 'GET') {
            return json(res, 200, readVisualAssets(agent.dir(id)));
          }
          if (seg[2] === 'media' && seg.length === 3 && req.method === 'POST') {
            let b;
            try { b = await readBody(req, 160e6); }
            catch (err) { return json(res, /Body quá lớn/i.test(err.message) ? 413 : 400, { error: err.message }); }
            const list = Array.isArray(b.attachments) ? b.attachments : (b.data ? [b] : []);
            const { addedMedia, addedDocs, addedAll, warnings } = await ingestProjectAttachments(agent.dir(id), list, { ffmpeg: cfg.ffmpeg });
            if (!addedAll.length) return json(res, 400, { error: warnings[0] || 'Không có tệp hợp lệ (hỗ trợ ảnh PNG/JPG/WebP/SVG, video MP4/WebM/MOV và tài liệu PDF/MD/TXT/DOCX/CSV/JSON).' });
            if (addedMedia.length) agent.log(id, `Đã tải lên ${addedMedia.length} tư liệu vào Assets: ${addedMedia.map(a => a.file).join(', ')}`);
            if (addedDocs.length) agent.log(id, `Đã trích xuất ${addedDocs.length} tài liệu: ${addedDocs.map(d => `${d.name} (${d.wordCount} từ)`).join(', ')}`);
            for (const w of warnings) agent.log(id, w);
            agent.saveMeta(id, {});
            if (addedMedia.length) {
              enrichProjectAssets(cfg, agent.dir(id), addedMedia.map(a => a.id), { ffmpeg: cfg.ffmpeg, log: m => agent.log(id, m) }).catch(() => {});
            }
            return json(res, 201, { added: addedAll, assets: readVisualAssets(agent.dir(id)).assets, documents: readProjectDocuments(agent.dir(id)).documents, warnings });
          }
          if (seg[2] === 'media' && seg[3] === 'raw' && seg.length === 4 && req.method === 'POST') {
            let totalBytes = 0;
            const chunks = [];
            const maxBytes = 152 * 1024 * 1024;
            const declaredLen = Number(req.headers['content-length']);
            if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
              return json(res, 413, { error: 'Tệp vượt quá giới hạn 150 MB' });
            }
            try {
              for await (const chunk of req) {
                totalBytes += chunk.length;
                if (totalBytes > maxBytes) throw Object.assign(new Error('Tệp vượt quá giới hạn 150 MB'), { status: 413 });
                chunks.push(chunk);
              }
            } catch (err) {
              chunks.length = 0;
              return json(res, err.status || 400, { error: err.message });
            }
            const buffer = Buffer.concat(chunks);
            chunks.length = 0;
            let fileName = 'upload-media';
            try { fileName = decodeURIComponent(String(req.headers['x-file-name'] || 'upload-media')); } catch { fileName = String(req.headers['x-file-name'] || 'upload-media'); }
            const mime = String(req.headers['x-mime-type'] || req.headers['content-type'] || '').split(';')[0].trim();
            const { addedMedia, addedDocs, addedAll, warnings } = await ingestProjectAttachments(agent.dir(id), [{
              name: fileName,
              mime,
              width: Number(req.headers['x-media-width']) || undefined,
              height: Number(req.headers['x-media-height']) || undefined,
              duration: Number(req.headers['x-media-duration']) || undefined,
              buffer,
            }], { ffmpeg: cfg.ffmpeg });
            if (!addedAll.length) return json(res, 400, { error: warnings[0] || 'Không có tệp hợp lệ (hỗ trợ ảnh PNG/JPG/WebP/SVG, video MP4/WebM/MOV và tài liệu PDF/MD/TXT/DOCX/CSV/JSON).' });
            if (addedMedia.length) agent.log(id, `Đã tải lên (stream) ${addedMedia.length} tư liệu vào Assets: ${addedMedia.map(a => a.file).join(', ')}`);
            if (addedDocs.length) agent.log(id, `Đã trích xuất (stream) ${addedDocs.length} tài liệu: ${addedDocs.map(d => `${d.name} (${d.wordCount} từ)`).join(', ')}`);
            for (const w of warnings) agent.log(id, w);
            agent.saveMeta(id, {});
            if (addedMedia.length) {
              enrichProjectAssets(cfg, agent.dir(id), addedMedia.map(a => a.id), { ffmpeg: cfg.ffmpeg, log: m => agent.log(id, m) }).catch(() => {});
            }
            return json(res, 201, { added: addedAll, assets: readVisualAssets(agent.dir(id)).assets, documents: readProjectDocuments(agent.dir(id)).documents, warnings });
          }
          if (seg[2] === 'media' && seg[3] && seg.length === 4 && req.method === 'PATCH') {
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy chỉnh tư liệu sau khi hoàn tất.' });
            let b; try { b = await readBody(req); } catch (err) { return json(res, 400, { error: err.message }); }
            try {
              const updated = updateProjectMediaMetadata(agent.dir(id), decodeURIComponent(seg[3]), b || {});
              const fmt = getFormat(agent.meta(id).format);
              const aspect = fmt.w && fmt.h ? fmt.w / fmt.h : 16 / 9;
              const sync = syncAssetToStoryboard(agent.dir(id), updated, { aspect });
              agent.log(id, `Cập nhật tư liệu ${updated.id}: ${updated.userNote || updated.role || 'metadata'}${sync.usedInScenes.length ? ` (dùng ở cảnh ${sync.usedInScenes.join(', ')})` : ''}`);
              agent.saveMeta(id, {});
              return json(res, 200, {
                asset: updated,
                assets: readVisualAssets(agent.dir(id)).assets,
                usedInScenes: sync.usedInScenes,
                syncedScenes: sync.syncedScenes,
              });
            } catch (err) {
              return json(res, err.status || 400, { error: err.message });
            }
          }
          if (seg[2] === 'media' && seg[3] && seg[4] === 'analyze' && seg.length === 5 && req.method === 'POST') {
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy thử phân tích sau khi hoàn tất.' });
            const assetId = decodeURIComponent(seg[3]);
            const out = await enrichProjectAssets(cfg, agent.dir(id), [assetId], { ffmpeg: cfg.ffmpeg, force: true, log: m => agent.log(id, m) });
            if (!out.analyzed.length) {
              return json(res, 422, { error: out.warnings[0] || 'Không phân tích được tư liệu này bằng Vision.' });
            }
            return json(res, 200, { asset: out.analyzed[0], assets: readVisualAssets(agent.dir(id)).assets });
          }
          if (seg[2] === 'media' && seg[3] && seg.length === 4 && req.method === 'DELETE') {
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy xóa tư liệu sau khi hoàn tất.' });
            const out = removeProjectMedia(agent.dir(id), decodeURIComponent(seg[3]));
            if (!out.removed) return json(res, 404, { error: 'Không tìm thấy tư liệu cần xóa.' });
            return json(res, 200, { removed: out.removed.id, assets: readVisualAssets(agent.dir(id)).assets });
          }
          if (seg[2] === 'documents' && seg.length === 3 && req.method === 'GET') {
            return json(res, 200, readProjectDocuments(agent.dir(id)));
          }
          if (seg[2] === 'documents' && seg[3] && seg.length === 4 && req.method === 'DELETE') {
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy xóa tài liệu sau khi hoàn tất.' });
            const out = removeProjectDocument(agent.dir(id), decodeURIComponent(seg[3]));
            if (!out.removed) return json(res, 404, { error: 'Không tìm thấy tài liệu cần xóa.' });
            agent.saveMeta(id, {});
            return json(res, 200, { removed: out.removed.id, documents: readProjectDocuments(agent.dir(id)).documents });
          }
          if (seg[2] === 'research-capture' && seg.length === 3 && req.method === 'POST') {
            let b;
            try { b = await readBody(req, 64e6); }
            catch (err) { return json(res, /Body quá lớn/i.test(err.message) ? 413 : 400, { error: err.message }); }
            const requestId = String(b?.requestId || '');
            const pending = pendingCaptureRequests.get(requestId);
            const callerUserId = localUserId;
            if (!requestId || !pending || pending.projectId !== id) {
              return json(res, 404, { error: 'Yêu cầu quay màn hình không tồn tại hoặc đã hết hạn.' });
            }
            let ingested;
            try {
              ingested = ingestClientResearchCaptures(pending.projectDir, b, pending.targets, pending.viewport);
            } catch (err) {
              return json(res, err.status || 400, { error: err.message });
            }
            pending.resolve(ingested);
            return json(res, 200, {
              ok: true,
              fallbackToServer: !!ingested.fallbackToServer,
              sources: ingested.sources.length,
              assets: ingested.assets.length,
            });
          }
          if (seg[2] === 'editor' && seg.length === 3 && req.method === 'GET') return json(res, 200, editor.snapshot(id));
          if (seg[2] === 'editor' && seg.length === 3 && req.method === 'POST') {
            if (!cfg.studioManualEdit) return json(res, 403, { error: 'Sửa tay đang tắt; bật STUDIO_MANUAL_EDIT=1 sau khi nghiệm thu.' });
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy lưu chỉnh sửa sau khi job kết thúc.', code: 'VIDEO_BUSY' });
            const result = await editor.mutate(id, await readBody(req));
            return json(res, 200, result);
          }
          if (seg[2] === 'editor' && seg[3] === 'proposals' && req.method === 'POST') {
            if (!cfg.studioManualEdit) return json(res, 403, { error: 'Sửa tay đang tắt; bật STUDIO_MANUAL_EDIT=1 sau khi nghiệm thu.' });
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy thử lại sau.', code: 'VIDEO_BUSY' });
            return json(res, 200, await editor.createProposal(id, await readBody(req)));
          }
          if (seg[2] === 'editor' && seg[3] === 'proposals' && seg[4] && seg[5] === 'apply' && req.method === 'POST') {
            if (!cfg.studioManualEdit) return json(res, 403, { error: 'Sửa tay đang tắt; bật STUDIO_MANUAL_EDIT=1 sau khi nghiệm thu.' });
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy thử lại sau.', code: 'VIDEO_BUSY' });
            return json(res, 200, await editor.applyProposal(id, seg[4], await readBody(req)));
          }
          if (seg[2] === 'editor' && seg[3] === 'history' && req.method === 'POST') {
            if (!cfg.studioManualEdit) return json(res, 403, { error: 'Sửa tay đang tắt; bật STUDIO_MANUAL_EDIT=1 sau khi nghiệm thu.' });
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy thử lại sau.', code: 'VIDEO_BUSY' });
            const result = await editor.history(id, await readBody(req));
            return json(res, 200, result);
          }
          if (seg[2] === 'editor' && seg[3] === 'protection' && req.method === 'POST') {
            if (!cfg.studioManualEdit) return json(res, 403, { error: 'Sửa tay đang tắt; bật STUDIO_MANUAL_EDIT=1 sau khi nghiệm thu.' });
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy thử lại sau.', code: 'VIDEO_BUSY' });
            return json(res, 200, await editor.clearProtection(id, await readBody(req)));
          }
          if (seg[2] === 'editor' && seg[3] === 'assets' && req.method === 'POST') {
            if (!cfg.studioManualEdit) return json(res, 403, { error: 'Sửa tay đang tắt; bật STUDIO_MANUAL_EDIT=1 sau khi nghiệm thu.' });
            if (running.has(id)) return json(res, 409, { error: 'Video đang chạy; hãy thử lại sau.', code: 'VIDEO_BUSY' });
            return json(res, 201, await editor.uploadAsset(id, await readBody(req)));
          }
          if (seg[2] === 'events') {
            res.writeHead(200, {
              'content-type': 'text/event-stream',
              'cache-control': 'no-cache, no-transform',
              'x-accel-buffering': 'no',
              connection: 'keep-alive',
            });
            res.flushHeaders?.();
            const set = clients.get(id) || new Set(); set.add(res); clients.set(id, set);
            safeSseWrite(res, ': connected\n\n', set);
            for (const ev of buffers.get(id) || []) safeSseWrite(res, `data: ${JSON.stringify({ ...ev, replay: true })}\n\n`, set);
            /* SNAPSHOT SAU KHI REPLAY, không phải trước: client dùng lịch sử để dựng lại các mảng
               (chat, actions, log), còn đây là sự thật HIỆN TẠI — job nào đang chạy, agent vừa báo
               stage gì — và nó ghi đè lên suy đoán từ vòng đệm. Nhờ thế F5 giữa một build vẫn hiện
               đúng "đang chạy · đang ở bước nào" thay vì trang trống "chưa mở project". */
            safeSseWrite(res, `data: ${JSON.stringify({ id, type: 'state', running: running.get(id) || null, stage: live.get(id) || null })}\n\n`, set);
            const prevOt = orphanTimers.get(id);
            if (prevOt) { clearTimeout(prevOt); orphanTimers.delete(id); }
            const orphanCancelMs = Math.max(6000, Number(process.env.ORPHAN_CANCEL_MS) || 45000);
            const ping = setInterval(() => {
              if (!safeSseWrite(res, ': ping\n\n', set)) clearInterval(ping);
            }, 15000);
            ping.unref?.();
            req.on('close', () => {
              clearInterval(ping);
              set.delete(res);
              if (set.size === 0 && running.has(id)) {
                const prev = orphanTimers.get(id);
                if (prev) clearTimeout(prev);
                const timer = setTimeout(() => {
                  orphanTimers.delete(id);
                  if ((clients.get(id)?.size || 0) === 0 && running.has(id)) {
                    agent.log(id, 'Ứng dụng đã đóng kết nối — tự động dừng tiến trình đang chạy.');
                    aiQueue.cancel(id);
                    renderQueue.cancel(id);
                    agent.cancel(id);
                  }
                }, orphanCancelMs);
                timer.unref?.();
                orphanTimers.set(id, timer);
              }
            });
            return;
          }
          if (req.method === 'POST') {
            if (seg[2] === 'cancel') {
              const cancelledAi = aiQueue.cancel(id);
              const cancelledRender = renderQueue.cancel(id);
              const cancelledAgent = agent.cancel(id); // cooperative: dừng sau bước hiện tại, không giết tiến trình
              const cancelledFromQueue = Boolean(cancelledAi || cancelledRender);
              if (cancelledFromQueue && !cancelledAgent) {
                if (fs.existsSync(agent.metaPath(id))) {
                  const curMeta = agent.meta(id);
                  if (curMeta.status === 'running') {
                    const nextStatus = fs.existsSync(path.join(agent.dir(id), 'storyboard.json')) ? 'ready' : 'idle';
                    agent.saveMeta(id, { status: nextStatus, error: null });
                  }
                }
                agent.log(id, 'Đã hủy khỏi hàng đợi theo yêu cầu.');
                bus({ id, type: 'cancelled', reason: 'Đã hủy khỏi hàng đợi theo yêu cầu' });
              }
              return json(res, 200, {
                cancelling: Boolean(cancelledAgent || cancelledFromQueue),
                cancelledFromQueue,
              });
            }
            const b = await readBody(req);
            if (seg[2] === 'edit') {
              if (seg[3] === 'cancel-pending') {
                const current = agent.meta(id);
                const budget = current.editBudget;
                const patch = {
                  ...(current.status === 'error' ? { status: 'ready', error: null } : {}),
                  editBudget: budget ? {
                    ...budget,
                    pending: null,
                    lastOutputExceeded: false,
                    lastReservationExceeded: false,
                    lastOutputTokens: null,
                    lastOutputLimit: null
                  } : null
                };
                agent.saveMeta(id, patch);
                return json(res, 200, { ok: true });
              }
              if (!String(b.instruction || '').trim()) return json(res, 400, { error: 'Thiếu instruction' });
              if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy' });
              const scope = b.scope || { kind: 'project' };
              if (scope.kind === 'scene') {
                if (!cfg.sceneEditScopedEnabled) return json(res, 403, { error: 'Sửa cảnh theo ngân sách đang tắt; bật SCENE_EDIT_SCOPED_ENABLED=1 để thử nghiệm.' });
                const file = path.join(agent.dir(id), 'storyboard.json');
                if (!fs.existsSync(file)) return json(res, 409, { error: 'Video chưa có cảnh để chọn' });
                const raw = fs.readFileSync(file), sb = JSON.parse(raw), hash = createHash('sha256').update(raw).digest('hex');
                if (!Number.isInteger(scope.sceneIndex) || scope.sceneIndex < 0 || scope.sceneIndex >= sb.scenes.length || (scope.hash && scope.hash !== hash))
                  return json(res, 409, { error: 'Kịch bản đã thay đổi; chọn lại cảnh rồi gửi yêu cầu.' });
              }
              const options = { scope, extraTokens: Number(b.extraTokens ?? 0) };
              if (seg[3] === 'preflight') return json(res, 200, agent.preflightEdit(id, String(b.instruction).trim(), options));
              const estimate = agent.preflightEdit(id, String(b.instruction).trim(), options);
              if (estimate.status !== 'ready') return json(res, 200, estimate);
              job(id, 'edit', () => aiQueue.enqueue({
                id,
                userId: localUserId,
                stage: 'edit',
                run: async () => agent.edit(id, String(b.instruction).trim(), { ...options, recordChat: true }),
              }));
              return json(res, 202, { id, status: 'started', preflight: estimate });
            }
            if (seg[2] === 'tts') {
              if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy — đợi xong lượt hiện tại rồi đổi giọng đọc.' });
              const parsedTts = parseTtsPatchRequest(b);
              applyProjectTtsPatch(id, b, parsedTts);
              const updated = agent.meta(id);
              return json(res, 200, { ok: true, tts: updated.tts || null, noTts: !!updated.noTts, language: updated.language || 'vi' });
            }
            if (seg[2] === 'rebuild') {
              if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy' });
              const parsedTts = parseTtsPatchRequest(b);
              applyProjectTtsPatch(id, b, parsedTts);
              job(id, 'rebuild', () => aiQueue.enqueue({
                id,
                userId: localUserId,
                stage: 'rebuild',
                run: async () => agent.generate(id, { from: b.from === 'code' ? 'code' : 'tts' }),
              }));
              return json(res, 202, { id });
            }
            if (seg[2] === 'resume') {
              if (running.has(id)) return json(res, 409, { error: 'Agent đang chạy' });
              const parsedTts = parseTtsPatchRequest(b);
              const from = ['storyboard', 'tts', 'code', 'validate'].includes(b.from) ? b.from
                : agent.resumeFrom(id);
              applyProjectTtsPatch(id, b, parsedTts);
              agent.saveMeta(id, { awaiting: null, status: 'running', interrupted: null, error: null });
              job(id, 'resume', () => aiQueue.enqueue({
                id,
                userId: localUserId,
                stage: 'resume',
                run: async () => agent.generatePipeline(id, { from }),
              }));
              return json(res, 202, { id, from });
            }
            if (seg[2] === 'open-folder') {
              if (!localDirect) return json(res, 403, { error: 'Chỉ khả dụng trên ứng dụng Desktop cục bộ.' });
              const exp = resolveOrSyncExportedMp4(cfg, agent, id);
              if (process.platform === 'win32') {
                const args = exp.exists ? [`/select,${exp.filePath}`] : [exp.dir];
                spawn('explorer.exe', args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
              } else if (process.platform === 'darwin') {
                spawn('open', exp.exists ? ['-R', exp.filePath] : [exp.dir], { detached: true, stdio: 'ignore' }).unref();
              } else {
                spawn('xdg-open', [exp.dir], { detached: true, stdio: 'ignore' }).unref();
              }
              return json(res, 200, { opened: exp.exists ? exp.filePath : exp.dir, hasMp4: exp.exists, exportsDir: exp.dir });
            }
            if (seg[2] === 'open-mp4') {
              if (!localDirect) return json(res, 403, { error: 'Chỉ khả dụng trên ứng dụng Desktop cục bộ.' });
              const exp = resolveOrSyncExportedMp4(cfg, agent, id);
              if (!exp.exists) return json(res, 404, { error: 'Chưa có file MP4 — hãy xuất MP4 trước.' });
              if (process.platform === 'win32') {
                spawn('explorer.exe', [exp.filePath], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
              } else if (process.platform === 'darwin') {
                spawn('open', [exp.filePath], { detached: true, stdio: 'ignore' }).unref();
              } else {
                spawn('xdg-open', [exp.filePath], { detached: true, stdio: 'ignore' }).unref();
              }
              return json(res, 200, { ok: true, opened: exp.filePath, exportsDir: exp.dir, url: `/projects/${encodeURIComponent(id)}/out.mp4` });
            }
            if (seg[2] === 'render') {
              checkRateLimit(renderRateMap, ip, 30, 60_000, 'Quá nhiều yêu cầu xuất MP4. Vui lòng đợi rồi thử lại.');
              const requestedSize = b.size;
              const fmt = FORMATS[requestedSize];
              const target = getFormat(agent.meta(id).format);
              const scale = requestedSize === '720p' ? 720 / Math.min(target.w, target.h) : 1;
              const dims = fmt ? { width: fmt.w, height: fmt.h } : requestedSize === '1080p' || requestedSize === '720p' ? { width: Math.round(target.w * scale / 2) * 2, height: Math.round(target.h * scale / 2) * 2 } : {};
              const qualityKey = b.quality || 'smooth';
              const quality = { draft: { fps: 30, samples: 1 }, smooth: { fps: 60, samples: 1 }, studio: { fps: 60, samples: 4, shutter: .5 } }[qualityKey];
              if (!quality) return json(res, 400, { error: 'Chất lượng xuất không hợp lệ' });
              const applyWatermark = b.watermark != null ? !!b.watermark : false;
              job(id, 'render', () => renderQueue.enqueue({
                id,
                userId: localUserId,
                run: async () => {
                  const resRender = await agent.render(id, { ...dims, ...quality, force: !!b.force, watermark: applyWatermark });
                  if (process.env.KEEP_RENDER_TEMP !== '1') {
                    const mixWav = path.join(agent.dir(id), 'mix.wav');
                    try { if (fs.existsSync(mixWav)) fs.unlinkSync(mixWav); } catch { /* ignore */ }
                  }
                  return resRender;
                },
              }));
              return json(res, 202, { id, watermark: applyWatermark, resolution: requestedSize || 'default' });
            }
          }
        }
        return json(res, 404, { error: 'Không có API này' });
      }
      const logoManMatch = /^\/projects\/([^/]+)\/logos\/manifest\.json$/.exec(url.pathname);
      if (logoManMatch && (req.method === 'GET' || req.method === 'HEAD')) {
        let pid = '';
        try { pid = decodeURIComponent(logoManMatch[1]); } catch { pid = logoManMatch[1]; }
        if (pid && fs.existsSync(agent.metaPath(pid))) {
          await ensureProjectSvglLogos(agent.dir(pid), {
            rootDir: cfg.root,
            brief: agent.meta(pid)?.brief || '',
          }).catch(() => null);
        }
      }
      const editorAudioMatch = /^\/projects\/([^/]+)\/editor-audio\.json$/.exec(url.pathname);
      if (editorAudioMatch && (req.method === 'GET' || req.method === 'HEAD')) {
        let pid = '';
        try { pid = decodeURIComponent(editorAudioMatch[1]); } catch { pid = editorAudioMatch[1]; }
        if (pid && fs.existsSync(agent.metaPath(pid))) {
          const audioFile = path.join(agent.dir(pid), 'editor-audio.json');
          if (!fs.existsSync(audioFile)) {
            if (req.method === 'HEAD') {
              res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
              res.end();
              return;
            }
            return json(res, 200, { music: 1, sfx: 1, vo: 1 });
          }
        }
      }
      if (!staticRoutes(cfg, req, res, url)) { res.writeHead(404); res.end('Not found'); }
    } catch (e) { if (!res.headersSent) json(res, e.status || 500, { error: e.message, ...(e.code ? { code: e.code } : {}), ...(e.requiredPlan ? { requiredPlan: e.requiredPlan } : {}), ...(e.issues ? { issues: e.issues } : {}) }); else res.end(); }
  });
  srv.keepAliveTimeout = 65_000;
  srv.headersTimeout = 66_000;
  srv.requestTimeout = 0;
  const diskCleanupTimer = setInterval(() => {
    try { pruneStaleVoStaging(cfg); } catch { /* ignore */ }
  }, 15 * 60_000);
  diskCleanupTimer.unref?.();
  await new Promise((ok, no) => { srv.once('error', no); srv.listen(cfg.port, cfg.host, ok); });
  const port = srv.address().port;
  agent.base = `http://127.0.0.1:${port}`;
  const ff = spawnSync(cfg.ffmpeg || 'ffmpeg', ['-version'], { windowsHide: true });
  const ffWarn = ff.error ? '\n  ⚠ ffmpeg không tìm thấy — "Xuất MP4" sẽ thất bại. Cài ffmpeg hoặc đặt FFMPEG_PATH trong .env.\n' : '';
  console.log(`\nMotion Agent đang chạy: http://localhost:${port}\n  LLM:     ${cfg.router.url}\n  TTS:     ${cfg.tts.url}\n  Dự án lưu ở: ${cfg.projectsDir}\n${ffWarn}`);
  srv.agent = agent;
  srv.aiQueue = aiQueue;
  srv.renderQueue = renderQueue;
  srv.on('close', () => {
    clearInterval(diskCleanupTimer);
    for (const pending of [...pendingCaptureRequests.values()]) {
      try { pending.resolve({ sources: [], assets: [], warnings: ['Server shutdown'], fallbackToServer: true }); } catch {}
    }
    for (const set of desktopCaptureClients.values()) {
      for (const r of set) { try { r.end(); } catch {} }
    }
    desktopCaptureClients.clear();
  });
  return srv;
}
