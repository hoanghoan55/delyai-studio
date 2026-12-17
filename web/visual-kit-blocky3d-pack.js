// Modular 3D Asset Pack (Pack 1 + Pack 2 + Pack 3: 20 ground props, 24 head/hand/back accessories, 10 backdrops)
// Integrated cleanly with Delyai Studio's V.texture cache and Bloom-safe material calibration.
import {
  PACK2_GROUND_PROPS,
  PACK2_ACCESSORIES,
  PACK2_BACKDROPS,
  buildPack2Prop,
  buildPack2Backdrop,
} from './visual-kit-blocky3d-pack2.js';
import {
  PACK3_GROUND_PROPS,
  PACK3_ACCESSORIES,
  PACK3_BACKDROPS,
  buildPack3Prop,
  buildPack3Backdrop,
} from './visual-kit-blocky3d-pack3.js';
import {
  PACK4_GROUND_PROPS,
  PACK4_ACCESSORIES,
  PACK4_BACKDROPS,
  buildPack4Prop,
  buildPack4Backdrop,
} from './visual-kit-blocky3d-pack4.js';

export const CHARACTER_HEIGHT = 2.05;
const PACK1_GROUND_PROPS = ['lamppost', 'bench', 'crate', 'pineTree', 'campfire', 'signpost'];
const PACK1_ACCESSORIES = {
  head: ['crown', 'wizardHat'],
  hand: ['sword', 'staff', 'lantern'],
  back: ['backpack', 'wings'],
};
const PACK1_BACKDROPS = ['nightPark', 'alleyNight', 'studioStage', 'officeDay', 'officeRainNight', 'classroom', 'bedroomNight'];

const pack3GroundIds = PACK3_GROUND_PROPS.map(x => (typeof x === 'string' ? x : x.id));
const pack3AccList = Array.isArray(PACK3_ACCESSORIES) ? PACK3_ACCESSORIES : [];
const pack3BackdropIds = PACK3_BACKDROPS.map(x => (typeof x === 'string' ? x : x.id));

export const PACK_GROUND_PROPS = [...PACK1_GROUND_PROPS, ...PACK2_GROUND_PROPS, ...pack3GroundIds, ...PACK4_GROUND_PROPS];
export const PACK_ACCESSORIES = {
  head: [...PACK1_ACCESSORIES.head, ...PACK2_ACCESSORIES.head, ...pack3AccList.filter(a => a.slot === 'head').map(a => a.id), ...PACK4_ACCESSORIES.head],
  hand: [...PACK1_ACCESSORIES.hand, ...PACK2_ACCESSORIES.hand, ...pack3AccList.filter(a => a.slot === 'hand').map(a => a.id), ...PACK4_ACCESSORIES.hand],
  back: [...PACK1_ACCESSORIES.back, ...PACK2_ACCESSORIES.back, ...pack3AccList.filter(a => a.slot === 'back').map(a => a.id), ...PACK4_ACCESSORIES.back],
};
export const PACK_PROP_KINDS = [
  ...PACK_GROUND_PROPS,
  ...PACK_ACCESSORIES.head,
  ...PACK_ACCESSORIES.hand,
  ...PACK_ACCESSORIES.back,
];
export const PACK_BACKDROPS = [...PACK1_BACKDROPS, ...PACK2_BACKDROPS, ...pack3BackdropIds, ...PACK4_BACKDROPS];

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

function makeTextureBridge(V) {
  return (texKey, w, h, drawFn) => {
    if (typeof V?.texture === 'function') {
      return V.texture(`kit:pack:${texKey}`, drawFn, { width: w, height: h });
    }
    return null;
  };
}

