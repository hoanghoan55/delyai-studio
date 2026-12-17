/* ============================================================
 * Delyai Studio — Pack 4 Procedural Asset Library (Three.js ESM)
 * Zero external imports | No DOM / document | 100% deterministic
 * ============================================================ */

export const PACK4_GROUND_PROPS = [
  'coffeeCounter',
  'hospitalBed',
  'vendingMachine',
  'atmMachine',
  'busStop',
  'tombstone',
];

export const PACK4_ACCESSORIES = {
  head: ['beanie', 'glasses', 'doctorMirror'],
  hand: ['flashlight', 'briefcase', 'coffeeCup'],
  back: ['schoolBag', 'guitar'],
};

export const PACK4_BACKDROPS = [
  'cafeInterior',
  'hospitalRoom',
  'hauntedHallway',
  'rooftopNight',
];

/* ---------- Deterministic PRNG (mulberry32) ---------- */
function mulberry32(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Safe Texture Wrapper ---------- */
function safeTex(T, makeTex, key, w, h, draw, rx = 1, ry = 1) {
  if (typeof makeTex !== 'function') return null;
  const tex = makeTex(key, w, h, draw);
  if (!tex) return null;
  if (T.SRGBColorSpace && tex.colorSpace !== undefined) tex.colorSpace = T.SRGBColorSpace;
  if (rx !== 1 || ry !== 1) {
    tex.wrapS = T.RepeatWrapping;
    tex.wrapT = T.RepeatWrapping;
    if (tex.repeat) tex.repeat.set(rx, ry);
  }
  return tex;
}

/* ---------- Bloom-Safe Material & Mesh Builder Kit ---------- */
function createKit(T, bevelBoxGeo) {
  const bevel = typeof bevelBoxGeo === 'function'
    ? bevelBoxGeo
    : (w, h, d) => new T.BoxGeometry(w, h, d);

  const clampColor = (hex) => {
    const c = new T.Color(hex);
    // Clamp pure white (#ffffff) down to max #dce3ec (0.863, 0.890, 0.925)
    if (c.r > 0.86 && c.g > 0.86 && c.b > 0.86) {
      c.setRGB(Math.min(c.r, 0.863), Math.min(c.g, 0.89), Math.min(c.b, 0.925));
    }
    return c;
  };

  const M = (color, o = {}) => {
    const isMetal = (o.metal || 0) > 0.1;
    const metalness = isMetal ? Math.min(o.metal, 0.62) : Math.min(o.metal || 0, 0.1);
    const roughness = Math.max(o.rough ?? (isMetal ? 0.36 : 0.72), isMetal ? 0.3 : 0.58);
    const mat = new T.MeshStandardMaterial({
      color: clampColor(color),
      metalness,
      roughness,
      transparent: !!o.transparent,
      opacity: o.opacity ?? 1,
    });
    if (o.side !== undefined) mat.side = o.side;
    if (o.map) {
      mat.map = o.map;
      mat.color.set(0xdce3ec);
    }
    if (o.glow !== undefined) {
      mat.emissive = clampColor(o.glow);
      mat.emissiveIntensity = Math.min(o.ei ?? 0.6, o.small ? 1.2 : 0.75);
    }
    return mat;
  };

  const add = (g, geo, mat, x = 0, y = 0, z = 0, cast = true) => {
    const m = new T.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  const box = (g, w, h, d, r, mat, x = 0, y = 0, z = 0, cast = true) =>
    add(g, bevel(w, h, d, Math.min(r, Math.min(w, h, d) * 0.42)), mat, x, y, z, cast);

  const cyl = (g, rt, rb, h, seg, mat, x = 0, y = 0, z = 0, cast = true) =>
    add(g, new T.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, cast);

  const cone = (g, r, h, seg, mat, x = 0, y = 0, z = 0, cast = true) =>
    add(g, new T.ConeGeometry(r, h, seg), mat, x, y, z, cast);

  const sph = (g, r, mat, x = 0, y = 0, z = 0, cast = true) =>
    add(g, new T.SphereGeometry(r, 14, 10), mat, x, y, z, cast);

  return { T, M, add, box, cyl, cone, sph };
}

/* ---------- Open-Frame Hanging Lamp Helper (Never encloses bulb) ---------- */
function buildOpenLamp(k, g, x, y, z, cordLen, bulbColor, bulbEi = 1.0, cageColor = 0x27272a) {
  const metal = k.M(cageColor, { metal: 0.52, rough: 0.38 });
  const lamp = new k.T.Group();
  lamp.position.set(x, y, z);
  k.cyl(lamp, 0.015, 0.015, cordLen, 8, metal, 0, cordLen / 2, 0, false);
  k.cyl(lamp, 0.08, 0.08, 0.04, 12, metal, 0, cordLen, 0, false);
  // Top cap + bottom open ring + 4 corner rods
  k.cyl(lamp, 0.09, 0.16, 0.07, 12, metal, 0, -0.02, 0, false);
  const ring = k.add(lamp, new k.T.TorusGeometry(0.16, 0.012, 6, 16), metal, 0, -0.26, 0, false);
  ring.rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    k.cyl(lamp, 0.01, 0.01, 0.24, 6, metal, Math.cos(a) * 0.15, -0.14, Math.sin(a) * 0.15, false);
  }
  // Exposed glowing bulb inside open frame
  k.sph(lamp, 0.075, k.M(bulbColor, { glow: bulbColor, ei: Math.min(bulbEi, 1.2), small: true }), 0, -0.14, 0, false);
  g.add(lamp);
  return lamp;
}

const PAL = {
  wood: 0x7c4f2b,
  woodWarm: 0x935d34,
  woodDark: 0x4b2e1a,
  stone: 0xcbd5e1,
  stoneDark: 0x64748b,
  steel: 0x94a3b8,
  iron: 0x2d3542,
  cream: 0xdce3ec,
  paper: 0xd6c7b2,
  glass: 0xa5d8f3,
};

/* ============================================================
 * 1. GROUND PROPS (bottom strictly at y = 0)
 * ============================================================ */
const GROUND_BUILDERS = {
  coffeeCounter(k, g, r, spec, T, makeTex) {
    const wood = k.M(spec.color ?? PAL.wood, { rough: 0.76 });
    const trim = k.M(PAL.woodDark, { rough: 0.8 });
    const marble = k.M(PAL.stone, { rough: 0.58 });
    const steel = k.M(PAL.steel, { metal: 0.58, rough: 0.34 });
    const dark = k.M(PAL.iron, { metal: 0.45, rough: 0.42 });

    // Counter base & wooden slat facade
    k.box(g, 2.36, 0.96, 0.82, 0.02, wood, 0, 0.48, 0);
    k.box(g, 2.4, 0.1, 0.86, 0.015, trim, 0, 0.05, 0);
    for (let i = -5; i <= 5; i++) {
      k.box(g, 0.06, 0.78, 0.03, 0.008, trim, i * 0.2, 0.5, 0.42);
    }
    // Stone countertop (top at y = 1.04)
    k.box(g, 2.48, 0.08, 0.92, 0.02, marble, 0, 1.0, 0);

    // Espresso machine on left side of counter
    const mx = -0.58, my = 1.04, mz = -0.05;
    k.box(g, 0.68, 0.06, 0.44, 0.01, dark, mx, my + 0.03, mz);
    k.box(g, 0.64, 0.44, 0.34, 0.025, steel, mx, my + 0.28, mz - 0.05);
    k.box(g, 0.66, 0.08, 0.42, 0.018, dark, mx, my + 0.5, mz);
    // Group heads + portafilter handles
    [-0.14, 0.14].forEach((ox) => {
      k.cyl(g, 0.05, 0.05, 0.07, 10, dark, mx + ox, my + 0.36, mz + 0.14);
      const handle = k.cyl(g, 0.014, 0.014, 0.14, 8, trim, mx + ox, my + 0.33, mz + 0.22);
      handle.rotation.x = Math.PI / 2;
    });
    // Warm power indicator LED
    k.sph(g, 0.018, k.M(0xf59e0b, { glow: 0xf59e0b, ei: 1.0, small: true }), mx + 0.25, my + 0.42, mz + 0.13);

    // Pastry display case (open glass frame) on right
    const gx = 0.68;
    k.box(g, 0.68, 0.04, 0.46, 0.01, dark, gx, my + 0.02, 0.02);
    k.box(g, 0.64, 0.34, 0.42, 0.01, k.M(PAL.glass, { transparent: true, opacity: 0.28, rough: 0.58 }), gx, my + 0.21, 0.02, false);
    k.box(g, 0.2, 0.07, 0.14, 0.03, k.M(0xc2783c, { rough: 0.82 }), gx - 0.14, my + 0.08, 0.04);
    k.box(g, 0.18, 0.08, 0.14, 0.03, k.M(0x9a5b2c, { rough: 0.82 }), gx + 0.14, my + 0.08, 0.02);

    // 2 coffee cups placed on counter center
    const cupMat = k.M(PAL.cream, { rough: 0.62 });
    const sleeveMat = k.M(PAL.paper, { rough: 0.85 });
    const lidMat = k.M(0x27272a, { rough: 0.65 });
    [[-0.02, 0.18], [0.2, 0.12]].forEach(([cx, cz]) => {
      k.cyl(g, 0.055, 0.04, 0.14, 12, cupMat, cx, my + 0.07, cz);
      k.cyl(g, 0.053, 0.047, 0.06, 12, sleeveMat, cx, my + 0.07, cz);
      k.cyl(g, 0.06, 0.058, 0.022, 12, lidMat, cx, my + 0.15, cz);
    });
  },

  hospitalBed(k, g) {
    const frame = k.M(0xcbd5e1, { metal: 0.48, rough: 0.38 });
    const wheel = k.M(0x1f2937, { rough: 0.82 });
    const mattress = k.M(0xdce3ec, { rough: 0.85 });
    const blanket = k.M(0x60a5fa, { rough: 0.86 });
    const rail = k.M(0x94a3b8, { metal: 0.55, rough: 0.34 });

    // 4 caster wheels touching y = 0
    [[-0.46, -0.92], [0.46, -0.92], [-0.46, 0.92], [0.46, 0.92]].forEach(([wx, wz]) => {
      k.cyl(g, 0.06, 0.06, 0.05, 10, wheel, wx, 0.06, wz);
      k.cyl(g, 0.03, 0.03, 0.42, 8, frame, wx, 0.3, wz);
    });
    // Bed frame + mattress + pillow + folded blanket
    k.box(g, 1.06, 0.1, 2.04, 0.02, frame, 0, 0.52, 0);
    k.box(g, 0.98, 0.2, 1.94, 0.05, mattress, 0, 0.67, 0);
    k.box(g, 0.66, 0.11, 0.36, 0.045, mattress, 0, 0.81, -0.72);
    k.box(g, 1.0, 0.12, 1.18, 0.04, blanket, 0, 0.74, 0.34);

    // Headboard & footboard
    k.box(g, 1.08, 0.58, 0.07, 0.025, frame, 0, 0.86, -1.01);
    k.box(g, 1.08, 0.36, 0.07, 0.025, frame, 0, 0.75, 1.01);

    // Side safety rails
    [-0.53, 0.53].forEach((sx) => {
      k.box(g, 0.03, 0.035, 1.1, 0.01, rail, sx, 0.92, -0.15);
      [-0.55, 0.25].forEach((rz) => k.cyl(g, 0.015, 0.015, 0.36, 8, rail, sx, 0.74, rz));
    });

    // IV Stand (cọc truyền dịch) beside bed
    const ix = 0.78, iz = -0.65;
    k.cyl(g, 0.24, 0.28, 0.05, 12, frame, ix, 0.025, iz);
    k.cyl(g, 0.02, 0.024, 1.95, 10, rail, ix, 1.0, iz);
    k.box(g, 0.34, 0.025, 0.025, 0.008, rail, ix, 1.96, iz);
    // Hanging saline bag (translucent pale cyan)
    k.box(g, 0.11, 0.22, 0.06, 0.02, k.M(0x93c5fd, { transparent: true, opacity: 0.78, rough: 0.58 }), ix - 0.12, 1.8, iz);
  },

  vendingMachine(k, g, r, spec) {
    const bodyCol = spec.color ?? 0x1d4ed8;
    const body = k.M(bodyCol, { rough: 0.6 });
    const dark = k.M(0x18181b, { rough: 0.75 });
    const metal = k.M(PAL.steel, { metal: 0.52, rough: 0.36 });

    // Feet & main cabinet
    [[-0.45, -0.28], [0.45, -0.28], [-0.45, 0.28], [0.45, 0.28]].forEach(([fx, fz]) =>
      k.box(g, 0.1, 0.06, 0.1, 0.01, dark, fx, 0.03, fz));
    // Back + left/right/top/bottom walls creating a real recessed display cavity
    k.box(g, 1.12, 1.98, 0.52, 0.025, body, 0, 1.05, -0.1);
    k.box(g, 0.1, 1.98, 0.24, 0.015, body, -0.51, 1.05, 0.26);
    k.box(g, 0.28, 1.98, 0.24, 0.015, body, 0.42, 1.05, 0.26);
    k.box(g, 1.12, 0.22, 0.24, 0.015, body, 0, 1.93, 0.26);
    k.box(g, 1.12, 0.56, 0.24, 0.015, body, 0, 0.34, 0.26);

    // Interior back glow panel (gentle emissive)
    k.box(g, 0.72, 1.2, 0.02, 0.005, k.M(0xdce3ec, { glow: 0xbae6fd, ei: 0.45 }), -0.1, 1.22, 0.16, false);

    // 4 shelves with colorful drink cans
    const canCols = [0xef4444, 0x22c55e, 0xf59e0b, 0x38bdf8, 0xa855f7, 0xec4899];
    for (let row = 0; row < 4; row++) {
      const sy = 0.72 + row * 0.29;
      k.box(g, 0.72, 0.025, 0.2, 0.005, metal, -0.1, sy, 0.25);
      for (let col = 0; col < 5; col++) {
        const cc = canCols[(row * 3 + col + Math.floor(r() * 2)) % canCols.length];
        k.cyl(g, 0.042, 0.042, 0.14, 10, k.M(cc, { glow: cc, ei: 0.22, rough: 0.58 }), -0.36 + col * 0.13, sy + 0.085, 0.25);
      }
    }

    // Translucent glass pane over display window
    k.box(g, 0.74, 1.22, 0.02, 0.005, k.M(PAL.glass, { transparent: true, opacity: 0.25, rough: 0.58 }), -0.1, 1.22, 0.37, false);

    // Right keypad + coin slot + pickup flap at bottom
    k.box(g, 0.18, 0.36, 0.03, 0.01, dark, 0.42, 1.26, 0.39);
    k.box(g, 0.12, 0.07, 0.015, 0.005, k.M(0x38bdf8, { glow: 0x38bdf8, ei: 0.65 }), 0.42, 1.36, 0.41);
    k.box(g, 0.66, 0.24, 0.06, 0.02, dark, -0.1, 0.32, 0.37);
  },

  atmMachine(k, g, r, spec, T, makeTex) {
    const body = k.M(spec.color ?? 0x1e3a5f, { rough: 0.62 });
    const trim = k.M(0x334155, { metal: 0.42, rough: 0.4 });
    const dark = k.M(0x111827, { rough: 0.76 });

    // Lower pedestal + upper hood
    k.box(g, 0.9, 1.02, 0.72, 0.025, body, 0, 0.51, 0);
    k.box(g, 0.92, 0.92, 0.62, 0.025, body, 0, 1.48, -0.05);
    k.box(g, 0.92, 0.18, 0.74, 0.02, trim, 0, 1.88, 0.01);

    // Header "ATM" plaque
    const headerTex = safeTex(T, makeTex, 'pack4_atm_hdr', 256, 64, (ctx, w, h) => {
      ctx.fillStyle = '#0f294a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#dce3ec';
      ctx.font = 'bold 38px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ATM • BANK', w / 2, h / 2);
    });
    k.box(g, 0.76, 0.12, 0.02, 0.008, k.M(0x0f294a, { map: headerTex, glow: 0x38bdf8, ei: 0.42 }), 0, 1.88, 0.39);

    // Glowing blue ATM screen
    const scrTex = safeTex(T, makeTex, 'pack4_atm_scr', 256, 192, (ctx, w, h) => {
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0369a1';
      ctx.fillRect(0, 0, w, 34);
      ctx.fillStyle = '#dce3ec';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('RÚT TIỀN', 16, 24);
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = 'rgba(220,227,236,0.85)';
        ctx.fillRect(16, 54 + i * 38, 96, 24);
        ctx.fillRect(144, 54 + i * 38, 96, 24);
      }
    });
    k.box(g, 0.52, 0.38, 0.03, 0.01, dark, -0.06, 1.48, 0.27);
    k.box(g, 0.46, 0.32, 0.02, 0.005, k.M(0x38bdf8, { map: scrTex, glow: 0x38bdf8, ei: 0.62 }), -0.06, 1.48, 0.285);

    // Card slot with green LED + receipt slot
    k.box(g, 0.14, 0.06, 0.04, 0.008, dark, 0.3, 1.44, 0.28);
    k.box(g, 0.09, 0.015, 0.02, 0.004, k.M(0x22c55e, { glow: 0x22c55e, ei: 1.0, small: true }), 0.3, 1.48, 0.295);
    k.box(g, 0.14, 0.04, 0.03, 0.006, dark, 0.3, 1.6, 0.28);

    // Tilted numeric keypad tray + cash dispenser slot
    const pad = k.box(g, 0.54, 0.05, 0.22, 0.012, trim, 0, 1.07, 0.34);
    pad.rotation.x = 0.28;
    for (let ry = 0; ry < 3; ry++) {
      for (let cx = 0; cx < 4; cx++) {
        k.box(g, 0.045, 0.015, 0.035, 0.004, k.M(0xcbd5e1, { rough: 0.65 }), -0.14 + cx * 0.065, 1.1 - ry * 0.014, 0.31 + ry * 0.045);
      }
    }
    k.box(g, 0.44, 0.12, 0.04, 0.01, dark, 0, 0.82, 0.365);
  },

  busStop(k, g, r, spec, T, makeTex) {
    const steel = k.M(PAL.iron, { metal: 0.55, rough: 0.36 });
    const glass = k.M(PAL.glass, { transparent: true, opacity: 0.32, rough: 0.58 });
    const wood = k.M(PAL.woodWarm, { rough: 0.78 });

    // 4 steel support posts touching y = 0
    [[-1.45, -0.58], [1.45, -0.58], [-1.45, 0.58], [1.45, 0.58]].forEach(([px, pz]) => {
      k.box(g, 0.1, 2.4, 0.1, 0.015, steel, px, 1.2, pz);
      k.box(g, 0.2, 0.05, 0.2, 0.01, steel, px, 0.025, pz);
    });

    // Roof frame + translucent glass canopy
    k.box(g, 3.24, 0.1, 1.44, 0.02, steel, 0, 2.42, 0);
    k.box(g, 2.98, 0.04, 1.2, 0.01, glass, 0, 2.43, 0, false);

    // Back glass panel + horizontal bars
    k.box(g, 2.86, 1.85, 0.04, 0.008, glass, 0, 1.32, -0.58, false);
    k.box(g, 2.94, 0.06, 0.08, 0.01, steel, 0, 0.38, -0.58);
    k.box(g, 2.94, 0.06, 0.08, 0.01, steel, 0, 2.26, -0.58);

    // Waiting bench inside shelter
    [-0.85, 0.85].forEach((bx) => k.box(g, 0.08, 0.44, 0.42, 0.015, steel, bx, 0.22, -0.22));
    k.box(g, 2.2, 0.07, 0.46, 0.018, wood, 0, 0.47, -0.22);

    // Side BUS sign pole + textured "BUS" signboard
    const poleX = 1.78;
    k.cyl(g, 0.04, 0.045, 2.55, 10, steel, poleX, 1.275, 0.45);
    const busTex = safeTex(T, makeTex, 'pack4_bus_sign', 256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#dce3ec';
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = '#dce3ec';
      ctx.font = 'bold 72px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BUS', w / 2, h / 2 + 4);
    });
    k.box(g, 0.68, 0.38, 0.06, 0.015, k.M(0x1d4ed8, { map: busTex, rough: 0.62 }), poleX, 2.38, 0.45);
  },

  tombstone(k, g, r, spec, T, makeTex) {
    const stoneTex = safeTex(T, makeTex, `pack4_tomb_${spec.seed ?? 1}`, 256, 256, (ctx, w, h) => {
      const rr = mulberry32((spec.seed ?? 1) + 91);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(0, 0, w, h);
      // Weathered stone speckles & subtle moss at bottom
      for (let i = 0; i < 420; i++) {
        ctx.fillStyle = rr() > 0.5 ? 'rgba(30,41,59,0.28)' : 'rgba(203,213,225,0.16)';
        ctx.fillRect(rr() * w, rr() * h, 4 + rr() * 8, 3 + rr() * 6);
      }
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = 'rgba(34,84,61,0.38)';
        ctx.fillRect(rr() * w, h * 0.68 + rr() * h * 0.32, 6 + rr() * 14, 4 + rr() * 10);
      }
      // Subtle engraved cross lines
      ctx.fillStyle = 'rgba(30,41,59,0.55)';
      ctx.fillRect(w * 0.47, h * 0.2, w * 0.06, h * 0.36);
      ctx.fillRect(w * 0.35, h * 0.3, w * 0.3, h * 0.06);
    });
    const stone = k.M(0x64748b, { map: stoneTex, rough: 0.92 });
    const darkStone = k.M(0x475569, { rough: 0.92 });
    const moss = k.M(0x274e37, { rough: 0.92 });

    // Stepped plinth touching y = 0
    k.box(g, 1.04, 0.16, 0.44, 0.025, darkStone, 0, 0.08, 0);
    k.box(g, 0.9, 0.12, 0.34, 0.02, darkStone, 0, 0.22, 0);
    // Main headstone slab + arched crown
    const slab = k.box(g, 0.78, 0.98, 0.22, 0.03, stone, 0, 0.76, 0);
    slab.rotation.z = (r() - 0.5) * 0.06;
    const arch = k.cyl(g, 0.39, 0.39, 0.22, 16, stone, 0, 1.24, 0);
    arch.rotation.x = Math.PI / 2;
    arch.scale.set(1, 1, 0.45);
    // Carved relief cross on front face
    k.box(g, 0.07, 0.38, 0.04, 0.008, darkStone, 0, 0.9, 0.12);
    k.box(g, 0.26, 0.07, 0.04, 0.008, darkStone, 0, 0.98, 0.12);
    // Moss tufts at base
    k.box(g, 0.28, 0.08, 0.18, 0.03, moss, -0.34, 0.18, 0.16);
    k.box(g, 0.22, 0.07, 0.15, 0.03, moss, 0.32, 0.17, -0.14);
  },
};

