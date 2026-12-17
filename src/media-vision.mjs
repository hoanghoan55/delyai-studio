import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chat, extractJson, resolveModelFor } from './llm.mjs';
import { normalizeVisualAssetMetadata, unitRect } from './visual-asset-metadata.mjs';
import { reprobeProjectMedia } from './research.mjs';
import { planMediaShot } from './media-shot-plan.mjs';

const inflightVision = new Map();

function writeJsonAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
    fs.renameSync(tmp, filePath);
  } finally {
    if (fs.existsSync(tmp)) {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }
}

const VALID_ROLES = ['logo', 'photo', 'screenshot', 'screen-recording', 'footage'];
const VALID_TREATMENTS = ['device-browser', 'device-phone', 'perspective-3d', 'editorial', 'fullbleed', 'comparison'];
const VALID_ANCHOR_KINDS = ['heading', 'cta', 'tab', 'code', 'panel', 'metric', 'region'];
const VALID_ANCHOR_EFFECTS = ['camera-zoom', 'spotlight-popout', 'cursor-click', 'callout'];

const clamp01 = n => Math.max(0, Math.min(1, Number.isFinite(+n) ? +n : 0));
const evenDim = n => Math.max(120, Math.round(n / 2) * 2);
const cleanText = (s, n = 400) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function safeResolveAsset(projectDir, relFile) {
  const root = fs.realpathSync(projectDir);
  const full = fs.realpathSync(path.resolve(root, relFile));
  if (!full.startsWith(root + path.sep) || !fs.statSync(full).isFile()) {
    throw new Error('Asset file is outside project directory');
  }
  return full;
}

function clampRect(r) {
  if (!r || typeof r !== 'object') return null;
  let x = clamp01(r.x), y = clamp01(r.y), w = +r.w, h = +r.h;
  if (![w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  if (x + w > 1) w = Math.max(0.02, 1 - x);
  if (y + h > 1) h = Math.max(0.02, 1 - y);
  const out = { x: +x.toFixed(4), y: +y.toFixed(4), w: +Math.min(1 - x, w).toFixed(4), h: +Math.min(1 - y, h).toFixed(4) };
  return unitRect(out) ? out : null;
}

/**
 * Probe real visual scene/state transitions in a video clip via ffmpeg scene-change filter.
 * Returns up to 6 distinct change timestamps (in seconds) inside [0.12, dur - 0.15].
 */
export function detectVideoSceneTimestamps(fullPath, dur, { ffmpeg = 'ffmpeg', threshold = 0.06 } = {}) {
  if (!(dur >= 1.2) || !fullPath) return [];
  try {
    const sc = Math.max(0.02, Math.min(0.45, Number(threshold) || 0.06));
    const res = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'info', '-i', fullPath, '-vf', `scale=160:-2,select=gt(scene\\,${sc}),showinfo`, '-an', '-f', 'null', '-'],
      { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }
    );
    const logText = `${res.stderr?.toString() || ''}\n${res.stdout?.toString() || ''}`;
    const minT = Math.min(0.15, dur * 0.05);
    const maxT = Math.max(minT + 0.1, dur - 0.15);
    const minGap = Math.max(0.26, dur * 0.065);
    const picks = [];
    for (const m of logText.matchAll(/pts_time:\s*([0-9]+(?:\.[0-9]+)?)/g)) {
      const t = +Number(m[1]).toFixed(2);
      if (!Number.isFinite(t) || t < minT || t > maxT) continue;
      if (!picks.length || t - picks[picks.length - 1] >= minGap) {
        picks.push(t);
        if (picks.length >= 6) break;
      }
    }
    return picks;
  } catch {
    return [];
  }
}

