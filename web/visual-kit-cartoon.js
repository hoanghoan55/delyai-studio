// Cartoon 2D & Articulated SVG Rigging Kit:
// - V.kit.svgRig / V.kit.drawSvgRig: multi-part hierarchical SVG puppet with VO lip-sync, auto-blink, breath, squash/stretch & 10fps boil
// - V.kit.cartoonMascot: ready-to-animate multi-part cartoon characters (bot, bird/owl, creator, spark)
// - V.kit.speechBubble / V.kit.comicBurst / V.kit.boilPath / V.kit.cartoonStage: crisp 2D Cartoon & Comic FX

const TAU = Math.PI * 2;

const clamp = (v, a = 0, b = 1) => {
  if (!Number.isFinite(v)) return a;
  return v < a ? a : v > b ? b : v;
};

const easeOutCubic = p => 1 - Math.pow(1 - clamp(p), 3);
const easeOutBack = (p, s = 1.70158) => {
  const q = clamp(p);
  if (q <= 0) return 0;
  if (q >= 1) return 1;
  const u = q - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};

function hashStr(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function detRand(seed, step = 0) {
  let a = ((seed ^ Math.imul(step + 1, 0x9e3779b1)) >>> 0) || 1;
  a = (a + 0x6d2b79f5) >>> 0;
  let x = Math.imul(a ^ (a >>> 15), a | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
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
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function isDarkColor(hex) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return false;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 < 130;
}

function mixHex(hexA, hexB, t) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return hexA || hexB || '#2563EB';
  const k = clamp(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

function parseViewBox(spec) {
  if (Array.isArray(spec?.viewBox) && spec.viewBox.length === 4 && spec.viewBox.every(Number.isFinite)) {
    const [vx, vy, vw, vh] = spec.viewBox;
    if (vw > 0 && vh > 0) return [vx, vy, vw, vh];
  }
  if (typeof spec?.viewBox === 'string') {
    const nums = spec.viewBox.trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) return nums;
  }
  const w = Number.isFinite(spec?.width) && spec.width > 0 ? spec.width : 400;
  const h = Number.isFinite(spec?.height) && spec.height > 0 ? spec.height : 400;
  return [0, 0, w, h];
}

function wrapPartSvg(markup, vb) {
  const raw = String(markup ?? '').trim();
  if (!raw) throw new Error('SVG rig part markup must be a non-empty string');
  const [vx, vy, vw, vh] = vb;
  if (/^<svg[\s>]/i.test(raw)) {
    let out = raw;
    if (!/\bxmlns=/.test(out)) out = out.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    if (!/\bviewBox=/i.test(out)) out = out.replace(/^<svg/i, `<svg viewBox="${vx} ${vy} ${vw} ${vh}"`);
    return out;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">${raw}</svg>`;
}

function resolvePivot(pivot, vb, pivotSpace) {
  const [vx, vy, vw, vh] = vb;
  if (!Array.isArray(pivot) || pivot.length !== 2 || !pivot.every(Number.isFinite)) {
    return [vx + vw * 0.5, vy + vh * 0.5];
  }
  const [px, py] = pivot;
  const isViewBox = pivotSpace === 'viewBox' || Math.abs(px) > 1 || Math.abs(py) > 1;
  return isViewBox ? [px, py] : [vx + px * vw, vy + py * vh];
}

function parsePartBox(rawBox, fallbackVB) {
  if (Array.isArray(rawBox) && rawBox.length === 4 && rawBox.every(Number.isFinite) && rawBox[2] > 0 && rawBox[3] > 0) {
    return [rawBox[0], rawBox[1], rawBox[2], rawBox[3]];
  }
  if (rawBox && typeof rawBox === 'object' && [rawBox.x, rawBox.y, rawBox.w, rawBox.h].every(Number.isFinite) && rawBox.w > 0 && rawBox.h > 0) {
    return [rawBox.x, rawBox.y, rawBox.w, rawBox.h];
  }
  return fallbackVB;
}

function fitRectInBox(natW, natH, box, fit = 'contain') {
  const [bx, by, bw, bh] = box;
  if (fit === 'stretch' || !(natW > 0 && natH > 0)) {
    return [bx, by, bw, bh];
  }
  const s = fit === 'cover' ? Math.max(bw / natW, bh / natH) : Math.min(bw / natW, bh / natH);
  const dw = natW * s;
  const dh = natH * s;
  return [bx + (bw - dw) * 0.5, by + (bh - dh) * 0.5, dw, dh];
}

function computeLipSyncState(V, absT, cfg) {
  const closedState = cfg.closedState || 'idle';
  const talkState = cfg.talkState || cfg.openState || 'talk';
  const wideState = cfg.wideState || 'wide';

  if (typeof cfg.active === 'boolean') {
    if (!cfg.active) return closedState;
    const wave = 0.5 + 0.36 * Math.sin(absT * 19.5) + 0.2 * Math.sin(absT * 31.3);
    if (wave > 0.72) return wideState;
    if (wave > 0.28) return talkState;
    return closedState;
  }

  const voList = (V.R?.clock && Array.isArray(V.R.clock.vo) && V.R.clock.vo.length)
    ? V.R.clock.vo
    : (Array.isArray(V.projectData?.VO) ? V.projectData.VO : []);

  if (!voList.length || !Number.isFinite(absT)) return closedState;

  let activeVo = null;
  for (let i = 0; i < voList.length; i++) {
    const v = voList[i];
    if (!v || !Number.isFinite(v.t)) continue;
    const dur = Number.isFinite(v.d) && v.d > 0 ? v.d : 2.2;
    if (absT >= v.t - 0.02 && absT <= v.t + dur + 0.02) {
      activeVo = { ...v, d: dur };
      break;
    }
  }
  if (!activeVo) return closedState;

  const rel = Math.max(0, absT - activeVo.t);
  if (Array.isArray(activeVo.syl) && activeVo.syl.length) {
    const first = activeVo.syl[0];
    const last = activeVo.syl[activeVo.syl.length - 1];
    const isRel = (first?.t0 ?? 0) < activeVo.t * 0.5 && (last?.t1 ?? 0) <= activeVo.d + 0.35;
    const probe = isRel ? rel : absT;
    for (let i = 0; i < activeVo.syl.length; i++) {
      const s = activeVo.syl[i];
      if (!s || !Number.isFinite(s.t0) || !Number.isFinite(s.t1)) continue;
      if (probe >= s.t0 && probe <= s.t1) {
        const span = Math.max(0.03, s.t1 - s.t0);
        const u = clamp((probe - s.t0) / span);
        const env = Math.sin(Math.PI * u);
        if (env > 0.64) return wideState;
        if (env > 0.16) return talkState;
        return closedState;
      }
    }
    return closedState;
  }

  // Deterministic syllable-like speech envelope when per-syllable timestamps are unavailable
  const seed = (activeVo.t * 7.13) % 10;
  const phrasePause = Math.sin(rel * 3.8 + seed) > -0.78 ? 1 : 0;
  const edgeFade = Math.min(1, rel / 0.08, Math.max(0, (activeVo.d - rel) / 0.09));
  const wave = (0.5 + 0.34 * Math.sin(rel * 19.5 + seed) + 0.22 * Math.sin(rel * 31.7 + seed * 2.1)) * phrasePause * edgeFade;
  if (wave > 0.68) return wideState;
  if (wave > 0.26) return talkState;
  return closedState;
}

function buildMascotSpec(variant, colors) {
  const c = {
    primary: colors.primary || '#2563EB',
    secondary: colors.secondary || '#F59E0B',
    body: colors.body || '#F8FAFC',
    skin: colors.skin || '#FCD5B5',
    stroke: colors.stroke || '#182230',
    eye: colors.eye || '#182230',
    highlight: colors.highlight || '#FFFFFF',
  };
  const v = String(variant || 'bot').toLowerCase();
  const primaryDark = mixHex(c.primary, '#0F172A', 0.24);
  const primaryLight = mixHex(c.primary, '#FFFFFF', 0.35);
  const secondaryLight = mixHex(c.secondary, '#FFFFFF', 0.32);

  if (v === 'bird' || v === 'owl') {
    const belly = mixHex(c.primary, '#FFFFFF', 0.78);
    return {
      viewBox: [0, 0, 400, 400],
      parts: {
        feet: {
          z: 1,
          pivot: [200, 355],
          svg: `
            <path d="M164 334 L156 364 M164 360 L146 364 M164 360 L174 366" stroke="${c.secondary}" stroke-width="11" stroke-linecap="round" fill="none"/>
            <path d="M236 334 L244 364 M236 360 L226 366 M236 360 L254 364" stroke="${c.secondary}" stroke-width="11" stroke-linecap="round" fill="none"/>
          `,
        },
        leftWing: {
          z: 2,
          parent: 'body',
          pivot: [122, 232],
          svg: `
            <path d="M132 214 C82 222 64 272 90 306 C108 328 134 304 138 264 Z" fill="${primaryDark}" stroke="${c.stroke}" stroke-width="9" stroke-linejoin="round"/>
            <path d="M116 244 C98 256 96 278 106 292" stroke="${primaryLight}" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.7"/>
          `,
        },
        rightWing: {
          z: 2,
          parent: 'body',
          pivot: [278, 232],
          svg: `
            <path d="M268 214 C318 222 336 272 310 306 C292 328 266 304 262 264 Z" fill="${primaryDark}" stroke="${c.stroke}" stroke-width="9" stroke-linejoin="round"/>
            <path d="M284 244 C302 256 304 278 294 292" stroke="${primaryLight}" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.7"/>
          `,
        },
        body: {
          z: 3,
          pivot: [200, 330],
          svg: `
            <ellipse cx="200" cy="252" rx="88" ry="92" fill="${c.primary}" stroke="${c.stroke}" stroke-width="10"/>
            <ellipse cx="200" cy="272" rx="58" ry="60" fill="${belly}"/>
            <path d="M174 252 Q186 264 198 252 M202 252 Q214 264 226 252 M186 278 Q200 290 214 278" stroke="${primaryLight}" stroke-width="6" stroke-linecap="round" fill="none"/>
          `,
        },
        head: {
          z: 4,
          parent: 'body',
          pivot: [200, 178],
          svg: `
            <path d="M188 78 Q174 42 204 54 Q224 38 222 78 Z" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="8" stroke-linejoin="round"/>
            <circle cx="200" cy="144" r="76" fill="${c.primary}" stroke="${c.stroke}" stroke-width="10"/>
            <ellipse cx="168" cy="154" rx="18" ry="10" fill="#FB7185" opacity="0.34"/>
            <ellipse cx="232" cy="154" rx="18" ry="10" fill="#FB7185" opacity="0.34"/>
          `,
        },
        eyes: {
          z: 5,
          parent: 'head',
          pivot: [200, 134],
          states: {
            open: `
              <circle cx="166" cy="134" r="22" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8"/>
              <circle cx="234" cy="134" r="22" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8"/>
              <circle cx="170" cy="134" r="10" fill="${c.eye}"/>
              <circle cx="230" cy="134" r="10" fill="${c.eye}"/>
              <circle cx="174" cy="129" r="3.8" fill="#FFFFFF"/>
              <circle cx="234" cy="129" r="3.8" fill="#FFFFFF"/>
            `,
            blink: `
              <path d="M148 136 Q166 150 184 136" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
              <path d="M216 136 Q234 150 252 136" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
            `,
            happy: `
              <path d="M148 138 Q166 118 184 138" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
              <path d="M216 138 Q234 118 252 138" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
            `,
            surprised: `
              <circle cx="166" cy="132" r="25" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8"/>
              <circle cx="234" cy="132" r="25" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8"/>
              <circle cx="166" cy="132" r="7" fill="${c.eye}"/>
              <circle cx="234" cy="132" r="7" fill="${c.eye}"/>
            `,
            wink: `
              <circle cx="166" cy="134" r="22" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8"/>
              <circle cx="170" cy="134" r="10" fill="${c.eye}"/>
              <circle cx="174" cy="129" r="3.8" fill="#FFFFFF"/>
              <path d="M216 136 Q234 120 252 136" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
            `,
          },
        },
        mouth: {
          z: 6,
          parent: 'head',
          pivot: [200, 164],
          states: {
            idle: `<path d="M184 156 L216 156 L200 180 Z" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>`,
            talk: `
              <path d="M182 154 L218 154 L200 172 Z" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>
              <ellipse cx="200" cy="176" rx="13" ry="10" fill="#991B1B" stroke="${c.stroke}" stroke-width="6"/>
              <path d="M188 180 Q200 192 212 180" fill="${secondaryLight}" stroke="${c.stroke}" stroke-width="6" stroke-linejoin="round"/>
            `,
            wide: `
              <path d="M180 150 L220 150 L200 168 Z" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>
              <ellipse cx="200" cy="178" rx="16" ry="15" fill="#991B1B" stroke="${c.stroke}" stroke-width="6"/>
              <ellipse cx="200" cy="186" rx="10" ry="6" fill="#FB7185"/>
            `,
            happy: `
              <path d="M182 154 L218 154 L200 178 Z" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>
              <path d="M186 160 Q200 170 214 160" stroke="${c.stroke}" stroke-width="5" stroke-linecap="round" fill="none"/>
            `,
            oh: `<circle cx="200" cy="172" r="13" fill="#991B1B" stroke="${c.stroke}" stroke-width="7"/>`,
          },
        },
      },
    };
  }

  if (v === 'creator' || v === 'human' || v === 'host') {
    const hair = colors.hair || '#1E293B';
    return {
      viewBox: [0, 0, 400, 400],
      parts: {
        leftArm: {
          z: 2,
          parent: 'body',
          pivot: [130, 250],
          svg: `
            <path d="M132 248 C96 260 80 296 92 326" stroke="${c.stroke}" stroke-width="48" stroke-linecap="round" fill="none"/>
            <path d="M132 248 C96 260 80 296 92 326" stroke="${c.primary}" stroke-width="30" stroke-linecap="round" fill="none"/>
            <circle cx="92" cy="330" r="20" fill="${c.skin}" stroke="${c.stroke}" stroke-width="9"/>
          `,
        },
        rightArm: {
          z: 2,
          parent: 'body',
          pivot: [270, 250],
          svg: `
            <path d="M268 248 C306 254 328 228 336 196" stroke="${c.stroke}" stroke-width="48" stroke-linecap="round" fill="none"/>
            <path d="M268 248 C306 254 328 228 336 196" stroke="${c.primary}" stroke-width="30" stroke-linecap="round" fill="none"/>
            <circle cx="338" cy="190" r="21" fill="${c.skin}" stroke="${c.stroke}" stroke-width="9"/>
          `,
        },
        body: {
          z: 3,
          pivot: [200, 355],
          svg: `
            <path d="M118 358 C122 262 150 232 200 232 C250 232 278 262 282 358 Z" fill="${c.primary}" stroke="${c.stroke}" stroke-width="10" stroke-linejoin="round"/>
            <path d="M174 234 L200 264 L226 234" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8" stroke-linejoin="round"/>
            <rect x="184" y="204" width="32" height="36" rx="14" fill="${c.skin}" stroke="${c.stroke}" stroke-width="8"/>
          `,
        },
        head: {
          z: 4,
          parent: 'body',
          pivot: [200, 212],
          svg: `
            <circle cx="122" cy="146" r="16" fill="${c.skin}" stroke="${c.stroke}" stroke-width="8"/>
            <circle cx="278" cy="146" r="16" fill="${c.skin}" stroke="${c.stroke}" stroke-width="8"/>
            <rect x="128" y="72" width="144" height="146" rx="68" fill="${c.skin}" stroke="${c.stroke}" stroke-width="10"/>
            <path d="M124 128 C120 62 174 42 228 52 C264 58 282 88 276 128 C258 98 224 92 184 98 C156 102 138 112 124 128 Z" fill="${hair}" stroke="${c.stroke}" stroke-width="9" stroke-linejoin="round"/>
            <ellipse cx="156" cy="164" rx="14" ry="8" fill="#FB7185" opacity="0.32"/>
            <ellipse cx="244" cy="164" rx="14" ry="8" fill="#FB7185" opacity="0.32"/>
          `,
        },
        eyes: {
          z: 5,
          parent: 'head',
          pivot: [200, 144],
          states: {
            open: `
              <path d="M154 124 Q170 116 184 122" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <path d="M216 122 Q230 116 246 124" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <circle cx="170" cy="146" r="11" fill="${c.eye}"/>
              <circle cx="230" cy="146" r="11" fill="${c.eye}"/>
              <circle cx="174" cy="142" r="3.8" fill="#FFFFFF"/>
              <circle cx="234" cy="142" r="3.8" fill="#FFFFFF"/>
            `,
            blink: `
              <path d="M154 126 Q170 120 184 126" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <path d="M216 126 Q230 120 246 126" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <path d="M156 148 Q170 158 184 148" stroke="${c.stroke}" stroke-width="8" stroke-linecap="round" fill="none"/>
              <path d="M216 148 Q230 158 244 148" stroke="${c.stroke}" stroke-width="8" stroke-linecap="round" fill="none"/>
            `,
            happy: `
              <path d="M154 120 Q170 110 184 118" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <path d="M216 118 Q230 110 246 120" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <path d="M156 148 Q170 132 184 148" stroke="${c.stroke}" stroke-width="8" stroke-linecap="round" fill="none"/>
              <path d="M216 148 Q230 132 244 148" stroke="${c.stroke}" stroke-width="8" stroke-linecap="round" fill="none"/>
            `,
            surprised: `
              <path d="M154 114 Q170 104 184 112" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <path d="M216 112 Q230 104 246 114" stroke="${hair}" stroke-width="7" stroke-linecap="round" fill="none"/>
              <circle cx="170" cy="146" r="15" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="230" cy="146" r="15" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="170" cy="146" r="6" fill="${c.eye}"/>
              <circle cx="230" cy="146" r="6" fill="${c.eye}"/>
            `,
            wink: `
              <circle cx="170" cy="146" r="11" fill="${c.eye}"/>
              <circle cx="174" cy="142" r="3.8" fill="#FFFFFF"/>
              <path d="M216 148 Q230 136 244 148" stroke="${c.stroke}" stroke-width="8" stroke-linecap="round" fill="none"/>
            `,
          },
        },
        mouth: {
          z: 6,
          parent: 'head',
          pivot: [200, 182],
          states: {
            idle: `<path d="M180 180 Q200 194 220 180" stroke="${c.stroke}" stroke-width="8" stroke-linecap="round" fill="none"/>`,
            talk: `
              <path d="M178 176 Q200 174 222 176 Q218 198 200 198 Q182 198 178 176 Z" fill="#991B1B" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>
              <path d="M186 179 L214 179" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"/>
            `,
            wide: `
              <path d="M174 174 Q200 170 226 174 Q224 206 200 206 Q176 206 174 174 Z" fill="#991B1B" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>
              <path d="M184 178 L216 178" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round"/>
              <ellipse cx="200" cy="198" rx="12" ry="6" fill="#FB7185"/>
            `,
            happy: `
              <path d="M174 176 Q200 208 226 176 Z" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7" stroke-linejoin="round"/>
            `,
            oh: `<ellipse cx="200" cy="186" rx="12" ry="15" fill="#991B1B" stroke="${c.stroke}" stroke-width="7"/>`,
          },
        },
      },
    };
  }

  if (v === 'spark' || v === 'blob' || v === 'buddy') {
    return {
      viewBox: [0, 0, 400, 400],
      parts: {
        leftArm: {
          z: 5,
          parent: 'body',
          pivot: [104, 224],
          svg: `<circle cx="72" cy="234" r="24" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="9"/>`,
        },
        rightArm: {
          z: 5,
          parent: 'body',
          pivot: [296, 224],
          svg: `<circle cx="328" cy="202" r="24" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="9"/>`,
        },
        body: {
          z: 3,
          pivot: [200, 326],
          svg: `
            <path d="M200 66 C268 66 308 124 304 206 C300 296 266 336 200 336 C134 336 100 296 96 206 C92 124 132 66 200 66 Z" fill="${c.primary}" stroke="${c.stroke}" stroke-width="10"/>
            <path d="M148 106 C164 90 190 86 212 90" stroke="${c.highlight}" stroke-width="11" stroke-linecap="round" fill="none" opacity="0.65"/>
            <ellipse cx="146" cy="212" rx="18" ry="10" fill="#FB7185" opacity="0.36"/>
            <ellipse cx="254" cy="212" rx="18" ry="10" fill="#FB7185" opacity="0.36"/>
          `,
        },
        head: {
          z: 4,
          parent: 'body',
          pivot: [200, 190],
          svg: `<circle cx="200" cy="64" r="14" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="7"/>`,
        },
        eyes: {
          z: 5,
          parent: 'head',
          pivot: [200, 184],
          states: {
            open: `
              <circle cx="164" cy="184" r="18" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="236" cy="184" r="18" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="168" cy="184" r="9" fill="${c.eye}"/>
              <circle cx="232" cy="184" r="9" fill="${c.eye}"/>
              <circle cx="171" cy="180" r="3.5" fill="#FFFFFF"/>
              <circle cx="235" cy="180" r="3.5" fill="#FFFFFF"/>
            `,
            blink: `
              <path d="M148 186 Q164 198 180 186" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
              <path d="M220 186 Q236 198 252 186" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
            `,
            happy: `
              <path d="M148 188 Q164 168 180 188" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
              <path d="M220 188 Q236 168 252 188" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
            `,
            surprised: `
              <circle cx="164" cy="182" r="22" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="236" cy="182" r="22" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="164" cy="182" r="7" fill="${c.eye}"/>
              <circle cx="236" cy="182" r="7" fill="${c.eye}"/>
            `,
            wink: `
              <circle cx="164" cy="184" r="18" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="7"/>
              <circle cx="168" cy="184" r="9" fill="${c.eye}"/>
              <path d="M220 186 Q236 170 252 186" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>
            `,
          },
        },
        mouth: {
          z: 6,
          parent: 'head',
          pivot: [200, 226],
          states: {
            idle: `<path d="M178 224 Q200 242 222 224" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round" fill="none"/>`,
            talk: `
              <path d="M178 220 Q200 218 222 220 Q220 246 200 246 Q180 246 178 220 Z" fill="#991B1B" stroke="${c.stroke}" stroke-width="8" stroke-linejoin="round"/>
              <ellipse cx="200" cy="239" rx="10" ry="5" fill="#FB7185"/>
            `,
            wide: `
              <path d="M172 216 Q200 212 228 216 Q226 254 200 254 Q174 254 172 216 Z" fill="#991B1B" stroke="${c.stroke}" stroke-width="8" stroke-linejoin="round"/>
              <ellipse cx="200" cy="244" rx="13" ry="7" fill="#FB7185"/>
            `,
            happy: `<path d="M172 220 Q200 256 228 220 Z" fill="#FFFFFF" stroke="${c.stroke}" stroke-width="8" stroke-linejoin="round"/>`,
            oh: `<circle cx="200" cy="230" r="15" fill="#991B1B" stroke="${c.stroke}" stroke-width="8"/>`,
          },
        },
      },
    };
  }

  // Default: 'bot' — Expressive Editorial AI Companion Robot
  const visor = '#0F172A';
  const glowEye = colors.eyeGlow || '#38BDF8';
  return {
    viewBox: [0, 0, 400, 400],
    parts: {
      leftArm: {
        z: 2,
        parent: 'body',
        pivot: [122, 244],
        svg: `
          <path d="M124 244 C94 256 80 286 92 312" stroke="${c.stroke}" stroke-width="38" stroke-linecap="round" fill="none"/>
          <path d="M124 244 C94 256 80 286 92 312" stroke="${c.body}" stroke-width="20" stroke-linecap="round" fill="none"/>
          <circle cx="92" cy="316" r="19" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="9"/>
        `,
      },
      rightArm: {
        z: 2,
        parent: 'body',
        pivot: [278, 244],
        svg: `
          <path d="M276 244 C310 244 330 218 334 186" stroke="${c.stroke}" stroke-width="38" stroke-linecap="round" fill="none"/>
          <path d="M276 244 C310 244 330 218 334 186" stroke="${c.body}" stroke-width="20" stroke-linecap="round" fill="none"/>
          <circle cx="334" cy="182" r="20" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="9"/>
        `,
      },
      body: {
        z: 3,
        pivot: [200, 340],
        svg: `
          <rect x="132" y="218" width="136" height="114" rx="46" fill="${c.body}" stroke="${c.stroke}" stroke-width="10"/>
          <rect x="160" y="246" width="80" height="44" rx="16" fill="${c.primary}" stroke="${c.stroke}" stroke-width="7"/>
          <circle cx="182" cy="268" r="7" fill="${c.highlight}"/>
          <rect x="198" y="262" width="28" height="12" rx="6" fill="${c.secondary}"/>
          <path d="M168 332 L162 356 M232 332 L238 356" stroke="${c.stroke}" stroke-width="12" stroke-linecap="round"/>
          <rect x="142" y="352" width="38" height="16" rx="8" fill="${c.primary}" stroke="${c.stroke}" stroke-width="7"/>
          <rect x="220" y="352" width="38" height="16" rx="8" fill="${c.primary}" stroke="${c.stroke}" stroke-width="7"/>
        `,
      },
      head: {
        z: 4,
        parent: 'body',
        pivot: [200, 212],
        svg: `
          <line x1="200" y1="86" x2="200" y2="54" stroke="${c.stroke}" stroke-width="9" stroke-linecap="round"/>
          <circle cx="200" cy="46" r="16" fill="${c.secondary}" stroke="${c.stroke}" stroke-width="8"/>
          <circle cx="195" cy="41" r="4.5" fill="#FFFFFF" opacity="0.85"/>
          <rect x="98" y="130" width="20" height="44" rx="10" fill="${c.primary}" stroke="${c.stroke}" stroke-width="8"/>
          <rect x="282" y="130" width="20" height="44" rx="10" fill="${c.primary}" stroke="${c.stroke}" stroke-width="8"/>
          <rect x="114" y="84" width="172" height="128" rx="48" fill="${c.body}" stroke="${c.stroke}" stroke-width="10"/>
          <rect x="132" y="106" width="136" height="86" rx="30" fill="${visor}" stroke="${c.stroke}" stroke-width="6"/>
          <path d="M148 118 L184 118" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" opacity="0.22"/>
        `,
      },
      eyes: {
        z: 5,
        parent: 'head',
        pivot: [200, 142],
        states: {
          open: `
            <circle cx="170" cy="142" r="15" fill="${glowEye}"/>
            <circle cx="230" cy="142" r="15" fill="${glowEye}"/>
            <circle cx="175" cy="137" r="5" fill="#FFFFFF"/>
            <circle cx="235" cy="137" r="5" fill="#FFFFFF"/>
          `,
          blink: `
            <rect x="154" y="139" width="32" height="8" rx="4" fill="${glowEye}"/>
            <rect x="214" y="139" width="32" height="8" rx="4" fill="${glowEye}"/>
          `,
          happy: `
            <path d="M154 146 Q170 126 186 146" stroke="${glowEye}" stroke-width="9" stroke-linecap="round" fill="none"/>
            <path d="M214 146 Q230 126 246 146" stroke="${glowEye}" stroke-width="9" stroke-linecap="round" fill="none"/>
          `,
          surprised: `
            <circle cx="170" cy="140" r="18" fill="none" stroke="${glowEye}" stroke-width="7"/>
            <circle cx="230" cy="140" r="18" fill="none" stroke="${glowEye}" stroke-width="7"/>
            <circle cx="170" cy="140" r="6" fill="#FFFFFF"/>
            <circle cx="230" cy="140" r="6" fill="#FFFFFF"/>
          `,
          wink: `
            <circle cx="170" cy="142" r="15" fill="${glowEye}"/>
            <circle cx="175" cy="137" r="5" fill="#FFFFFF"/>
            <path d="M214 146 Q230 130 246 146" stroke="${glowEye}" stroke-width="9" stroke-linecap="round" fill="none"/>
          `,
        },
      },
      mouth: {
        z: 6,
        parent: 'head',
        pivot: [200, 174],
        states: {
          idle: `<path d="M182 172 Q200 184 218 172" stroke="${glowEye}" stroke-width="7" stroke-linecap="round" fill="none"/>`,
          talk: `<rect x="178" y="166" width="44" height="16" rx="8" fill="${glowEye}" opacity="0.92"/>`,
          wide: `<rect x="172" y="162" width="56" height="22" rx="11" fill="${c.secondary}" stroke="${glowEye}" stroke-width="4"/>`,
          happy: `<path d="M176 168 Q200 192 224 168 Z" fill="${glowEye}"/>`,
          oh: `<circle cx="200" cy="173" r="11" fill="${glowEye}"/>`,
        },
      },
    },
  };
}

function wrapTextLines(R, text, maxW, fontSize, weight, maxLines = 3) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const ctx = R.ctx;
  ctx.save();
  try {
    const fam = (R.__P?.font || 'Be Vietnam Pro').replace(/"/g, '');
    ctx.font = `${weight} ${fontSize}px "${fam}", system-ui, sans-serif`;
    const lines = [];
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = cur + ' ' + words[i];
      if (ctx.measureText(next).width <= maxW || lines.length >= maxLines - 1) {
        cur = next;
      } else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
    return lines.slice(0, maxLines);
  } finally {
    ctx.restore();
  }
}

export function createCartoonKit(V, theme) {
  const R = V.R;

  function svgRig(key, spec = {}) {
    if (typeof key !== 'string' || !key.trim()) throw new Error('V.kit.svgRig requires a non-empty string key');
    const cacheKey = 'kit:svgRig:' + key;
    if (V.cache.has(cacheKey)) {
      if (V.hotReloading) return V.cache.get(cacheKey);
      throw new Error('Duplicate SVG rig key: ' + key);
    }
    const rawParts = spec?.parts;
    if (!rawParts || typeof rawParts !== 'object' || Array.isArray(rawParts)) {
      throw new Error(`SVG rig "${key}" requires a parts object`);
    }
    const entries = Object.entries(rawParts);
    if (!entries.length || entries.length > 48) {
      throw new Error(`SVG rig "${key}" must have between 1 and 48 parts`);
    }

    const viewBox = parseViewBox(spec);
    const parts = {};
    const orderedIds = [];

    entries.forEach(([partId, rawDef], idx) => {
      const def = typeof rawDef === 'string' ? { svg: rawDef } : (rawDef || {});
      const partVB = def.viewBox ? parseViewBox(def) : viewBox;
      const partBox = parsePartBox(def.box, partVB);
      const rawSingle = typeof rawDef === 'string'
        ? rawDef
        : (def.logo != null || def.image != null || def.svgKey != null)
          ? { logo: def.logo, image: def.image, svgKey: def.svgKey, box: def.box, fit: def.fit, svg: def.svg }
          : def.svg;
      const stateEntries = def.states && typeof def.states === 'object' && Object.keys(def.states).length
        ? Object.entries(def.states)
        : [['default', rawSingle]];

      const stateKeys = {};
      const stateMeta = {};
      let defaultState = null;
      for (const [stName, rawStateVal] of stateEntries) {
        if (!defaultState) defaultState = stName;
        const stObj = (rawStateVal && typeof rawStateVal === 'object') ? rawStateVal : { svg: rawStateVal };
        const stBox = parsePartBox(stObj.box !== undefined ? stObj.box : def.box, partBox);
        const stFit = stObj.fit || def.fit || null;

        if (stObj.logo != null && String(stObj.logo).trim()) {
          const logoId = String(stObj.logo).trim();
          if (!/^[a-z0-9-]+$/.test(logoId)) {
            throw new Error(`SVG rig "${key}" part "${partId}" invalid logo id: ${logoId}`);
          }
          const imgKey = 'rig:logo:' + logoId;
          if (!V.images.has(imgKey)) V.logo(imgKey, logoId);
          stateKeys[stName] = imgKey;
          stateMeta[stName] = { source: 'image', imgKey, isLogo: true, box: stBox, fit: stFit || 'contain' };
        } else if (stObj.image != null && String(stObj.image).trim()) {
          const imgRef = String(stObj.image).trim();
          let imgKey = imgRef;
          if (!V.images.has(imgRef)) {
            if (imgRef.includes('/')) {
              imgKey = 'rig:img:' + imgRef;
              if (!V.images.has(imgKey)) V.image(imgKey, imgRef);
            } else {
              throw new Error(`SVG rig "${key}" part "${partId}" image not found in V.images (pass file path or preloaded V.image key): ${imgRef}`);
            }
          }
          stateKeys[stName] = imgKey;
          stateMeta[stName] = { source: 'image', imgKey, isLogo: false, box: stBox, fit: stFit || 'contain' };
        } else if (stObj.svgKey != null && String(stObj.svgKey).trim()) {
          const svgKey = String(stObj.svgKey).trim();
          stateKeys[stName] = svgKey;
          stateMeta[stName] = { source: 'vector', svgKey, box: stBox, fit: stFit || 'contain' };
        } else {
          const svgKey = `rig:${key}:${partId}:${stName}`;
          V.svg(svgKey, wrapPartSvg(stObj.svg, partVB));
          stateKeys[stName] = svgKey;
          stateMeta[stName] = { source: 'vector', svgKey, box: stBox, fit: stFit || 'stretch' };
        }
      }
      if (stateKeys.idle) defaultState = 'idle';
      else if (stateKeys.open) defaultState = 'open';
      else if (stateKeys.default) defaultState = 'default';

      const offset = Array.isArray(def.offset) && def.offset.length === 2 && def.offset.every(Number.isFinite)
        ? [def.offset[0], def.offset[1]]
        : [0, 0];

      parts[partId] = {
        id: partId,
        parent: typeof def.parent === 'string' && def.parent ? def.parent : null,
        z: Number.isFinite(def.z) ? def.z : idx,
        idx,
        pivot: resolvePivot(def.pivot, def.pivot ? partVB : partBox, def.pivotSpace),
        offset,
        viewBox: partVB,
        box: partBox,
        stateKeys,
        stateMeta,
        defaultState,
      };
      orderedIds.push(partId);
    });

    // Validate parent references and reject cycles
    for (const id of orderedIds) {
      const seen = new Set([id]);
      let cur = parts[id].parent;
      while (cur) {
        if (!parts[cur]) throw new Error(`SVG rig "${key}" part "${id}" references unknown parent "${cur}"`);
        if (seen.has(cur)) throw new Error(`SVG rig "${key}" has a parent cycle involving "${cur}"`);
        seen.add(cur);
        cur = parts[cur].parent;
      }
    }

    const drawOrder = orderedIds.slice().sort((a, b) => (parts[a].z - parts[b].z) || (parts[a].idx - parts[b].idx));
    const rig = { key, viewBox, parts, drawOrder, seed: hashStr(key) };
    V.cache.set(cacheKey, rig);
    return rig;
  }

  function cartoonMascot(key, spec = {}) {
    const c = theme(spec);
    const mergedColors = {
      primary: spec.colors?.primary ?? spec.primary ?? c.accent,
      secondary: spec.colors?.secondary ?? spec.secondary ?? c.accent2,
      body: spec.colors?.body ?? spec.body ?? (isDarkColor(c.paper) ? '#F8FAFC' : '#FFFFFF'),
      skin: spec.colors?.skin ?? spec.skin ?? '#FCD5B5',
      stroke: spec.colors?.stroke ?? spec.stroke ?? '#182230',
      eye: spec.colors?.eye ?? spec.eye ?? '#182230',
      eyeGlow: spec.colors?.eyeGlow ?? spec.eyeGlow ?? '#38BDF8',
      hair: spec.colors?.hair ?? spec.hair ?? '#1E293B',
      highlight: spec.colors?.highlight ?? '#FFFFFF',
    };
    const built = buildMascotSpec(spec.variant || 'bot', mergedColors);
    if (spec.extraParts && typeof spec.extraParts === 'object') {
      Object.assign(built.parts, spec.extraParts);
    }
    return svgRig(key, built);
  }

  function drawSvgRig(key, opts = {}) {
    const rig = V.cache.get('kit:svgRig:' + key);
    if (!rig) throw new Error('SVG rig not registered (call V.kit.svgRig or V.kit.cartoonMascot in setup): ' + key);

    const x = opts.x ?? 0;
    const y = opts.y ?? 0;
    const multScale = Number(opts.scale);
    const defaultDim = Number.isFinite(multScale) && multScale > 0 && multScale <= 8
      ? [Math.max(48, R.W * multScale), Math.max(48, R.H * multScale)]
      : [R.W, R.H];
    const rawW = opts.w == null ? defaultDim[0] : Number(opts.w);
    const rawH = opts.h == null ? defaultDim[1] : Number(opts.h);
    const w = Number.isFinite(rawW) && rawW > 0 && rawW <= 8 ? Math.max(48, rawW * R.W) : rawW;
    const h = Number.isFinite(rawH) && rawH > 0 && rawH <= 8 ? Math.max(48, rawH * R.H) : rawH;
    const alpha = clamp(opts.alpha ?? 1);
    if (![x, y, w, h, alpha].every(Number.isFinite) || w < 0 || h < 0) {
      throw new Error('Invalid drawSvgRig viewport');
    }
    if (w === 0 || h === 0 || alpha <= 0) return;

    const fit = opts.fit ?? 'contain';
    const px = clamp(opts.positionX ?? 0.5);
    const py = clamp(opts.positionY ?? 0.5);
    const [vx, vy, vw, vh] = rig.viewBox;

    let scaleX, scaleY, ox, oy;
    if (fit === 'stretch') {
      scaleX = w / vw;
      scaleY = h / vh;
      ox = x;
      oy = y;
    } else {
      const s = fit === 'cover' ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh);
      scaleX = s;
      scaleY = s;
      const dw = vw * s;
      const dh = vh * s;
      ox = x + (w - dw) * px;
      oy = y + (h - dh) * py;
    }

    const t = Number.isFinite(opts.t) ? opts.t : 0;
    const absT = Number.isFinite(opts.absT) ? opts.absT : (Number.isFinite(R.now) ? R.now : t);

    // Root cartoon physics: enter pop/hop, breathing, squash & stretch, 10fps cel boil
    let rootTx = 0;
    let rootTy = 0;
    let rootRot = (opts.rotation ?? 0) + ((opts.deg ?? 0) * Math.PI / 180);
    let rootSx = opts.flipX ? -1 : 1;
    let rootSy = opts.flipY ? -1 : 1;
    let rootAlpha = alpha;
    let liftFrac = 0;

    if (opts.enter && typeof opts.enter === 'object') {
      const ep = clamp(opts.enter.p ?? 1);
      if (ep <= 0) return;
      const from = opts.enter.from || 'pop';
      const dist = Number.isFinite(opts.enter.distance) ? opts.enter.distance : 0.28;
      if (from === 'pop') {
        const sc = Math.max(0.01, easeOutBack(ep, 2.0));
        rootSx *= sc;
        rootSy *= sc;
        const settleSq = Math.sin(Math.PI * clamp((ep - 0.52) / 0.48)) * -0.10;
        rootSy *= (1 + settleSq);
        rootSx *= (1 - settleSq * 0.65);
      } else {
        const e = easeOutBack(ep, 1.35);
        if (from === 'bottom') {
          rootTy += (1 - e) * vh * dist;
          liftFrac = Math.max(0, (1 - ep) * 0.6);
        } else if (from === 'left') {
          rootTx -= (1 - e) * vw * dist;
        } else if (from === 'right') {
          rootTx += (1 - e) * vw * dist;
        }
        const landSq = Math.sin(Math.PI * clamp((ep - 0.58) / 0.42)) * -0.12;
        rootSy *= (1 + landSq);
        rootSx *= (1 - landSq * 0.65);
      }
      rootAlpha *= clamp(ep / 0.22);
    }

    if (opts.breath) {
      const bAmp = typeof opts.breath === 'number' ? opts.breath : (opts.breath.amp ?? 0.024);
      const bFreq = typeof opts.breath === 'object' ? (opts.breath.freq ?? 2.5) : 2.5;
      const bPhase = typeof opts.breath === 'object' ? (opts.breath.phase ?? 0) : 0;
      const wave = Math.sin(t * bFreq + bPhase);
      rootSy *= (1 + bAmp * wave);
      rootSx *= (1 - bAmp * 0.65 * wave);
    }

    if (opts.squash != null) {
      const sqAmt = typeof opts.squash === 'number' ? opts.squash : (opts.squash.amount ?? 0);
      if (Number.isFinite(sqAmt) && sqAmt !== 0) {
        const sy = Math.max(0.45, 1 + sqAmt);
        const sx = 1 / Math.sqrt(sy);
        rootSx *= sx;
        rootSy *= sy;
      }
    }

    if (opts.boil) {
      const fps = typeof opts.boil === 'object' ? (opts.boil.fps ?? 10) : 10;
      const amp = typeof opts.boil === 'object' ? (opts.boil.amp ?? 1.4) : 1.4;
      const step = Math.floor(t * Math.max(1, fps));
      rootTx += (detRand(rig.seed + 11, step) - 0.5) * 2 * amp;
      rootTy += (detRand(rig.seed + 23, step) - 0.5) * 2 * amp;
      rootRot += (detRand(rig.seed + 37, step) - 0.5) * 0.012;
    }

    // Automatic state overrides (auto-blink & VO lip-sync)
    const autoStates = {};
    if (opts.blink) {
      const bc = typeof opts.blink === 'object' ? opts.blink : {};
      const partName = bc.part || 'eyes';
      const part = rig.parts[partName];
      if (part) {
        const closedName = bc.closedState || (part.stateKeys.blink ? 'blink' : (part.stateKeys.closed ? 'closed' : null));
        if (closedName && part.stateKeys[closedName]) {
          const interval = Math.max(0.8, bc.interval ?? 3.2);
          const duration = clamp(bc.duration ?? 0.13, 0.04, 0.35);
          const phase = bc.phase ?? ((rig.seed % 100) / 100) * interval;
          const shifted = t + phase;
          const ct = ((shifted % interval) + interval) % interval;
          const ci = Math.floor(shifted / interval);
          const primaryBlink = ct >= interval - duration;
          const doubleBlink = (ci % 3 === 1) && ct >= interval - duration * 2.5 && ct <= interval - duration * 1.45;
          if (primaryBlink || doubleBlink) autoStates[partName] = closedName;
        }
      }
    }

    if (opts.lipSync) {
      const lc = typeof opts.lipSync === 'object' ? opts.lipSync : {};
      const partName = lc.part || 'mouth';
      const part = rig.parts[partName];
      if (part) {
        const desired = computeLipSyncState(V, absT, lc);
        if (part.stateKeys[desired]) {
          autoStates[partName] = desired;
        } else if (desired === (lc.wideState || 'wide') && part.stateKeys[lc.talkState || 'talk']) {
          autoStates[partName] = lc.talkState || 'talk';
        } else if (part.stateKeys.open && desired !== (lc.closedState || 'idle')) {
          autoStates[partName] = 'open';
        }
      }
    }

    const userPose = (opts.pose && typeof opts.pose === 'object') ? opts.pose : {};
    const ctx = R.ctx;
    const anchorX = vx + vw * (opts.anchorX ?? 0.5);
    const anchorY = vy + vh * (opts.anchorY ?? 0.92);
    let usedLogo = false;
    let usedImage = false;

    ctx.save();
    try {
      ctx.globalAlpha *= rootAlpha;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Optional grounded contact shadow
      if (opts.shadow) {
        const sc = typeof opts.shadow === 'object' ? opts.shadow : {};
        const shColor = sc.color || '#0F172A';
        const shAlpha = clamp(sc.opacity ?? 0.16) * Math.max(0.3, 1 - liftFrac * 0.7);
        const shScale = (sc.scale ?? 1) * Math.max(0.55, 1 - liftFrac * 0.45);
        const shCx = ox + (vw * 0.5 + rootTx) * scaleX;
        const shCy = oy + (vh * (sc.yOffset ?? 0.935)) * scaleY;
        const shRx = vw * (sc.widthFrac ?? 0.28) * scaleX * shScale;
        const shRy = vh * (sc.heightFrac ?? 0.042) * scaleY * shScale;
        ctx.save();
        ctx.globalAlpha *= shAlpha;
        ctx.fillStyle = shColor;
        ctx.beginPath();
        ctx.ellipse(shCx, shCy, Math.max(1, shRx), Math.max(1, shRy), 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      // Map viewBox space onto viewport + apply root transform around ground anchor
      ctx.translate(ox - vx * scaleX, oy - vy * scaleY);
      ctx.scale(scaleX, scaleY);
      ctx.translate(anchorX + rootTx, anchorY + rootTy);
      if (rootRot) ctx.rotate(rootRot);
      ctx.scale(rootSx, rootSy);
      ctx.translate(-anchorX, -anchorY);

      // Draw each part with full parent-child transform chain
      for (const partId of rig.drawOrder) {
        const part = rig.parts[partId];
        const chain = [];
        let cur = part;
        let hidden = false;
        while (cur) {
          const po = userPose[cur.id];
          if (po && po.visible === false) { hidden = true; break; }
          chain.push(cur);
          cur = cur.parent ? rig.parts[cur.parent] : null;
        }
        if (hidden) continue;
        chain.reverse();

        const poSelf = userPose[partId] || {};
        const stateName = (poSelf.state && part.stateKeys[poSelf.state])
          ? poSelf.state
          : (autoStates[partId] && part.stateKeys[autoStates[partId]] ? autoStates[partId] : part.defaultState);
        const meta = part.stateMeta?.[stateName] || {
          source: 'vector',
          svgKey: part.stateKeys[stateName],
          box: part.box || part.viewBox,
          fit: 'stretch',
        };
        const img = meta.source === 'image' ? V.images.get(meta.imgKey) : V.vectors.get(meta.svgKey);
        if (!img || !img.complete || !img.naturalWidth) {
          throw new Error('SVG rig part not prepared: ' + (meta.source === 'image' ? meta.imgKey : meta.svgKey));
        }
        if (meta.source === 'image') {
          if (meta.isLogo) usedLogo = true;
          else usedImage = true;
        }

        ctx.save();
        for (let i = 0; i < chain.length; i++) {
          const node = chain[i];
          const po = userPose[node.id] || {};
          const tx = node.offset[0] + (Number.isFinite(po.x) ? po.x : 0);
          const ty = node.offset[1] + (Number.isFinite(po.y) ? po.y : 0);
          if (tx || ty) ctx.translate(tx, ty);
          const rot = (Number.isFinite(po.rot) ? po.rot : 0) + (Number.isFinite(po.deg) ? po.deg * Math.PI / 180 : 0);
          const nsx = Number.isFinite(po.sx) ? po.sx : (Number.isFinite(po.scale) ? po.scale : 1);
          const nsy = Number.isFinite(po.sy) ? po.sy : (Number.isFinite(po.scale) ? po.scale : 1);
          if (rot || nsx !== 1 || nsy !== 1) {
            ctx.translate(node.pivot[0], node.pivot[1]);
            if (rot) ctx.rotate(rot);
            if (nsx !== 1 || nsy !== 1) ctx.scale(nsx, nsy);
            ctx.translate(-node.pivot[0], -node.pivot[1]);
          }
          if (Number.isFinite(po.alpha)) ctx.globalAlpha *= clamp(po.alpha);
        }
        const partBox = meta.box || part.box || part.viewBox;
        if (meta.fit === 'cover') {
          ctx.beginPath();
          ctx.rect(partBox[0], partBox[1], partBox[2], partBox[3]);
          ctx.clip();
        }
        const [dx, dy, dw, dh] = fitRectInBox(img.naturalWidth, img.naturalHeight, partBox, meta.fit || 'stretch');
        ctx.drawImage(img, dx, dy, dw, dh);
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }

    if (usedLogo) V.used('logo');
    if (usedImage) V.used('image');
    V.used('svg');
    V.used('canvas2d');
    V.used('kit:cartoon');
  }

  function speechBubble(o = {}) {
    const p = clamp(o.p ?? o.progress ?? 1);
    if (p <= 0) return;
    const c = theme(o);
    const x = o.x ?? R.W * 0.12;
    const y = o.y ?? R.H * 0.14;
    const w = o.w ?? R.W * 0.36;
    const h = o.h ?? R.H * 0.16;
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) throw new Error('Invalid speechBubble bounds');

    const style = o.style || 'speech';
    const tail = o.tail ?? 'bottom-left';
    const bg = o.bg || '#FFFFFF';
    const stroke = o.stroke || '#182230';
    const ink = o.ink || (isDarkColor(bg) ? '#F8FAFC' : '#182230');
    const sw = Math.max(2, o.strokeWidth ?? Math.min(w, h) * 0.032);
    const rad = Math.min(o.radius ?? Math.min(w, h) * 0.24, w * 0.45, h * 0.45);
    const t = Number.isFinite(o.t) ? o.t : 0;

    // Determine pop origin near tail
    let anchorX = x + w * 0.5;
    let anchorY = y + h * 0.5;
    if (tail === 'bottom-left') { anchorX = x + w * 0.22; anchorY = y + h; }
    else if (tail === 'bottom-right') { anchorX = x + w * 0.78; anchorY = y + h; }
    else if (tail === 'left') { anchorX = x; anchorY = y + h * 0.55; }
    else if (tail === 'right') { anchorX = x + w; anchorY = y + h * 0.55; }
    else if (tail === 'top') { anchorX = x + w * 0.5; anchorY = y; }
    else if (Array.isArray(tail) && tail.length === 2 && tail.every(Number.isFinite)) {
      anchorX = tail[0];
      anchorY = tail[1];
    }

    const sc = Math.max(0.01, easeOutBack(p, 1.85));
    const boilStep = o.boil ? Math.floor(t * 10) : 0;
    const bdx = o.boil ? (detRand(hashStr('sb:' + (o.text || '')), boilStep) - 0.5) * 2.2 : 0;
    const bdy = o.boil ? (detRand(hashStr('sb2:' + (o.text || '')), boilStep) - 0.5) * 2.2 : 0;

    const ctx = R.ctx;
    ctx.save();
    try {
      ctx.globalAlpha *= clamp(p / 0.22);
      ctx.translate(anchorX + bdx, anchorY + bdy);
      ctx.scale(sc, sc);
      ctx.translate(-anchorX, -anchorY);

      const traceShape = (ox, oy) => {
        ctx.beginPath();
        if (style === 'shout') {
          const cx = x + ox + w * 0.5;
          const cy = y + oy + h * 0.5;
          const spikes = 16;
          for (let i = 0; i < spikes * 2; i++) {
            const ang = (i / (spikes * 2)) * TAU - Math.PI * 0.5;
            const k = i % 2 === 0 ? 1.06 : 0.84;
            const px = cx + Math.cos(ang) * (w * 0.52 * k);
            const py = cy + Math.sin(ang) * (h * 0.54 * k);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        } else {
          ctx.roundRect(x + ox, y + oy, w, h, rad);
        }
      };

      const drawTailShape = (ox, oy, fillOnly) => {
        if (tail === 'none' || style === 'shout') return;
        const tailLen = Math.min(w, h) * 0.22;
        if (style === 'thought') {
          const dirX = tail === 'bottom-right' ? 1 : (tail === 'right' ? 1 : -1);
          const bx = tail === 'bottom-right' ? x + w * 0.76 : (tail === 'right' ? x + w + 8 : x + w * 0.24);
          const by = (tail === 'left' || tail === 'right') ? y + h * 0.65 : y + h + 10;
          const dots = [
            [bx + ox, by + oy, Math.max(5, tailLen * 0.34)],
            [bx + dirX * tailLen * 0.55 + ox, by + tailLen * 0.52 + oy, Math.max(3.5, tailLen * 0.22)],
            [bx + dirX * tailLen * 1.05 + ox, by + tailLen * 0.92 + oy, Math.max(2.5, tailLen * 0.13)],
          ];
          for (const [dx, dy, dr] of dots) {
            ctx.beginPath();
            ctx.arc(dx, dy, dr, 0, TAU);
            ctx.fill();
            if (!fillOnly) ctx.stroke();
          }
          return;
        }
        let baseA, baseB, tip;
        if (Array.isArray(tail) && tail.length === 2 && tail.every(Number.isFinite)) {
          const cx = x + w * 0.5, cy = y + h * 0.5;
          const ang = Math.atan2(tail[1] - cy, tail[0] - cx);
          const perp = ang + Math.PI * 0.5;
          const bx = cx + Math.cos(ang) * w * 0.32;
          const by = cy + Math.sin(ang) * h * 0.32;
          baseA = [bx + Math.cos(perp) * tailLen * 0.45, by + Math.sin(perp) * tailLen * 0.45];
          baseB = [bx - Math.cos(perp) * tailLen * 0.45, by - Math.sin(perp) * tailLen * 0.45];
          tip = tail;
        } else if (tail === 'bottom-right') {
          baseA = [x + w * 0.72, y + h - sw * 0.5];
          baseB = [x + w * 0.84, y + h - sw * 0.5];
          tip = [x + w * 0.88, y + h + tailLen];
        } else if (tail === 'left') {
          baseA = [x + sw * 0.5, y + h * 0.42];
          baseB = [x + sw * 0.5, y + h * 0.66];
          tip = [x - tailLen, y + h * 0.58];
        } else if (tail === 'right') {
          baseA = [x + w - sw * 0.5, y + h * 0.42];
          baseB = [x + w - sw * 0.5, y + h * 0.66];
          tip = [x + w + tailLen, y + h * 0.58];
        } else if (tail === 'top') {
          baseA = [x + w * 0.44, y + sw * 0.5];
          baseB = [x + w * 0.56, y + sw * 0.5];
          tip = [x + w * 0.48, y - tailLen];
        } else {
          baseA = [x + w * 0.16, y + h - sw * 0.5];
          baseB = [x + w * 0.28, y + h - sw * 0.5];
          tip = [x + w * 0.12, y + h + tailLen];
        }
        ctx.beginPath();
        ctx.moveTo(baseA[0] + ox, baseA[1] + oy);
        ctx.lineTo(tip[0] + ox, tip[1] + oy);
        ctx.lineTo(baseB[0] + ox, baseB[1] + oy);
        ctx.closePath();
        ctx.fill();
        if (!fillOnly) {
          ctx.beginPath();
          ctx.moveTo(baseA[0] + ox, baseA[1] + oy);
          ctx.lineTo(tip[0] + ox, tip[1] + oy);
          ctx.lineTo(baseB[0] + ox, baseB[1] + oy);
          ctx.stroke();
        }
      };

      // Hard comic offset shadow
      if (o.shadow !== false) {
        const sh = Math.max(4, sw * 1.45);
        ctx.fillStyle = o.shadowColor || 'rgba(15, 23, 42, 0.22)';
        traceShape(sh, sh);
        ctx.fill();
        drawTailShape(sh, sh, true);
      }

      // Main fill + stroke
      ctx.fillStyle = bg;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      traceShape(0, 0);
      ctx.fill();
      ctx.stroke();
      drawTailShape(0, 0, false);

      // Cover seam between bubble and tail cleanly
      if (tail !== 'none' && style !== 'thought' && style !== 'shout') {
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(x + sw * 0.45, y + sw * 0.45, Math.max(1, w - sw * 0.9), Math.max(1, h - sw * 0.9), Math.max(1, rad - sw * 0.45));
        ctx.fill();
      }

      // Crisp Vietnamese text inside bubble
      const padX = w * (style === 'shout' ? 0.18 : 0.11);
      const padY = h * (style === 'shout' ? 0.20 : 0.16);
      const maxTW = Math.max(20, w - padX * 2);
      const textStr = String(o.text ?? '').trim();
      if (textStr) {
        const baseSz = o.fontSize ?? Math.min(h * 0.34, w * 0.11, 34);
        const weight = o.weight ?? 800;
        let lines = wrapTextLines(R, textStr, maxTW, baseSz, weight, 3);
        const sz = lines.length > 1
          ? Math.min(baseSz, (h - padY * 2) / (lines.length * 1.32))
          : R.fit(lines[0], baseSz, maxTW, weight);
        const finalSz = Math.min(...lines.map(l => R.fit(l, sz, maxTW, weight)));
        const lh = finalSz * 1.32;
        const startY = y + h * 0.5 - ((lines.length - 1) * lh) * 0.5;
        const align = o.align || 'center';
        const tx = align === 'left' ? x + padX : (align === 'right' ? x + w - padX : x + w * 0.5);
        for (let i = 0; i < lines.length; i++) {
          R.txt(lines[i], tx, startY + i * lh, finalSz, ink, ctx.globalAlpha, weight, align);
        }
      }
    } finally {
      ctx.restore();
    }
    V.used('canvas2d');
    V.used('kit:vector');
    V.used('kit:cartoon');
  }

  function comicBurst(o = {}) {
    const p = clamp(o.p ?? o.progress ?? 1);
    if (p <= 0) return;
    const c = theme(o);
    const kind = String(o.kind || 'sparkle').toLowerCase();
    const x = o.x ?? R.W * 0.5;
    const y = o.y ?? R.H * 0.35;
    const size = Math.max(12, o.size ?? Math.min(R.W, R.H) * 0.1);
    const t = Number.isFinite(o.t) ? o.t : 0;
    const color = o.color || c.accent2 || '#FACC15';
    const accent = o.accent || c.accent || '#38BDF8';
    const stroke = o.stroke || '#182230';
    const sw = Math.max(2, size * 0.065);
    const ctx = R.ctx;

    ctx.save();
    try {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (kind === 'speedlines') {
        const bx = o.x ?? 0, by = o.y ?? 0, bw = o.w ?? R.W, bh = o.h ?? R.H;
        const cx = bx + bw * 0.5, cy = by + bh * 0.5;
        const outerR = Math.hypot(bw, bh) * 0.58;
        const innerR = Math.min(bw, bh) * (o.innerFrac ?? 0.36);
        const step = Math.floor(t * 12);
        const linesCount = o.count ?? 28;
        ctx.beginPath();
        ctx.rect(bx, by, bw, bh);
        ctx.clip();
        ctx.fillStyle = o.color || stroke;
        ctx.globalAlpha *= (o.alpha ?? 0.22) * easeOutCubic(p);
        for (let i = 0; i < linesCount; i++) {
          const ang = (i / linesCount) * TAU + (detRand(i + 17, step) - 0.5) * 0.08;
          const rIn = innerR * (0.86 + detRand(i + 41, step) * 0.34);
          const halfW = 0.008 + detRand(i + 73, step) * 0.018;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
          ctx.lineTo(cx + Math.cos(ang - halfW) * outerR, cy + Math.sin(ang - halfW) * outerR);
          ctx.lineTo(cx + Math.cos(ang + halfW) * outerR, cy + Math.sin(ang + halfW) * outerR);
          ctx.closePath();
          ctx.fill();
        }
        return;
      }

      const pop = Math.max(0.01, easeOutBack(p, 2.1));
      ctx.globalAlpha *= clamp(p / 0.18);
      ctx.translate(x, y);
      ctx.scale(pop, pop);

      if (kind === 'sparkle') {
        const drawStar4 = (sx, sy, sr, col, rot) => {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(rot);
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const ang = (i / 8) * TAU;
            const r = i % 2 === 0 ? sr : sr * 0.3;
            const px = Math.cos(ang) * r;
            const py = Math.sin(ang) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = col;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = Math.max(2, sr * 0.12);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        };
        const pulse = 1 + 0.09 * Math.sin(t * 7);
        drawStar4(0, 0, size * 0.56 * pulse, color, Math.sin(t * 2.5) * 0.16);
        drawStar4(size * 0.55, -size * 0.42, size * 0.28 * (1 + 0.1 * Math.cos(t * 8)), accent, -0.2);
        drawStar4(-size * 0.52, size * 0.36, size * 0.22 * (1 + 0.1 * Math.sin(t * 9 + 1)), '#FFFFFF', 0.25);
      } else if (kind === 'starburst') {
        const spikes = 12;
        const spin = Math.sin(t * 2.2) * 0.08;
        ctx.rotate(spin);
        const traceBurst = (ox, oy) => {
          ctx.beginPath();
          for (let i = 0; i < spikes * 2; i++) {
            const ang = (i / (spikes * 2)) * TAU;
            const r = i % 2 === 0 ? size * 0.92 : size * 0.54;
            const px = ox + Math.cos(ang) * r;
            const py = oy + Math.sin(ang) * r * 0.78;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        };
        ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
        traceBurst(size * 0.08, size * 0.09);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        traceBurst(0, 0);
        ctx.fill();
        ctx.stroke();
        if (o.text) {
          const txtCol = isDarkColor(color) ? '#FFFFFF' : '#182230';
          const sz = R.fit(String(o.text), size * 0.34, size * 0.96, 900);
          R.txt(String(o.text), 0, 0, sz, txtCol, ctx.globalAlpha, 900, 'center');
        }
      } else if (kind === 'exclamation') {
        const shake = Math.sin(t * 14) * 0.05;
        ctx.rotate(shake);
        // Main bar + dot with comic outline
        ctx.fillStyle = color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.beginPath();
        ctx.moveTo(-size * 0.14, -size * 0.55);
        ctx.lineTo(size * 0.14, -size * 0.55);
        ctx.lineTo(size * 0.08, size * 0.1);
        ctx.lineTo(-size * 0.08, size * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, size * 0.36, size * 0.12, 0, TAU);
        ctx.fill();
        ctx.stroke();
        // Radiating accent ticks
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, sw * 0.75);
        for (const [ax, ay, bx, by] of [[-0.45, -0.45, -0.30, -0.32], [0.45, -0.45, 0.30, -0.32], [0, -0.82, 0, -0.68]]) {
          ctx.beginPath();
          ctx.moveTo(ax * size, ay * size);
          ctx.lineTo(bx * size, by * size);
          ctx.stroke();
        }
      } else if (kind === 'question') {
        ctx.rotate(Math.sin(t * 4) * 0.09);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = size * 0.24;
        ctx.beginPath();
        ctx.arc(0, -size * 0.22, size * 0.24, Math.PI * 1.05, Math.PI * 0.32);
        ctx.lineTo(0, size * 0.12);
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = size * 0.14;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.beginPath();
        ctx.arc(0, size * 0.38, size * 0.11, 0, TAU);
        ctx.fill();
        ctx.stroke();
      } else if (kind === 'sweat') {
        const dropY = ((t * 0.7) % 1) * size * 0.26;
        ctx.translate(0, dropY);
        ctx.fillStyle = o.color || '#38BDF8';
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.beginPath();
        ctx.moveTo(0, -size * 0.52);
        ctx.bezierCurveTo(size * 0.38, -size * 0.05, size * 0.42, size * 0.48, 0, size * 0.48);
        ctx.bezierCurveTo(-size * 0.42, size * 0.48, -size * 0.38, -size * 0.05, 0, -size * 0.52);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(-size * 0.11, size * 0.12, size * 0.07, size * 0.15, -0.22, 0, TAU);
        ctx.fill();
      } else if (kind === 'lightbulb') {
        const glow = 0.85 + 0.15 * Math.sin(t * 8);
        // Rays
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, sw * 0.8);
        for (let i = 0; i < 6; i++) {
          const ang = -Math.PI * 0.92 + (i / 5) * Math.PI * 0.84;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * size * 0.54, -size * 0.1 + Math.sin(ang) * size * 0.54);
          ctx.lineTo(Math.cos(ang) * size * (0.76 * glow), -size * 0.1 + Math.sin(ang) * size * (0.76 * glow));
          ctx.stroke();
        }
        // Bulb glass
        ctx.fillStyle = color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.beginPath();
        ctx.arc(0, -size * 0.12, size * 0.34, Math.PI * 0.72, Math.PI * 0.28, false);
        ctx.lineTo(size * 0.16, size * 0.26);
        ctx.lineTo(-size * 0.16, size * 0.26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Base cap
        ctx.fillStyle = '#94A3B8';
        ctx.beginPath();
        ctx.roundRect(-size * 0.15, size * 0.26, size * 0.30, size * 0.18, size * 0.06);
        ctx.fill();
        ctx.stroke();
        // Inner shine
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(2, sw * 0.7);
        ctx.beginPath();
        ctx.arc(-size * 0.06, -size * 0.14, size * 0.16, Math.PI * 1.15, Math.PI * 1.55);
        ctx.stroke();
      } else if (kind === 'lightning') {
        ctx.fillStyle = color;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.beginPath();
        ctx.moveTo(size * 0.12, -size * 0.58);
        ctx.lineTo(-size * 0.30, size * 0.04);
        ctx.lineTo(size * 0.02, size * 0.04);
        ctx.lineTo(-size * 0.14, size * 0.58);
        ctx.lineTo(size * 0.32, -size * 0.06);
        ctx.lineTo(0, -size * 0.06);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
    V.used('canvas2d');
    V.used('kit:vector');
    V.used('kit:cartoon');
  }

  function boilPath(o = {}) {
    const p = clamp(o.progress ?? o.p ?? 1);
    if (p <= 0) return;
    const c = theme(o);
    const t = Number.isFinite(o.t) ? o.t : 0;
    const fps = Math.max(1, o.fps ?? 10);
    const amp = Number.isFinite(o.boilAmp) ? o.boilAmp : 1.6;
    const step = Math.floor(t * fps);
    const seed = hashStr(String(o.seed ?? o.d ?? 'boil'));
    const ctx = R.ctx;

    ctx.save();
    try {
      ctx.globalAlpha *= clamp(o.alpha ?? 1);
      ctx.lineCap = o.lineCap || 'round';
      ctx.lineJoin = o.lineJoin || 'round';
      ctx.lineWidth = Math.max(1, o.strokeWidth ?? 4);
      ctx.strokeStyle = o.stroke || c.ink;
      if (o.fill) ctx.fillStyle = o.fill;

      if (typeof o.d === 'string' && o.d.trim() && typeof Path2D !== 'undefined') {
        const path = new Path2D(o.d);
        const bx = (detRand(seed + 5, step) - 0.5) * 2 * amp;
        const by = (detRand(seed + 13, step) - 0.5) * 2 * amp;
        const scale = Number.isFinite(o.scale) ? o.scale : 1;
        ctx.translate((o.x ?? 0) + bx, (o.y ?? 0) + by);
        if (scale !== 1) ctx.scale(scale, scale);

        if (o.shadow) {
          ctx.save();
          ctx.translate(4 / scale, 5 / scale);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
          if (o.fill) ctx.fill(path);
          ctx.restore();
        }
        if (o.fill) ctx.fill(path);
        if (p < 1) {
          const estLen = Number.isFinite(o.pathLength) ? o.pathLength : 1200;
          ctx.setLineDash([estLen * p, estLen * 2]);
        }
        if (o.stroke !== 'none') ctx.stroke(path);
      } else if (Array.isArray(o.points) && o.points.length >= 2) {
        const pts = o.points.map((pt, i) => [
          (o.x ?? 0) + pt[0] + (detRand(seed + i * 19, step) - 0.5) * 2 * amp,
          (o.y ?? 0) + pt[1] + (detRand(seed + i * 31 + 7, step) - 0.5) * 2 * amp,
        ]);
        const drawN = Math.max(2, Math.ceil(pts.length * p));
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < drawN; i++) {
          ctx.lineTo(pts[i][0], pts[i][1]);
        }
        if (o.closed && p >= 0.99) ctx.closePath();
        if (o.fill) ctx.fill();
        if (o.stroke !== 'none') ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
    V.used('canvas2d');
    V.used('kit:vector');
    V.used('kit:cartoon');
  }

  function cartoonStage(o = {}) {
    const c = theme(o);
    const x = o.x ?? 0;
    const y = o.y ?? 0;
    const w = o.w ?? R.W;
    const h = o.h ?? R.H;
    const t = Number.isFinite(o.t) ? o.t : 0;
    const style = String(o.style || 'warm').toLowerCase();
    const groundY = y + h * clamp(o.groundY ?? 0.80, 0.55, 0.95);
    const ctx = R.ctx;

    const presets = {
      sky: { top: '#BAE6FD', bottom: '#F0F9FF', hill1: '#7DD3FC', hill2: '#34D399', ground: '#10B981', line: '#0F172A', cloud: '#FFFFFF' },
      night: { top: '#0B1120', bottom: '#1E293B', hill1: '#1E3A5F', hill2: '#1E293B', ground: '#0F172A', line: '#38BDF8', cloud: '#334155' },
      comic: { top: '#FEF9C3', bottom: '#FFFBEB', hill1: '#FDE68A', hill2: '#FDBA74', ground: '#F59E0B', line: '#182230', cloud: '#FFFFFF' },
      studio: { top: '#F1F5F9', bottom: '#FFFFFF', hill1: '#E2E8F0', hill2: '#CBD5E1', ground: '#E2E8F0', line: '#1E293B', cloud: '#FFFFFF' },
      warm: { top: '#FFF7ED', bottom: '#FEF3C7', hill1: '#FDE68A', hill2: '#FED7AA', ground: '#F5E6D3', line: '#182230', cloud: '#FFFFFF' },
    };
    const pal = { ...(presets[style] || presets.warm), ...(o.colors || {}) };

    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();

      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, pal.top);
      grad.addColorStop(1, pal.bottom);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      // Subtle comic halftone corners if requested
      if (o.halftone || style === 'comic') {
        ctx.save();
        ctx.fillStyle = style === 'night' ? 'rgba(255,255,255,0.06)' : 'rgba(24,34,48,0.06)';
        const spacing = Math.max(16, Math.min(w, h) * 0.028);
        for (let row = 0; row < 6; row++) {
          for (let col = 0; col < 10; col++) {
            const r = Math.max(1.2, (6 - row) * 0.9);
            ctx.beginPath();
            ctx.arc(x + spacing * (col + 0.6), y + spacing * (row + 0.6), r, 0, TAU);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // Drifting clouds (day/warm/comic) or twinkling geometric stars (night)
      if (style === 'night') {
        for (let i = 0; i < 16; i++) {
          const sx = x + detRand(101 + i, 0) * w;
          const sy = y + detRand(211 + i, 0) * (groundY - y) * 0.72;
          const tw = 0.45 + 0.55 * Math.sin(t * (2.5 + (i % 4)) + i);
          const sr = (2 + (i % 3) * 1.4) * tw;
          ctx.fillStyle = i % 3 === 0 ? '#FDE047' : '#E0F2FE';
          ctx.globalAlpha = 0.4 + 0.55 * tw;
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      } else {
        const count = Math.max(0, Math.min(6, o.clouds ?? 3));
        for (let i = 0; i < count; i++) {
          const speed = 12 + i * 7;
          const span = w + 260;
          const cx = x - 130 + ((detRand(301 + i, 0) * span + t * speed) % span);
          const cy = y + h * (0.12 + i * 0.085);
          const cr = Math.min(w, h) * (0.042 + (i % 2) * 0.014);
          ctx.fillStyle = pal.cloud;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(cx, cy, cr, 0, TAU);
          ctx.arc(cx + cr * 0.85, cy + cr * 0.15, cr * 0.78, 0, TAU);
          ctx.arc(cx - cr * 0.82, cy + cr * 0.18, cr * 0.72, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Soft flat layered hills
      if (style !== 'studio') {
        ctx.fillStyle = pal.hill1;
        ctx.beginPath();
        ctx.moveTo(x, groundY);
        ctx.quadraticCurveTo(x + w * 0.28, groundY - h * 0.13, x + w * 0.58, groundY);
        ctx.quadraticCurveTo(x + w * 0.82, groundY - h * 0.09, x + w, groundY);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
        ctx.fill();
      }

      // Ground plane + crisp cartoon floor line
      ctx.fillStyle = pal.ground;
      ctx.fillRect(x, groundY, w, y + h - groundY);
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = Math.max(2.5, Math.min(w, h) * 0.0045);
      ctx.beginPath();
      ctx.moveTo(x, groundY);
      ctx.lineTo(x + w, groundY);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
    V.used('canvas2d');
    V.used('kit:vector');
    V.used('kit:cartoon');
  }

  return {
    svgRig,
    cartoonMascot,
    drawSvgRig,
    speechBubble,
    comicBurst,
    boilPath,
    cartoonStage,
  };
}
