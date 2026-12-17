/**
 * Shared compatibility analyzer, Brand Kit override helper, Composer preflight
 * advisory rules, and notification classification helpers.
 *
 * Pure ES module (no node:* imports) so it runs identically on the backend
 * (src/user-templates.mjs, src/server.mjs) and frontend (web/src/*).
 */

export const COMPAT_FORMAT_LABELS = {
  youtube: '16:9',
  tiktok: '9:16',
  square: '1:1',
};

const STANDARD_DURATIONS = [15, 30, 45, 60, 90];

const NARRATIVE_STYLES = new Set([
  'story_chronicle',
  'investigative_dossier',
  'paper_collage',
]);

const NARRATIVE_GENRES = new Set([
  'investigative',
  'documentary',
  'storytelling',
  'parable_twist',
]);

const MASCOT_CLASH_GENRES = new Set([
  'investigative',
  'documentary',
  'storytelling',
  'parable_twist',
  'poetic_essay',
]);

const MASCOT_CLASH_STYLES = new Set([
  'investigative_dossier',
  'story_chronicle',
  'cartoon_2d',
]);

const COMPAT_REASON_COPY = {
  reel_mode: 'Showreel 128 BPM dùng quy trình dựng theo nhịp nhạc, không hỗ trợ lưu làm khuôn.',
  scene_manifest: 'Video dạng Scene Manifest không hỗ trợ lưu làm khuôn.',
  missing_scenes: 'Video chưa có cấu trúc phân cảnh hoàn chỉnh để tách thành khuôn.',
  external_media: 'Video có ảnh, clip quay hoặc logo riêng — nên dùng Co giãn linh hoạt để tự thay tư liệu mới.',
  narrative_style: 'Video kể chuyện / hồ sơ có bối cảnh & nhân vật cố định — nên dùng Co giãn linh hoạt.',
  procedural_visuals: 'Video dùng Shader hoặc khối 3D vẽ bằng code — nên dùng Co giãn linh hoạt để dựng lại đồ họa.',
  low_slot_density: 'Tách được ít ô chữ/số từ mã nguồn — nên dùng Co giãn linh hoạt để AI viết lại cảnh khớp hơn.',
};

export function normalizeCompatFormat(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return '';
  if (v === 'tiktok' || v === '9:16' || v === '9/16' || v === 'shorts' || v === 'reels' || v === 'vertical' || v === 'portrait') return 'tiktok';
  if (v === 'square' || v === 'instagram' || v === '1:1' || v === '1/1') return 'square';
  if (v === 'youtube' || v === '16:9' || v === '16/9' || v === 'landscape' || v === 'horizontal') return 'youtube';
  return '';
}

function collectStyleIds(sb) {
  const out = new Set();
  if (typeof sb?.style_id === 'string' && sb.style_id.trim()) {
    out.add(sb.style_id.trim());
  }
  if (Array.isArray(sb?.style_guides)) {
    for (const g of sb.style_guides) {
      if (typeof g === 'string' && g.trim()) out.add(g.trim());
    }
  }
  return out;
}