function mergeSceneTimestampsWithUniform(baseTimestamps, sceneChanges, dur) {
  if (!Array.isArray(sceneChanges) || !sceneChanges.length) return baseTimestamps;
  const slots = [...baseTimestamps];
  const minDiff = Math.max(0.12, dur * 0.03);
  for (const scT of sceneChanges) {
    // Shift slightly (+0.08s) after the transition frame so the newly opened UI state is fully settled
    const settled = +Math.min(Math.max(0, dur - 0.15), scT + 0.08).toFixed(2);
    if (slots.some(x => Math.abs(x - settled) < minDiff)) continue;
    // Find nearest interior slot (indices 1..6) to replace with the real scene transition
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 1; i < slots.length - 1; i++) {
      const dist = Math.abs(slots[i] - settled);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 1) slots[bestIdx] = settled;
  }
  slots.sort((a, b) => a - b);
  for (let i = 1; i < slots.length; i++) {
    if (slots[i] <= slots[i - 1]) {
      slots[i] = +Math.min(dur - 0.05, slots[i - 1] + 0.08).toFixed(2);
    }
  }
  return slots;
}

/**
 * Extract a lightweight JPEG (single image or 4x2 contact sheet with aspect preservation for videos)
 * so Vision inspection can read real visual structure and timings in a single call.
 */
export function extractMediaPreviewFrames(projectDir, asset, { ffmpeg = 'ffmpeg' } = {}) {
  if (!asset?.file) throw new Error('Asset missing file path');
  const fullPath = safeResolveAsset(projectDir, asset.file);

  if (asset.kind === 'image') {
    const res = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-i', fullPath, '-vf', "scale='min(1024,iw)':-2:force_original_aspect_ratio=decrease", '-frames:v', '1', '-q:v', '4', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'],
      { timeout: 12000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }
    );
    if (res.status === 0 && res.stdout?.length) {
      return { mode: 'image', mime: 'image/jpeg', base64: res.stdout.toString('base64'), timestamps: [], sceneChanges: [] };
    }
    const ext = path.extname(fullPath).toLowerCase();
    const stat = fs.statSync(fullPath);
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext) && stat.size <= 1.5 * 1024 * 1024) {
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { mode: 'image', mime, base64: fs.readFileSync(fullPath).toString('base64'), timestamps: [], sceneChanges: [] };
    }
    throw new Error('Không đọc được ảnh preview qua ffmpeg: ' + (res.stderr?.toString() || 'decode failed').slice(0, 200));
  }

  if (asset.kind === 'video') {
    const dur = Math.max(0.5, Number(asset.duration) || 5);
    const ratios = [0.08, 0.25, 0.42, 0.58, 0.75, 0.91];
    const timestamps = ratios.map(r => +Math.max(0, Math.min(dur - 0.15, dur * r)).toFixed(2));
    const sw = Math.max(64, Number(asset.width) || 1280);
    const sh = Math.max(64, Number(asset.height) || 720);
    const aspect = sw / sh;
    const cellW = aspect >= 1 ? 360 : evenDim(360 * aspect);
    const cellH = aspect >= 1 ? evenDim(360 / aspect) : 360;
    const rate = +(6 / Math.max(0.8, dur)).toFixed(4);
    const filter = `fps=${rate},scale=${cellW}:${cellH}:flags=lanczos,tile=3x2:padding=4:color=black`;
    const res = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-i', fullPath, '-vf', filter, '-an', '-frames:v', '1', '-q:v', '4', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'],
      { timeout: 15000, windowsHide: true, maxBuffer: 12 * 1024 * 1024 }
    );
    if (res.status === 0 && res.stdout?.length) {
      return { mode: 'video-grid-3x2', mime: 'image/jpeg', base64: res.stdout.toString('base64'), timestamps, sceneChanges: [] };
    }
    const midSec = +Math.max(0, Math.min(dur - 0.15, dur * 0.35)).toFixed(2);
    const fb = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-ss', String(midSec), '-i', fullPath, '-frames:v', '1', '-vf', `scale='min(960,iw)':-2:force_original_aspect_ratio=decrease`, '-an', '-q:v', '4', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'],
      { timeout: 10000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }
    );
    if (fb.status === 0 && fb.stdout?.length) {
      return { mode: 'image', mime: 'image/jpeg', base64: fb.stdout.toString('base64'), timestamps: [midSec], sceneChanges: [] };
    }
    const errTxt = (res.stderr?.toString() || fb.stderr?.toString() || 'ffmpeg failed').replace(/\s+/g, ' ').trim().slice(0, 200);
    throw new Error('Không trích xuất được keyframe video demo: ' + errTxt);
  }

  throw new Error(`Không hỗ trợ phân tích Vision cho loại ${asset.kind}`);
}

