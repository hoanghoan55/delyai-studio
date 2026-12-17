export const REEL_BPM = 128;

export const REEL_DURATIONS = Object.freeze([15, 30, 45, 60]);

export const REEL_SKILLS = Object.freeze([
  'logoBurst',
  'kineticWord',
  'wordSwap',
  'bigStat',
  'easingLines',
  'shapeMorph',
  'patternField',
  'pointCloud3D',
  'productHero',
  'productFlow',
  'commentCard',
  'speedrampCurve',
  'beforeAfterSplit',
  'bwTwistZoom',
  'tutorialFrame',
  'outroLockup',
]);

export const DEFAULT_REEL_PALETTE = Object.freeze({
  dark: '#0E0E10',
  accent: '#EF4B3A',
  paper: '#F2EFE6',
  electric: '#2B32F2',
  pop: '#E2FF46',
});

const OPENER_SKILLS = new Set(['logoBurst', 'kineticWord', 'commentCard']);
const PRODUCT_SKILLS = new Set(['productHero', 'productFlow']);
const TEXT_REQUIRED_SKILLS = new Set(['kineticWord', 'wordSwap', 'commentCard']);
const FILLER_SKILLS = ['kineticWord', 'easingLines', 'shapeMorph', 'patternField', 'pointCloud3D', 'wordSwap', 'bigStat', 'speedrampCurve', 'beforeAfterSplit', 'bwTwistZoom', 'tutorialFrame'];

const FILLER_TEXT_BY_SKILL = {
  kineticWord: { text: 'ĐỘT PHÁ', sub: 'chuyển động sắc nét' },
  wordSwap: { text: 'NHANH. GỌN.\nCHUẨN.' },
  bigStat: { text: '60 FPS', sub: 'chuẩn khung hình' },
  easingLines: { text: 'MƯỢT MÀ' },
  shapeMorph: { text: 'BIẾN HÌNH' },
  commentCard: { text: 'LÀM SAO\nNHANH THẾ?', sub: 'trả lời ngay trong 30 giây' },
  speedrampCurve: { text: 'IN & OUT\n4X', sub: 'nhanh giữa · mượt hai đầu' },
  beforeAfterSplit: { text: 'KHÁC BIỆT', sub: 'so sánh trực diện trước và sau' },
  bwTwistZoom: { text: 'KHOAN ĐÃ.', sub: 'lật kèo trong một nốt nhạc' },
  tutorialFrame: { text: 'SHUTTER 180°', sub: 'bật motion blur đúng chuẩn' },
};

export function barsForDuration(duration) {
  const d = Number(duration);
  if (d === 15) return 8;
  if (d === 30) return 16;
  if (d === 45) return 24;
  if (d === 60) return 32;
  throw new RangeError(`Unsupported reel duration: ${duration}. Expected 15, 30, 45 or 60.`);
}