function stripBrandMascotRefs(codeBody) {
  return String(codeBody || '').replace(
    /["'`][^"'`\n]*brand-mascot\.[a-z0-9+_-]+["'`]/gi,
    '""',
  );
}

/**
 * Analyze whether a finished video project or saved user template can be saved
 * and whether it suits 100% strict layout cloning or adaptive remix cloning.
 */
export function analyzeProjectTemplateCompatibility({
  meta = null,
  sb = null,
  tl = null,
  codeBody = '',
  slots = null,
  missingScenes = false,
} = {}) {
  if (meta?.mode === 'reel') {
    return {
      tier: 'unsupported',
      recommendedMode: null,
      canSave: false,
      badgeLabel: 'Không hỗ trợ khuôn',
      shortBadgeLabel: 'Không hợp khuôn',
      shortReason: COMPAT_REASON_COPY.reel_mode,
      reasons: ['reel_mode'],
      capabilities: { text: false, number: false, model3d: false, media: false },
      flags: { hasExternalMedia: false, isNarrativeStyle: false, isProceduralVisuals: false, lowSlotDensity: false },
    };
  }

  if (meta?.sceneManifestV1 === true) {
    return {
      tier: 'unsupported',
      recommendedMode: null,
      canSave: false,
      badgeLabel: 'Không hỗ trợ khuôn',
      shortBadgeLabel: 'Không hợp khuôn',
      shortReason: COMPAT_REASON_COPY.scene_manifest,
      reasons: ['scene_manifest'],
      capabilities: { text: false, number: false, model3d: false, media: false },
      flags: { hasExternalMedia: false, isNarrativeStyle: false, isProceduralVisuals: false, lowSlotDensity: false },
    };
  }

  if (missingScenes) {
    return {
      tier: 'unsupported',
      recommendedMode: null,
      canSave: false,
      badgeLabel: 'Không hỗ trợ khuôn',
      shortBadgeLabel: 'Không hợp khuôn',
      shortReason: COMPAT_REASON_COPY.missing_scenes,
      reasons: ['missing_scenes'],
      capabilities: { text: false, number: false, model3d: false, media: false },
      flags: { hasExternalMedia: false, isNarrativeStyle: false, isProceduralVisuals: false, lowSlotDensity: false },
    };
  }

  const rawCode = String(codeBody || '');
  const codeWithoutMascot = stripBrandMascotRefs(rawCode);
  const scenes = Array.isArray(sb?.scenes) ? sb.scenes : (Array.isArray(tl?.scenes) ? tl.scenes : []);
  const sceneCount = scenes.length;
  const styleIds = collectStyleIds(sb);
  const genre = String(meta?.scriptGenre || sb?.scriptGenre || '').trim().toLowerCase();

  const hasMediaInCode = Boolean(
    codeWithoutMascot && (
      /\b(?:V\.(?:media|video|image)|V\.kit\.photo)\b/.test(codeWithoutMascot)
      || /\.drawImage\s*\(/.test(codeWithoutMascot)
      || /["'`](?:\.?\/)?(?:media|logos|uploads)\/[^"'`\n]+["'`]/i.test(codeWithoutMascot)
    )
  );
  const hasMediaInStoryboard = scenes.some((sc) => Boolean(sc?.representation?.assetId));
  const hasVisualAssetsList = Array.isArray(meta?.visualAssets)
    && meta.visualAssets.some((a) => a && a.kind !== 'document' && !String(a.file || '').includes('brand-mascot'));
  const hasExternalMedia = hasMediaInCode || hasMediaInStoryboard || hasVisualAssetsList;

  const isNarrativeStyle = Boolean(
    [...styleIds].some((id) => NARRATIVE_STYLES.has(id))
    || NARRATIVE_GENRES.has(genre)
    || (rawCode && /\b(?:storyActor|geoEarth3D|geoCity3D|parchmentMap|dossierCard|scaleVault3D|symbolicStill|chapterCard)\b/.test(rawCode))
  );

  const hasSlotsArray = Array.isArray(slots);
  const textSlotCount = hasSlotsArray ? slots.filter((s) => s?.kind === 'text').length : 0;
  const numberSlotCount = hasSlotsArray ? slots.filter((s) => s?.kind === 'number').length : 0;
  const modelSlotCount = hasSlotsArray ? slots.filter((s) => s?.kind === 'model3d').length : 0;

  const isProceduralVisuals = Boolean(
    rawCode
    && /\b(?:V\.shader|ShaderMaterial|THREE\.Mesh|THREE\.BoxGeometry)\b/.test(rawCode)
    && (hasSlotsArray ? modelSlotCount === 0 : !/\bmodel3d\b/i.test(rawCode))
  );

  const lowSlotDensity = Boolean(
    hasSlotsArray
    && (slots.length === 0 || (sceneCount > 0 && slots.length < sceneCount * 2))
  );

  const reasons = [];
  if (hasExternalMedia) reasons.push('external_media');
  if (isNarrativeStyle) reasons.push('narrative_style');
  if (isProceduralVisuals) reasons.push('procedural_visuals');
  if (lowSlotDensity) reasons.push('low_slot_density');

  const tier = reasons.length ? 'remix_recommended' : 'ideal';
  const recommendedMode = tier === 'ideal' ? 'strict' : 'remix';

  return {
    tier,
    recommendedMode,
    canSave: true,
    badgeLabel: tier === 'ideal' ? 'Chuẩn Giữ khung 100%' : 'Khuyên dùng: Co giãn linh hoạt',
    shortBadgeLabel: tier === 'ideal' ? 'Chuẩn 100%' : 'Khuyên Co giãn',
    shortReason: reasons.length
      ? COMPAT_REASON_COPY[reasons[0]]
      : 'Tách tốt chữ, số liệu KPI và mô hình 3D; nhân bản nhanh giữ nguyên 100% bố cục.',
    reasons,
    capabilities: {
      text: hasSlotsArray ? textSlotCount > 0 : true,
      number: hasSlotsArray ? numberSlotCount > 0 : false,
      model3d: hasSlotsArray ? modelSlotCount > 0 : false,
      media: false,
    },
    flags: {
      hasExternalMedia,
      isNarrativeStyle,
      isProceduralVisuals,
      lowSlotDensity,
    },
  };
}