export function extractVisionJson(rawText, options = null) {
  try {
    const parsed = extractJson(rawText, options);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (err) {
    if (err?.code === 'JSON_TRUNCATED') {
      throw Object.assign(new Error('Vision JSON bị cắt cụt do chạm giới hạn token đầu ra'), { code: 'JSON_TRUNCATED' });
    }
    /* fall through to localized error */
  }
  throw new Error('Vision không trả về JSON hợp lệ');
}

export function parseMediaVisionResult(rawText, asset = {}, options = null) {
  const parsed = extractVisionJson(rawText, options);
  const dur = asset.kind === 'video' ? Math.max(0.5, Number(asset.duration) || 5) : null;
  const summary = cleanText(parsed.summary || parsed.description, 380);
  const subject = cleanText(parsed.subject || parsed.focalEntity, 110);

  let role = VALID_ROLES.includes(parsed.role) ? parsed.role : null;
  if (!role && parsed.role === 'product-photo') role = 'photo';
  if (!role) role = asset.kind === 'video' ? (parsed.isUi ? 'screen-recording' : 'footage') : (parsed.isUi ? 'screenshot' : asset.role || 'photo');

  let focalPoint = null;
  if (parsed.focalPoint && Number.isFinite(+parsed.focalPoint.x) && Number.isFinite(+parsed.focalPoint.y)) {
    focalPoint = { x: +clamp01(parsed.focalPoint.x).toFixed(3), y: +clamp01(parsed.focalPoint.y).toFixed(3) };
  }

  const anchors = [];
  if (asset.kind !== 'video' && Array.isArray(parsed.anchors)) {
    for (let i = 0; i < Math.min(6, parsed.anchors.length); i++) {
      const a = parsed.anchors[i];
      const rect = clampRect(a?.rect);
      if (!rect) continue;
      const effect = VALID_ANCHOR_EFFECTS.includes(a.effect) ? a.effect : undefined;
      const at = dur && Number.isFinite(+a.at) && +a.at >= 0 ? +Math.min(dur, +a.at).toFixed(2) : undefined;
      const zoom = Number.isFinite(+a.zoom) && +a.zoom >= 1.05 && +a.zoom <= 2.2 ? +(+a.zoom).toFixed(2) : undefined;
      anchors.push({
        id: cleanText(a.id || `focus-${anchors.length + 1}`, 48).replace(/[^\w-]+/g, '-') || `focus-${anchors.length + 1}`,
        kind: VALID_ANCHOR_KINDS.includes(a.kind) ? a.kind : 'region',
        label: cleanText(a.label, 110) || 'Vùng nổi bật',
        rect,
        ...(effect ? { effect } : {}),
        ...(at !== undefined ? { at } : {}),
        ...(zoom !== undefined ? { zoom } : {}),
      });
    }
  }

  const segments = [];
  if (dur && Array.isArray(parsed.segments)) {
    for (let i = 0; i < Math.min(8, parsed.segments.length); i++) {
      const s = parsed.segments[i];
      const from = Math.max(0, Math.min(dur - 0.3, Number(s?.from)));
      const to = Math.max(from + 0.3, Math.min(dur, Number(s?.to)));
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
      const rect = clampRect(s?.rect);
      segments.push({
        id: cleanText(s.id || `seg-${segments.length + 1}`, 48).replace(/[^\w-]+/g, '-') || `seg-${segments.length + 1}`,
        from: +from.toFixed(2),
        to: +to.toFixed(2),
        label: cleanText(s.label, 120) || `Đoạn ${segments.length + 1}`,
        ...(s.action ? { action: cleanText(s.action, 120) } : {}),
        ...(Number.isFinite(+s.suggestedRate) ? { suggestedRate: +Math.min(4, Math.max(0.5, +s.suggestedRate)).toFixed(2) } : {}),
        ...(rect ? { rect } : {}),
      });
    }
  }

  const suggestedTreatment = VALID_TREATMENTS.includes(parsed.suggestedTreatment) ? parsed.suggestedTreatment : null;
  const tags = Array.isArray(parsed.tags)
    ? parsed.tags.map(t => cleanText(t, 40).toLowerCase()).filter(Boolean).slice(0, 8)
    : [];

  const usable = parsed.usable === false ? false : true;
  const quality = ['good', 'fair', 'poor'].includes(parsed.quality) ? parsed.quality : null;

  return {
    summary,
    subject,
    role,
    usable,
    quality,
    focalPoint,
    focalRect: anchors[0]?.rect || null,
    anchors,
    segments,
    suggestedTreatment,
    tags,
  };
}

export async function analyzeVisualAsset(cfg, projectDir, asset, { chatFn = chat, extractFn = extractMediaPreviewFrames, ffmpeg = 'ffmpeg', signal = null } = {}) {
  const preview = extractFn(projectDir, asset, { ffmpeg });
  const userHint = asset.userNote ? `\nGhi chú của người dùng cho tư liệu này: "${asset.userNote}"` : '';
  const sceneHint = Array.isArray(preview.sceneChanges) && preview.sceneChanges.length
    ? ` Mốc chuyển giao diện phát hiện được: ${preview.sceneChanges.map(t => t + 's').join(', ')}.`
    : '';
  const durInfo = asset.kind === 'video'
    ? `\nĐây là lưới trích xuất ${preview.timestamps.length} khung hình từ video dài ${asset.duration || '?'}s (${asset.width || '?'}x${asset.height || '?'}): theo thứ tự thời gian = ${preview.timestamps.map(t => t + 's').join(', ')}.${sceneHint} Video sẽ được trình chiếu sạch (KHÔNG vẽ đè tương tác lên mặt video); hãy tóm tắt đúng thông tin nhìn thấy trong video và chia "segments" rõ ràng theo diễn biến.`
    : `\nĐây là ảnh ${asset.width || '?'}x${asset.height || '?'}.`;

  const prompt = `Phân tích tư liệu ${asset.kind === 'video' ? 'video demo' : 'ảnh'} để AI dựng video motion graphics sử dụng chính xác.${durInfo}${userHint}

Trả về DUY NHẤT một JSON object hợp lệ (không markdown thừa):
{
  "summary": "<mô tả ngắn gọn nội dung thật nhìn thấy bằng tiếng Việt, <=180 ký tự>",
  "subject": "<chủ thể/giao diện chính>",
  "role": "${asset.kind === 'video' ? 'screen-recording|footage' : 'screenshot|photo|logo'}",
  "usable": true,
  "quality": "good|fair|poor",
  "focalPoint": {"x": 0.5, "y": 0.5},
  "suggestedTreatment": "device-browser|device-phone|perspective-3d|editorial|fullbleed",
  "tags": ["<từ khóa 1>", "<từ khóa 2>"]${asset.kind === 'video' ? `,
  "segments": [
    {"id": "seg-1", "from": 0, "to": 3.5, "label": "<thông tin/diễn biến chính xuất hiện trong đoạn này>", "suggestedRate": 1.0}
  ]` : `,
  "anchors": [
    {"id": "focus-1", "kind": "cta|panel|code|metric|heading|region", "label": "<tên vùng thông tin quan trọng nhìn thấy trong ảnh>", "effect": "camera-zoom|spotlight-popout|cursor-click|callout", "rect": {"x": 0.1, "y": 0.1, "w": 0.4, "h": 0.3}}
  ]`}
}
Lưu ý:
- Đặt "usable": false nếu đây là ảnh chụp màn hình lỗi (404/500), tường đăng nhập/captcha, bảng cookie che hết nội dung, hoặc ảnh trống/mờ/vỡ hạt đến mức không đọc được nội dung khi chiếu toàn khung.
- "quality": đánh giá độ nét/bố cục/watermark — good (nét, sạch), fair (dùng được nhưng có lỗi nhỏ), poor (mờ, vỡ hạt, watermark lớn hoặc bố cục rối).
- Tọa độ x, y, w, h chuẩn hóa 0..1 bên trong khung hình thật (không bị x+w>1 hay y+h>1).${asset.kind === 'video' ? '' : '\n- Chỉ gắn anchors vào vùng thông tin/số liệu/nội dung chính thật sự quan trọng trong ảnh (tối đa 3–4 vùng), BỎ QUA thanh navigation bar rác ở mép trên (như Toggle navigation, Sign in, Homepage).' }
- Với video quay thao tác dài/chậm (chờ loading, gõ nhiều), gợi ý suggestedRate từ 1.5 tới 3.0 để video mạch lạc hơn.
- Không bịa số liệu hay tính năng không thấy trong hình.`;

  const model = await resolveModelFor(cfg, 'critic');
  const visionMaxTokens = Math.min(Math.max(1, Number(cfg.router?.maxTokens) || 64000), 64000);
  const res = await chatFn(cfg, {
    model,
    maxTokens: visionMaxTokens,
    reasoningEffort: 'low',
    retries: 1,
    callTimeoutMs: 45000,
    signal,
    messages: [
      { role: 'system', content: 'Bạn là chuyên gia phân tích hình ảnh & UX demo cho sản xuất video. Chỉ trả JSON chuẩn xác.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${preview.mime};base64,${preview.base64}` } },
        ],
      },
    ],
  });

  return parseMediaVisionResult(res.text, asset, { finishReason: res.finish });
}