function parseHexRgb(hex) {
  if (typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean) || /^[0-9a-f]{8}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance([r, g, b]) {
  const toLin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function contrastRatio(hexA, hexB) {
  const rgbA = parseHexRgb(hexA);
  const rgbB = parseHexRgb(hexB);
  if (!rgbA || !rgbB) return 1;
  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function resolveColorHex(colorOrKey, palette = DEFAULT_REEL_PALETTE) {
  if (typeof colorOrKey !== 'string') return null;
  const trimmed = colorOrKey.trim();
  if (!trimmed) return null;
  if (palette && typeof palette === 'object' && typeof palette[trimmed] === 'string') {
    const fromPalette = palette[trimmed].trim();
    if (parseHexRgb(fromPalette)) return fromPalette;
  }
  if (parseHexRgb(trimmed)) return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return null;
}

export function pickInkForBg(bgHex, palette = DEFAULT_REEL_PALETTE) {
  const p = { ...DEFAULT_REEL_PALETTE, ...(palette && typeof palette === 'object' ? palette : {}) };
  const resolvedBg = resolveColorHex(bgHex, p);
  if (!resolvedBg) return p.paper || DEFAULT_REEL_PALETTE.paper;

  const preferred = [p.dark, p.paper].filter((c) => parseHexRgb(c));
  let bestPreferred = null;
  let bestPreferredRatio = -1;
  for (const cand of preferred) {
    const ratio = contrastRatio(cand, resolvedBg);
    if (ratio > bestPreferredRatio) {
      bestPreferredRatio = ratio;
      bestPreferred = cand;
    }
  }
  if (bestPreferred && bestPreferredRatio >= 4.5) {
    return bestPreferred;
  }

  const fallbacks = ['#0E0E10', '#F2EFE6', '#000000', '#FFFFFF'];
  let bestFallback = bestPreferred || '#F2EFE6';
  let bestRatio = bestPreferredRatio;
  for (const cand of fallbacks) {
    const ratio = contrastRatio(cand, resolvedBg);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestFallback = cand;
    }
  }
  return bestFallback;
}

function assetPriority(asset) {
  const id = String(asset?.id || '');
  if (id.startsWith('upload-') || asset?.source === 'upload') return 0;
  if (id.startsWith('research-') || asset?.source === 'research') return 2;
  return 1;
}

function isUsableProductAsset(asset) {
  return Boolean(
    asset &&
    typeof asset === 'object' &&
    typeof asset.id === 'string' &&
    asset.id.length > 0 &&
    ['image', 'video'].includes(asset.kind) &&
    asset.role !== 'logo' &&
    asset.usable !== false &&
    !asset.probeFailed
  );
}

function isUsableLogoAsset(asset) {
  return Boolean(
    asset &&
    typeof asset === 'object' &&
    typeof asset.id === 'string' &&
    asset.id.length > 0 &&
    asset.kind === 'image' &&
    asset.role === 'logo' &&
    asset.usable !== false &&
    !asset.probeFailed
  );
}

export function usableProductAssets(assets = []) {
  if (!Array.isArray(assets)) return [];
  return assets
    .filter(isUsableProductAsset)
    .slice()
    .sort((a, b) => assetPriority(a) - assetPriority(b));
}

function countWords(str) {
  return String(str || '').trim().split(/\s+/).filter(Boolean).length;
}

function fitDisplayText(raw, maxWordsPerLine = 4, maxLines = 2) {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'MOTION';
  if (words.length <= maxWordsPerLine) return words.join(' ');
  const line1 = words.slice(0, maxWordsPerLine).join(' ');
  const line2 = words.slice(maxWordsPerLine, maxWordsPerLine * maxLines).join(' ');
  return line2 ? `${line1}\n${line2}` : line1;
}

function fitSubText(raw, maxWords = 6) {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  return words.slice(0, maxWords).join(' ');
}

function sameBgColor(bgA, bgB, palette) {
  if (bgA == null || bgB == null) return false;
  if (bgA === bgB) return true;
  const hexA = resolveColorHex(bgA, palette);
  const hexB = resolveColorHex(bgB, palette);
  return Boolean(hexA && hexB && hexA.toUpperCase() === hexB.toUpperCase());
}

export function validateReelPlan(plan, opts = {}) {
  const errors = [];
  if (!plan || typeof plan !== 'object') {
    return {
      ok: false,
      errors: ['Kế hoạch reel không hợp lệ (không phải object).'],
      plan: { version: 1, bpm: REEL_BPM, bars: 8, palette: { ...DEFAULT_REEL_PALETTE }, blocks: [] },
    };
  }

  const normalized = structuredClone(plan);
  const palette = {
    ...DEFAULT_REEL_PALETTE,
    ...(normalized.palette && typeof normalized.palette === 'object' ? normalized.palette : {}),
  };
  normalized.palette = palette;

  if (normalized.bpm !== REEL_BPM) {
    errors.push(`BPM phải là ${REEL_BPM}, nhận được ${normalized.bpm}.`);
  }

  let expectedBars = null;
  if (opts.duration != null) {
    const dur = Number(opts.duration);
    if (!REEL_DURATIONS.includes(dur)) {
      errors.push(`Thời lượng ${opts.duration}s không hợp lệ cho chế độ Reel (hỗ trợ 15s, 30s, 45s hoặc 60s).`);
    } else {
      expectedBars = barsForDuration(dur);
    }
  } else if ([8, 16, 24, 32].includes(normalized.bars)) {
    expectedBars = normalized.bars;
  } else {
    errors.push(`Số ô nhịp (bars=${normalized.bars}) phải là 8 (15s), 16 (30s), 24 (45s) hoặc 32 (60s).`);
  }

  if (expectedBars != null && normalized.bars !== expectedBars) {
    errors.push(`Số ô nhịp (bars=${normalized.bars}) không khớp yêu cầu ${expectedBars} ô.`);
  }

  const blocks = Array.isArray(normalized.blocks) ? normalized.blocks : null;
  if (!blocks || blocks.length === 0) {
    errors.push('Kế hoạch reel phải có ít nhất 1 khối trong blocks.');
    return { ok: false, errors, plan: normalized };
  }

  if (!OPENER_SKILLS.has(blocks[0]?.skill)) {
    errors.push(`Khối mở đầu (bar 1) phải dùng kỹ năng mở (${[...OPENER_SKILLS].join(' hoặc ')}), nhận "${blocks[0]?.skill}".`);
  }
  const lastBlock = blocks[blocks.length - 1];
  if (lastBlock?.skill !== 'outroLockup') {
    errors.push(`Khối kết thúc phải dùng kỹ năng "outroLockup", nhận "${lastBlock?.skill}".`);
  }

  const hasAssetsList = Array.isArray(opts.assets);
  const assetById = new Map();
  if (hasAssetsList) {
    for (const a of opts.assets) {
      if (a && typeof a.id === 'string') assetById.set(a.id, a);
    }
  }
  const usableSet = hasAssetsList ? new Set(usableProductAssets(opts.assets).map((a) => a.id)) : null;

  let expectedBar = 1;
  let totalSpan = 0;
  let productCount = 0;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const label = `Khối ${i + 1}${b?.id ? ` (${b.id})` : ''}`;
    if (!b || typeof b !== 'object') {
      errors.push(`${label}: dữ liệu khối không hợp lệ.`);
      continue;
    }

    if (!REEL_SKILLS.includes(b.skill)) {
      errors.push(`${label}: skill "${b.skill}" không nằm trong danh sách cho phép.`);
    }

    if (!Number.isInteger(b.span) || b.span < 1) {
      errors.push(`${label}: span (${b.span}) phải là số nguyên >= 1.`);
    }
    if (!Number.isInteger(b.bar) || b.bar !== expectedBar) {
      errors.push(`${label}: bar=${b.bar} không liên tiếp (kỳ vọng bar=${expectedBar}).`);
    }
    const safeSpan = Number.isInteger(b.span) && b.span >= 1 ? b.span : 0;
    expectedBar = (Number.isInteger(b.bar) ? b.bar : expectedBar) + safeSpan;
    totalSpan += safeSpan;

    if (i > 0) {
      const prev = blocks[i - 1];
      if (b.skill && prev?.skill && b.skill === prev.skill) {
        errors.push(`${label}: skill "${b.skill}" bị trùng liền kề với khối ${i}.`);
      }
      if (sameBgColor(b.bg, prev?.bg, palette)) {
        errors.push(`${label}: màu nền "${b.bg}" bị trùng liền kề với khối ${i}.`);
      }
    }

    const bgHex = resolveColorHex(b.bg, palette);
    if (!bgHex) {
      errors.push(`${label}: màu nền "${b.bg}" không hợp lệ.`);
    } else {
      const rawInk = b.ink || b.params?.ink;
      const inkHex = rawInk ? resolveColorHex(rawInk, palette) : pickInkForBg(bgHex, palette);
      if (!inkHex) {
        errors.push(`${label}: màu chữ "${rawInk}" không hợp lệ.`);
      } else {
        const ratio = contrastRatio(inkHex, bgHex);
        if (ratio < 4.5) {
          errors.push(`${label}: độ tương phản chữ/nền (${ratio.toFixed(2)}:1) dưới ngưỡng 4.5:1.`);
        }
      }
    }

    const textStr = b.text == null ? '' : String(b.text);
    const trimmedText = textStr.trim();
    if (TEXT_REQUIRED_SKILLS.has(b.skill) && trimmedText.length === 0) {
      errors.push(`${label} (${b.skill}): chữ chính (text) không được để trống.`);
    }
    if (b.skill === 'bigStat' && trimmedText.length === 0 && b.params?.value == null) {
      errors.push(`${label} (bigStat): cần chữ chính (text) hoặc params.value.`);
    }
    if (trimmedText.length > 0) {
      const lines = textStr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length > 2) {
        errors.push(`${label}: chữ chính có ${lines.length} dòng (tối đa 2 dòng, mỗi dòng ≤ 4 từ).`);
      }
      for (const line of lines) {
        const wc = countWords(line);
        if (wc > 4) {
          errors.push(`${label}: dòng chữ "${line}" có ${wc} từ (tối đa 4 từ/dòng).`);
        }
      }
    }

    if (b.sub != null && String(b.sub).trim() !== '') {
      const subWc = countWords(b.sub);
      if (subWc > 6) {
        errors.push(`${label}: chữ phụ (${subWc} từ) vượt quá giới hạn 6 từ.`);
      }
    }

    if (b.params?.logoAssetId != null && b.params.logoAssetId !== '') {
      const logoId = b.params.logoAssetId;
      if (typeof logoId !== 'string') {
        errors.push(`${label}: logoAssetId không hợp lệ.`);
      } else if (hasAssetsList) {
        const logoAsset = assetById.get(logoId);
        if (!logoAsset) {
          errors.push(`${label}: logoAssetId "${logoId}" không tồn tại trong danh sách media.`);
        } else if (!isUsableLogoAsset(logoAsset)) {
          errors.push(`${label}: asset "${logoId}" không phải ảnh logo hợp lệ (role="${logoAsset.role || 'unknown'}").`);
        }
      }
    }

    if (PRODUCT_SKILLS.has(b.skill)) {
      productCount += 1;
      const effectiveMedia = b.userMedia ? { ...(b.media || {}), ...b.userMedia } : b.media;
      if (!effectiveMedia || typeof effectiveMedia.assetId !== 'string' || !effectiveMedia.assetId) {
        errors.push(`${label} (${b.skill}): thiếu media.assetId.`);
      } else if (hasAssetsList) {
        const asset = assetById.get(effectiveMedia.assetId);
        if (!asset || !usableSet.has(effectiveMedia.assetId)) {
          errors.push(`${label} (${b.skill}): media "${effectiveMedia.assetId}" không tồn tại hoặc không khả dụng.`);
        } else if (asset.kind === 'video' && Number.isFinite(asset.duration) && asset.duration > 0) {
          if (effectiveMedia.in != null || effectiveMedia.out != null) {
            const inSec = effectiveMedia.in ?? 0;
            const outSec = effectiveMedia.out ?? asset.duration;
            if (
              typeof inSec !== 'number' ||
              typeof outSec !== 'number' ||
              !Number.isFinite(inSec) ||
              !Number.isFinite(outSec) ||
              inSec < 0 ||
              inSec >= outSec ||
              outSec > asset.duration
            ) {
              errors.push(
                `${label} (${b.skill}): đoạn cắt in/out (${inSec}..${outSec}s) không hợp lệ với thời lượng video ${asset.duration}s.`
              );
            }
          }
        }
      }
    }
  }

  if (expectedBars != null && totalSpan !== expectedBars) {
    errors.push(`Tổng số ô nhịp (Σspan=${totalSpan}) không khớp bars=${expectedBars}.`);
  }

  if (hasAssetsList) {
    const usableCount = usableSet.size;
    if (usableCount === 0 && productCount > 0) {
      errors.push(`Không có media sản phẩm khả dụng nhưng kế hoạch có ${productCount} khối sản phẩm (phải bằng 0).`);
    } else if (usableCount > 0 && (productCount < 1 || productCount > 2)) {
      errors.push(`Có media sản phẩm khả dụng nhưng số khối sản phẩm là ${productCount} (yêu cầu 1–2 khối).`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    plan: normalized,
  };
}

function buildProductMediaPayload(asset, span) {
  const payload = {
    assetId: asset.id,
    focus: Array.isArray(asset.focalRect) && asset.focalRect.length === 4 ? [...asset.focalRect] : [0.2, 0.2, 0.6, 0.6],
  };
  if (asset.kind === 'video') {
    const dur = Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 6;
    const clip = asset.clipRange;
    if (
      clip &&
      Number.isFinite(clip.in) &&
      Number.isFinite(clip.out) &&
      clip.in >= 0 &&
      clip.in < clip.out &&
      clip.out <= dur
    ) {
      payload.in = clip.in;
      payload.out = clip.out;
    } else {
      payload.in = 0;
      payload.out = Number(Math.min(dur, span * 1.875).toFixed(2));
    }
  }
  return payload;
}

export function buildFallbackReelPlan(opts = {}) {
  const rawDuration = Number(opts.duration);
  const duration = REEL_DURATIONS.includes(rawDuration) ? rawDuration : 15;
  const bars = barsForDuration(duration);
  const format = opts.format || 'youtube';
  const palette = {
    ...DEFAULT_REEL_PALETTE,
    ...(opts.palette && typeof opts.palette === 'object' ? opts.palette : {}),
  };

  const rawBrand = opts.brandName || fitDisplayText(opts.brief, 2, 1) || 'MOTION';
  const brandTitle = fitDisplayText(rawBrand, 4, 2);
  const brandSingleLine = fitDisplayText(rawBrand, 3, 1);
  const tagline = fitSubText(opts.tagline || 'Chuyển động theo nhịp 128 BPM', 6);

  const assets = Array.isArray(opts.assets) ? opts.assets : [];
  const usable = usableProductAssets(assets);
  const logoCandidates = assets.filter(isUsableLogoAsset).sort((a, b) => assetPriority(a) - assetPriority(b));
  const logoAsset = logoCandidates[0] || null;
  const logoParams = logoAsset ? { logoAssetId: logoAsset.id } : {};

  let specs;
  if (bars === 8) {
    if (usable.length === 0) {
      specs = [
        { span: 1, skill: 'logoBurst', chapter: '01 — Identity', bg: 'dark', params: { ...logoParams } },
        { span: 1, skill: 'kineticWord', chapter: '01 — Identity', bg: 'accent', text: brandTitle, sub: tagline },
        { span: 1, skill: 'easingLines', chapter: '02 — Motion', bg: 'paper', text: 'MƯỢT MÀ' },
        { span: 1, skill: 'shapeMorph', chapter: '03 — Morph', bg: 'electric', text: 'BIẾN HÌNH' },
        { span: 1, skill: 'patternField', chapter: '04 — Systems', bg: 'pop' },
        { span: 1, skill: 'pointCloud3D', chapter: '05 — Depth', bg: 'dark' },
        { span: 1, skill: 'wordSwap', chapter: '06 — Kinetic', bg: 'accent', text: 'NHANH. GỌN.\nCHUẨN.' },
        { span: 1, skill: 'outroLockup', chapter: '07 — Fin', bg: 'paper', text: brandTitle, sub: tagline, params: { ...logoParams } },
      ];
    } else {
      specs = [
        { span: 1, skill: 'logoBurst', chapter: '01 — Identity', bg: 'dark', params: { ...logoParams } },
        { span: 1, skill: 'kineticWord', chapter: '01 — Identity', bg: 'accent', text: brandTitle, sub: tagline },
        { span: 2, skill: 'productHero', chapter: '02 — Product', bg: 'paper', text: brandSingleLine, media: buildProductMediaPayload(usable[0], 2) },
        { span: 1, skill: 'shapeMorph', chapter: '03 — Morph', bg: 'electric', text: 'BIẾN HÌNH' },
        { span: 1, skill: 'pointCloud3D', chapter: '04 — Depth', bg: 'pop' },
        { span: 1, skill: 'wordSwap', chapter: '05 — Kinetic', bg: 'dark', text: 'NHANH. GỌN.\nCHUẨN.' },
        { span: 1, skill: 'outroLockup', chapter: '06 — Fin', bg: 'accent', text: brandTitle, sub: tagline, params: { ...logoParams } },
      ];
    }
  } else if (bars === 16) {
    if (usable.length === 0) {
      specs = [
        { span: 1, skill: 'logoBurst', chapter: '01 — Identity', bg: 'dark', params: { ...logoParams } },
        { span: 2, skill: 'kineticWord', chapter: '01 — Identity', bg: 'accent', text: brandTitle, sub: tagline },
        { span: 2, skill: 'easingLines', chapter: '02 — Easing', bg: 'paper', text: 'MƯỢT MÀ' },
        { span: 2, skill: 'shapeMorph', chapter: '03 — Morph', bg: 'electric', text: 'BIẾN HÌNH' },
        { span: 2, skill: 'patternField', chapter: '04 — Systems', bg: 'pop' },
        { span: 2, skill: 'pointCloud3D', chapter: '05 — Depth', bg: 'dark' },
        { span: 2, skill: 'bigStat', chapter: '06 — Impact', bg: 'accent', text: '60 FPS', sub: 'chuẩn từng khung hình' },
        { span: 1, skill: 'wordSwap', chapter: '07 — Kinetic', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.' },
        { span: 2, skill: 'outroLockup', chapter: '08 — Fin', bg: 'dark', text: brandTitle, sub: tagline, params: { ...logoParams } },
      ];
    } else if (usable.length === 1) {
      specs = [
        { span: 1, skill: 'logoBurst', chapter: '01 — Identity', bg: 'dark', params: { ...logoParams } },
        { span: 2, skill: 'kineticWord', chapter: '01 — Identity', bg: 'accent', text: brandTitle, sub: tagline },
        { span: 2, skill: 'productHero', chapter: '02 — Product', bg: 'paper', text: brandSingleLine, media: buildProductMediaPayload(usable[0], 2) },
        { span: 2, skill: 'easingLines', chapter: '03 — Easing', bg: 'electric', text: 'MƯỢT MÀ' },
        { span: 2, skill: 'shapeMorph', chapter: '04 — Morph', bg: 'pop', text: 'BIẾN HÌNH' },
        { span: 2, skill: 'patternField', chapter: '05 — Systems', bg: 'dark' },
        { span: 2, skill: 'pointCloud3D', chapter: '06 — Depth', bg: 'accent' },
        { span: 1, skill: 'wordSwap', chapter: '07 — Kinetic', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.' },
        { span: 2, skill: 'outroLockup', chapter: '08 — Fin', bg: 'dark', text: brandTitle, sub: tagline, params: { ...logoParams } },
      ];
    } else {
      specs = [
        { span: 1, skill: 'logoBurst', chapter: '01 — Identity', bg: 'dark', params: { ...logoParams } },
        { span: 2, skill: 'kineticWord', chapter: '01 — Identity', bg: 'accent', text: brandTitle, sub: tagline },
        { span: 2, skill: 'productHero', chapter: '02 — Product', bg: 'paper', text: brandSingleLine, media: buildProductMediaPayload(usable[0], 2) },
        { span: 2, skill: 'easingLines', chapter: '03 — Easing', bg: 'electric', text: 'MƯỢT MÀ' },
        { span: 2, skill: 'shapeMorph', chapter: '04 — Morph', bg: 'pop', text: 'BIẾN HÌNH' },
        { span: 2, skill: 'productFlow', chapter: '05 — Flow', bg: 'dark', text: 'TRẢI NGHIỆM', media: buildProductMediaPayload(usable[1], 2) },
        { span: 2, skill: 'pointCloud3D', chapter: '06 — Depth', bg: 'accent' },
        { span: 1, skill: 'wordSwap', chapter: '07 — Kinetic', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.' },
        { span: 2, skill: 'outroLockup', chapter: '08 — Fin', bg: 'dark', text: brandTitle, sub: tagline, params: { ...logoParams } },
      ];
    }
  } else if (bars === 24) {
    specs = [
      { span: 1, skill: 'logoBurst', chapter: '01 — Hook', bg: 'dark', params: { ...logoParams } },
      { span: 2, skill: 'commentCard', chapter: '01 — Hook', bg: 'accent', text: 'LỖI CẦN SỬA', sub: 'Mẹo dựng mượt như studio', params: { author: '@viewer', badge: 'TOP' } },
      { span: 2, skill: 'kineticWord', chapter: '02 — Pain', bg: 'paper', text: brandTitle, sub: tagline },
      { span: 2, skill: 'beforeAfterSplit', chapter: '02 — Compare', bg: 'electric', text: 'TRƯỚC. SAU.', sub: 'khác biệt ngay lập tức', params: { beforeLabel: 'CŨ', afterLabel: 'MỚI' } },
      { span: 3, skill: 'tutorialFrame', chapter: '03 — Steps', bg: 'dark', text: 'CÀI ĐẶT NHANH', sub: 'Ba thông số cốt lõi', params: { step: 1, keyLabel: 'Shutter 180°' } },
      { span: 2, skill: 'speedrampCurve', chapter: '03 — Rhythm', bg: 'pop', text: 'SPEEDRAMP', sub: 'Ép cong mượt cú cắt', params: { curve: 'in-out' } },
      usable.length >= 1
        ? { span: 2, skill: 'productHero', chapter: '04 — Product', bg: 'paper', text: brandSingleLine, media: buildProductMediaPayload(usable[0], 2) }
        : { span: 2, skill: 'easingLines', chapter: '04 — Easing', bg: 'paper', text: 'MƯỢT MÀ' },
      { span: 2, skill: 'shapeMorph', chapter: '05 — Morph', bg: 'accent', text: 'BIẾN HÌNH' },
      { span: 2, skill: 'bwTwistZoom', chapter: '06 — Twist', bg: 'dark', text: 'KHOAN ĐÃ.', sub: 'Lật kèo trong một nhịp', params: { stampText: 'TOANG' } },
      usable.length >= 2
        ? { span: 2, skill: 'productFlow', chapter: '07 — Flow', bg: 'electric', text: 'TRẢI NGHIỆM', media: buildProductMediaPayload(usable[1], 2) }
        : { span: 2, skill: 'bigStat', chapter: '07 — Impact', bg: 'electric', text: '60 FPS', sub: 'chuẩn từng khung hình' },
      { span: 2, skill: 'wordSwap', chapter: '08 — CTA', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.' },
      { span: 2, skill: 'outroLockup', chapter: '09 — Fin', bg: 'dark', text: brandTitle, sub: tagline, params: { ...logoParams } },
    ];
  } else {
    specs = [
      { span: 1, skill: 'logoBurst', chapter: '01 — Hook', bg: 'dark', params: { ...logoParams } },
      { span: 2, skill: 'commentCard', chapter: '01 — Hook', bg: 'accent', text: 'HỎI NHANH', sub: 'Mẹo dựng mượt như studio', params: { author: '@viewer', badge: 'TOP' } },
      { span: 3, skill: 'kineticWord', chapter: '02 — Pain', bg: 'paper', text: brandTitle, sub: tagline },
      { span: 3, skill: 'beforeAfterSplit', chapter: '02 — Compare', bg: 'electric', text: 'TRƯỚC. SAU.', sub: 'khác biệt ngay lập tức', params: { beforeLabel: 'CŨ', afterLabel: 'MỚI' } },
      { span: 3, skill: 'tutorialFrame', chapter: '03 — Steps', bg: 'dark', text: 'CÀI ĐẶT NHANH', sub: 'Ba thông số cốt lõi', params: { step: 1, keyLabel: 'Shutter 180°' } },
      { span: 3, skill: 'speedrampCurve', chapter: '03 — Rhythm', bg: 'pop', text: 'SPEEDRAMP', sub: 'Ép cong mượt cú cắt', params: { curve: 'in-out' } },
      usable.length >= 1
        ? { span: 2, skill: 'productHero', chapter: '04 — Product', bg: 'paper', text: brandSingleLine, media: buildProductMediaPayload(usable[0], 2) }
        : { span: 2, skill: 'easingLines', chapter: '04 — Easing', bg: 'paper', text: 'MƯỢT MÀ' },
      { span: 2, skill: 'patternField', chapter: '04 — Systems', bg: 'accent' },
      { span: 2, skill: 'shapeMorph', chapter: '05 — Morph', bg: 'dark', text: 'BIẾN HÌNH' },
      { span: 2, skill: 'pointCloud3D', chapter: '05 — Depth', bg: 'pop' },
      { span: 2, skill: 'bwTwistZoom', chapter: '06 — Twist', bg: 'dark', text: 'KHOAN ĐÃ.', sub: 'Lật kèo trong một nhịp', params: { stampText: 'TOANG' } },
      usable.length >= 2
        ? { span: 3, skill: 'productFlow', chapter: '07 — Flow', bg: 'electric', text: 'TRẢI NGHIỆM', media: buildProductMediaPayload(usable[1], 3) }
        : { span: 3, skill: 'bigStat', chapter: '07 — Impact', bg: 'electric', text: '60 FPS', sub: 'chuẩn từng khung hình' },
      { span: 2, skill: 'wordSwap', chapter: '08 — CTA', bg: 'paper', text: 'NHANH. GỌN.\nCHUẨN.' },
      { span: 2, skill: 'outroLockup', chapter: '09 — Fin', bg: 'dark', text: brandTitle, sub: tagline, params: { ...logoParams } },
    ];
  }

  let cursor = 1;
  const blocks = specs.map((spec, idx) => {
    const block = {
      id: `b${idx + 1}`,
      bar: cursor,
      span: spec.span,
      skill: spec.skill,
      chapter: spec.chapter,
      bg: spec.bg,
      params: spec.params ? { ...spec.params } : {},
    };
    if (spec.text) block.text = spec.text;
    if (spec.sub) block.sub = spec.sub;
    if (spec.media) block.media = spec.media;
    cursor += spec.span;
    return block;
  });

  return {
    version: 1,
    bpm: REEL_BPM,
    bars,
    format,
    brand: { name: brandSingleLine, tagline },
    palette,
    hud: { label: `${brandSingleLine.toUpperCase()} · 2026`, show: true },
    blocks,
  };
}

function normalizeBarPositions(blocks) {
  let cursor = 1;
  return blocks.map((b) => {
    const span = Number.isInteger(b?.span) && b.span >= 1 ? b.span : 1;
    const bar = Number.isInteger(b?.bar) && b.bar >= 1 ? b.bar : cursor;
    cursor = bar + span;
    return { ...b, bar, span };
  });
}

function pickAlternateSkill(prevSkill, nextSkill) {
  return FILLER_SKILLS.find((sk) => sk !== prevSkill && sk !== nextSkill) || 'shapeMorph';
}

function pickAlternateBg(prevBg, nextBg, palette) {
  const keys = Object.keys(palette).filter((k) => parseHexRgb(palette[k]));
  for (const k of keys) {
    if (!sameBgColor(k, prevBg, palette) && !sameBgColor(k, nextBg, palette)) {
      return k;
    }
  }
  return keys.find((k) => !sameBgColor(k, prevBg, palette)) || keys[0] || 'dark';
}

function ensureSkillCopy(block) {
  const filler = FILLER_TEXT_BY_SKILL[block.skill];
  if (TEXT_REQUIRED_SKILLS.has(block.skill) && !String(block.text || '').trim()) {
    block.text = filler?.text || 'ĐỘT PHÁ';
  }
  if (block.skill === 'bigStat' && !String(block.text || '').trim() && block.params?.value == null) {
    block.text = filler?.text || '60 FPS';
  }
  if (filler?.sub && !block.sub) {
    block.sub = filler.sub;
  }
  return block;
}

function makeFillerBlock(prevBlock, nextBlock, span, palette, indexHint) {
  const skill = pickAlternateSkill(prevBlock?.skill, nextBlock?.skill);
  const bg = pickAlternateBg(prevBlock?.bg, nextBlock?.bg, palette);
  const block = {
    id: `b-fill-${indexHint}`,
    span,
    skill,
    chapter: '04 — Motion',
    bg,
    params: {},
  };
  return ensureSkillCopy(block);
}

export function mergeLockedReelBlocks(prevPlan, nextPlan, opts = {}) {
  const warnings = [];
  if (!nextPlan || typeof nextPlan !== 'object') {
    return {
      plan: prevPlan ? structuredClone(prevPlan) : buildFallbackReelPlan(),
      warnings: ['Kế hoạch mới không hợp lệ, giữ nguyên kế hoạch trước đó.'],
    };
  }
  if (!prevPlan || !Array.isArray(prevPlan.blocks)) {
    return { plan: structuredClone(nextPlan), warnings };
  }

  const allowMove = Boolean(opts.allowMove);
  const targetBars = [8, 16, 24, 32].includes(prevPlan.bars) ? prevPlan.bars : (nextPlan.bars || 8);
  const mergedPlan = structuredClone(nextPlan);
  mergedPlan.bpm = REEL_BPM;
  mergedPlan.bars = targetBars;
  const palette = {
    ...DEFAULT_REEL_PALETTE,
    ...(mergedPlan.palette && typeof mergedPlan.palette === 'object' ? mergedPlan.palette : {}),
  };
  mergedPlan.palette = palette;

  const prevBlocks = normalizeBarPositions(prevPlan.blocks);
  const lockedPrev = prevBlocks.filter((b) => b.locked === true);
  if (lockedPrev.length === 0) {
    return { plan: mergedPlan, warnings };
  }

  const nextBlocksRaw = Array.isArray(mergedPlan.blocks) ? normalizeBarPositions(mergedPlan.blocks) : [];
  const nextById = new Map();
  for (const nb of nextBlocksRaw) {
    if (nb.id) nextById.set(nb.id, nb);
  }

  // Prepare locked blocks with their desired bar positions
  const lockedEntries = lockedPrev.map((lb, order) => {
    const copy = structuredClone(lb);
    copy.locked = true;
    copy.span = Number.isInteger(copy.span) && copy.span >= 1 ? copy.span : 1;
    if (copy.userMedia && typeof copy.userMedia === 'object') {
      copy.media = { ...(copy.media || {}), ...structuredClone(copy.userMedia) };
    }
    let desiredBar = copy.bar;
    if (allowMove && copy.id && nextById.has(copy.id)) {
      desiredBar = nextById.get(copy.id).bar;
    }
    if (desiredBar < 1 || desiredBar + copy.span - 1 > targetBars) {
      warnings.push(`Khối đã khóa "${copy.id || copy.skill}" vượt ngoài phạm vi ${targetBars} ô, đã điều chỉnh vị trí.`);
      desiredBar = Math.max(1, Math.min(desiredBar, Math.max(1, targetBars - copy.span + 1)));
    }
    return { block: copy, desiredBar, order };
  });

  lockedEntries.sort((a, b) => a.desiredBar - b.desiredBar || a.order - b.order);

  // Resolve any overlap among locked blocks deterministically
  const placedLocked = [];
  let minStart = 1;
  for (const entry of lockedEntries) {
    let start = entry.desiredBar;
    if (start < minStart) {
      warnings.push(`Khối đã khóa "${entry.block.id || entry.block.skill}" bị chồng lấn vị trí, dời sang ô ${minStart}.`);
      start = minStart;
    }
    if (start + entry.block.span - 1 > targetBars) {
      warnings.push(`Khối đã khóa "${entry.block.id || entry.block.skill}" không đủ ô trống để giữ nguyên vị trí.`);
      start = Math.max(1, targetBars - entry.block.span + 1);
    }
    entry.block.bar = start;
    placedLocked.push(entry.block);
    minStart = start + entry.block.span;
  }

  const lockedIds = new Set(placedLocked.map((b) => b.id).filter(Boolean));
  const unlockedPool = nextBlocksRaw
    .filter((b) => !(b.id && lockedIds.has(b.id)))
    .map((b) => structuredClone(b));

  // Extract opener / closer from unlockedPool if bar 1 / targetBars are open
  const openerLocked = placedLocked[0]?.bar === 1;
  const lastPlaced = placedLocked[placedLocked.length - 1];
  const closerLocked = lastPlaced && lastPlaced.bar + lastPlaced.span - 1 >= targetBars;

  let openerBlock = null;
  if (!openerLocked) {
    const idx = unlockedPool.findIndex((b) => OPENER_SKILLS.has(b.skill));
    if (idx !== -1) {
      openerBlock = unlockedPool.splice(idx, 1)[0];
    } else {
      openerBlock = {
        id: 'b1',
        span: 1,
        skill: 'logoBurst',
        chapter: '01 — Identity',
        bg: 'dark',
        params: {},
      };
    }
  } else if (!OPENER_SKILLS.has(placedLocked[0].skill)) {
    warnings.push(`Khối mở đầu tại ô 1 đang bị khóa với kỹ năng "${placedLocked[0].skill}" (nên là logoBurst, kineticWord hoặc commentCard).`);
  }

  let closerBlock = null;
  if (!closerLocked) {
    let idx = -1;
    for (let i = unlockedPool.length - 1; i >= 0; i--) {
      if (unlockedPool[i].skill === 'outroLockup') {
        idx = i;
        break;
      }
    }
    if (idx !== -1) {
      closerBlock = unlockedPool.splice(idx, 1)[0];
    } else {
      const brandName = fitDisplayText(mergedPlan.brand?.name || 'MOTION', 4, 2);
      const tagline = fitSubText(mergedPlan.brand?.tagline || '', 6);
      closerBlock = {
        id: 'b-outro',
        span: 1,
        skill: 'outroLockup',
        chapter: '08 — Fin',
        bg: 'dark',
        text: brandName,
        ...(tagline ? { sub: tagline } : {}),
        params: {},
      };
    }
  } else if (lastPlaced.skill !== 'outroLockup') {
    warnings.push(`Khối cuối cùng tại ô ${lastPlaced.bar} đang bị khóa với kỹ năng "${lastPlaced.skill}" (yêu cầu outroLockup).`);
  }

  // Build gaps between locked blocks across [1 .. targetBars]
  const gaps = [];
  let cursor = 1;
  for (const lb of placedLocked) {
    if (lb.bar > cursor) {
      gaps.push({ startBar: cursor, length: lb.bar - cursor, items: [] });
    }
    cursor = lb.bar + lb.span;
  }
  if (cursor <= targetBars) {
    gaps.push({ startBar: cursor, length: targetBars - cursor + 1, items: [] });
  }

  if (gaps.length > 0) {
    const firstGap = gaps[0];
    const lastGap = gaps[gaps.length - 1];
    let firstReserved = 0;
    let lastReserved = 0;

    if (openerBlock && firstGap.startBar === 1) {
      const maxOpener = firstGap === lastGap && closerBlock ? Math.max(1, firstGap.length - 1) : firstGap.length;
      openerBlock.span = Math.max(1, Math.min(openerBlock.span || 1, maxOpener));
      firstReserved = openerBlock.span;
    }
    if (closerBlock && lastGap.startBar + lastGap.length - 1 === targetBars) {
      const availForCloser = lastGap.length - (firstGap === lastGap ? firstReserved : 0);
      if (availForCloser >= 1) {
        closerBlock.span = Math.max(1, Math.min(closerBlock.span || 1, availForCloser));
        lastReserved = closerBlock.span;
      } else {
        closerBlock = null;
      }
    }

    // Compute middle capacities
    const middleCaps = gaps.map((g, gi) => {
      let cap = g.length;
      if (gi === 0) cap -= firstReserved;
      if (gi === gaps.length - 1) cap -= lastReserved;
      return Math.max(0, cap);
    });
    const totalMiddleCap = middleCaps.reduce((s, c) => s + c, 0);

    // Shrink unlockedPool spans if needed to fit as many unlocked blocks as possible into totalMiddleCap
    const middlePool = unlockedPool.map((b) => ({ ...b, span: Number.isInteger(b.span) && b.span >= 1 ? b.span : 1 }));
    let poolSpanSum = middlePool.reduce((s, b) => s + b.span, 0);
    for (let i = middlePool.length - 1; i >= 0 && poolSpanSum > totalMiddleCap; i--) {
      if (middlePool[i].span > 1) {
        const reduceBy = Math.min(middlePool[i].span - 1, poolSpanSum - totalMiddleCap);
        middlePool[i].span -= reduceBy;
        poolSpanSum -= reduceBy;
      }
    }
    if (poolSpanSum > totalMiddleCap) {
      while (middlePool.length > 0 && poolSpanSum > totalMiddleCap) {
        const dropped = middlePool.pop();
        poolSpanSum -= dropped.span;
      }
      warnings.push('Một số khối không khóa đã được rút gọn để giữ nguyên các khối đã khóa.');
    }

    // Fill each gap's middle capacity
    for (let gi = 0; gi < gaps.length; gi++) {
      let rem = middleCaps[gi];
      const items = [];
      while (rem > 0 && middlePool.length > 0) {
        const next = middlePool.shift();
        const usedSpan = Math.min(next.span, rem);
        next.span = usedSpan;
        items.push(next);
        rem -= usedSpan;
      }
      // If gap still has leftover bars, expand existing items first, then add fillers
      if (rem > 0) {
        for (const it of items) {
          if (rem <= 0) break;
          if (it.span < 2) {
            it.span += 1;
            rem -= 1;
          }
        }
        while (rem > 0) {
          const fillSpan = Math.min(2, rem);
          const prevRef = items[items.length - 1] || (gi === 0 ? openerBlock : placedLocked[gi - 1]);
          const nextRef = gi === gaps.length - 1 && closerBlock ? closerBlock : placedLocked[gi];
          items.push(makeFillerBlock(prevRef, nextRef, fillSpan, palette, gi * 10 + items.length + 1));
          rem -= fillSpan;
        }
      }

      if (gi === 0 && openerBlock && firstReserved > 0) {
        gaps[gi].items.push(openerBlock);
      }
      gaps[gi].items.push(...items);
      if (gi === gaps.length - 1 && closerBlock && lastReserved > 0) {
        gaps[gi].items.push(closerBlock);
      }
    }
  }

  // Interleave gaps and placedLocked into final ordered block array
  const combined = [];
  let gapIdx = 0;
  let lockIdx = 0;
  let barCursor = 1;
  while (gapIdx < gaps.length || lockIdx < placedLocked.length) {
    const g = gaps[gapIdx];
    const l = placedLocked[lockIdx];
    if (g && (!l || g.startBar < l.bar)) {
      for (const item of g.items) {
        item.bar = barCursor;
        barCursor += item.span;
        combined.push(item);
      }
      gapIdx += 1;
    } else if (l) {
      l.bar = barCursor;
      barCursor += l.span;
      combined.push(l);
      lockIdx += 1;
    }
  }

  // Resolve adjacent duplicate skills/bgs on unlocked blocks without altering locked blocks
  const usedIds = new Set(combined.filter((b) => b.locked && b.id).map((b) => b.id));
  for (let i = 0; i < combined.length; i++) {
    const cur = combined[i];
    const prev = i > 0 ? combined[i - 1] : null;
    const next = i < combined.length - 1 ? combined[i + 1] : null;

    if (cur.locked) {
      if (prev && prev.locked && cur.skill === prev.skill) {
        warnings.push(`Hai khối đã khóa liền kề (${prev.id || i} và ${cur.id || i + 1}) có cùng skill "${cur.skill}".`);
      }
      if (prev && prev.locked && sameBgColor(cur.bg, prev.bg, palette)) {
        warnings.push(`Hai khối đã khóa liền kề (${prev.id || i} và ${cur.id || i + 1}) có cùng màu nền "${cur.bg}".`);
      }
      continue;
    }

    const collidesSkill = (prev && cur.skill === prev.skill) || (next && cur.skill === next.skill);
    if (collidesSkill) {
      if (i === 0) {
        const alt = cur.skill === 'logoBurst' ? 'kineticWord' : 'logoBurst';
        if (!next || next.skill !== alt) {
          cur.skill = alt;
          ensureSkillCopy(cur);
        }
      } else if (i === combined.length - 1) {
        warnings.push(`Khối cuối "outroLockup" liền kề với khối đã khóa có cùng skill.`);
      } else {
        cur.skill = pickAlternateSkill(prev?.skill, next?.skill);
        ensureSkillCopy(cur);
      }
    }

    const collidesBg =
      (prev && sameBgColor(cur.bg, prev.bg, palette)) ||
      (next && sameBgColor(cur.bg, next.bg, palette));
    if (collidesBg) {
      cur.bg = pickAlternateBg(prev?.bg, next?.bg, palette);
      if (cur.ink) {
        const bgHex = resolveColorHex(cur.bg, palette) || palette.dark;
        cur.ink = pickInkForBg(bgHex, palette);
      }
    }

    if (!cur.id || usedIds.has(cur.id)) {
      let n = i + 1;
      while (usedIds.has(`b${n}`)) n += 1;
      cur.id = `b${n}`;
    }
    usedIds.add(cur.id);
  }

  mergedPlan.blocks = combined;
  return { plan: mergedPlan, warnings };
}