/**
 * Return an immutable clone of a Brand Kit with per-video Composer overrides
 * applied (without mutating the persisted Brand Kit).
 */
export function applyBrandKitOverrides(brandKit, overrides = null) {
  if (!brandKit || typeof brandKit !== 'object') return null;
  const cloned = {
    ...brandKit,
    ...(brandKit.voiceDna ? { voiceDna: { ...brandKit.voiceDna } } : {}),
    ...(brandKit.mascot ? { mascot: { ...brandKit.mascot } } : {}),
    ...(brandKit.visual ? { visual: { ...brandKit.visual, ...(brandKit.visual.palette ? { palette: { ...brandKit.visual.palette } } : {}) } } : {}),
    ...(brandKit.audio ? { audio: { ...brandKit.audio } } : {}),
  };
  if (!overrides || typeof overrides !== 'object') return cloned;

  if (overrides.voiceDna === false && cloned.voiceDna) {
    cloned.voiceDna.enabled = false;
  }
  if (overrides.mascot === false && cloned.mascot) {
    cloned.mascot.enabled = false;
  }
  if (overrides.lockPalette === false && cloned.visual) {
    cloned.visual.lockPalette = false;
  }
  return cloned;
}

function stripPresetPrefix(rawStyle) {
  const s = String(rawStyle || '').trim();
  if (!s || s === 'modern' || s.startsWith('project:') || s.startsWith('saved:')) return '';
  return s.startsWith('preset:') ? s.slice('preset:'.length) : s;
}

function nearestStandardDuration(targetSec) {
  const target = Number(targetSec) || 15;
  let best = STANDARD_DURATIONS[0];
  let bestDiff = Infinity;
  for (const d of STANDARD_DURATIONS) {
    const diff = Math.abs(d - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = d;
    }
  }
  return best;
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };

/**
 * Evaluate active Composer configuration before spending Credits and return
 * actionable preflight advisories sorted by severity.
 */