function readManifestRaw(projectDir) {
  const file = path.join(projectDir, 'visual-assets.json');
  if (!fs.existsSync(file)) return { file, original: {}, assets: [] };
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    file,
    original: Array.isArray(parsed) ? {} : parsed,
    assets: Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.assets) ? parsed.assets : []),
  };
}

function buildCombinedDescription(asset, nextNote, nextSummary) {
  const note = cleanText(nextNote ?? asset.userNote, 180);
  const sum = cleanText(nextSummary ?? asset.vision?.summary, 240);
  if (note && sum) return `${note} — ${sum}`.slice(0, 400);
  if (note) return `Ghi chú người dùng: ${note}`.slice(0, 400);
  if (sum) return sum.slice(0, 400);
  return asset.description || '';
}

export function updateProjectMediaMetadata(projectDir, assetId, patch = {}) {
  const { file, original, assets } = readManifestRaw(projectDir);
  const idx = assets.findIndex(a => a && a.id === assetId);
  if (idx < 0) {
    const err = new Error('Không tìm thấy tư liệu cần cập nhật.');
    err.status = 404;
    throw err;
  }
  const current = assets[idx];
  const candidate = { ...current };
  for (const key of ['userNote', 'role', 'anchors', 'focalPoint', 'focalRect', 'clipRange', 'segments', 'preferredTreatment', 'compareWith']) {
    if (key in patch) {
      if (patch[key] == null || patch[key] === '' || (key === 'compareWith' && !patch[key]?.assetId && typeof patch[key] !== 'string')) delete candidate[key];
      else candidate[key] = patch[key];
    }
  }
  const isLogoRole = candidate.role === 'logo';
  const checked = normalizeVisualAssetMetadata(isLogoRole ? { ...candidate, role: 'photo' } : candidate);
  if (checked.warnings.length) {
    const err = new Error('Dữ liệu tư liệu không hợp lệ: ' + checked.warnings.join('; '));
    err.status = 400;
    throw err;
  }

  // Validate clipRange against real clip duration when available
  if (candidate.clipRange && current.kind === 'video' && Number(current.duration) > 0) {
    const dur = Number(current.duration);
    if (Number.isFinite(candidate.clipRange.in) && candidate.clipRange.in >= dur) {
      throw Object.assign(new Error('Điểm bắt đầu vượt quá độ dài video'), { status: 400 });
    }
    if (Number.isFinite(candidate.clipRange.out) && candidate.clipRange.out > dur + 0.05) {
      candidate.clipRange = { ...candidate.clipRange, out: +dur.toFixed(2) };
    }
  }

  const next = {
    ...current,
    ...checked.metadata,
    ...(isLogoRole ? { role: 'logo' } : {}),
  };
  for (const key of ['userNote', 'clipRange', 'segments', 'preferredTreatment', 'focalRect', 'focalPoint', 'compareWith']) {
    if (key in patch && (patch[key] == null || patch[key] === '' || (key === 'compareWith' && !patch[key]?.assetId && typeof patch[key] !== 'string'))) delete next[key];
  }
  if ('anchors' in patch && (!Array.isArray(patch.anchors) || !patch.anchors.length)) {
    delete next.anchors;
  }
  next.description = buildCombinedDescription(next);

  const nextAssets = [...assets];
  nextAssets[idx] = next;
  writeJsonAtomic(file, { ...original, assets: nextAssets });
  return next;
}