/* ============================================================
 * 2. ACCESSORIES (origin (0,0,0) strictly at attachment point)
 * ============================================================ */
const ACCESSORY_BUILDERS = {
  /* ----- HEAD (top of head y = 0, head width = 0.58) ----- */
  beanie(k, g, r, spec) {
    const col = spec.color ?? 0x991b1b;
    const knit = k.M(col, { rough: 0.88 });
    const cuff = k.M(col, { rough: 0.92 });
    // Folded cuff hugging head width ~0.58
    k.box(g, 0.62, 0.14, 0.62, 0.06, cuff, 0, -0.02, 0);
    // Crown dome rising above y = 0
    k.box(g, 0.56, 0.22, 0.56, 0.11, knit, 0, 0.12, 0);
    k.box(g, 0.42, 0.12, 0.42, 0.06, knit, 0, 0.24, 0);
    // Top pom-pom
    k.sph(g, 0.085, cuff, 0, 0.34, 0);
  },

  glasses(k, g, r, spec) {
    const frame = k.M(spec.color ?? 0x18181b, { rough: 0.6 });
    const lens = k.M(PAL.glass, { transparent: true, opacity: 0.32, rough: 0.58 });
    const y = -0.24;
    const z = 0.29;
    // Left & right frames (4 thin bars each around translucent lens)
    [-0.145, 0.145].forEach((cx) => {
      k.box(g, 0.21, 0.025, 0.025, 0.006, frame, cx, y + 0.075, z);
      k.box(g, 0.21, 0.025, 0.025, 0.006, frame, cx, y - 0.075, z);
      k.box(g, 0.025, 0.16, 0.025, 0.006, frame, cx - 0.095, y, z);
      k.box(g, 0.025, 0.16, 0.025, 0.006, frame, cx + 0.095, y, z);
      k.box(g, 0.17, 0.13, 0.01, 0.003, lens, cx, y, z, false);
    });
    // Nose bridge
    k.box(g, 0.1, 0.025, 0.025, 0.005, frame, 0, y + 0.02, z);
    // Side temples extending back along -Z hugging width 0.58
    [-0.295, 0.295].forEach((tx) => {
      k.box(g, 0.024, 0.026, 0.44, 0.006, frame, tx, y + 0.02, z - 0.21);
    });
  },

  doctorMirror(k, g, r, spec) {
    const band = k.M(spec.color ?? 0x1e293b, { rough: 0.82 });
    const metal = k.M(0xcbd5e1, { metal: 0.62, rough: 0.3 });
    const dark = k.M(0x18181b, { rough: 0.7 });
    const y = -0.14;
    // Headband wrapping around 0.58 head
    k.box(g, 0.62, 0.055, 0.04, 0.01, band, 0, y, 0.295);
    k.box(g, 0.62, 0.055, 0.04, 0.01, band, 0, y, -0.295);
    k.box(g, 0.04, 0.055, 0.62, 0.01, band, -0.295, y, 0);
    k.box(g, 0.04, 0.055, 0.62, 0.01, band, 0.295, y, 0);
    // Circular metallic reflector disc on forehead
    const disc = k.cyl(g, 0.13, 0.13, 0.028, 20, metal, 0, y + 0.02, 0.335);
    disc.rotation.x = Math.PI / 2;
    const hole = k.cyl(g, 0.028, 0.028, 0.034, 12, dark, 0, y + 0.02, 0.338);
    hole.rotation.x = Math.PI / 2;
  },

  /* ----- HAND (palm at (0,0,0)) ----- */
  flashlight(k, g, r, spec) {
    const body = k.M(spec.color ?? 0x27272a, { metal: 0.45, rough: 0.42 });
    const ring = k.M(0x94a3b8, { metal: 0.55, rough: 0.34 });
    // Cylinder handle pointing forward along +Z
    const tube = k.cyl(g, 0.036, 0.036, 0.28, 12, body, 0, 0, 0.04);
    tube.rotation.x = Math.PI / 2;
    // Flared head
    const head = k.cyl(g, 0.068, 0.04, 0.1, 14, body, 0, 0, 0.22);
    head.rotation.x = Math.PI / 2;
    const bezel = k.cyl(g, 0.07, 0.07, 0.024, 14, ring, 0, 0, 0.275);
    bezel.rotation.x = Math.PI / 2;
    // Warm-yellow glowing lens facing +Z
    const lens = k.cyl(g, 0.058, 0.058, 0.016, 14, k.M(0xfde68a, { glow: 0xfde68a, ei: 1.1, small: true }), 0, 0, 0.282, false);
    lens.rotation.x = Math.PI / 2;
    // Power switch button
    k.box(g, 0.022, 0.018, 0.04, 0.004, k.M(0xef4444, { rough: 0.65 }), 0, 0.04, 0.1);
  },

  briefcase(k, g, r, spec) {
    const leather = k.M(spec.color ?? 0x3b2618, { rough: 0.72 });
    const metal = k.M(0xd4a017, { metal: 0.58, rough: 0.34 });
    const dark = k.M(0x1f1916, { rough: 0.78 });
    // Handle centered at palm (0,0,0) so case hangs cleanly below
    k.box(g, 0.18, 0.032, 0.032, 0.008, dark, 0, 0, 0);
    [-0.08, 0.08].forEach((hx) => k.box(g, 0.026, 0.08, 0.028, 0.006, metal, hx, -0.04, 0));
    // Case body hanging from y = -0.07 down to -0.51
    k.box(g, 0.56, 0.42, 0.14, 0.025, leather, 0, -0.29, 0);
    k.box(g, 0.57, 0.025, 0.148, 0.005, dark, 0, -0.14, 0);
    // Metallic clasps
    [-0.14, 0.14].forEach((cx) => {
      k.box(g, 0.05, 0.055, 0.155, 0.008, metal, cx, -0.14, 0);
    });
  },

  coffeeCup(k, g, r, spec) {
    const cup = k.M(PAL.cream, { rough: 0.64 });
    const sleeve = k.M(spec.color ?? 0xb08968, { rough: 0.86 });
    const lid = k.M(0x27272a, { rough: 0.62 });
    // Tapered cup held around (0,0,0)
    k.cyl(g, 0.068, 0.048, 0.2, 14, cup, 0, 0.01, 0);
    k.cyl(g, 0.065, 0.056, 0.085, 14, sleeve, 0, 0.01, 0);
    // Lid rim & top cap
    k.cyl(g, 0.075, 0.073, 0.022, 14, lid, 0, 0.118, 0);
    k.cyl(g, 0.064, 0.07, 0.022, 14, lid, 0, 0.136, 0);
  },

  /* ----- BACK (back at z = 0, extending toward -Z) ----- */
  schoolBag(k, g, r, spec) {
    const body = k.M(spec.color ?? 0x1e3a8a, { rough: 0.82 });
    const flap = k.M(spec.color ?? 0x172554, { rough: 0.85 });
    const buckle = k.M(0xcbd5e1, { metal: 0.55, rough: 0.34 });
    // Boxy student bag extending into -Z
    k.box(g, 0.5, 0.58, 0.24, 0.04, body, 0, -0.06, -0.14);
    // Top flap + 2 straps with metallic clasps
    k.box(g, 0.52, 0.24, 0.04, 0.015, flap, 0, 0.11, -0.265);
    [-0.14, 0.14].forEach((sx) => {
      k.box(g, 0.055, 0.32, 0.03, 0.008, flap, sx, 0.0, -0.275);
      k.box(g, 0.065, 0.06, 0.04, 0.008, buckle, sx, -0.1, -0.28);
      // Shoulder straps near z = 0
      k.box(g, 0.065, 0.48, 0.03, 0.008, flap, sx * 1.15, -0.04, -0.015);
    });
    // Side pockets
    [-0.27, 0.27].forEach((px) => k.box(g, 0.05, 0.22, 0.16, 0.015, flap, px, -0.18, -0.14));
  },

  guitar(k, g, r, spec) {
    const wood = k.M(spec.color ?? 0xb4692c, { rough: 0.68 });
    const dark = k.M(PAL.woodDark, { rough: 0.78 });
    const neckMat = k.M(0x5b3a26, { rough: 0.76 });
    const pegMat = k.M(PAL.steel, { metal: 0.55, rough: 0.34 });

    const root = new k.T.Group();
    root.position.set(0, -0.05, -0.14);
    root.rotation.z = -0.58; // Diagonal slung across back
    g.add(root);

    // Lower & upper acoustic bouts (flattened cylinders along Z)
    const lower = k.cyl(root, 0.26, 0.26, 0.12, 18, wood, 0, -0.24, 0);
    lower.rotation.x = Math.PI / 2;
    const upper = k.cyl(root, 0.2, 0.2, 0.12, 18, wood, 0, 0.06, 0);
    upper.rotation.x = Math.PI / 2;
    k.box(root, 0.32, 0.26, 0.12, 0.03, wood, 0, -0.09, 0);

    // Sound hole + bridge facing -Z (visible from behind)
    const hole = k.cyl(root, 0.08, 0.08, 0.015, 14, dark, 0, -0.02, -0.062);
    hole.rotation.x = Math.PI / 2;
    k.box(root, 0.16, 0.04, 0.02, 0.006, dark, 0, -0.24, -0.065);

    // Neck + headstock + tuning pegs
    k.box(root, 0.085, 0.68, 0.045, 0.01, neckMat, 0, 0.52, -0.01);
    k.box(root, 0.12, 0.18, 0.045, 0.012, dark, 0, 0.94, -0.01);
    [-0.075, 0.075].forEach((px) => {
      [0.89, 0.94, 0.99].forEach((py) => k.box(root, 0.04, 0.02, 0.02, 0.004, pegMat, px, py, -0.01));
    });
  },
};