export function evaluateComposerPreflight(ctx = {}) {
  const items = [];
  const seen = new Set();
  const push = (item) => {
    if (!item?.id || seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };

  const isFresh = ctx.isFreshVideo !== false;
  const reqCredits = Number(ctx.requiredCredits || 0);
  const balance = Number(ctx.credits ?? 0);
  if (isFresh && ctx.isAuthenticated && reqCredits > 0 && balance < reqCredits) {
    push({
      id: 'insufficient_credits',
      severity: 'error',
      category: 'credits',
      message: `Số dư hiện có ${balance} Credits, cần ${reqCredits} Credits cho video này.`,
      actions: [{ label: 'Nạp / Nâng cấp', kind: 'open-billing', primary: true }],
    });
  }

  if (!isFresh) {
    return {
      items,
      errorCount: items.filter((i) => i.severity === 'error').length,
      warningCount: 0,
      infoCount: 0,
    };
  }

  const effectiveBrand = applyBrandKitOverrides(ctx.brandKit, ctx.brandKitOverrides);
  const tpl = ctx.userTemplate?.id ? ctx.userTemplate : null;
  const tplMode = ctx.userTemplateMode === 'remix' ? 'remix' : 'strict';
  const isStrict = Boolean(tpl && tplMode === 'strict');
  const attKinds = Array.isArray(ctx.attachmentKinds) ? ctx.attachmentKinds : [];
  const hasVisualAttachments = attKinds.some((k) => k === 'image' || k === 'video');
  const cleanGenre = String(ctx.scriptGenre || '').trim().toLowerCase();
  const cleanStyleId = stripPresetPrefix(ctx.stylePresetId);

  if (ctx.mode === 'reel' && (tpl || effectiveBrand)) {
    push({
      id: 'reel_mode_clash',
      severity: 'warning',
      category: 'compatibility',
      message: 'Showreel 128 BPM dùng luồng dựng riêng theo nhạc, không áp dụng Khuôn mẫu hoặc Brand Kit.',
      actions: [
        ...(tpl ? [{ label: 'Tắt khuôn', kind: 'clear-template' }] : []),
        ...(effectiveBrand ? [{ label: 'Tắt Brand Kit', kind: 'clear-brand' }] : []),
      ],
    });
  }

  if (isStrict) {
    if (hasVisualAttachments) {
      push({
        id: 'template_strict_attachments',
        severity: 'warning',
        category: 'media',
        message: 'Chế độ Giữ khung 100% chỉ thay chữ, số liệu & 3D — không tự chèn ảnh/video mới đính kèm.',
        actions: [
          { label: 'Chuyển Co giãn linh hoạt', kind: 'switch-remix', primary: true },
        ],
      });
    }

    if (ctx.hasCustomVo) {
      push({
        id: 'template_strict_custom_vo',
        severity: 'warning',
        category: 'media',
        message: 'Giữ khung 100% khóa cứng số cảnh theo khuôn nên dễ lệch phân đoạn file thu âm VO tải lên.',
        actions: [
          { label: 'Chuyển Co giãn linh hoạt', kind: 'switch-remix', primary: true },
        ],
      });
    }

    const tplFmt = normalizeCompatFormat(tpl.format) || 'youtube';
    const curFmt = normalizeCompatFormat(ctx.format) || 'youtube';
    if (tplFmt !== curFmt) {
      const tplLabel = COMPAT_FORMAT_LABELS[tplFmt] || tplFmt;
      const curLabel = COMPAT_FORMAT_LABELS[curFmt] || curFmt;
      push({
        id: 'template_strict_format_mismatch',
        severity: 'warning',
        category: 'compatibility',
        message: `Khuôn gốc thiết kế cho ${tplLabel} nhưng bạn đang chọn ${curLabel} — Giữ khung 100% có thể bị tràn chữ.`,
        actions: [
          { label: `Khớp ${tplLabel}`, kind: 'match-template-format', payload: tplFmt, primary: true },
          { label: 'Chuyển Co giãn', kind: 'switch-remix' },
        ],
      });
    }

    const tplDur = Number(tpl.duration || 0);
    const curDur = Number(ctx.duration || 0);
    if (tplDur > 0 && curDur > 0) {
      const ratio = Math.max(curDur / tplDur, tplDur / curDur);
      if (ratio >= 1.75) {
        const snapDur = nearestStandardDuration(tplDur);
        push({
          id: 'template_strict_duration_drift',
          severity: 'warning',
          category: 'compatibility',
          message: `Khuôn gốc dài ~${Math.round(tplDur)}s — chỉnh thành ${curDur}s sẽ co giãn tốc độ animation gấp ${ratio.toFixed(1)}×.`,
          actions: [
            { label: `Khớp ~${snapDur}s`, kind: 'match-template-duration', payload: snapDur, primary: true },
            { label: 'Chuyển Co giãn', kind: 'switch-remix' },
          ],
        });
      }
    }

    if (tpl.compatibility?.tier === 'remix_recommended') {
      push({
        id: 'template_remix_recommended',
        severity: 'info',
        category: 'compatibility',
        message: tpl.compatibility.shortReason || 'Khuôn này phù hợp nhất với chế độ Co giãn linh hoạt.',
        actions: [
          { label: 'Dùng Co giãn linh hoạt', kind: 'switch-remix', primary: true },
        ],
      });
    }

    if (cleanStyleId || NARRATIVE_GENRES.has(cleanGenre) || cleanGenre === 'verbatim_script') {
      push({
        id: 'template_strict_style_override',
        severity: 'info',
        category: 'compatibility',
        message: 'Giữ khung 100% giữ nguyên phong cách & cấu trúc cảnh của khuôn gốc, bỏ qua phong cách/kịch bản mới.',
        actions: [
          { label: 'Chuyển Co giãn', kind: 'switch-remix', primary: true },
          { label: 'Tắt khuôn', kind: 'clear-template' },
        ],
      });
    }
  }

  if (effectiveBrand) {
    const hasMascot = Boolean(effectiveBrand.mascot?.enabled);
    const hasVoiceDna = Boolean(effectiveBrand.voiceDna?.enabled);

    if (hasMascot && (MASCOT_CLASH_GENRES.has(cleanGenre) || MASCOT_CLASH_STYLES.has(cleanStyleId))) {
      push({
        id: 'brand_mascot_narrative_clash',
        severity: 'warning',
        category: 'brand',
        message: 'Thể loại kể chuyện / hồ sơ / hoạt hình có nhân vật chính — Mascot Brand Kit ở góc có thể bị lệch tông hoặc đè khung hình.',
        actions: [
          { label: 'Tắt Mascot video này', kind: 'disable-mascot-once', primary: true },
        ],
      });
    }

    if (hasVoiceDna && cleanGenre === 'verbatim_script') {
      push({
        id: 'brand_voice_verbatim_clash',
        severity: 'warning',
        category: 'brand',
        message: 'Bạn chọn "Giữ nguyên kịch bản gốc" nhưng Văn phong Brand Kit đang bật (có thể chèn Hook/CTA/xưng hô mới).',
        actions: [
          { label: 'Tắt Văn phong video này', kind: 'disable-voice-once', primary: true },
        ],
      });
    }

    if (ctx.isNoTts && (hasVoiceDna || hasMascot)) {
      push({
        id: 'brand_no_tts',
        severity: 'info',
        category: 'brand',
        message: 'Video đang tắt giọng đọc — Brand Kit chỉ áp dụng bảng màu/font (không dùng văn phong & không nhép miệng Mascot).',
        actions: [
          { label: 'Bật lại giọng đọc', kind: 'enable-voice' },
        ],
      });
    }
  }

  items.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));

  return {
    items,
    errorCount: items.filter((i) => i.severity === 'error').length,
    warningCount: items.filter((i) => i.severity === 'warning').length,
    infoCount: items.filter((i) => i.severity === 'info').length,
  };
}