function makeKitHelpers(T, bevel) {
  const mat = (color, o = {}) => {
    const c = new T.Color(color);
    if (c.r > 0.9 && c.g > 0.9 && c.b > 0.9) c.set(0xe2e8f0);
    const metal = Math.min(o.metal || 0, 0.65);
    const rough = Math.max(o.rough ?? 0.7, metal > 0 ? 0.28 : 0.55);
    const m = new T.MeshStandardMaterial({
      color: c,
      metalness: metal,
      roughness: rough,
      envMapIntensity: o.env ?? (metal > 0 ? 0.8 : 0.55),
    });
    if (o.glow !== undefined) {
      m.emissive = new T.Color(o.glow);
      m.emissiveIntensity = Math.min(o.ei ?? 0.6, o.small ? 2.0 : 0.85);
    }
    return m;
  };
  const add = (g, geo, m, x = 0, y = 0, z = 0) => {
    const mesh = new T.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const box = (g, w, h, d, r, m, x, y, z) =>
    add(g, bevel(w, h, d, Math.min(r, Math.min(w, h, d) * 0.45)), m, x, y, z);
  const cyl = (g, rt, rb, h, seg, m, x, y, z) =>
    add(g, new T.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
  const cone = (g, r, h, seg, m, x, y, z) =>
    add(g, new T.ConeGeometry(r, h, seg), m, x, y, z);
  const sph = (g, r, m, x, y, z) =>
    add(g, new T.SphereGeometry(r, 16, 12), m, x, y, z);
  return { T, mat, add, box, cyl, cone, sph };
}

const PAL = {
  wood: 0x8b5e3c,
  woodDark: 0x5b3a26,
  steel: 0x94a3b8,
  iron: 0x334155,
  gold: 0xd4a017,
  leaf: 0x14532d,
  stone: 0x64748b,
  cream: 0xe2e8f0,
};

const GROUND_BUILDERS = {
  lamppost(k, g) {
    const iron = k.mat(PAL.iron, { metal: 0.5, rough: 0.5 });
    k.box(g, 0.5, 0.25, 0.5, 0.04, iron, 0, 0.125, 0);
    k.cyl(g, 0.05, 0.07, 2.95, 12, iron, 0, 1.725, 0);
    k.box(g, 0.38, 0.04, 0.38, 0.015, iron, 0, 3.19, 0);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      k.box(g, 0.032, 0.34, 0.032, 0.008, iron, sx * 0.155, 3.36, sz * 0.155);
    }
    k.box(g, 0.4, 0.04, 0.4, 0.015, iron, 0, 3.54, 0);
    k.sph(g, 0.11, k.mat(0xfde68a, { glow: 0xfde68a, ei: 1.0, small: true }), 0, 3.36, 0);
    const cap = k.cone(g, 0.32, 0.22, 4, iron, 0, 3.67, 0);
    cap.rotation.y = Math.PI / 4;
  },

  bench(k, g) {
    const wood = k.mat(PAL.wood, { rough: 0.8 });
    const iron = k.mat(PAL.iron, { metal: 0.5, rough: 0.5 });
    [-0.7, 0.7].forEach(x => k.box(g, 0.08, 0.44, 0.46, 0.02, iron, x, 0.22, 0));
    k.box(g, 1.7, 0.07, 0.5, 0.02, wood, 0, 0.475, 0);
    const back = k.box(g, 1.7, 0.4, 0.05, 0.02, wood, 0, 0.85, -0.22);
    back.rotation.x = -0.12;
    [-0.7, 0.7].forEach(x => k.box(g, 0.06, 0.4, 0.06, 0.015, iron, x, 0.66, -0.2));
  },

  crate(k, g) {
    const wood = k.mat(PAL.wood, { rough: 0.85 });
    const dark = k.mat(PAL.woodDark, { rough: 0.85 });
    k.box(g, 0.9, 0.9, 0.9, 0.03, wood, 0, 0.45, 0);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      k.box(g, 0.1, 0.92, 0.1, 0.015, dark, sx * 0.42, 0.46, sz * 0.42);
    }
    for (const sz of [-1, 1]) {
      const brace = k.box(g, 0.08, 1.0, 0.03, 0.008, dark, 0, 0.45, sz * 0.455);
      brace.rotation.z = 0.78 * sz;
    }
  },

  pineTree(k, g, r) {
    k.cyl(g, 0.14, 0.2, 0.8, 8, k.mat(PAL.woodDark, { rough: 0.9 }), 0, 0.4, 0);
    const leaf = k.mat(PAL.leaf, { rough: 0.85 });
    for (let i = 0; i < 3; i++) {
      const rad = (1.0 - i * 0.25) * (0.95 + 0.1 * r());
      k.cone(g, rad, 1.1, 8, leaf, 0, 0.7 + i * 0.7 + 0.55, 0);
    }
  },

  campfire(k, g, r) {
    const stone = k.mat(PAL.stone, { rough: 0.9 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + (r() - 0.5) * 0.2;
      const s = k.box(g, 0.2, 0.16, 0.16, 0.04, stone, Math.cos(a) * 0.5, 0.08, Math.sin(a) * 0.5);
      s.rotation.y = -a;
    }
    const logMat = k.mat(PAL.woodDark, { rough: 0.9 });
    for (const [ang, y] of [[0, 0.06], [Math.PI / 2, 0.06], [Math.PI / 4, 0.17]]) {
      const lg = new k.T.Group();
      lg.rotation.y = ang;
      lg.position.y = y;
      const log = k.cyl(lg, 0.06, 0.06, 0.7, 6, logMat, 0, 0, 0);
      log.rotation.z = Math.PI / 2;
      g.add(lg);
    }
    k.cone(g, 0.16, 0.5, 6, k.mat(0xf97316, { glow: 0xf97316, ei: 1.2, small: true }), 0, 0.5, 0);
    k.cone(g, 0.09, 0.32, 6, k.mat(0xfde68a, { glow: 0xfde68a, ei: 1.4, small: true }), 0, 0.42, 0);
  },

  signpost(k, g, _r, spec, V) {
    const seed = spec.seed ?? 7;
    const wood = k.mat(PAL.wood, { rough: 0.8 });
    const makeTex = makeTextureBridge(V);
    const tex = makeTex(`pack1:woodgrain:${seed}`, 128, 64, (c, w, h) => {
      const rr = mulberry32(seed);
      c.fillStyle = '#8b5e3c';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        c.fillStyle = rr() > 0.5 ? 'rgba(91,58,38,0.35)' : 'rgba(226,232,240,0.12)';
        c.fillRect(0, Math.floor(rr() * h), w, 1);
      }
    });
    const board = k.mat(tex ? 0xe2e8f0 : PAL.wood, { rough: 0.8 });
    if (tex) board.map = tex;
    k.box(g, 0.4, 0.1, 0.4, 0.02, k.mat(PAL.stone, { rough: 0.9 }), 0, 0.05, 0);
    k.box(g, 0.12, 1.7, 0.12, 0.02, wood, 0, 0.85, 0);
    k.box(g, 0.95, 0.34, 0.06, 0.02, board, 0.35, 1.4, 0.08);
    const b2 = k.box(g, 0.8, 0.3, 0.06, 0.02, board, -0.3, 1.0, 0.08);
    b2.rotation.z = 0.03;
  },
};