/**
 * Sync updated media metadata (clipRange, anchors, focalRect, role, preferredTreatment)
 * back into storyboard.json scenes that already reference this asset.
 */
export function syncAssetToStoryboard(projectDir, updatedAsset, { aspect = 16 / 9 } = {}) {
  if (!projectDir || !updatedAsset?.id) return { usedInScenes: [], syncedScenes: 0 };
  const sbPath = path.join(projectDir, 'storyboard.json');
  const tlPath = path.join(projectDir, 'timeline.json');
  const projPath = path.join(projectDir, 'project.js');
  const assetId = updatedAsset.id;

  const usedSet = new Set();
  let syncedScenes = 0;

  if (fs.existsSync(sbPath)) {
    try {
      const sb = JSON.parse(fs.readFileSync(sbPath, 'utf8'));
      let tl = null;
      if (fs.existsSync(tlPath)) {
        try { tl = JSON.parse(fs.readFileSync(tlPath, 'utf8')); } catch { tl = null; }
      }
      const scenes = Array.isArray(sb?.scenes) ? sb.scenes : [];
      let changed = false;
      for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i];
        if (!sc || typeof sc !== 'object') continue;
        const rep = sc.render_plan?.representation && typeof sc.render_plan.representation === 'object'
          ? sc.render_plan.representation
          : null;
        const matchesScene = Boolean(
          rep?.assetId === assetId
          || rep?.mediaShot?.assetId === assetId
          || sc.render_plan?.mediaShot?.assetId === assetId
          || sc.mediaShot?.assetId === assetId
          || (Array.isArray(sc.mediaIds) && sc.mediaIds.includes(assetId))
        );
        if (!matchesScene) continue;
        usedSet.add(i + 1);
        const shotDuration = Math.max(0.2, Number(tl?.scenes?.[i]?.dur) || Number(sc.dur) || 5);
        const lineTexts = Array.isArray(sc.lines) ? sc.lines.map(l => l?.say || l?.text || '').join(' ') : '';
        const text = [sc.name, sc.visual, lineTexts].filter(Boolean).join(' ');
        const nextShot = planMediaShot(sc.render_plan || sc, { asset: updatedAsset, shotDuration, aspect, text });
        if (nextShot) {
          if (rep) {
            rep.mediaShot = nextShot;
            changed = true;
          }
          if (sc.mediaShot && typeof sc.mediaShot === 'object') {
            sc.mediaShot = nextShot;
            changed = true;
          }
          if (sc.render_plan?.mediaShot && typeof sc.render_plan.mediaShot === 'object') {
            sc.render_plan.mediaShot = nextShot;
            changed = true;
          }
          syncedScenes++;
        }
      }
      if (Array.isArray(sb?.visualAssets)) {
        const vaIdx = sb.visualAssets.findIndex(a => a && a.id === assetId);
        if (vaIdx >= 0) {
          sb.visualAssets[vaIdx] = updatedAsset;
          changed = true;
        }
      }
      if (changed) writeJsonAtomic(sbPath, sb);
    } catch { /* ignore malformed storyboard */ }
  }

  if (usedSet.size === 0 && updatedAsset.file && fs.existsSync(projPath)) {
    try {
      const code = fs.readFileSync(projPath, 'utf8');
      if (code.includes(updatedAsset.file)) usedSet.add(1);
    } catch { /* ignore */ }
  }

  return { usedInScenes: [...usedSet].sort((a, b) => a - b), syncedScenes };
}

