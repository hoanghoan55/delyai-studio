import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse } from 'acorn';

const BRAND_KIT_SCHEMA_VERSION = 1;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const MASCOT_VARIANTS = new Set(['bot', 'bird', 'creator', 'spark']);
const MASCOT_ACCESSORIES = new Set(['none', 'glasses', 'tie', 'crown', 'headset']);
const MASCOT_PLACEMENTS = new Set(['corner_host', 'hero_intro_outro', 'every_scene']);
const MAX_IMAGE_DATA_URL_LEN = 2_000_000;

const DEFAULT_MASCOT_COLORS = {
  primary: '#7C3AED',
  secondary: '#F59E0B',
  body: '#F8FAFC',
  skin: '#FCD5B5',
  eyeGlow: '#38BDF8',
  stroke: '#182230',
};

const DEFAULT_BRAND_PALETTE = {
  ink: '#F8FAFC',
  paper: '#0F172A',
  accent1: '#7C3AED',
  accent2: '#22D3EE',
  accent3: '#F59E0B',
};

function slugify(text) {
  const s = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return s || 'brand';
}

function sanitizeScope(ownerId) {
  const raw = String(ownerId || 'local').trim();
  if (!raw) return 'local';
  return raw.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'local';
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pickHex(v, fallback) {
  const s = String(v || '').trim();
  return HEX_RE.test(s) ? s.toUpperCase() : fallback;
}

function pickStr(v, maxLen, fallback = '') {
  if (typeof v !== 'string') return fallback;
  return v.replace(/\r?\n/g, '\n').trim().slice(0, maxLen);
}

export function normalizeBrandKit(raw = {}, existing = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const prev = existing && typeof existing === 'object' ? existing : {};
  const name = pickStr(src.name ?? prev.name, 80, '');
  if (!name) {
    const err = new Error('Tên Brand Kit không được để trống');
    err.status = 400;
    throw err;
  }

  const rawVoice = { ...(prev.voiceDna || {}), ...(src.voiceDna && typeof src.voiceDna === 'object' ? src.voiceDna : {}) };
  const toneTags = Array.isArray(rawVoice.toneTags)
    ? rawVoice.toneTags.map((x) => pickStr(String(x || ''), 40)).filter(Boolean).slice(0, 6)
    : [];

  const rawMascot = { ...(prev.mascot || {}), ...(src.mascot && typeof src.mascot === 'object' ? src.mascot : {}) };
  const mascotMode = rawMascot.mode === 'custom_image' ? 'custom_image' : 'preset';
  let imageDataUrl = typeof rawMascot.imageDataUrl === 'string' ? rawMascot.imageDataUrl.trim() : '';
  if (imageDataUrl) {
    if (imageDataUrl.length > MAX_IMAGE_DATA_URL_LEN) {
      const err = new Error('Ảnh nhân vật vượt quá dung lượng cho phép (tối đa ~1.5 MB). Hãy nén nhẹ PNG/WebP rồi tải lại.');
      err.status = 400;
      throw err;
    }
    if (!/^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i.test(imageDataUrl)) {
      const err = new Error('Ảnh nhân vật phải là PNG, JPG, WebP hoặc SVG hợp lệ.');
      err.status = 400;
      throw err;
    }
  } else {
    imageDataUrl = '';
  }

  const rawMC = { ...DEFAULT_MASCOT_COLORS, ...(prev.mascot?.colors || {}), ...(rawMascot.colors || {}) };
  const rawVisual = { ...(prev.visual || {}), ...(src.visual && typeof src.visual === 'object' ? src.visual : {}) };
  const rawPal = { ...DEFAULT_BRAND_PALETTE, ...(prev.visual?.palette || {}), ...(rawVisual.palette || {}) };
  const rawAudio = { ...(prev.audio || {}), ...(src.audio && typeof src.audio === 'object' ? src.audio : {}) };

  const now = new Date().toISOString();
  const id = prev.id || `bkit-${slugify(name)}-${crypto.randomBytes(3).toString('hex')}`;

  return {
    schemaVersion: BRAND_KIT_SCHEMA_VERSION,
    id,
    ownerId: String(src.ownerId ?? prev.ownerId ?? 'local'),
    name,
    tagline: pickStr(src.tagline ?? prev.tagline, 160, ''),
    isDefault: Boolean(src.isDefault ?? prev.isDefault ?? false),
    voiceDna: {
      enabled: rawVoice.enabled !== false,
      persona: pickStr(rawVoice.persona, 240, ''),
      pronouns: pickStr(rawVoice.pronouns, 80, ''),
      toneTags,
      signatureHook: pickStr(rawVoice.signatureHook, 200, ''),
      signatureCta: pickStr(rawVoice.signatureCta, 200, ''),
      vocabularyDo: pickStr(rawVoice.vocabularyDo, 300, ''),
      vocabularyAvoid: pickStr(rawVoice.vocabularyAvoid, 300, ''),
      writingSample: pickStr(rawVoice.writingSample, 1200, ''),
    },
    mascot: {
      enabled: Boolean(rawMascot.enabled),
      name: pickStr(rawMascot.name, 60, name),
      mode: mascotMode,
      variant: MASCOT_VARIANTS.has(rawMascot.variant) ? rawMascot.variant : 'bot',
      accessory: MASCOT_ACCESSORIES.has(rawMascot.accessory) ? rawMascot.accessory : 'none',
      colors: {
        primary: pickHex(rawMC.primary, DEFAULT_MASCOT_COLORS.primary),
        secondary: pickHex(rawMC.secondary, DEFAULT_MASCOT_COLORS.secondary),
        body: pickHex(rawMC.body, DEFAULT_MASCOT_COLORS.body),
        skin: pickHex(rawMC.skin, DEFAULT_MASCOT_COLORS.skin),
        eyeGlow: pickHex(rawMC.eyeGlow, DEFAULT_MASCOT_COLORS.eyeGlow),
        stroke: pickHex(rawMC.stroke, DEFAULT_MASCOT_COLORS.stroke),
      },
      imageDataUrl,
      mouthX: Math.round(clampNum(rawMascot.mouthX, 40, 360, 200)),
      mouthY: Math.round(clampNum(rawMascot.mouthY, 40, 370, 235)),
      mouthScale: +clampNum(rawMascot.mouthScale, 0.4, 2.2, 1.0).toFixed(2),
      showEyes: Boolean(rawMascot.showEyes),
      eyeY: Math.round(clampNum(rawMascot.eyeY, 40, 340, 165)),
      placement: MASCOT_PLACEMENTS.has(rawMascot.placement) ? rawMascot.placement : 'corner_host',
      side: rawMascot.side === 'left' ? 'left' : 'right',
    },
    visual: {
      lockPalette: Boolean(rawVisual.lockPalette),
      palette: {
        ink: pickHex(rawPal.ink, DEFAULT_BRAND_PALETTE.ink),
        paper: pickHex(rawPal.paper, DEFAULT_BRAND_PALETTE.paper),
        accent1: pickHex(rawPal.accent1, DEFAULT_BRAND_PALETTE.accent1),
        accent2: pickHex(rawPal.accent2, DEFAULT_BRAND_PALETTE.accent2),
        accent3: pickHex(rawPal.accent3, DEFAULT_BRAND_PALETTE.accent3),
      },
      font: pickStr(rawVisual.font, 80, ''),
    },
    audio: {
      ttsProvider: ['vieneu', 'elevenlabs'].includes(String(rawAudio.ttsProvider || '').trim())
        ? String(rawAudio.ttsProvider).trim()
        : '',
      ttsVoiceId: pickStr(rawAudio.ttsVoiceId, 80, ''),
      ttsVoiceName: pickStr(rawAudio.ttsVoiceName, 80, ''),
      ttsSpeed: Math.round(clampNum(rawAudio.ttsSpeed, -20, 20, 0)),
    },
    createdAt: prev.createdAt || now,
    updatedAt: now,
  };
}

export function materializeBrandKitMedia(brandKit, projectDir) {
  const m = brandKit?.mascot;
  if (!m?.enabled || m.mode !== 'custom_image' || !m.imageDataUrl || !projectDir) return '';
  const match = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([A-Za-z0-9+/=\s]+)$/i.exec(m.imageDataUrl.trim());
  if (!match) return '';
  const mimeSub = match[1].toLowerCase();
  const ext = mimeSub === 'jpeg' ? 'jpg' : mimeSub === 'svg+xml' ? 'svg' : mimeSub;
  const rel = `media/brand-mascot.${ext}`;
  const outDir = path.join(projectDir, 'media');
  fs.mkdirSync(outDir, { recursive: true });
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  fs.writeFileSync(path.join(projectDir, rel), buf);
  return rel;
}

export function brandVoicePromptBlock(brandKit, { language = 'vi' } = {}) {
  const v = brandKit?.voiceDna;
  if (!brandKit || !v?.enabled) return '';
  const isEn = String(language || '').toLowerCase().startsWith('en');
  const lines = [];
  if (v.persona) lines.push(`- ${isEn ? 'Brand Persona' : 'Nhân vật đại diện'}: ${v.persona}`);
  if (v.pronouns) lines.push(`- ${isEn ? 'Pronouns / Address' : 'Đại từ xưng hô BẮT BUỘC'}: ${v.pronouns}`);
  if (v.toneTags?.length) lines.push(`- ${isEn ? 'Tone Attributes' : 'Sắc thái giọng điệu'}: ${v.toneTags.join(', ')}`);
  if (v.signatureHook) lines.push(`- ${isEn ? 'Opening Hook Pattern' : 'Mẫu mở đầu đặc trưng'}: "${v.signatureHook}"`);
  if (v.signatureCta) lines.push(`- ${isEn ? 'Closing CTA Pattern' : 'Mẫu kết / CTA đặc trưng'}: "${v.signatureCta}"`);
  if (v.vocabularyDo) lines.push(`- ${isEn ? 'Preferred Signature Vocabulary' : 'Từ vựng thương hiệu NÊN DÙNG'}: ${v.vocabularyDo}`);
  if (v.vocabularyAvoid) lines.push(`- ${isEn ? 'Forbidden Words / Style Anti-Patterns' : 'TỪ CẤM DÙNG (tuyệt đối né)'}: ${v.vocabularyAvoid}`);
  if (v.writingSample) {
    lines.push(
      isEn
        ? `- Writing Style Reference Sample (IMMITATE syntax, sentence cadence, rhythm and attitude ONLY; NEVER copy old facts):\n"""\n${v.writingSample}\n"""`
        : `- Đoạn văn mẫu để BẮT CHƯỚC NHỊP ĐIỆU & CÚ PHÁP (CHỈ học cách ngắt câu, năng lượng và xưng hô; KHÔNG chép dữ kiện cũ):\n"""\n${v.writingSample}\n"""`
    );
  }
  if (!lines.length) return '';
  const hdr = isEn
    ? `# BRAND VOICE DNA ("${brandKit.name}") — MANDATORY COPYWRITING STYLE`
    : `# BRAND VOICE DNA — HỒ SƠ HÀNH VĂN THƯƠNG HIỆU ("${brandKit.name}")`;
  return `\n${hdr}\n${lines.join('\n')}\n`;
}

export function brandStoryboardBlock(brandKit) {
  if (!brandKit) return '';
  const blocks = [];
  if (brandKit.visual?.lockPalette) {
    const p = brandKit.visual.palette || DEFAULT_BRAND_PALETTE;
    blocks.push(
      `# BRAND VISUAL LOCK ("${brandKit.name}")\n`
      + `- BẮT BUỘC dùng bảng màu thương hiệu: ink=${p.ink}, paper=${p.paper}, accent1=${p.accent1}, accent2=${p.accent2}, accent3=${p.accent3}.`
      + (brandKit.visual.font ? `\n- Ưu tiên phông chữ: "${brandKit.visual.font}".` : '')
    );
  }
  if (brandKit.mascot?.enabled) {
    const m = brandKit.mascot;
    const sideLabel = m.side === 'left' ? 'góc DƯỚI TRÁI' : 'góc DƯỚI PHẢI';
    const scopeLabel = m.placement === 'hero_intro_outro'
      ? 'cảnh mở màn và cảnh kết'
      : 'suốt các cảnh';
    blocks.push(
      `# BRAND MASCOT HOST ("${m.name || brandKit.name}")\n`
      + `- Video có nhân vật thương hiệu nhép miệng tự động theo giọng đọc xuất hiện ở ${sideLabel} (${scopeLabel}). `
      + `Khi thiết kế bố cục từng cảnh, chừa vùng thoáng nhỏ ở ${sideLabel} (phía trên lề phụ đề đáy H*0.76) để mascot nổi bật không che chữ chính.`
    );
  }
  return blocks.length ? `\n${blocks.join('\n\n')}\n` : '';
}

function buildAccessoryExtraParts(accessory, colors) {
  if (!accessory || accessory === 'none') return null;
  const stroke = colors.stroke || '#182230';
  const accent = colors.secondary || '#F59E0B';
  if (accessory === 'glasses') {
    return {
      accessory: {
        z: 7,
        parent: 'head',
        pivot: [200, 142],
        svg: `<g stroke="${stroke}" stroke-width="6" fill="rgba(255,255,255,0.16)"><rect x="144" y="122" width="48" height="36" rx="11"/><rect x="208" y="122" width="48" height="36" rx="11"/><path d="M192 140 L208 140" fill="none"/></g>`,
      },
    };
  }
  if (accessory === 'tie') {
    return {
      accessory: {
        z: 7,
        parent: 'body',
        pivot: [200, 224],
        svg: `<path d="M190 220 L210 220 L216 286 L200 304 L184 286 Z" fill="${accent}" stroke="${stroke}" stroke-width="5" stroke-linejoin="round"/><rect x="190" y="216" width="20" height="14" rx="4" fill="${accent}" stroke="${stroke}" stroke-width="5"/>`,
      },
    };
  }
  if (accessory === 'crown') {
    return {
      accessory: {
        z: 7,
        parent: 'head',
        pivot: [200, 62],
        svg: `<path d="M158 84 L164 46 L186 68 L200 38 L214 68 L236 46 L242 84 Z" fill="${accent}" stroke="${stroke}" stroke-width="6" stroke-linejoin="round"/>`,
      },
    };
  }
  if (accessory === 'headset') {
    return {
      accessory: {
        z: 7,
        parent: 'head',
        pivot: [200, 130],
        svg: `<path d="M108 148 C108 76 292 76 292 148" fill="none" stroke="${stroke}" stroke-width="10" stroke-linecap="round"/><rect x="92" y="126" width="24" height="50" rx="10" fill="${accent}" stroke="${stroke}" stroke-width="6"/><rect x="284" y="126" width="24" height="50" rx="10" fill="${accent}" stroke="${stroke}" stroke-width="6"/><path d="M104 168 Q128 196 168 184" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/><circle cx="172" cy="184" r="7" fill="${accent}" stroke="${stroke}" stroke-width="4"/>`,
      },
    };
  }
  return null;
}

export function buildBrandMascotSetupCode(brandKit, { mascotRelFile = '', vName = 'V' } = {}) {
  const m = brandKit?.mascot;
  if (!m?.enabled) return '';
  if (m.mode === 'custom_image' && mascotRelFile) {
    const mx = Math.round(clampNum(m.mouthX, 40, 360, 200));
    const my = Math.round(clampNum(m.mouthY, 40, 370, 235));
    const ms = +clampNum(m.mouthScale, 0.4, 2.2, 1.0).toFixed(2);
    const wHalf = Math.round(20 * ms);
    const wideHalf = Math.round(25 * ms);
    const stroke = m.colors?.stroke || '#182230';
    const lipFill = m.colors?.secondary || '#FB7185';
    const eyeY = Math.round(clampNum(m.eyeY, 40, 340, 165));
    const eyesPart = m.showEyes
      ? `eyes: { parent: 'body', pivot: [200, ${eyeY}], z: 2, states: { open: '<circle cx="174" cy="${eyeY}" r="9" fill="${stroke}"/><circle cx="226" cy="${eyeY}" r="9" fill="${stroke}"/><circle cx="177" cy="${eyeY - 3}" r="3" fill="#FFFFFF"/><circle cx="229" cy="${eyeY - 3}" r="3" fill="#FFFFFF"/>', blink: '<rect x="164" y="${eyeY - 2}" width="20" height="5" rx="2.5" fill="${stroke}"/><rect x="216" y="${eyeY - 2}" width="20" height="5" rx="2.5" fill="${stroke}"/>' } }, `
      : '';
    const mouthSpec = `{ parent: 'body', pivot: [${mx}, ${my}], z: 3, states: { `
      + `idle: '<path d="M${mx - wHalf} ${my} Q${mx} ${my + Math.round(10 * ms)} ${mx + wHalf} ${my}" stroke="${stroke}" stroke-width="5.5" stroke-linecap="round" fill="none"/>', `
      + `talk: '<ellipse cx="${mx}" cy="${my + Math.round(2 * ms)}" rx="${Math.round(16 * ms)}" ry="${Math.round(8 * ms)}" fill="${stroke}"/>', `
      + `wide: '<ellipse cx="${mx}" cy="${my + Math.round(3 * ms)}" rx="${wideHalf}" ry="${Math.round(13 * ms)}" fill="${lipFill}" stroke="${stroke}" stroke-width="4.5"/>', `
      + `happy: '<path d="M${mx - wHalf} ${my - 2} Q${mx} ${my + Math.round(18 * ms)} ${mx + wHalf} ${my - 2} Z" fill="${stroke}"/>', `
      + `oh: '<circle cx="${mx}" cy="${my + Math.round(2 * ms)}" r="${Math.round(10 * ms)}" fill="${stroke}"/>' `
      + `} }`;
    return `${vName}.kit.svgRig('brand-mascot', { viewBox: [0, 0, 400, 400], parts: { body: { image: ${JSON.stringify(mascotRelFile)}, box: [45, 30, 310, 330], fit: 'contain', pivot: [200, 220], z: 1 }, ${eyesPart}mouth: ${mouthSpec} } });`;
  }
  const extraParts = buildAccessoryExtraParts(m.accessory, m.colors || DEFAULT_MASCOT_COLORS);
  const spec = {
    variant: m.variant || 'bot',
    colors: m.colors || DEFAULT_MASCOT_COLORS,
    ...(extraParts ? { extraParts } : {}),
  };
  return `${vName}.kit.cartoonMascot('brand-mascot', ${JSON.stringify(spec)});`;
}

export function brandCodegenBlock(brandKit, { mascotRelFile = '' } = {}) {
  const m = brandKit?.mascot;
  if (!m?.enabled) return '';
  if (m.mode === 'custom_image' && !mascotRelFile) return '';
  const setupLine = buildBrandMascotSetupCode(brandKit, { mascotRelFile, vName: 'V' });
  const sideExpr = m.side === 'left' ? 'R.W * 0.055' : 'R.W - _bmW - R.W * 0.055';
  const scopeNote = m.placement === 'hero_intro_outro'
    ? 'gọi ít nhất ở cảnh mở đầu (s1) và cảnh kết'
    : 'gọi trong mọi cảnh chính của video';
  return (
    `\n# BRAND MASCOT LIP-SYNC ("${m.name || brandKit.name}")\n`
    + `- Trong \`setup(V)\`, đăng ký nhân vật thương hiệu:\n  \`${setupLine}\`\n`
    + `- Trong draw(t) (${scopeNote}), vẽ mascot nhép miệng tự động khớp VO bằng:\n`
    + `  \`R.V.kit.drawSvgRig('brand-mascot', { x: ${sideExpr}, y: R.H > R.W ? R.H * 0.575 : R.H * 0.52, w: _bmW, h: _bmH, t, absT: R.now, blink: true, lipSync: true, breath: 0.024, shadow: true })\`\n`
  );
}

function getPropKey(p) {
  if (!p || p.computed) return null;
  if (p.key?.type === 'Identifier') return p.key.name;
  if (p.key?.type === 'Literal') return String(p.key.value);
  return null;
}

function findSceneNodes(ast) {
  const fnNodes = new Map();
  let setupFn = null;
  let scenesArr = null;
  for (const stmt of ast.body || []) {
    if (stmt.type === 'FunctionDeclaration' && stmt.id?.name) {
      fnNodes.set(stmt.id.name, stmt);
      if (stmt.id.name === 'setup') setupFn = stmt;
    } else if (stmt.type === 'VariableDeclaration') {
      for (const decl of stmt.declarations || []) {
        if (decl.id?.name === 'SCENES' && decl.init?.type === 'ArrayExpression') {
          scenesArr = decl.init;
        }
        if (
          decl.id?.type === 'Identifier'
          && decl.init
          && (decl.init.type === 'FunctionExpression' || decl.init.type === 'ArrowFunctionExpression')
        ) {
          fnNodes.set(decl.id.name, decl.init);
          if (decl.id.name === 'setup') setupFn = decl.init;
        }
      }
    }
  }
  const scenes = [];
  if (scenesArr) {
    scenesArr.elements.forEach((el, idx) => {
      if (!el || el.type !== 'ObjectExpression') return;
      let fnName = `s${idx + 1}`;
      let inlineFn = null;
      for (const p of el.properties || []) {
        if (p.type !== 'Property') continue;
        const k = getPropKey(p);
        if (k === 'draw' || k === 'fn') {
          if (p.value?.type === 'Identifier') fnName = p.value.name;
          else if (p.value?.type === 'FunctionExpression' || p.value?.type === 'ArrowFunctionExpression') inlineFn = p.value;
        }
      }
      scenes.push({
        index: idx,
        fnName,
        fnNode: inlineFn || fnNodes.get(fnName) || fnNodes.get(`s${idx + 1}`) || null,
      });
    });
  }
  return { setupFn, scenes, fnNodes };
}

export function ensureBrandMascotInCode(code, brandKit, { mascotRelFile = '' } = {}) {
  const m = brandKit?.mascot;
  const src = String(code || '');
  if (!src.trim() || !m?.enabled) {
    return { code: src, injectedSetup: false, injectedScenes: 0 };
  }
  if (m.mode === 'custom_image' && !mascotRelFile) {
    return { code: src, injectedSetup: false, injectedScenes: 0 };
  }

  let ast;
  try {
    ast = parse(src, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return { code: src, injectedSetup: false, injectedScenes: 0 };
  }

  let stage1 = src;
  let injectedSetup = false;
  const { setupFn } = findSceneNodes(ast);

  const setupSnippet = setupFn?.body
    ? src.slice(setupFn.body.start, setupFn.body.end)
    : '';
  const hasSetupReg = setupSnippet.includes("'brand-mascot'") || setupSnippet.includes('"brand-mascot"');

  if (!hasSetupReg) {
    injectedSetup = true;
    if (setupFn && setupFn.body?.type === 'BlockStatement') {
      const vName = setupFn.params?.[0]?.type === 'Identifier' ? setupFn.params[0].name : 'V';
      const regCode = buildBrandMascotSetupCode(brandKit, { mascotRelFile, vName });
      if (setupFn.params?.length === 0 && setupFn.type === 'FunctionDeclaration') {
        const parenOpen = src.indexOf('(', setupFn.id?.end || setupFn.start);
        const parenClose = src.indexOf(')', parenOpen);
        const insertBodyPos = setupFn.body.end - 1;
        stage1 = src.slice(0, parenOpen + 1) + 'V' + src.slice(parenClose, insertBodyPos) + `\n  ${regCode}\n` + src.slice(insertBodyPos);
      } else {
        const insertBodyPos = setupFn.body.end - 1;
        stage1 = src.slice(0, insertBodyPos) + `\n  ${regCode}\n` + src.slice(insertBodyPos);
      }
    } else {
      const regCode = buildBrandMascotSetupCode(brandKit, { mascotRelFile, vName: 'V' });
      stage1 = `function setup(V) {\n  ${regCode}\n}\n\n` + src;
    }
  }

  let ast2;
  try {
    ast2 = parse(stage1, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return { code: stage1, injectedSetup, injectedScenes: 0 };
  }

  const { scenes } = findSceneNodes(ast2);
  if (!scenes.length) {
    return { code: stage1, injectedSetup, injectedScenes: 0 };
  }

  const targetIdxSet = m.placement === 'hero_intro_outro'
    ? new Set([0, scenes.length - 1])
    : new Set(scenes.map((_, i) => i));

  const edits = [];
  let injectedScenes = 0;

  for (const sc of scenes) {
    if (!targetIdxSet.has(sc.index) || !sc.fnNode || sc.fnNode.body?.type !== 'BlockStatement') continue;
    const fnSlice = stage1.slice(sc.fnNode.start, sc.fnNode.end);
    if (fnSlice.includes("'brand-mascot'") || fnSlice.includes('"brand-mascot"')) continue;

    const params = sc.fnNode.params || [];
    const paramT = (params.length === 1 && params[0]?.type === 'Identifier')
      ? params[0].name
      : (params.find((p) => p?.type === 'Identifier' && p.name === 't')?.name
        || (params[1]?.type === 'Identifier' ? params[1].name : (params[0]?.type === 'Identifier' ? params[0].name : '0')));

    const stmts = sc.fnNode.body.body || [];
    const lastStmt = stmts[stmts.length - 1];
    const insertPos = lastStmt?.type === 'ReturnStatement' ? lastStmt.start : sc.fnNode.body.end - 1;
    const xExpr = m.side === 'left' ? 'R.W * 0.055' : 'R.W - _bmW - R.W * 0.055';
    const drawCall = `\n  {\n`
      + `    const _bmV = (typeof R !== 'undefined' && R.V) ? R.V : (typeof V !== 'undefined' ? V : null);\n`
      + `    if (_bmV && _bmV.kit && typeof _bmV.kit.drawSvgRig === 'function' && typeof R !== 'undefined') {\n`
      + `      const _bmPort = R.H > R.W;\n`
      + `      const _bmW = _bmPort ? R.W * 0.25 : R.W * 0.175;\n`
      + `      const _bmH = _bmPort ? R.H * 0.175 : R.H * 0.24;\n`
      + `      const _bmX = ${xExpr};\n`
      + `      const _bmY = _bmPort ? R.H * 0.575 : R.H * 0.52;\n`
      + `      _bmV.kit.drawSvgRig('brand-mascot', { x: _bmX, y: _bmY, w: _bmW, h: _bmH, t: ${paramT}, absT: (typeof R.now === 'number') ? R.now : ${paramT}, blink: true, lipSync: true, breath: 0.024, shadow: true });\n`
      + `    }\n`
      + `  }\n`;
    edits.push({ start: insertPos, end: insertPos, code: drawCall });
    injectedScenes++;
  }

  let finalCode = stage1;
  if (edits.length) {
    edits.sort((a, b) => b.start - a.start);
    let lastStart = Infinity;
    for (const e of edits) {
      if (e.end > lastStart) continue;
      finalCode = finalCode.slice(0, e.start) + e.code + finalCode.slice(e.end);
      lastStart = e.start;
    }
  }

  try {
    parse(finalCode, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return { code: src, injectedSetup: false, injectedScenes: 0 };
  }

  return { code: finalCode, injectedSetup, injectedScenes };
}

export class BrandKitStore {
  constructor(projectsDir, { r2Storage = null } = {}) {
    this.projectsDir = projectsDir;
    this.rootDir = path.join(projectsDir, '.brand-kits');
    this.r2Storage = r2Storage || null;
    this._loadedScopes = new Set();
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  initCloudSync(r2Storage) {
    this.r2Storage = r2Storage || null;
  }

  _scopeDir(ownerId) {
    const dir = path.join(this.rootDir, sanitizeScope(ownerId));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  _filePath(ownerId, id) {
    const safeId = String(id || '').replace(/[^a-zA-Z0-9._-]+/g, '_');
    return path.join(this._scopeDir(ownerId), `${safeId}.json`);
  }

  _r2Key(ownerId, rel) {
    return `brand-kits/${sanitizeScope(ownerId)}/${rel}`;
  }

  summarize(kit) {
    if (!kit) return null;
    return {
      schemaVersion: kit.schemaVersion || BRAND_KIT_SCHEMA_VERSION,
      id: kit.id,
      ownerId: kit.ownerId,
      name: kit.name,
      tagline: kit.tagline || '',
      isDefault: Boolean(kit.isDefault),
      voiceDna: kit.voiceDna,
      mascot: kit.mascot,
      visual: kit.visual,
      audio: kit.audio,
      createdAt: kit.createdAt,
      updatedAt: kit.updatedAt,
    };
  }

  async _syncScopeIndex(ownerId) {
    if (!this.r2Storage?.isConfigured?.()) return;
    const scopeDir = this._scopeDir(ownerId);
    const ids = fs.readdirSync(scopeDir)
      .filter((f) => f.endsWith('.json') && f !== 'index.json')
      .map((f) => f.slice(0, -5));
    try {
      await this.r2Storage.uploadJson(this._r2Key(ownerId, 'index.json'), { ids, updatedAt: new Date().toISOString() });
    } catch {
      // Non-fatal cloud sync
    }
  }

  async ensureScopeLoaded(ownerId) {
    const scope = sanitizeScope(ownerId);
    if (this._loadedScopes.has(scope)) return;
    this._loadedScopes.add(scope);
    if (!this.r2Storage?.isConfigured?.()) return;
    try {
      const idxDoc = await this.r2Storage.downloadJson(this._r2Key(ownerId, 'index.json'), { retries: 1, timeoutMs: 12000 });
      const ids = Array.isArray(idxDoc?.ids) ? idxDoc.ids : [];
      const scopeDir = this._scopeDir(ownerId);
      for (const id of ids) {
        const localFile = this._filePath(ownerId, id);
        if (fs.existsSync(localFile)) continue;
        const kit = await this.r2Storage.downloadJson(this._r2Key(ownerId, `${id}.json`), { retries: 1, timeoutMs: 12000 });
        if (kit?.id) {
          fs.mkdirSync(scopeDir, { recursive: true });
          fs.writeFileSync(localFile, JSON.stringify(kit, null, 2));
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  _readAllInScopeDir(scopeDir) {
    if (!fs.existsSync(scopeDir)) return [];
    const out = [];
    for (const f of fs.readdirSync(scopeDir)) {
      if (!f.endsWith('.json') || f === 'index.json') continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(scopeDir, f), 'utf8'));
        if (parsed?.id) out.push(parsed);
      } catch {
        // Ignore corrupt file
      }
    }
    return out;
  }

  async _clearOtherDefaults(ownerId, activeId) {
    const scopeDir = this._scopeDir(ownerId);
    for (const kit of this._readAllInScopeDir(scopeDir)) {
      if (kit.id !== activeId && kit.isDefault) {
        kit.isDefault = false;
        fs.writeFileSync(this._filePath(ownerId, kit.id), JSON.stringify(kit, null, 2));
        if (this.r2Storage?.isConfigured?.()) {
          try { await this.r2Storage.uploadJson(this._r2Key(ownerId, `${kit.id}.json`), kit); } catch {}
        }
      }
    }
  }

  async list({ ownerId = 'local', isAdmin = false } = {}) {
    await this.ensureScopeLoaded(ownerId);
    const items = [];
    if (isAdmin) {
      for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        for (const kit of this._readAllInScopeDir(path.join(this.rootDir, entry.name))) {
          items.push(this.summarize(kit));
        }
      }
    } else {
      for (const kit of this._readAllInScopeDir(this._scopeDir(ownerId))) {
        if (!kit.ownerId || String(kit.ownerId) === String(ownerId) || String(kit.ownerId) === 'local') {
          items.push(this.summarize(kit));
        }
      }
    }
    items.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
    });
    return items;
  }

  _locateFileById(id, ownerId = null) {
    const safeId = String(id || '').replace(/[^a-zA-Z0-9._-]+/g, '_');
    if (ownerId) {
      const direct = this._filePath(ownerId, safeId);
      if (fs.existsSync(direct)) return direct;
    }
    if (!fs.existsSync(this.rootDir)) return null;
    for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const cand = path.join(this.rootDir, entry.name, `${safeId}.json`);
      if (fs.existsSync(cand)) return cand;
    }
    return null;
  }

  async get(id, { ownerId = null, isAdmin = false } = {}) {
    if (ownerId) await this.ensureScopeLoaded(ownerId);
    let file = this._locateFileById(id, ownerId);
    if (!file && ownerId && this.r2Storage?.isConfigured?.()) {
      try {
        const kit = await this.r2Storage.downloadJson(this._r2Key(ownerId, `${id}.json`), { retries: 1, timeoutMs: 12000 });
        if (kit?.id) {
          file = this._filePath(ownerId, kit.id);
          fs.writeFileSync(file, JSON.stringify(kit, null, 2));
        }
      } catch {}
    }
    if (!file || !fs.existsSync(file)) return null;
    const kit = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isAdmin && ownerId && kit.ownerId && String(kit.ownerId) !== String(ownerId)) {
      const err = new Error('Bạn không có quyền truy cập Brand Kit này');
      err.status = 403;
      throw err;
    }
    return kit;
  }

  async _persist(kit) {
    const ownerId = kit.ownerId || 'local';
    if (kit.isDefault) {
      await this._clearOtherDefaults(ownerId, kit.id);
    }
    fs.writeFileSync(this._filePath(ownerId, kit.id), JSON.stringify(kit, null, 2));
    if (this.r2Storage?.isConfigured?.()) {
      try {
        await this.r2Storage.uploadJson(this._r2Key(ownerId, `${kit.id}.json`), kit);
        await this._syncScopeIndex(ownerId);
      } catch {}
    }
    return this.summarize(kit);
  }

  async create(raw = {}, { ownerId = 'local' } = {}) {
    await this.ensureScopeLoaded(ownerId);
    const existingList = this._readAllInScopeDir(this._scopeDir(ownerId));
    const kit = normalizeBrandKit({
      ...raw,
      ownerId: ownerId || 'local',
      isDefault: raw?.isDefault !== undefined ? Boolean(raw.isDefault) : existingList.length === 0,
    });
    return this._persist(kit);
  }

  async update(id, patch = {}, { ownerId = null, isAdmin = false } = {}) {
    const existing = await this.get(id, { ownerId, isAdmin });
    if (!existing) return null;
    const updated = normalizeBrandKit({ ...patch, ownerId: existing.ownerId }, existing);
    return this._persist(updated);
  }

  async delete(id, { ownerId = null, isAdmin = false } = {}) {
    const kit = await this.get(id, { ownerId, isAdmin });
    if (!kit) return false;
    const owner = kit.ownerId || ownerId || 'local';
    const file = this._filePath(owner, kit.id);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    if (this.r2Storage?.isConfigured?.()) {
      try {
        await this.r2Storage.deleteObject(this._r2Key(owner, `${kit.id}.json`));
        await this._syncScopeIndex(owner);
      } catch {}
    }
    return true;
  }
}