/**
 * Infer a structured notification tone from a plain Vietnamese/English toast string.
 */
export function inferNotificationTone(text) {
  const s = String(text || '').trim();
  if (!s) return 'info';

  if (/(?:lỗi|thất bại|không thể|không đủ|hết hạn|từ chối|bị chặn|không tải được|không lưu được|không xóa được|không đổi được|không mở được|không đúng|failed|error)/i.test(s)) {
    return 'error';
  }

  if (/(?:cảnh báo|\blưu ý\b|vượt giới hạn|chỉ mở từ|chỉ hỗ trợ|cần nâng cấp|giữ bản cũ|giữ nguyên|warning)/i.test(s)) {
    return 'warning';
  }

  if (/^(?:đã tắt|đã bỏ|đã tạm tắt|đã bật chế độ)/i.test(s)) {
    return 'info';
  }

  if (/(?:thành công|hoàn tất|đã lưu|đã xuất|đã tạo|đã xóa|đã cập nhật|đã điền|đã chọn|đã áp dụng|phiên bản mới nhất|đạt chuẩn|hợp lệ|đã mở|sẵn sàng)/i.test(s)) {
    return 'success';
  }

  return 'info';
}

/**
 * Infer a logical notification category for Notification Center filtering.
 */
export function inferNotificationCategory(text) {
  const s = String(text || '').trim();
  if (!s) return 'system';

  if (/(?:xuất|render|mp4|tải ứng dụng|thư mục)/i.test(s)) return 'export';
  if (/(?:credit|nâng cấp|gói|thanh toán|vietqr|payos)/i.test(s)) return 'credits';
  if (/(?:brand kit|khuôn|mascot|văn phong)/i.test(s)) return 'brand';
  if (/(?:tương thích|giữ khung|co giãn|khác tỷ lệ)/i.test(s)) return 'compatibility';
  if (/(?:giọng đọc|nhạc nền|tư liệu|âm thanh|vo\b|bgm|ảnh|video tải lên|tệp|file)/i.test(s)) return 'media';
  if (/(?:dựng|kịch bản|cảnh|project hợp lệ|hoàn tất)/i.test(s)) return 'build';

  return 'system';
}