const ACCESSORY_BUILDERS = {
  crown(k, g, _r, spec) {
    const gold = k.mat(PAL.gold, { metal: 0.58, rough: 0.3 });
    const gemCol = spec.color ?? 0xdc2626;
    const gemMat = k.mat(gemCol, { glow: gemCol, ei: 0.8, small: true });
    k.cyl(g, 0.24, 0.24, 0.12, 20, gold, 0, 0.06, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const x = Math.cos(a) * 0.21;
      const z = Math.sin(a) * 0.21;
      k.cone(g, 0.045, 0.18, 4, gold, x, 0.21, z);
      k.sph(g, 0.03, gemMat, x, 0.32, z);
    }
  },

  wizardHat(k, g, _r, spec) {
    const col = spec.color ?? 0x4c1d95;
    const m = k.mat(col, { rough: 0.8 });
    k.cyl(g, 0.42, 0.42, 0.04, 28, m, 0, 0.02, 0);
    k.cyl(g, 0.26, 0.26, 0.1, 24, k.mat(PAL.gold, { metal: 0.5, rough: 0.4 }), 0, 0.09, 0);
    k.cone(g, 0.26, 0.7, 24, m, 0, 0.44, 0);
    const tip = k.cone(g, 0.07, 0.25, 12, m, 0.06, 0.88, 0);
    tip.rotation.z = -0.5;
  },

  sword(k, g) {
    const steel = k.mat(PAL.steel, { metal: 0.6, rough: 0.32 });
    const gold = k.mat(PAL.gold, { metal: 0.6, rough: 0.3 });
    k.cyl(g, 0.025, 0.025, 0.24, 10, k.mat(PAL.woodDark, { rough: 0.85 }), 0, 0, 0);
    k.sph(g, 0.04, gold, 0, -0.14, 0);
    k.box(g, 0.34, 0.05, 0.08, 0.012, gold, 0, 0.145, 0);
    k.box(g, 0.08, 0.85, 0.02, 0.006, steel, 0, 0.595, 0);
    const tip = k.cone(g, 0.0566, 0.14, 4, steel, 0, 1.09, 0);
    tip.rotation.y = Math.PI / 4;
    tip.scale.z = 0.25;
  },

  staff(k, g, _r, spec) {
    const wood = k.mat(PAL.wood, { rough: 0.8 });
    k.cyl(g, 0.03, 0.04, 1.9, 10, wood, 0, 0.25, 0);
    const ring = k.add(g, new k.T.TorusGeometry(0.12, 0.018, 8, 20), k.mat(PAL.gold, { metal: 0.6, rough: 0.3 }), 0, 1.3, 0);
    ring.rotation.x = Math.PI / 2;
    const orbCol = spec.color ?? 0x67e8f9;
    k.sph(g, 0.1, k.mat(orbCol, { glow: orbCol, ei: 0.8, small: true }), 0, 1.3, 0);
  },

  lantern(k, g) {
    const iron = k.mat(PAL.iron, { metal: 0.5, rough: 0.5 });
    k.add(g, new k.T.TorusGeometry(0.1, 0.012, 6, 16, Math.PI), iron, 0, -0.18, 0);
    k.box(g, 0.24, 0.04, 0.24, 0.01, iron, 0, -0.2, 0);
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      k.box(g, 0.025, 0.28, 0.025, 0.006, iron, sx * 0.1, -0.36, sz * 0.1);
    }
    k.box(g, 0.16, 0.24, 0.16, 0.01, k.mat(0xfbbf24, { glow: 0xfbbf24, ei: 0.85, small: true }), 0, -0.36, 0);
    k.box(g, 0.24, 0.04, 0.24, 0.01, iron, 0, -0.52, 0);
  },

  backpack(k, g, _r, spec) {
    const body = k.mat(spec.color ?? 0x7c2d12, { rough: 0.8 });
    const dark = k.mat(PAL.woodDark, { rough: 0.85 });
    k.box(g, 0.52, 0.64, 0.22, 0.06, body, 0, -0.12, -0.13);
    k.box(g, 0.5, 0.22, 0.04, 0.015, dark, 0, 0.08, -0.255);
    k.box(g, 0.38, 0.24, 0.08, 0.03, body, 0, -0.3, -0.27);
    [-0.17, 0.17].forEach(x => k.box(g, 0.06, 0.5, 0.03, 0.01, dark, x, -0.1, -0.01));
    const roll = k.cyl(g, 0.09, 0.09, 0.5, 12, k.mat(PAL.stone, { rough: 0.9 }), 0, -0.48, -0.2);
    roll.rotation.z = Math.PI / 2;
  },

  wings(k, g, r, spec) {
    const m = k.mat(spec.color ?? PAL.cream, { rough: 0.7 });
    for (const side of [-1, 1]) {
      const w = new k.T.Group();
      w.position.set(side * 0.12, 0.1, -0.1);
      g.add(w);
      for (let i = 0; i < 5; i++) {
        const len = 0.95 - i * 0.12 + r() * 0.06;
        const p = new k.T.Group();
        p.rotation.z = side * (1.0 - i * 0.3);
        k.box(p, len, 0.11, 0.025, 0.01, m, side * (len / 2), 0, 0);
        w.add(p);
      }
    }
  },
};

const PACK1_BUILDERS = { ...GROUND_BUILDERS, ...ACCESSORY_BUILDERS };
const PACK2_SET = new Set([...PACK2_GROUND_PROPS, ...PACK2_ACCESSORIES.head, ...PACK2_ACCESSORIES.hand, ...PACK2_ACCESSORIES.back]);
const PACK3_SET = new Set([...pack3GroundIds, ...pack3AccList.map(a => a.id)]);
const PACK4_SET = new Set([...PACK4_GROUND_PROPS, ...PACK4_ACCESSORIES.head, ...PACK4_ACCESSORIES.hand, ...PACK4_ACCESSORIES.back]);

const CANONICAL_BY_LOWER = new Map(PACK_PROP_KINDS.map(k => [k.toLowerCase(), k]));
const BACKDROP_BY_LOWER = new Map(PACK_BACKDROPS.map(k => [k.toLowerCase(), k]));

export function resolvePackPropKind(kind) {
  return CANONICAL_BY_LOWER.get(String(kind || '').toLowerCase()) || null;
}

export function resolvePackBackdropKind(preset) {
  return BACKDROP_BY_LOWER.get(String(preset || '').toLowerCase()) || null;
}

export function buildPackProp(T, V, bevelBoxGeo, kind, spec = {}) {
  const canonical = resolvePackPropKind(kind);
  if (!canonical) return null;
  const makeTex = makeTextureBridge(V);
  if (PACK2_SET.has(canonical)) {
    const g2 = buildPack2Prop(T, makeTex, bevelBoxGeo, canonical, spec);
    if (g2) return g2;
  }
  if (PACK3_SET.has(canonical)) {
    const g3 = buildPack3Prop(T, makeTex, bevelBoxGeo, canonical, spec);
    if (g3) return g3;
  }
  if (PACK4_SET.has(canonical)) {
    const g4 = buildPack4Prop(T, makeTex, bevelBoxGeo, canonical, spec);
    if (g4) return g4;
  }
  if (PACK1_BUILDERS[canonical]) {
    const g = new T.Group();
    g.name = canonical;
    g.userData.kind = canonical;
    g.userData.anchor = PACK1_ACCESSORIES.head.includes(canonical)
      ? 'head'
      : PACK1_ACCESSORIES.hand.includes(canonical)
        ? 'hand'
        : PACK1_ACCESSORIES.back.includes(canonical)
          ? 'back'
          : 'ground';
    PACK1_BUILDERS[canonical](makeKitHelpers(T, bevelBoxGeo), g, mulberry32(spec.seed ?? 1), spec, V);
    return g;
  }
  return null;
}