export function buildPack4Prop(T, makeTex, bevelBoxGeo, kind, spec = {}) {
  const fn = GROUND_BUILDERS[kind] || ACCESSORY_BUILDERS[kind];
  if (!fn) throw new Error(`buildPack4Prop: unsupported kind "${String(kind)}"`);
  const anchor = PACK4_ACCESSORIES.head.includes(kind) ? 'head'
    : PACK4_ACCESSORIES.hand.includes(kind) ? 'hand'
      : PACK4_ACCESSORIES.back.includes(kind) ? 'back' : 'ground';
  const g = new T.Group();
  g.name = kind;
  g.userData = { kind, anchor };
  const k = createKit(T, bevelBoxGeo);
  fn(k, g, mulberry32(spec.seed ?? 1), spec, T, makeTex);
  return g;
}

/* ============================================================
 * 3. BACKDROPS (floor top at y = 0; center [-2.6..2.6, -2..2.5] CLEAR)
 * ============================================================ */
const BACKDROP_LIGHTING = {
  cafeInterior: {
    keyColor: 0xffe4c4, keyIntensity: 1.15,
    fillColor: 0xfde68a, groundColor: 0x452b1a, fillIntensity: 0.55,
    rimColor: 0xbae6fd, rimIntensity: 0.45,
    fogColor: 0x261a14, fogDensity: 0.012,
  },
  hospitalRoom: {
    keyColor: 0xdce3ec, keyIntensity: 1.2,
    fillColor: 0xcbd5e1, groundColor: 0x64748b, fillIntensity: 0.65,
    rimColor: 0x93c5fd, rimIntensity: 0.35,
    fogColor: 0xcbd5e1, fogDensity: 0.008,
  },
  hauntedHallway: {
    keyColor: 0xf5c97a, keyIntensity: 0.65,
    fillColor: 0x3b4252, groundColor: 0x111318, fillIntensity: 0.32,
    rimColor: 0x64748b, rimIntensity: 0.4,
    fogColor: 0x0f1219, fogDensity: 0.048,
  },
  rooftopNight: {
    keyColor: 0x93c5fd, keyIntensity: 0.8,
    fillColor: 0x334155, groundColor: 0x0f172a, fillIntensity: 0.42,
    rimColor: 0xfbbf24, rimIntensity: 0.5,
    fogColor: 0x0b1120, fogDensity: 0.022,
  },
};