/**
 * Best-effort Vision enrichment for uploaded/un-analyzed assets. Never throws or blocks builds.
 */
export async function enrichProjectAssets(cfg, projectDir, targetIds = null, { chatFn = chat, extractFn = extractMediaPreviewFrames, ffmpeg = 'ffmpeg', force = false, log = () => {}, signal = null, concurrency = 3 } = {}) {
  reprobeProjectMedia(projectDir, { ffmpeg, ffprobe: cfg?.ffprobe });
  let manifest;
  try { manifest = readManifestRaw(projectDir); } catch { return { analyzed: [], warnings: [] }; }
  if (!manifest.assets.length) return { analyzed: [], warnings: [] };

  const idFilter = Array.isArray(targetIds) ? new Set(targetIds) : null;
  const todo = manifest.assets.filter(a => {
    if (!a || !['image', 'video'].includes(a.kind) || a.probeFailed) return false;
    if (path.extname(String(a.file || '')).toLowerCase() === '.svg') return false;
    if (idFilter && !idFilter.has(a.id)) return false;
    if (!force && (a.vision?.analyzedAt || a.vision?.attemptedAt)) return false;
    return force || Boolean(idFilter) || (Array.isArray(a.tags) && a.tags.includes('uploaded')) || String(a.id || '').startsWith('research-');
  }).slice(0, 8);
  if (!todo.length || signal?.aborted) return { analyzed: [], warnings: [] };

  const realDir = fs.realpathSync(projectDir);
  const analyzed = [], warnings = [];
  let manifestWriteLock = Promise.resolve();
  const enqueueManifestWrite = (fn) => {
    const nextWrite = manifestWriteLock.then(fn, fn);
    manifestWriteLock = nextWrite.catch(() => {});
    return nextWrite;
  };

  const processAsset = async (asset) => {
    if (signal?.aborted) return null;
    const lockKey = `${realDir}|${asset.id}`;
    if (inflightVision.has(lockKey)) {
      if (!force) {
        const existing = await inflightVision.get(lockKey);
        if (existing) analyzed.push(existing);
        return existing;
      }
      await inflightVision.get(lockKey).catch(() => {});
    }
    const task = (async () => {
      try {
        const visionOut = await analyzeVisualAsset(cfg, projectDir, asset, { chatFn, extractFn, ffmpeg, signal });
        return await enqueueManifestWrite(() => {
          const latest = readManifestRaw(projectDir);
          const idx = latest.assets.findIndex(x => x && x.id === asset.id);
          if (idx < 0) return null;
          const cur = latest.assets[idx];
          const mergedTags = [...new Set([...(Array.isArray(cur.tags) ? cur.tags : []), ...visionOut.tags])].slice(0, 16);
          const nowIso = new Date().toISOString();
          const visionMeta = {
            analyzedAt: nowIso,
            attemptedAt: nowIso,
            failed: false,
            summary: visionOut.summary || cleanText(cur.description, 240) || 'Đã phân tích nội dung tư liệu',
            usable: visionOut.usable !== false,
            ...(visionOut.quality ? { quality: visionOut.quality } : {}),
            ...(visionOut.subject ? { subject: visionOut.subject } : {}),
            ...(visionOut.suggestedTreatment ? { suggestedTreatment: visionOut.suggestedTreatment } : {}),
          };
          const hasManualAnchors = Array.isArray(cur.anchors) && cur.anchors.some(a => a?.source === 'user' || String(a?.id || '').startsWith('pin-'));
          const updated = {
            ...cur,
            role: cur.role === 'logo' ? 'logo' : (visionOut.role || cur.role),
            usable: visionOut.usable !== false,
            ...(visionOut.focalPoint ? { focalPoint: visionOut.focalPoint } : {}),
            ...(visionOut.focalRect && (!cur.focalRect || !hasManualAnchors) ? { focalRect: visionOut.focalRect } : {}),
            // Videos play cleanly with zero anchor overlays; on images preserve explicit user-pinned anchors (`pin-*` / source='user') or replace DOM junk with Vision anchors.
            ...(cur.kind === 'video'
              ? { anchors: [] }
              : (visionOut.anchors.length && !hasManualAnchors ? { anchors: visionOut.anchors } : {})),
            ...(visionOut.segments.length && !cur.segments?.length ? { segments: visionOut.segments } : {}),
            ...(!cur.preferredTreatment && visionOut.suggestedTreatment ? { preferredTreatment: visionOut.suggestedTreatment } : {}),
            tags: mergedTags,
            vision: visionMeta,
          };
          updated.description = buildCombinedDescription(updated, cur.userNote, visionMeta.summary);

          const nextAssets = [...latest.assets];
          nextAssets[idx] = updated;
          writeJsonAtomic(latest.file, { ...latest.original, assets: nextAssets });
          log(`Vision đã đọc tư liệu ${asset.id}: ${visionMeta.summary}`);
          return updated;
        });
      } catch (e) {
        const cancelled = Boolean(signal?.aborted || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError');
        const errMsg = String(e?.message || 'Vision error').slice(0, 160);
        warnings.push(`Vision ${asset.id}: ${errMsg}`);
        if (!cancelled) {
          await enqueueManifestWrite(() => {
            try {
              const latest = readManifestRaw(projectDir);
              const idx = latest.assets.findIndex(x => x && x.id === asset.id);
              if (idx < 0) return;
              const cur = latest.assets[idx];
              const nextAssets = [...latest.assets];
              nextAssets[idx] = {
                ...cur,
                vision: {
                  ...(cur.vision || {}),
                  attemptedAt: new Date().toISOString(),
                  failed: true,
                  error: errMsg,
                },
              };
              writeJsonAtomic(latest.file, { ...latest.original, assets: nextAssets });
            } catch { /* ignore manifest persist error */ }
          });
        }
        return null;
      } finally {
        if (inflightVision.get(lockKey) === task) inflightVision.delete(lockKey);
      }
    })();
    inflightVision.set(lockKey, task);
    const out = await task;
    if (out) analyzed.push(out);
    return out;
  };

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, Number(concurrency) || 3), todo.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (cursor < todo.length && !signal?.aborted) {
      const asset = todo[cursor++];
      await processAsset(asset);
    }
  }));
  return { analyzed, warnings };
}