export function buildPackBackdrop(T, V, contactShadowTex, preset, o = {}) {
  const canonical = resolvePackBackdropKind(preset);
  if (!canonical) return null;
  const makeTex = makeTextureBridge(V);
  const floorY = o.y ?? 0;

  if (canonical === 'classroom') {
    const gc = buildPack2Backdrop(T, makeTex, 'interiorRoom', { ...o, variant: 'classroom' });
    if (gc) {
      gc.name = 'backdrop_classroom';
      gc.userData.kind = 'classroom';
      gc.userData.isStageEnv = true;
      gc.userData.topY = floorY;
      gc.userData.updateRain = () => {};
      if (!gc.getObjectByName('contactShadow')) {
        const cs = new T.Mesh(
          new T.PlaneGeometry(o.contactSize ?? 6.2, o.contactSize ?? 6.2),
          new T.MeshBasicMaterial({ map: contactShadowTex('#0f172a'), transparent: true, opacity: 0.28, depthWrite: false }),
        );
        cs.rotation.x = -Math.PI / 2;
        cs.position.y = floorY + 0.012;
        cs.name = 'contactShadow';
        gc.add(cs);
      }
      return gc;
    }
  }

  if (PACK2_BACKDROPS.includes(canonical)) {
    const g2 = buildPack2Backdrop(T, makeTex, canonical, o);
    if (g2) {
      g2.userData.isStageEnv = true;
      g2.userData.topY = floorY;
      g2.userData.updateRain = () => {};
      if (!g2.getObjectByName('contactShadow')) {
        const cs = new T.Mesh(
          new T.PlaneGeometry(o.contactSize ?? 6.2, o.contactSize ?? 6.2),
          new T.MeshBasicMaterial({ map: contactShadowTex('#0f172a'), transparent: true, opacity: canonical === 'jailCell' ? 0.42 : 0.28, depthWrite: false }),
        );
        cs.rotation.x = -Math.PI / 2;
        cs.position.y = floorY + 0.012;
        cs.name = 'contactShadow';
        g2.add(cs);
      }
      return g2;
    }
  }

  if (pack3BackdropIds.includes(canonical)) {
    const g3 = buildPack3Backdrop(T, makeTex, canonical, o);
    if (g3) {
      g3.userData.isStageEnv = true;
      g3.userData.topY = floorY;
      g3.userData.updateRain = () => {};
      if (!g3.getObjectByName('contactShadow')) {
        const cs = new T.Mesh(
          new T.PlaneGeometry(o.contactSize ?? 6.4, o.contactSize ?? 6.4),
          new T.MeshBasicMaterial({ map: contactShadowTex('#0f172a'), transparent: true, opacity: canonical === 'islandBeach' ? 0.28 : 0.4, depthWrite: false }),
        );
        cs.rotation.x = -Math.PI / 2;
        cs.position.y = floorY + 0.012;
        cs.name = 'contactShadow';
        g3.add(cs);
      }
      return g3;
    }
  }

  if (PACK4_BACKDROPS.includes(canonical)) {
    const g4 = buildPack4Backdrop(T, makeTex, canonical, o);
    if (g4) {
      g4.userData.isStageEnv = true;
      g4.userData.topY = floorY;
      g4.userData.updateRain = () => {};
      if (!g4.getObjectByName('contactShadow')) {
        const op = (canonical === 'hauntedHallway' || canonical === 'rooftopNight') ? 0.42 : 0.26;
        const cs = new T.Mesh(
          new T.PlaneGeometry(o.contactSize ?? 6.2, o.contactSize ?? 6.2),
          new T.MeshBasicMaterial({ map: contactShadowTex('#0f172a'), transparent: true, opacity: op, depthWrite: false }),
        );
        cs.rotation.x = -Math.PI / 2;
        cs.position.y = floorY + 0.012;
        cs.name = 'contactShadow';
        g4.add(cs);
      }
      return g4;
    }
  }

  const W = o.width ?? 40;
  const D = o.depth ?? 40;
  const seed = o.seed ?? 1;
  const r = mulberry32(seed);
  const g = new T.Group();
  g.name = 'backdrop_' + canonical;
  g.userData.isStageEnv = true;
  g.userData.kind = canonical;
  g.userData.topY = floorY;
  g.userData.updateRain = () => {};

  const boxBevel = (w, h, d) => new T.BoxGeometry(w, h, d);
  const k = makeKitHelpers(T, boxBevel);
  const placeProp = (spec, x, y, z, ry = 0) => {
    const p = buildPackProp(T, V, boxBevel, spec.kind, spec);
    if (!p) return null;
    p.position.set(x, y, z);
    p.rotation.y = ry;
    g.add(p);
    return p;
  };

  if (canonical === 'nightPark' || canonical === 'alleyNight') {
    const skyTex = makeTex(`sky:${canonical}`, 256, 256, (ctx, sw, sh) => {
      const grad = ctx.createLinearGradient(0, 0, 0, sh);
      if (canonical === 'nightPark') {
        grad.addColorStop(0, '#071122');
        grad.addColorStop(0.65, '#0f233c');
        grad.addColorStop(1, '#1a3552');
      } else {
        grad.addColorStop(0, '#090d1a');
        grad.addColorStop(0.65, '#171f33');
        grad.addColorStop(1, '#222c42');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sw, sh);
    });
    const skyBackdrop = new T.Mesh(
      new T.PlaneGeometry(68, 38),
      new T.MeshBasicMaterial({ map: skyTex, depthWrite: false, fog: false }),
    );
    skyBackdrop.position.set(0, floorY + 14, -32);
    skyBackdrop.name = 'skyBackdrop';
    g.add(skyBackdrop);
  }

  if (canonical === 'nightPark') {
    const tex = makeTex(`pack1:nightPark:grass:${seed}`, 128, 128, (c, gw, gh) => {
      const rr = mulberry32(seed + 11);
      c.fillStyle = '#14281f';
      c.fillRect(0, 0, gw, gh);
      for (let i = 0; i < 600; i++) {
        c.fillStyle = rr() > 0.5 ? 'rgba(34,80,52,0.5)' : 'rgba(10,26,18,0.5)';
        c.fillRect(rr() * gw, rr() * gh, 2, 2);
      }
    });
    const gm = k.mat(tex ? 0xe2e8f0 : 0x1f3a2c, { rough: 0.95 });
    if (tex) {
      tex.wrapS = T.RepeatWrapping;
      tex.wrapT = T.RepeatWrapping;
      tex.repeat.set(W / 4, D / 4);
      gm.map = tex;
    }
    const ground = k.add(g, new T.CircleGeometry(Math.min(W, D) / 2, 48), gm, 0, floorY, 0);
    ground.rotation.x = -Math.PI / 2;
    ground.castShadow = false;

    const walkway = k.add(g, new T.PlaneGeometry(3, D * 0.9), k.mat(0x475569, { rough: 0.9 }), 0, floorY + 0.01, 0);
    walkway.rotation.x = -Math.PI / 2;
    walkway.castShadow = false;

    for (let i = 0; i < 14; i++) {
      const a = (i / 13) * Math.PI;
      const rad = 11 + r() * 7;
      placeProp({ kind: 'pineTree', seed: seed + i }, Math.cos(a) * rad, floorY, -Math.sin(a) * rad, r() * Math.PI * 2);
    }
    [-1, 1].forEach(sx => placeProp({ kind: 'lamppost' }, sx * 4.5, floorY, -3));
    placeProp({ kind: 'bench' }, 3.2, floorY, -2, -0.3);
    k.sph(g, 1.4, k.mat(0xfef3c7, { glow: 0xfef3c7, ei: 0.8, small: true }), -9.5, floorY + 13.5, -26);
  } else if (canonical === 'alleyNight') {
    const brick = k.mat(0x3b3f4a, { rough: 0.9 });
    k.box(g, 12, 0.2, 30, 0.02, k.mat(0x27272a, { rough: 0.9 }), 0, floorY - 0.1, -3);
    k.box(g, 0.6, 8, 30, 0.02, brick, -6, floorY + 4, -3);
    k.box(g, 0.6, 8, 30, 0.02, brick, 6, floorY + 4, -3);
    k.box(g, 12.6, 8, 0.6, 0.02, brick, 0, floorY + 4, -12);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const lit = r() > 0.4;
        const m = lit ? k.mat(0xfbbf24, { glow: 0xfbbf24, ei: 0.65, small: true }) : k.mat(0x1e293b, { rough: 0.8 });
        k.box(g, 0.08, 1.1, 0.8, 0.01, m, side * 5.66, floorY + 3 + (i % 2) * 2.4, -16 + i * 3.4 + 4);
      }
    }
    placeProp({ kind: 'lamppost' }, -5, floorY, -4);
    for (let i = 0; i < 3; i++) {
      placeProp({ kind: 'crate', seed: seed + i }, 4.5 - r() * 0.6, floorY, -2 - i * 2.2, r() * 0.6);
    }
  } else if (canonical === 'officeDay' || canonical === 'officeRainNight') {
    const isNight = canonical === 'officeRainNight';
    const floorMat = k.mat(isNight ? 0x1b2330 : 0xd8d0c4, { rough: isNight ? 0.52 : 0.78, metal: isNight ? 0.12 : 0.04 });
    const floorMesh = k.add(g, new T.BoxGeometry(16, 0.2, 18), floorMat, 0, floorY - 0.1, -1);
    floorMesh.castShadow = false;

    const wallMat = k.mat(isNight ? 0x162030 : 0xe2dcd2, { rough: 0.88 });
    [-1, 1].forEach(sx => {
      const sw = k.add(g, new T.BoxGeometry(0.3, 6.2, 18), wallMat, sx * 7.8, floorY + 3.0, -1);
      sw.castShadow = false;
    });
    const ceilMesh = k.add(g, new T.BoxGeometry(16, 0.3, 18), k.mat(isNight ? 0x111926 : 0xddd7cd, { rough: 0.9 }), 0, floorY + 6.1, -1);
    ceilMesh.castShadow = false;

    const fixtureGlow = isNight
      ? k.mat(0xcbd5e1, { glow: 0xcbd5e1, ei: 0.45, small: true })
      : k.mat(0xfff5e0, { glow: 0xfff5e0, ei: 0.55, small: true });
    for (const fz of isNight ? [-2.4] : [-3.0, 0.8]) {
      k.box(g, 2.4, 0.06, 0.48, 0.015, fixtureGlow, 0, floorY + 5.93, fz);
    }

    // Skyline outside the panoramic rear curtain wall
    const skyTex = makeTex(`sky:${canonical}:${seed}`, 256, 128, (ctx, sw, sh) => {
      const grad = ctx.createLinearGradient(0, 0, 0, sh);
      if (isNight) {
        grad.addColorStop(0, '#060d1b');
        grad.addColorStop(0.65, '#0f1d35');
        grad.addColorStop(1, '#192c4a');
      } else {
        grad.addColorStop(0, '#7cc0f2');
        grad.addColorStop(0.6, '#bae0fc');
        grad.addColorStop(1, '#e6f2fc');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sw, sh);
      const rr = mulberry32(seed + (isNight ? 77 : 33));
      for (let bx = 6; bx < sw - 14; bx += 22) {
        const bw = 14 + Math.floor(rr() * 10);
        const bh = Math.floor(sh * (0.28 + rr() * 0.42));
        const by = sh - bh;
        ctx.fillStyle = isNight ? '#0a1220' : '#a8bdd2';
        ctx.fillRect(bx, by, bw, bh);
        if (isNight) {
          for (let wy = by + 6; wy < sh - 6; wy += 9) {
            for (let wx = bx + 3; wx < bx + bw - 4; wx += 5) {
              if (rr() > 0.55) {
                ctx.fillStyle = rr() > 0.35 ? 'rgba(253,224,71,0.55)' : 'rgba(125,211,252,0.45)';
                ctx.fillRect(wx, wy, 2, 4);
              }
            }
          }
        }
      }
    });
    const skyBackdrop = new T.Mesh(
      new T.PlaneGeometry(18, 8.2),
      new T.MeshBasicMaterial({ map: skyTex, depthWrite: false, fog: false }),
    );
    skyBackdrop.position.set(0, floorY + 3.6, isNight ? -6.5 : -6.3);
    skyBackdrop.name = 'officeSkyline';
    g.add(skyBackdrop);

    // Panoramic glass curtain wall with dark-slate mullions
    const glassMat = new T.MeshPhysicalMaterial({
      color: isNight ? 0x64748b : 0xdbeafe,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: isNight ? 0.18 : 0.14,
      side: T.DoubleSide,
      depthWrite: false,
    });
    const glassWall = new T.Mesh(new T.PlaneGeometry(15.2, 5.4), glassMat);
    glassWall.position.set(0, floorY + 2.95, -5.8);
    glassWall.name = 'officeGlassWall';
    g.add(glassWall);

    const mullion = k.mat(0x334155, { metal: 0.45, rough: 0.45 });
    for (const mx of [-5, -2.5, 0, 2.5, 5]) {
      k.box(g, 0.09, 5.8, 0.14, 0.01, mullion, mx, floorY + 2.95, -5.76);
    }
    k.box(g, 15.4, 0.10, 0.16, 0.01, mullion, 0, floorY + 3.4, -5.76);
    k.box(g, 15.4, 0.50, 0.22, 0.02, k.mat(isNight ? 0x1e293b : 0xcbc4b8, { rough: 0.8 }), 0, floorY + 0.25, -5.74);

    // Deterministic exterior rain streaks visible behind glass for officeRainNight
    if (isNight) {
      const rainGroup = new T.Group();
      rainGroup.name = 'officeExteriorRain';
      const rainMat = new T.MeshBasicMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const rainGeo = new T.BoxGeometry(0.022, 0.46, 0.01);
      const drops = [];
      for (let i = 0; i < 48; i++) {
        const drop = new T.Mesh(rainGeo, rainMat);
        const bx = -7.0 + r() * 14.0;
        const by = r() * 5.6;
        const speed = 3.2 + r() * 2.0;
        drop.position.set(bx, floorY + 0.4 + by, -6.05);
        drop.rotation.z = -0.14;
        rainGroup.add(drop);
        drops.push({ mesh: drop, bx, baseY: by, speed });
      }
      g.add(rainGroup);
      g.userData.updateRain = (t = 0) => {
        const tt = Number.isFinite(t) ? t : 0;
        for (const d of drops) {
          const yOff = ((d.baseY - tt * d.speed) % 5.6 + 5.6) % 5.6;
          d.mesh.position.y = floorY + 0.4 + yOff;
        }
      };
    }

    // Side-only modern office desks + monitors (+ potted plants by day / amber desk lamp at night)
    // Kept strictly at |x| >= 3.4 and z <= -3.4 so center actor zone remains 100% open.
    const deskTopMat = k.mat(isNight ? 0x263142 : 0xcaa67e, { rough: 0.72 });
    const legMat = k.mat(0x334155, { metal: 0.4, rough: 0.5 });
    const monFrame = k.mat(0x1e293b, { rough: 0.55, metal: 0.2 });
    const screenMat = isNight
      ? k.mat(0x38bdf8, { glow: 0x38bdf8, ei: 0.55, small: true })
      : k.mat(0x1e293b, { rough: 0.35 });
    for (const sx of [-1, 1]) {
      const dx = sx * 4.35;
      const dz = -4.25;
      k.box(g, 1.85, 0.08, 0.88, 0.02, deskTopMat, dx, floorY + 0.78, dz);
      for (const lx of [-0.82, 0.82]) {
        for (const lz of [-0.34, 0.34]) {
          k.box(g, 0.06, 0.76, 0.06, 0.01, legMat, dx + lx, floorY + 0.38, dz + lz);
        }
      }
      k.box(g, 0.08, 0.22, 0.08, 0.01, monFrame, dx, floorY + 0.93, dz - 0.18);
      k.box(g, 0.82, 0.50, 0.05, 0.015, monFrame, dx, floorY + 1.24, dz - 0.18);
      k.box(g, 0.74, 0.42, 0.02, 0.005, screenMat, dx, floorY + 1.24, dz - 0.15);
    }
    if (!isNight) {
      const potMat = k.mat(0x334155, { rough: 0.75 });
      const leafMat = k.mat(0x2d6a4f, { rough: 0.85 });
      for (const sx of [-1, 1]) {
        const px = sx * 5.85;
        const pz = -4.85;
        k.cyl(g, 0.24, 0.18, 0.42, 12, potMat, px, floorY + 0.21, pz);
        k.sph(g, 0.34, leafMat, px, floorY + 0.62, pz);
        k.sph(g, 0.24, leafMat, px - sx * 0.14, floorY + 0.86, pz + 0.06);
      }
    } else {
      k.cyl(g, 0.14, 0.18, 0.05, 12, legMat, -3.7, floorY + 0.84, -4.05);
      k.cyl(g, 0.025, 0.025, 0.46, 8, legMat, -3.7, floorY + 1.07, -4.05);
      k.cone(g, 0.18, 0.20, 12, k.mat(0xf59e0b, { glow: 0xf59e0b, ei: 0.9, small: true }), -3.7, floorY + 1.32, -4.05);
    }
  } else if (canonical === 'bedroomNight') {
    const floor = k.add(
      g,
      new T.PlaneGeometry(W, D),
      k.mat(0x281e1c, { rough: 0.88 }),
      0,
      floorY,
      0,
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;

    const rug = k.add(
      g,
      new T.BoxGeometry(4.4, 0.03, 3.0),
      k.mat(0x1e293b, { rough: 0.92 }),
      0,
      floorY + 0.015,
      0.55,
    );
    rug.receiveShadow = true;

    const wallMat = k.mat(0x162033, { rough: 0.9 });
    k.box(g, 16, 6.2, 0.24, 0.02, wallMat, 0, floorY + 3.1, -5.6);
    k.box(g, 16, 0.26, 0.28, 0.02, k.mat(0x334155, { rough: 0.7 }), 0, floorY + 0.13, -5.56);

    const winTex = makeTex('sky:bedroomNight', 256, 256, (ctx, sw, sh) => {
      const grad = ctx.createLinearGradient(0, 0, 0, sh);
      grad.addColorStop(0, '#040814');
      grad.addColorStop(1, '#172554');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, sw, sh);
      const rr = mulberry32(seed + 19);
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = `rgba(254,249,195,${(0.45 + rr() * 0.5).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(rr() * sw, rr() * sh * 0.85, 1.5 + rr() * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(sw * 0.72, sh * 0.30, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#070c1c';
      ctx.beginPath();
      ctx.arc(sw * 0.78, sh * 0.26, 19, 0, Math.PI * 2);
      ctx.fill();
    });
    k.box(g, 2.75, 2.15, 0.14, 0.02, k.mat(0x475569, { rough: 0.55 }), -2.65, floorY + 2.85, -5.45);
    const winPane = new T.Mesh(
      new T.PlaneGeometry(2.45, 1.85),
      new T.MeshBasicMaterial({ map: winTex, depthWrite: false, fog: false }),
    );
    winPane.position.set(-2.65, floorY + 2.85, -5.36);
    g.add(winPane);

    // Bed placed neatly behind-left so center stage stays clear for actor framing
    const woodMat = k.mat(0x5c3d2e, { rough: 0.78 });
    const mattressMat = k.mat(0xcbd5e1, { rough: 0.86 });
    const blanketMat = k.mat(0x3730a3, { rough: 0.84 });
    const pillowMat = k.mat(0xe2ddd0, { rough: 0.85 });
    k.box(g, 2.45, 0.28, 3.15, 0.04, woodMat, -2.55, floorY + 0.22, -2.45);
    k.box(g, 2.45, 1.25, 0.18, 0.03, woodMat, -2.55, floorY + 0.72, -3.98);
    k.box(g, 2.25, 0.32, 2.95, 0.05, mattressMat, -2.55, floorY + 0.46, -2.42);
    k.box(g, 2.28, 0.34, 1.95, 0.05, blanketMat, -2.55, floorY + 0.48, -1.90);
    k.box(g, 1.45, 0.18, 0.62, 0.06, pillowMat, -2.55, floorY + 0.68, -3.45);

    // Nightstand + warm bedside lamp + digital alarm clock
    k.box(g, 0.82, 0.74, 0.76, 0.03, woodMat, 2.85, floorY + 0.37, -3.55);
    k.cyl(g, 0.14, 0.18, 0.06, 12, k.mat(0x334155, { metal: 0.4, rough: 0.5 }), 2.72, floorY + 0.77, -3.55);
    k.cyl(g, 0.03, 0.03, 0.42, 8, k.mat(0x334155, { metal: 0.4, rough: 0.5 }), 2.72, floorY + 0.98, -3.55);
    k.cone(g, 0.22, 0.24, 12, k.mat(0xf59e0b, { glow: 0xf59e0b, ei: 0.65, small: true }), 2.72, floorY + 1.24, -3.55);
    k.box(g, 0.28, 0.18, 0.14, 0.02, k.mat(0x0f172a, { rough: 0.45 }), 3.05, floorY + 0.83, -3.48);
    k.box(g, 0.20, 0.09, 0.02, 0.01, k.mat(0x38bdf8, { glow: 0x38bdf8, ei: 0.55, small: true }), 3.05, floorY + 0.83, -3.40);
  } else {
    k.cyl(g, 5, 5.3, 0.3, 48, k.mat(0x334155, { rough: 0.7 }), 0, floorY - 0.15, 0);
    const floor = k.add(g, new T.CircleGeometry(14, 48), k.mat(0x0f172a, { rough: 0.9 }), 0, floorY - 0.3, 0);
    floor.rotation.x = -Math.PI / 2;
    floor.castShadow = false;
    const wallMat = k.mat(0x1e293b, { rough: 0.9 });
    wallMat.side = T.BackSide;
    const wall = k.add(g, new T.CylinderGeometry(14, 14, 10, 48, 1, true, Math.PI / 2, Math.PI), wallMat, 0, floorY + 4.7, 0);
    wall.castShadow = false;
    for (let i = 0; i < 3; i++) {
      const a = Math.PI * (0.25 + i * 0.25);
      const x = Math.cos(a) * 9;
      const z = -Math.sin(a) * 9;
      k.box(g, 0.5, 0.4, 0.5, 0.05, k.mat(PAL.iron, { metal: 0.5, rough: 0.5 }), x, floorY + 8, z);
      k.sph(g, 0.14, k.mat(0xfef3c7, { glow: 0xfef3c7, ei: 1.2, small: true }), x, floorY + 7.75, z);
    }
  }

  const cs = new T.Mesh(
    new T.PlaneGeometry(o.contactSize ?? 6.0, o.contactSize ?? 6.0),
    new T.MeshBasicMaterial({ map: contactShadowTex('#020617'), transparent: true, opacity: canonical === 'officeDay' ? 0.24 : canonical === 'officeRainNight' ? 0.40 : 0.42, depthWrite: false }),
  );
  cs.rotation.x = -Math.PI / 2;
  cs.position.y = floorY + 0.012;
  cs.name = 'contactShadow';
  g.add(cs);
  return g;
}

export function applyPackBackdropLighting(T, stage, stageGroup, preset, o = {}) {
  const canonical = resolvePackBackdropKind(preset);
  if (!canonical || !stage?.scene) return false;

  const lg = stageGroup?.userData?.lighting;
  if (canonical === 'nightPark') {
    if (stage.keyLight) { stage.keyLight.color.set('#c7dfff'); stage.keyLight.intensity = o.keyIntensity ?? 2.05; }
    if (stage.fill) { stage.fill.color.set('#93c5fd'); stage.fill.groundColor.set('#1f3a2c'); stage.fill.intensity = o.fill ?? 1.15; }
    if (stage.rim) { stage.rim.color.set('#fde68a'); stage.rim.intensity = o.rimIntensity ?? 1.2; }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.65;
    if (o.fog !== false) stage.scene.fog = new T.FogExp2(o.fogColor ?? '#0c1b2e', o.fogDensity ?? 0.012);
    return true;
  }
  if (canonical === 'alleyNight') {
    if (stage.keyLight) { stage.keyLight.color.set('#dbeafe'); stage.keyLight.intensity = o.keyIntensity ?? 2.1; }
    if (stage.fill) { stage.fill.color.set('#64748b'); stage.fill.groundColor.set('#27272a'); stage.fill.intensity = o.fill ?? 1.1; }
    if (stage.rim) { stage.rim.color.set('#f59e0b'); stage.rim.intensity = o.rimIntensity ?? 1.45; }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.65;
    if (o.fog !== false) stage.scene.fog = new T.FogExp2(o.fogColor ?? '#121826', o.fogDensity ?? 0.014);
    return true;
  }
  if (canonical === 'studioStage') {
    if (stage.keyLight) { stage.keyLight.color.set('#fff7ed'); stage.keyLight.intensity = o.keyIntensity ?? 2.45; }
    if (stage.fill) { stage.fill.color.set('#cbd5e1'); stage.fill.groundColor.set('#1e293b'); stage.fill.intensity = o.fill ?? 1.35; }
    if (stage.rim) { stage.rim.color.set('#38bdf8'); stage.rim.intensity = o.rimIntensity ?? 1.4; }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.72;
    if (o.fog !== false) stage.scene.fog = new T.FogExp2(o.fogColor ?? '#0f172a', o.fogDensity ?? 0.014);
    return true;
  }
  if (canonical === 'officeDay') {
    if (stage.keyLight) { stage.keyLight.color.set('#fff5e6'); stage.keyLight.intensity = o.keyIntensity ?? 2.1; }
    if (stage.fill) { stage.fill.color.set('#dbeafe'); stage.fill.groundColor.set('#94a3b8'); stage.fill.intensity = o.fill ?? 1.15; }
    if (stage.rim) { stage.rim.color.set('#fef08a'); stage.rim.intensity = o.rimIntensity ?? 0.85; }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.55;
    if (o.fog !== false) stage.scene.fog = new T.FogExp2(o.fogColor ?? '#e2ddd4', o.fogDensity ?? 0.005);
    return true;
  }
  if (canonical === 'officeRainNight') {
    if (stage.keyLight) { stage.keyLight.color.set('#cfe2ff'); stage.keyLight.intensity = o.keyIntensity ?? 1.85; }
    if (stage.fill) { stage.fill.color.set('#7da6d8'); stage.fill.groundColor.set('#1e293b'); stage.fill.intensity = o.fill ?? 1.05; }
    if (stage.rim) { stage.rim.color.set('#38bdf8'); stage.rim.intensity = o.rimIntensity ?? 1.45; }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.60;
    if (o.fog !== false) stage.scene.fog = new T.FogExp2(o.fogColor ?? '#0c1729', o.fogDensity ?? 0.011);
    return true;
  }
  if (canonical === 'bedroomNight') {
    if (stage.keyLight) { stage.keyLight.color.set('#cfe2ff'); stage.keyLight.intensity = o.keyIntensity ?? 1.70; }
    if (stage.fill) { stage.fill.color.set('#94a3b8'); stage.fill.groundColor.set('#1e293b'); stage.fill.intensity = o.fill ?? 0.95; }
    if (stage.rim) { stage.rim.color.set('#fbbf24'); stage.rim.intensity = o.rimIntensity ?? 1.15; }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.55;
    if (o.fog !== false) stage.scene.fog = new T.FogExp2(o.fogColor ?? '#0c1324', o.fogDensity ?? 0.010);
    return true;
  }

  // Pack 2 flat lighting metadata
  if (lg && typeof lg.keyIntensity === 'number') {
    if (stage.keyLight) {
      if (lg.keyColor != null) stage.keyLight.color.set(lg.keyColor);
      stage.keyLight.intensity = o.keyIntensity ?? Math.max(1.55, lg.keyIntensity);
    }
    if (stage.fill) {
      if (lg.fillColor != null) stage.fill.color.set(lg.fillColor);
      if (lg.groundColor != null) stage.fill.groundColor.set(lg.groundColor);
      stage.fill.intensity = o.fill ?? Math.max(0.85, lg.fillIntensity ?? 0.85);
    }
    if (stage.rim) {
      if (lg.rimColor != null) stage.rim.color.set(lg.rimColor);
      stage.rim.intensity = o.rimIntensity ?? (lg.rimIntensity ?? 1.0);
    }
    stage.scene.environmentIntensity = o.envIntensity ?? (canonical === 'jailCell' ? 0.62 : 0.68);
    if (o.fog !== false && lg.fogColor != null) {
      stage.scene.fog = new T.FogExp2(o.fogColor ?? lg.fogColor, o.fogDensity ?? Math.min(0.014, lg.fogDensity ?? 0.008));
    }
    return true;
  }

  // Pack 3 nested lighting metadata
  if (lg && lg.key) {
    if (lg.background != null && !stage.scene.background) stage.scene.background = new T.Color(lg.background);
    if (stage.keyLight) {
      if (lg.key.color != null) stage.keyLight.color.set(lg.key.color);
      if (Array.isArray(lg.key.position)) stage.keyLight.position.fromArray(lg.key.position);
      stage.keyLight.intensity = o.keyIntensity ?? Math.max(1.75, lg.key.intensity ?? 2.0);
    }
    if (stage.fill && lg.hemi) {
      if (lg.hemi.sky != null) stage.fill.color.set(lg.hemi.sky);
      if (lg.hemi.ground != null) stage.fill.groundColor.set(lg.hemi.ground);
      stage.fill.intensity = o.fill ?? Math.max(0.95, lg.hemi.intensity ?? 1.0);
    }
    if (stage.rim && lg.rim) {
      if (lg.rim.color != null) stage.rim.color.set(lg.rim.color);
      if (Array.isArray(lg.rim.position)) stage.rim.position.fromArray(lg.rim.position);
      stage.rim.intensity = o.rimIntensity ?? (lg.rim.intensity ?? 1.2);
    }
    stage.scene.environmentIntensity = o.envIntensity ?? 0.72;
    if (o.fog !== false && lg.fog?.color != null) {
      stage.scene.fog = new T.Fog(o.fogColor ?? lg.fog.color, lg.fog.near ?? 16, lg.fog.far ?? 65);
    }
    return true;
  }

  return false;
}