export function buildPack4Backdrop(T, makeTex, preset, o = {}) {
  if (!PACK4_BACKDROPS.includes(preset)) {
    throw new Error(`buildPack4Backdrop: unsupported preset "${String(preset)}"`);
  }
  const seed = o.seed ?? 1;
  const r = mulberry32(seed);
  const bevel = (w, h, d) => new T.BoxGeometry(w, h, d);
  const k = createKit(T, bevel);

  const g = new T.Group();
  g.name = `backdrop_${preset}`;
  g.userData = {
    isStageEnv: true,
    topY: 0,
    kind: preset,
    lighting: { ...BACKDROP_LIGHTING[preset] },
  };

  const placeProp = (kind, x, y, z, ry = 0, spec = {}) => {
    const p = buildPack4Prop(T, makeTex, bevel, kind, { seed, ...spec });
    p.position.set(x, y, z);
    p.rotation.y = ry;
    g.add(p);
    return p;
  };

  if (preset === 'cafeInterior') {
    const floorTex = safeTex(T, makeTex, `pack4_cafe_floor_${seed}`, 256, 256, (ctx, w, h) => {
      const rr = mulberry32(seed + 5);
      ctx.fillStyle = '#6b4423';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(92,56,28,0.45)' : 'rgba(54,32,16,0.4)';
        ctx.fillRect(0, i * (h / 8), w, h / 8 - 2);
        ctx.fillStyle = 'rgba(28,16,8,0.5)';
        ctx.fillRect(0, i * (h / 8) + h / 8 - 2, w, 2);
        ctx.fillRect(Math.floor(rr() * w), i * (h / 8), 2, h / 8);
      }
    }, 4, 4);
    const brickTex = safeTex(T, makeTex, `pack4_cafe_brick_${seed}`, 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#5c3826';
      ctx.fillRect(0, 0, w, h);
      const bh = 32, bw = 64;
      for (let row = 0; row < h / bh; row++) {
        const off = (row % 2) * (bw / 2);
        for (let col = -1; col < w / bw + 1; col++) {
          ctx.fillStyle = (row + col) % 3 === 0 ? '#7c432b' : '#8b4c32';
          ctx.fillRect(col * bw + off + 3, row * bh + 3, bw - 6, bh - 6);
        }
      }
    }, 3, 2);

    // Floor (top at y = 0) & single-sided downward ceiling (invisible if camera rises above)
    k.box(g, 16, 0.2, 16, 0, k.M(0x6b4423, { map: floorTex, rough: 0.78 }), 0, -0.1, -1, false);
    const ceilPlane = new k.T.Mesh(new k.T.PlaneGeometry(16, 16), k.M(0x3a261a, { rough: 0.88 }));
    ceilPlane.rotation.x = Math.PI / 2;
    ceilPlane.position.set(0, 6.0, -1);
    g.add(ceilPlane);

    // Warm brick walls (single-sided inward left/right so isometric cameras never clip outside walls)
    const wallMat = k.M(0x7c432b, { map: brickTex, rough: 0.85 });
    const leftWall = new k.T.Mesh(new k.T.PlaneGeometry(16, 6.0), wallMat);
    leftWall.rotation.y = Math.PI / 2; leftWall.position.set(-7.6, 3.0, -1); leftWall.receiveShadow = true;
    const rightWall = new k.T.Mesh(new k.T.PlaneGeometry(16, 6.0), wallMat);
    rightWall.rotation.y = -Math.PI / 2; rightWall.position.set(7.6, 3.0, -1); rightWall.receiveShadow = true;
    g.add(leftWall, rightWall);
    k.box(g, 15.4, 6.0, 0.4, 0, wallMat, 0, 3.0, -6.2, false);

    // Large bright street-facing window on right wall (single-sided inward at x = 7.45)
    const winFrame = k.M(PAL.woodDark, { rough: 0.75 });
    const winGlass = new k.T.Mesh(new k.T.PlaneGeometry(5.2, 3.0), k.M(0xbae6fd, { glow: 0xfde68a, ei: 0.55 }));
    winGlass.rotation.y = -Math.PI / 2; winGlass.position.set(7.45, 2.35, -1.6);
    g.add(winGlass);
    k.box(g, 0.22, 0.14, 5.4, 0.02, winFrame, 7.42, 3.85, -1.6);
    k.box(g, 0.22, 0.14, 5.4, 0.02, winFrame, 7.42, 0.85, -1.6);
    [-3.2, -1.6, 0.0].forEach((mz) => k.box(g, 0.18, 3.0, 0.1, 0.01, winFrame, 7.42, 2.35, mz));

    // Coffee counter strictly behind z <= -3.5
    placeProp('coffeeCounter', -2.2, 0, -4.4, 0);

    // Menu chalkboard on back wall
    const menuTex = safeTex(T, makeTex, 'pack4_cafe_menu', 256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#935d34';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#dce3ec';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('COFFEE MENU', 36, 42);
      ctx.font = '16px sans-serif';
      ctx.fillText('Espresso ..... 35K', 32, 76);
      ctx.fillText('Latte ........ 45K', 32, 102);
    });
    k.box(g, 2.6, 1.3, 0.08, 0.02, k.M(0x18181b, { map: menuTex, rough: 0.82 }), -2.2, 2.85, -5.94);

    // Cafe tables & chairs strictly at edges (|x| >= 4.0)
    const tblWood = k.M(PAL.woodWarm, { rough: 0.74 });
    const tblIron = k.M(PAL.iron, { metal: 0.45, rough: 0.42 });
    [[4.4, -3.2], [4.4, 0.6], [-4.6, 0.6]].forEach(([tx, tz]) => {
      k.cyl(g, 0.55, 0.55, 0.06, 16, tblWood, tx, 0.78, tz);
      k.cyl(g, 0.05, 0.06, 0.76, 10, tblIron, tx, 0.38, tz);
      k.cyl(g, 0.28, 0.3, 0.04, 12, tblIron, tx, 0.02, tz);
      // 2 stools per table
      [-0.78, 0.78].forEach((oz) => {
        k.cyl(g, 0.22, 0.22, 0.05, 12, tblWood, tx, 0.48, tz + oz);
        k.cyl(g, 0.04, 0.05, 0.46, 8, tblIron, tx, 0.23, tz + oz);
      });
    });

    // Open-frame warm hanging pendant lamps
    buildOpenLamp(k, g, -2.2, 4.3, -4.2, 1.7, 0xfde68a, 1.05);
    buildOpenLamp(k, g, 2.4, 4.4, -3.8, 1.6, 0xfde68a, 1.0);
    buildOpenLamp(k, g, 4.4, 4.3, -1.2, 1.7, 0xfde68a, 0.95);
  }

  if (preset === 'hospitalRoom') {
    const tileTex = safeTex(T, makeTex, 'pack4_hosp_floor', 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(100,116,139,0.28)';
      ctx.lineWidth = 3;
      for (let i = 0; i <= 4; i++) {
        ctx.beginPath(); ctx.moveTo(i * 64, 0); ctx.lineTo(i * 64, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i * 64); ctx.lineTo(w, i * 64); ctx.stroke();
      }
    }, 4, 4);

    // Floor (y = 0), clean walls with pale teal dado band, single-sided downward ceiling
    k.box(g, 16, 0.2, 16, 0, k.M(0xcbd5e1, { map: tileTex, rough: 0.65 }), 0, -0.1, -1, false);
    const hCeil = new k.T.Mesh(new k.T.PlaneGeometry(16, 16), k.M(0xdce3ec, { rough: 0.78 }));
    hCeil.rotation.x = Math.PI / 2; hCeil.position.set(0, 6.0, -1); g.add(hCeil);

    const wallUpper = k.M(0xdce3ec, { rough: 0.76 });
    const dado = k.M(0x93c5fd, { rough: 0.72 });
    k.box(g, 16, 6.0, 0.4, 0, wallUpper, 0, 3.0, -5.8, false);
    const hWallL = new k.T.Mesh(new k.T.PlaneGeometry(16, 6.0), wallUpper);
    hWallL.rotation.y = Math.PI / 2; hWallL.position.set(-7.2, 3.0, -1); hWallL.receiveShadow = true;
    const hWallR = new k.T.Mesh(new k.T.PlaneGeometry(16, 6.0), wallUpper);
    hWallR.rotation.y = -Math.PI / 2; hWallR.position.set(7.2, 3.0, -1); hWallR.receiveShadow = true;
    g.add(hWallL, hWallR);
    // Horizontal dado rail
    k.box(g, 14.4, 0.14, 0.08, 0.01, dado, 0, 1.15, -5.56);
    k.box(g, 0.08, 0.14, 14.0, 0.01, dado, -7.12, 1.15, -1);
    k.box(g, 0.08, 0.14, 14.0, 0.01, dado, 7.12, 1.15, -1);

    // Slatted blinds window on back wall (z = -5.55)
    const blindTex = safeTex(T, makeTex, 'pack4_hosp_blinds', 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) {
        ctx.fillStyle = 'rgba(220,227,236,0.82)';
        ctx.fillRect(0, y, w, 10);
      }
    });
    k.box(g, 3.6, 2.2, 0.12, 0.02, k.M(0x94a3b8, { metal: 0.4, rough: 0.4 }), 0.8, 2.55, -5.56);
    k.box(g, 3.36, 1.98, 0.06, 0.01, k.M(0xbae6fd, { map: blindTex, glow: 0xdce3ec, ei: 0.5 }), 0.8, 2.55, -5.51, false);

    // Hospital bed placed strictly at edge (|x| >= 3.4)
    placeProp('hospitalBed', -4.2, 0, -2.6, Math.PI / 2);

    // Heart-rate ECG monitor cart at edge (x = -4.2, z = -4.4)
    const cartMat = k.M(0x94a3b8, { metal: 0.48, rough: 0.38 });
    k.box(g, 0.62, 0.92, 0.48, 0.02, cartMat, -4.4, 0.46, -4.5);
    k.box(g, 0.56, 0.42, 0.16, 0.02, k.M(0x1e293b, { rough: 0.68 }), -4.4, 1.18, -4.5);
    const ecgTex = safeTex(T, makeTex, 'pack4_ecg', 256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 74);
      ctx.lineTo(64, 74); ctx.lineTo(80, 56); ctx.lineTo(92, 92);
      ctx.lineTo(108, 22); ctx.lineTo(122, 102); ctx.lineTo(138, 74);
      ctx.lineTo(256, 74);
      ctx.stroke();
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('78 BPM', 152, 34);
    });
    k.box(g, 0.48, 0.34, 0.02, 0.005, k.M(0x22c55e, { map: ecgTex, glow: 0x22c55e, ei: 0.6 }), -4.4, 1.18, -4.41);

    // Overhead recessed clinical ceiling light panels
    [-2.4, 2.4].forEach((lx) => {
      k.box(g, 1.8, 0.06, 0.9, 0.01, k.M(0xdce3ec, { glow: 0xdce3ec, ei: 0.72 }), lx, 5.94, -2.0, false);
    });
  }

  if (preset === 'hauntedHallway') {
    const floorTex = safeTex(T, makeTex, `pack4_haunt_floor_${seed}`, 256, 256, (ctx, w, h) => {
      const rr = mulberry32(seed + 31);
      ctx.fillStyle = '#261c17';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = rr() > 0.5 ? 'rgba(16,12,10,0.55)' : 'rgba(56,40,30,0.35)';
        ctx.fillRect(i * (w / 10), 0, w / 10 - 2, h);
      }
    }, 3, 6);
    const paperTex = safeTex(T, makeTex, `pack4_haunt_wall_${seed}`, 256, 256, (ctx, w, h) => {
      const rr = mulberry32(seed + 41);
      ctx.fillStyle = '#24292e';
      ctx.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 24) {
        ctx.fillStyle = 'rgba(15,18,22,0.42)';
        ctx.fillRect(x, 0, 8, h);
      }
      for (let i = 0; i < 45; i++) {
        ctx.fillStyle = 'rgba(12,14,16,0.35)';
        ctx.fillRect(rr() * w, rr() * h, 14 + rr() * 24, 18 + rr() * 34);
      }
    }, 4, 2);

    // Long corridor floor & single-sided downward ceiling (width 10.4 so center [-2.6..2.6] is clear)
    k.box(g, 10.6, 0.2, 22, 0, k.M(0x261c17, { map: floorTex, rough: 0.88 }), 0, -0.1, -4, false);
    const hauntCeil = new k.T.Mesh(new k.T.PlaneGeometry(10.6, 22), k.M(0x18181b, { rough: 0.92 }));
    hauntCeil.rotation.x = Math.PI / 2; hauntCeil.position.set(0, 5.6, -4); g.add(hauntCeil);

    // Side (single-sided inward) & back walls
    const wallMat = k.M(0x24292e, { map: paperTex, rough: 0.9 });
    const wainscot = k.M(0x2d2018, { rough: 0.88 });
    const hwL = new k.T.Mesh(new k.T.PlaneGeometry(22, 5.6), wallMat);
    hwL.rotation.y = Math.PI / 2; hwL.position.set(-5.2, 2.8, -4); hwL.receiveShadow = true;
    const hwR = new k.T.Mesh(new k.T.PlaneGeometry(22, 5.6), wallMat);
    hwR.rotation.y = -Math.PI / 2; hwR.position.set(5.2, 2.8, -4); hwR.receiveShadow = true;
    g.add(hwL, hwR);
    k.box(g, 10.8, 5.6, 0.4, 0, wallMat, 0, 2.8, -14.2, false);
    // Lower dark wood wainscoting
    k.box(g, 0.1, 1.1, 22, 0, wainscot, -5.12, 0.55, -4);
    k.box(g, 0.1, 1.1, 22, 0, wainscot, 5.12, 0.55, -4);

    // Old wooden doors along both walls (|x| = 5.10)
    const doorMat = k.M(0x3b2618, { rough: 0.86 });
    const knobMat = k.M(0xb45309, { metal: 0.55, rough: 0.4 });
    [-1, 1].forEach((side) => {
      [-9.5, -5.0, -0.5].forEach((dz) => {
        k.box(g, 0.14, 2.38, 1.24, 0.015, wainscot, side * 5.08, 1.19, dz);
        k.box(g, 0.12, 2.24, 1.06, 0.012, doorMat, side * 5.04, 1.12, dz);
        k.sph(g, 0.045, knobMat, side * 4.94, 1.05, dz + 0.36);
      });
    });

    // Open-frame dim warm ceiling cage lamps spaced down hallway
    [-10.2, -5.6, -1.0].forEach((lz, i) => {
      buildOpenLamp(k, g, 0, 4.15, lz, 1.45, 0xf59e0b, i === 1 ? 0.65 : 0.95, 0x1f2937);
    });
  }

  if (preset === 'rooftopNight') {
    const concTex = safeTex(T, makeTex, `pack4_roof_conc_${seed}`, 256, 256, (ctx, w, h) => {
      const rr = mulberry32(seed + 71);
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 500; i++) {
        ctx.fillStyle = rr() > 0.5 ? 'rgba(15,23,42,0.32)' : 'rgba(148,163,184,0.16)';
        ctx.fillRect(rr() * w, rr() * h, 4 + rr() * 6, 4 + rr() * 6);
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, w - 2, h - 2);
    }, 5, 5);

    // Concrete rooftop slab (top at y = 0)
    k.box(g, 13, 0.4, 12, 0.02, k.M(0x334155, { map: concTex, rough: 0.9 }), 0, -0.2, -0.5, false);
    // Low concrete parapet curb along back & sides
    const curb = k.M(0x475569, { rough: 0.88 });
    k.box(g, 13, 0.28, 0.32, 0.02, curb, 0, 0.14, -5.2);
    k.box(g, 0.32, 0.28, 10.6, 0.02, curb, -6.34, 0.14, -0.1);
    k.box(g, 0.32, 0.28, 10.6, 0.02, curb, 6.34, 0.14, -0.1);

    // Iron safety railings along z = -5.2 (strictly <= -4.5) and sides |x| = 6.3
    const railMat = k.M(0x1e293b, { metal: 0.55, rough: 0.4 });
    k.box(g, 12.6, 0.06, 0.06, 0.01, railMat, 0, 1.18, -5.2);
    k.box(g, 12.6, 0.04, 0.04, 0.01, railMat, 0, 0.72, -5.2);
    for (let x = -6.0; x <= 6.0; x += 1.2) {
      k.box(g, 0.05, 0.96, 0.05, 0.01, railMat, x, 0.72, -5.2);
    }
    [-6.3, 6.3].forEach((sx) => {
      k.box(g, 0.06, 0.06, 10.2, 0.01, railMat, sx, 1.18, -0.1);
      for (let z = -5.0; z <= 4.6; z += 1.6) {
        k.box(g, 0.05, 0.96, 0.05, 0.01, railMat, sx, 0.72, z);
      }
    });

    // Rooftop HVAC units placed strictly at outer edges (|x| >= 4.4)
    const hvac = k.M(0x64748b, { metal: 0.42, rough: 0.48 });
    const vent = k.M(0x1e293b, { rough: 0.78 });
    [[-4.8, -3.9], [4.8, -3.9]].forEach(([ax, az]) => {
      k.box(g, 1.35, 1.05, 0.95, 0.03, hvac, ax, 0.525, az);
      k.cyl(g, 0.34, 0.34, 0.08, 14, vent, ax, 1.06, az);
    });

    // Distant night city skyline with glowing yellow/blue windows (z = -15..-24)
    const skyTex = safeTex(T, makeTex, `pack4_skyline_win_${seed}`, 128, 256, (ctx, w, h) => {
      const rr = mulberry32(seed + 109);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      for (let wy = 10; wy < h - 10; wy += 16) {
        for (let wx = 8; wx < w - 8; wx += 16) {
          const v = rr();
          if (v > 0.55) {
            ctx.fillStyle = v > 0.78 ? '#fbbf24' : '#38bdf8';
            ctx.fillRect(wx, wy, 9, 10);
          }
        }
      }
    });
    const bldgMat = k.M(0x1e293b, { map: skyTex, glow: 0x93c5fd, ei: 0.58, rough: 0.85 });
    for (let i = 0; i < 11; i++) {
      const bx = -19 + i * 3.8 + (r() - 0.5) * 1.1;
      const bw = 2.4 + r() * 1.8;
      const bh = 8 + r() * 13;
      const bz = -15.5 - r() * 7.5;
      k.box(g, bw, bh, 2.6, 0, bldgMat, bx, bh / 2 - 4.5, bz, false);
      // Small red aviation warning beacon on taller towers
      if (bh > 15) {
        k.sph(g, 0.14, k.M(0xef4444, { glow: 0xef4444, ei: 1.15, small: true }), bx, bh - 4.3, bz, false);
      }
    }
  }

  return g;
}