export const CREDIT_GRANT_NOTIFY_MIN_MS = Date.parse('2026-12-08T18:00:00Z');
export const CREDIT_GRANT_NOTIFY_MAX_AGE_MS = 14 * 86400_000;

/**
 * Select unseen positive server credit grants or refunds eligible for an in-app notification.
 */
export function selectUnseenCreditGrantNotifications(
  transactions,
  seenIds = [],
  { nowMs = Date.now(), minCreatedAtMs = CREDIT_GRANT_NOTIFY_MIN_MS, maxAgeMs = CREDIT_GRANT_NOTIFY_MAX_AGE_MS } = {},
) {
  const seen = seenIds instanceof Set
    ? seenIds
    : new Set(Array.isArray(seenIds) ? seenIds : []);
  const list = Array.isArray(transactions) ? transactions : [];

  const matched = [];
  for (const tx of list) {
    if (!tx || typeof tx.id !== 'string' || !tx.id.trim()) continue;
    if (seen.has(tx.id)) continue;
    const rawDelta = Number(tx.delta);
    if (!Number.isFinite(rawDelta) || rawDelta <= 0) continue;
    if (tx.kind !== 'admin_adjust' && tx.kind !== 'refund') continue;

    const createdMs = Date.parse(tx.createdAt);
    if (!Number.isFinite(createdMs)) continue;
    if (createdMs < minCreatedAtMs) continue;
    if ((nowMs - createdMs) > maxAgeMs) continue;
    if (createdMs > nowMs + 5 * 60_000) continue;

    matched.push({ tx, createdMs });
  }

  matched.sort((a, b) => a.createdMs - b.createdMs);

  return matched.map(({ tx }) => {
    const delta = Math.round(Number(tx.delta));
    const isRefund = tx.kind === 'refund';
    return {
      txId: tx.id,
      kind: tx.kind,
      delta,
      createdAt: tx.createdAt,
      dedupeKey: `credit-tx:${tx.id}`,
      title: isRefund
        ? `Đã hoàn +${delta} Credits vào tài khoản`
        : `Đã cộng +${delta} Credits miễn phí vào tài khoản`,
      detail: String(tx.reason || '').trim() || 'Hệ thống đã cộng bù Credit miễn phí vào số dư của bạn.',
      action: { label: 'Xem tài khoản & Credit', kind: 'open-account' },
    };
  });
}
