/* =====================================================================
 * Delyai Studio — Gói 3: Hành động, Blox Fruits & Sci-Fi
 * ES module thuần (Three.js được truyền vào qua tham số T).
 *
 * Quy ước:
 *  - Nhân vật cao 2.05, chân y = 0, mặt hướng +Z.
 *  - GROUND_PROPS: đáy chạm y = 0, tâm (0,·,0), mặt trước hướng +Z.
 *  - ACCESSORIES: neo quanh (0,0,0)
 *      head : tâm đầu = (0,0,0), bán kính đầu ≈ 0.3, mặt +Z
 *      hand : điểm cầm = (0,0,0), lưỡi/vật dài theo +Y, mặt trước +Z
 *      back : mặt lưng = z 0, ba lô nhô ra phía -Z, y = 0 giữa lưng
 *  - Deterministic: mulberry32(seed) — không dùng nguồn ngẫu nhiên/thời gian/mạng.
 *  - makeTex(key, w, h, drawFn): drawFn(ctx, w, h) vẽ lên canvas 2D (trả về Texture).
 *  - Vật liệu chống cháy Bloom: màu tối đa 0xe2e8f0, rough >= 0.55,
 *    kim loại metal <= 0.65 & rough >= 0.28, emissiveIntensity <= 0.85
 *    (điểm nhấn nhỏ <= 1.8). Đèn/kính để khung hở, không đổ bóng.
 *  - Các group có thể có userData.update(t) (t = giây) để làm động.
 * ===================================================================== */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/* ------------------------------ danh mục ------------------------------ */
export const PACK3_GROUND_PROPS = [
  { id: 'boulder', label: 'Tảng đá rêu' },
  { id: 'palmTree', label: 'Cây dừa' },
  { id: 'portalAltar', label: 'Bệ thờ cổng rune' },
  { id: 'serverRack', label: 'Tủ máy chủ' },
  { id: 'throne', label: 'Ngai vàng' },
  { id: 'laserGate', label: 'Cổng laser' },
];
export const PACK3_ACCESSORIES = [
  { id: 'ninjaMask', slot: 'head', label: 'Băng trán ninja' },
  { id: 'visorHelmet', slot: 'head', label: 'Mũ bảo hộ sci-fi' },
  { id: 'halo', slot: 'head', label: 'Hào quang' },
  { id: 'katana', slot: 'hand', label: 'Katana' },
  { id: 'energyBlade', slot: 'hand', label: 'Kiếm năng lượng' },
  { id: 'shield', slot: 'hand', label: 'Khiên hiệp sĩ' },
  { id: 'jetpack', slot: 'back', label: 'Ba lô phản lực' },
];
export const PACK3_BACKDROPS = [
  { id: 'arenaBattle', label: 'Đấu trường hoàng hôn' },
  { id: 'cyberLab', label: 'Phòng máy chủ cyber' },
  { id: 'islandBeach', label: 'Đảo biển nắng' },
];

/* ------------------------------ helpers ------------------------------ */
function capColor(T, c) {
  const k = new T.Color(c);
  const m = new T.Color(0xe2e8f0);
  k.r = Math.min(k.r, m.r); k.g = Math.min(k.g, m.g); k.b = Math.min(k.b, m.b);
  return k;
}

// Vật liệu đã kẹp theo quy tắc chống cháy HDR Bloom.
function mk(T, o = {}) {
  let metal = o.metal || 0;
  let rough = o.rough !== undefined ? o.rough : 0.8;
  if (metal > 0.3) { metal = Math.min(metal, 0.65); rough = clamp(rough, 0.28, 0.65); }
  else { metal = Math.min(metal, 0.3); rough = Math.max(rough, 0.55); }
  const p = { color: capColor(T, o.color !== undefined ? o.color : 0x94a3b8), metalness: metal, roughness: rough };
  if (o.flat) p.flatShading = true;
  if (o.map) p.map = o.map;
  if (o.vertexColors) p.vertexColors = true;
  if (o.emissive !== undefined || o.emissiveMap) {
    p.emissive = capColor(T, o.emissive !== undefined ? o.emissive : 0xe2e8f0);
    p.emissiveIntensity = Math.min(o.ei !== undefined ? o.ei : 0.6, o.accent ? 1.8 : 0.85);
    if (o.emissiveMap) p.emissiveMap = o.emissiveMap;
  }
  if (o.opacity !== undefined && o.opacity < 1) { p.transparent = true; p.opacity = o.opacity; p.depthWrite = false; }
  if (o.transparent) p.transparent = true;
  if (o.alphaTest) p.alphaTest = o.alphaTest;
  if (o.side) p.side = o.side;
  return new T.MeshStandardMaterial(p);
}

function M(T, geo, mat, x = 0, y = 0, z = 0, o = {}) {
  const m = new T.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
  if (o.scale) m.scale.set(o.scale[0], o.scale[1], o.scale[2]);
  m.castShadow = !(mat.transparent || o.noShadow);
  m.receiveShadow = !o.noRecv;
  return m;
}

function tex(T, mt, key, w, h, fn, rep) {
  const t = mt(key, w, h, fn);
  if (t && rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}

function capsuleGeo(T, r, len) {
  return T.CapsuleGeometry ? new T.CapsuleGeometry(r, len, 4, 12) : new T.CylinderGeometry(r, r, len + 2 * r, 12);
}

function ctx(T, mt, B, seed) {
  const R = mulberry32(seed);
  return {
    T, mt, B, R, seed,
    mk: (o) => mk(T, o),
    bx: (w, h, d, r, m, x = 0, y = 0, z = 0, o) =>
      M(T, B(w, h, d, Math.min(r, Math.min(w, h, d) * 0.45)), m, x, y, z, o),
  };
}

// Đá đa diện low-poly: đáy phẳng y=0, tô rêu theo hướng mặt.
function rockGeo(T, rad, seed, sq, moss, pal) {
  const geo = new T.IcosahedronGeometry(rad, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.78 + 0.42 * hash3(Math.round(x * 50) + seed, Math.round(y * 50), Math.round(z * 50));
    x *= k * sq[0]; y = y * k * sq[1] + rad * sq[1] * 0.55; z *= k * sq[2];
    p.setXYZ(i, x, Math.max(y, 0), z);
  }
  const col = new Float32Array(p.count * 3);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3();
  const stone = pal && pal.stone ? pal.stone : [0x7c746c, 0x6b645d, 0x8a8178];
  const mossC = pal && pal.moss ? pal.moss : [0x4d7c0f, 0x3f6212, 0x65a30d];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    const h = hash3(i * 0.13 + seed, i * 0.71, 3.3);
    const ay = (a.y + b.y + c.y) / 3;
    const isMoss = moss > 0 && n.y > 0.45 - moss * 0.25 && ay > 0.18 && h < 0.5 + moss * 0.5;
    const src = isMoss ? mossC : stone;
    const cc = new T.Color(src[Math.floor(h * src.length) % src.length]);
    for (let j = 0; j < 3; j++) { col[(i + j) * 3] = cc.r; col[(i + j) * 3 + 1] = cc.g; col[(i + j) * 3 + 2] = cc.b; }
  }
  geo.setAttribute('color', new T.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

function frondGeo(T, len, wid, droop, segs = 10) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, x = t * len, y = -droop * t * t * len * 0.55;
    const w = wid * Math.pow(Math.sin(Math.PI * clamp(0.06 + t * 0.94, 0, 1)), 0.7);
    pos.push(x, y - w * 0.3, -w, x, y + 0.02, 0, x, y - w * 0.3, w);
    uv.push(t, 0, t, 0.5, t, 1);
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < 2; j++) {
    const a = i * 3 + j, b = a + 1, c = a + 3, d = a + 4;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/* =========================== GROUND PROPS =========================== */

function boulder(X) {
  const { T, mk, R } = X;
  const g = new T.Group();
  const m = mk({ color: 0xe2e8f0, rough: 0.92, flat: true, vertexColors: true });
  const parts = [
    [0, 0, 0, 0.85, [1.15, 0.95, 0.95], 0.9],
    [1.15, 0, 0.45, 0.5, [1, 0.8, 1], 0.7],
    [-0.95, 0, -0.5, 0.42, [1, 0.9, 0.9], 0.6],
    [0.35, 0, 1.0, 0.24, [1, 0.8, 1], 0.4],
  ];
  parts.forEach((q, i) => {
    const mesh = M(T, rockGeo(T, q[3], X.seed + i * 17, q[4], q[5]), m, q[0], q[1], q[2]);
    mesh.rotation.y = R() * TAU;
    g.add(mesh);
  });
  return g;
}

function buildPalm(X, spec = {}) {
  const { T, mt, mk, R } = X;
  const g = new T.Group();
  const bark = tex(T, mt, 'p3_bark', 64, 128, (c) => {
    c.fillStyle = '#7a5a3a'; c.fillRect(0, 0, 64, 128);
    c.fillStyle = '#5b4228'; for (let y = 0; y < 128; y += 16) c.fillRect(0, y, 64, 5);
    c.fillStyle = '#8b6a45'; for (let i = 0; i < 10; i++) c.fillRect(i * 6 + 2, 0, 2, 128);
  });
  const trunkM = mk({ color: 0xe2e8f0, map: bark, rough: 0.9 });
  const H = 3.6, lean = spec.lean !== undefined ? spec.lean : 1.1, n = 10;
  const P = (t) => ({ x: lean * t * t, y: H * t });
  const rad = (t) => 0.2 - 0.08 * t;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, A = P(t0), Bp = P(t1);
    const dx = Bp.x - A.x, dy = Bp.y - A.y, len = Math.hypot(dx, dy);
    const seg = M(T, new T.CylinderGeometry(rad(t1) * 0.95, rad(t0) * 1.07, len * 1.03, 10, 1), trunkM,
      (A.x + Bp.x) / 2, (A.y + Bp.y) / 2, 0);
    seg.rotation.z = -Math.atan2(dx, dy);
    g.add(seg);
  }
  const top = P(1);
  const crown = new T.Group();
  crown.position.set(top.x, top.y, 0);
  g.add(crown);
  const frT = tex(T, mt, 'p3_frond', 256, 64, (c) => {
    c.fillStyle = '#3b9a3f'; c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#2f7d34'; c.fillRect(0, 30, 256, 4);
    c.globalCompositeOperation = 'destination-out';
    c.strokeStyle = '#000'; c.lineWidth = 3;
    for (let x = 14; x < 250; x += 9) {
      c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 12, 0); c.stroke();
      c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 12, 64); c.stroke();
    }
    c.globalCompositeOperation = 'source-over';
  });
  const leafM = mk({ color: 0xe2e8f0, map: frT, alphaTest: 0.45, side: T.DoubleSide, rough: 0.85 });
  const pivots = [];
  for (let k = 0; k < 9; k++) {
    const piv = new T.Group();
    piv.rotation.y = (k / 9) * TAU + (R() - 0.5) * 0.3;
    const len = 1.7 + R() * 0.5;
    const f = M(T, frondGeo(T, len, 0.34, 1.0), leafM, 0.1, 0, 0, { noShadow: false });
    f.rotation.z = 0.5 + R() * 0.25;
    piv.add(f);
    crown.add(piv); pivots.push(f);
  }
  const nutM = mk({ color: 0x6b4423, rough: 0.85 });
  crown.add(M(T, new T.SphereGeometry(0.18, 10, 8), mk({ color: 0x5b4228, rough: 0.9 }), 0, 0.02, 0));
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * TAU + 0.5;
    crown.add(M(T, new T.SphereGeometry(0.13, 10, 8), nutM, Math.cos(a) * 0.17, -0.16, Math.sin(a) * 0.17));
  }
  g.userData.update = (t) => {
    crown.rotation.z = Math.sin(t * 0.9) * 0.02;
    pivots.forEach((f, i) => { f.rotation.z = 0.5 + (i % 3) * 0.08 + Math.sin(t * 1.4 + i) * 0.03; });
  };
  return g;
}
function palmTree(X, spec) { return buildPalm(X, spec); }

function runeTexture(T, mt, key) {
  return tex(T, mt, key, 512, 512, (c) => {
    c.clearRect(0, 0, 512, 512);
    c.translate(256, 256);
    c.strokeStyle = '#67e8f9'; c.fillStyle = '#67e8f9';
    c.lineWidth = 10; c.beginPath(); c.arc(0, 0, 236, 0, TAU); c.stroke();
    c.lineWidth = 6; c.beginPath(); c.arc(0, 0, 170, 0, TAU); c.stroke();
    const r = mulberry32(777);
    for (let i = 0; i < 24; i++) {
      c.save(); c.rotate((i / 24) * TAU); c.translate(0, -203);
      c.lineWidth = 5; c.beginPath();
      let px = 0, py = -22;
      c.moveTo(px, py);
      for (let s = 0; s < 4; s++) { px = (r() - 0.5) * 22; py += 11; c.lineTo(px, py); }
      c.stroke(); c.restore();
    }
  });
}

function portalAltar(X) {
  const { T, mt, mk, bx, R } = X;
  const g = new T.Group();
  const stone = mk({ color: 0x57534e, rough: 0.9 });
  const stone2 = mk({ color: 0x78716c, rough: 0.88 });
  g.add(bx(3.2, 0.2, 3.2, 0.05, stone, 0, 0.1, 0));
  g.add(bx(2.4, 0.25, 2.4, 0.05, stone2, 0, 0.325, 0));
  const rt = runeTexture(T, mt, 'p3_rune');
  const runeM = mk({ color: 0xe2e8f0, map: rt, emissive: 0x22d3ee, emissiveMap: rt, ei: 0.8, transparent: true, alphaTest: 0.05, side: T.DoubleSide, rough: 0.7 });
  g.add(M(T, new T.CircleGeometry(1.05, 48), runeM, 0, 0.455, 0, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  const crystalM = mk({ color: 0x22d3ee, emissive: 0x22d3ee, ei: 1.4, accent: true, rough: 0.6 });
  const crystals = [];
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
    g.add(X.bx(0.26, 1.0, 0.26, 0.04, stone, sx * 1.0, 0.95, sz * 1.0));
    g.add(X.bx(0.34, 0.1, 0.34, 0.03, stone2, sx * 1.0, 1.5, sz * 1.0));
    const c = M(T, new T.OctahedronGeometry(0.1, 0), crystalM, sx * 1.0, 1.72, sz * 1.0, { noShadow: true });
    g.add(c); crystals.push(c);
  });
  g.add(bx(0.32, 0.35, 0.32, 0.04, stone, 0, 0.62, -0.3));
  const ring = new T.Group(); ring.position.set(0, 1.75, -0.3); g.add(ring);
  const glowM = mk({ color: 0x22d3ee, emissive: 0x22d3ee, ei: 0.8, rough: 0.6 });
  ring.add(M(T, new T.TorusGeometry(0.95, 0.05, 12, 56), glowM, 0, 0, 0, { noShadow: true }));
  const disc = M(T, new T.RingGeometry(0.62, 0.9, 48), runeM, 0, 0, 0.01, { noShadow: true });
  ring.add(disc);
  ring.add(M(T, new T.CircleGeometry(0.62, 40),
    mk({ color: 0x0ea5e9, emissive: 0x38bdf8, ei: 0.5, opacity: 0.2, side: T.DoubleSide }), 0, 0, 0, { noShadow: true }));
  let active = 1;
  g.userData.setActive = (v) => { active = clamp(v, 0, 1); glowM.emissiveIntensity = 0.8 * active; crystalM.emissiveIntensity = 1.4 * active; runeM.emissiveIntensity = 0.8 * active; };
  g.userData.update = (t) => {
    disc.rotation.z = t * 0.6;
    crystals.forEach((c, i) => { c.rotation.y = t * 1.2 + i; c.position.y = 1.72 + Math.sin(t * 2 + i) * 0.04; });
  };
  return g;
}

function makeRack(X, seed) {
  const { T, mt, mk, bx } = X;
  const R = mulberry32(seed);
  const g = new T.Group();
  const dark = mk({ color: 0x1e293b, metal: 0.5, rough: 0.45 });
  const panel = mk({ color: 0x0f172a, metal: 0.4, rough: 0.55 });
  const unitM = mk({ color: 0x1f2937, rough: 0.6 });
  const ut = tex(T, mt, 'p3_rackUnit', 256, 48, (c) => {
    c.fillStyle = '#111827'; c.fillRect(0, 0, 256, 48);
    c.strokeStyle = '#334155'; c.lineWidth = 2;
    for (let i = 0; i < 5; i++) { c.strokeRect(8 + i * 28, 8, 24, 32); c.fillStyle = '#1f2937'; c.fillRect(10 + i * 28, 10, 20, 28); }
    c.fillStyle = '#0b1220'; for (let i = 0; i < 14; i++) c.fillRect(160 + i * 6, 10, 3, 28);
  });
  const plateM = mk({ color: 0xe2e8f0, map: ut, rough: 0.7 });
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    g.add(bx(0.07, 1.94, 0.07, 0.02, dark, sx * 0.43, 1.03, sz * 0.37));
    g.add(M(T, new T.CylinderGeometry(0.05, 0.06, 0.06, 8), dark, sx * 0.4, 0.03, sz * 0.34));
  }));
  g.add(bx(0.92, 0.08, 0.8, 0.02, dark, 0, 0.1, 0));
  g.add(bx(0.92, 0.08, 0.8, 0.02, dark, 0, 1.97, 0));
  [-1, 1].forEach((sx) => g.add(bx(0.03, 1.82, 0.74, 0.01, panel, sx * 0.43, 1.04, 0)));
  g.add(bx(0.84, 1.82, 0.03, 0.01, panel, 0, 1.04, -0.37));
  g.add(M(T, new T.TorusGeometry(0.17, 0.022, 8, 20), dark, 0, 2.03, 0, { rot: [Math.PI / 2, 0, 0] }));
  g.add(bx(0.34, 0.02, 0.03, 0.005, dark, 0, 2.03, 0)); g.add(bx(0.03, 0.02, 0.34, 0.005, dark, 0, 2.03, 0));
  const gA = mk({ color: 0x16a34a, emissive: 0x22c55e, ei: 1.4, accent: true });
  const gB = mk({ color: 0x16a34a, emissive: 0x22c55e, ei: 1.4, accent: true });
  const yA = mk({ color: 0xca8a04, emissive: 0xfacc15, ei: 1.4, accent: true });
  const yB = mk({ color: 0xca8a04, emissive: 0xfacc15, ei: 1.4, accent: true });
  const ledG = new T.BoxGeometry(0.03, 0.03, 0.02);
  for (let u = 0; u < 9; u++) {
    const y = 0.26 + u * 0.19;
    g.add(bx(0.8, 0.16, 0.6, 0.01, unitM, 0, y, 0));
    g.add(M(T, new T.PlaneGeometry(0.74, 0.14), plateM, 0, y, 0.302, { noShadow: true }));
    for (let k = 0; k < 5; k++) {
      const v = R();
      if (v > 0.92) continue;
      const mat = v < 0.62 ? (R() < 0.5 ? gA : gB) : (R() < 0.5 ? yA : yB);
      g.add(M(T, ledG, mat, 0.12 + k * 0.045, y + 0.035, 0.318, { noShadow: true }));
    }
  }
  [[-0.43, 0.9], [0.43, 1.3]].forEach(([x, y]) => g.add(bx(0.04, 0.5, 0.05, 0.01, mk({ color: 0x1d4ed8, rough: 0.7 }), x * 1.04, y, 0.1)));
  g.userData.update = (t) => {
    gA.emissiveIntensity = 1.0 + 0.5 * Math.sin(t * 5);
    gB.emissiveIntensity = 1.0 + 0.5 * Math.sin(t * 5 + 2.4);
    yA.emissiveIntensity = 1.0 + 0.5 * Math.sin(t * 3.3 + 1);
    yB.emissiveIntensity = 1.0 + 0.5 * Math.sin(t * 3.3 + 4);
  };
  return g;
}
function serverRack(X) { return makeRack(X, X.seed); }

function throne(X) {
  const { T, mk, bx } = X;
  const g = new T.Group();
  const stone = mk({ color: 0x57534e, rough: 0.9 });
  const gold = mk({ color: 0xd9a514, metal: 0.6, rough: 0.38 });
  const red = mk({ color: 0x9b1c2e, rough: 0.85 });
  g.add(bx(2.0, 0.14, 1.6, 0.04, stone, 0, 0.07, 0));
  g.add(bx(1.5, 0.14, 1.2, 0.04, stone, 0, 0.21, -0.05));
  g.add(bx(1.0, 0.4, 0.8, 0.05, gold, 0, 0.48, -0.05));
  g.add(bx(0.86, 0.12, 0.66, 0.05, red, 0, 0.74, 0));
  g.add(bx(1.0, 1.9, 0.16, 0.05, gold, 0, 1.63, -0.38));
  g.add(bx(0.72, 1.3, 0.05, 0.03, red, 0, 1.45, -0.28));
  [-1, 1].forEach((s) => {
    g.add(bx(0.14, 2.2, 0.2, 0.04, gold, s * 0.52, 1.38, -0.34));
    g.add(M(T, new T.SphereGeometry(0.1, 12, 10), gold, s * 0.52, 2.55, -0.34));
    g.add(bx(0.16, 0.1, 0.7, 0.03, gold, s * 0.54, 1.15, 0));
    g.add(bx(0.12, 0.45, 0.12, 0.03, gold, s * 0.54, 0.92, 0.3));
    g.add(M(T, new T.SphereGeometry(0.09, 10, 8), gold, s * 0.54, 1.2, 0.36));
  });
  const heights = [0.35, 0.5, 0.7, 0.5, 0.35];
  heights.forEach((h, i) => g.add(M(T, new T.ConeGeometry(0.1, h, 6), gold, (i - 2) * 0.22, 2.58 + h / 2, -0.38)));
  const gemR = mk({ color: 0xdc2626, emissive: 0xef4444, ei: 1.2, accent: true });
  const gemC = mk({ color: 0x0891b2, emissive: 0x22d3ee, ei: 1.2, accent: true });
  g.add(M(T, new T.OctahedronGeometry(0.09, 0), gemR, 0, 2.2, -0.29, { noShadow: true }));
  g.add(M(T, new T.OctahedronGeometry(0.06, 0), gemC, -0.3, 1.95, -0.29, { noShadow: true }));
  g.add(M(T, new T.OctahedronGeometry(0.06, 0), gemC, 0.3, 1.95, -0.29, { noShadow: true }));
  g.add(M(T, new T.OctahedronGeometry(0.07, 0), gemR, 0, 0.5, 0.36, { noShadow: true }));
  return g;
}

function laserGate(X, spec = {}) {
  const { T, mk, bx } = X;
  const g = new T.Group();
  const dark = mk({ color: 0x1f2937, metal: 0.5, rough: 0.45 });
  const trim = mk({ color: 0x475569, metal: 0.5, rough: 0.5 });
  const W = 3.0;
  [-1, 1].forEach((s) => {
    g.add(bx(0.55, 0.12, 0.55, 0.03, trim, s * W / 2, 0.06, 0));
    g.add(bx(0.35, 2.45, 0.35, 0.05, dark, s * W / 2, 1.35, 0));
    g.add(bx(0.2, 0.3, 0.2, 0.03, trim, s * W / 2, 2.7, 0));
  });
  g.add(bx(W + 0.35, 0.28, 0.35, 0.04, dark, 0, 2.58, 0));
  const col = spec.color !== undefined ? spec.color : 0xff3b5c;
  const nodeM = mk({ color: 0x9f1239, emissive: col, ei: 1.4, accent: true });
  const coreM = mk({ color: col, emissive: col, ei: 1.5, accent: true, rough: 0.6 });
  const glowM = mk({ color: col, emissive: col, ei: 0.7, opacity: 0.28, rough: 0.6 });
  const beams = new T.Group(); g.add(beams);
  const L = W - 0.35;
  [0.55, 1.15, 1.75].forEach((y) => {
    [-1, 1].forEach((s) => g.add(M(T, new T.BoxGeometry(0.1, 0.12, 0.12), nodeM, s * (W / 2 - 0.2), y, 0, { noShadow: true })));
    const core = M(T, new T.CylinderGeometry(0.025, 0.025, L, 8), coreM, 0, y, 0, { rot: [0, 0, Math.PI / 2], noShadow: true });
    const glow = M(T, new T.CylinderGeometry(0.075, 0.075, L, 10), glowM, 0, y, 0, { rot: [0, 0, Math.PI / 2], noShadow: true });
    beams.add(core); beams.add(glow);
  });
  const lampM = mk({ color: 0x16a34a, emissive: 0x22c55e, ei: 1.2, accent: true });
  g.add(M(T, new T.SphereGeometry(0.07, 10, 8), lampM, 0, 2.58, 0.19, { noShadow: true }));
  let a = 1;
  const apply = () => {
    beams.visible = a > 0.01;
    beams.scale.set(1, 0.4 + 0.6 * a, 0.4 + 0.6 * a);
    coreM.emissiveIntensity = 1.5 * a; glowM.opacity = 0.28 * a; glowM.emissiveIntensity = 0.7 * a;
    nodeM.emissiveIntensity = 0.3 + 1.1 * a;
    lampM.emissive.setHex(a > 0.5 ? 0xef4444 : 0x22c55e);
  };
  g.userData.setActive = (v) => { a = clamp(v, 0, 1); apply(); };
  g.userData.update = (t) => { if (a > 0.01) coreM.emissiveIntensity = (1.3 + 0.2 * Math.sin(t * 40)) * a; };
  g.userData.setActive(spec.active !== undefined ? spec.active : 1);
  return g;
}

/* =========================== ACCESSORIES =========================== */

function ninjaMask(X) {
  const { T, mt, mk, bx } = X;
  const g = new T.Group();
  const bandM = mk({ color: 0x1e3a8a, rough: 0.8, side: T.DoubleSide });
  g.add(M(T, new T.CylinderGeometry(0.31, 0.31, 0.1, 32, 1, true), bandM, 0, 0.12, 0));
  const plateM = mk({ color: 0x94a3b8, metal: 0.6, rough: 0.4 });
  g.add(bx(0.22, 0.1, 0.03, 0.01, plateM, 0, 0.12, 0.315));
  const st = tex(T, mt, 'p3_ninjaSym', 128, 64, (c) => {
    c.fillStyle = '#334155'; c.fillRect(0, 0, 128, 64);
    c.strokeStyle = '#cbd5e1'; c.lineWidth = 6; c.beginPath();
    c.arc(64, 32, 18, 0, TAU * 0.8); c.stroke();
    c.beginPath(); c.arc(64, 32, 8, 0, TAU * 0.8); c.stroke();
  });
  g.add(M(T, new T.PlaneGeometry(0.17, 0.075), mk({ color: 0xe2e8f0, map: st, rough: 0.6 }), 0, 0.12, 0.332, { noShadow: true }));
  g.add(M(T, new T.SphereGeometry(0.06, 10, 8), bandM, 0, 0.12, -0.31, { scale: [1.2, 0.8, 1] }));
  const tails = [];
  [-1, 1].forEach((s) => {
    const root = new T.Group();
    root.position.set(s * 0.03, 0.12, -0.34);
    root.rotation.y = s * 0.28; root.rotation.x = 0.12;
    g.add(root);
    let parent = root; const segs = [];
    for (let i = 0; i < 6; i++) {
      const seg = new T.Group();
      seg.position.z = i === 0 ? 0 : -0.12;
      parent.add(seg);
      seg.add(bx(0.06 - i * 0.004, 0.02, 0.13, 0.006, bandM, 0, 0, -0.065, { noShadow: true }));
      segs.push(seg); parent = seg;
    }
    tails.push({ segs, s });
  });
  g.userData.update = (t) => {
    tails.forEach(({ segs, s }) => segs.forEach((seg, i) => { seg.rotation.x = 0.1 + Math.sin(t * 3.2 - i * 0.7 + s) * 0.22; }));
  };
  return g;
}

function visorHelmet(X) {
  const { T, mk, bx } = X;
  const g = new T.Group();
  const shellM = mk({ color: 0xcbd5e1, metal: 0.55, rough: 0.4, side: T.DoubleSide });
  const dark = mk({ color: 0x1e293b, metal: 0.5, rough: 0.5, side: T.DoubleSide });
  g.add(M(T, new T.SphereGeometry(0.36, 32, 20, 0, TAU, 0, Math.PI * 0.78), shellM, 0, 0.02, 0));
  g.add(bx(0.05, 0.04, 0.62, 0.015, mk({ color: 0xea580c, rough: 0.6 }), 0, 0.375, 0));
  const R2 = 0.372, pS = Math.PI / 2 - 0.95, pL = 1.9;
  const glassM = mk({ color: 0x0ea5e9, emissive: 0x22d3ee, ei: 0.75, opacity: 0.55, side: T.DoubleSide });
  g.add(M(T, new T.SphereGeometry(R2, 28, 10, pS, pL, 1.15, 0.55), glassM, 0, 0.02, 0, { noShadow: true }));
  g.add(M(T, new T.SphereGeometry(0.378, 28, 4, pS, pL, 1.12, 0.03), dark, 0, 0.02, 0));
  g.add(M(T, new T.SphereGeometry(0.378, 28, 4, pS, pL, 1.70, 0.03), dark, 0, 0.02, 0));
  g.add(M(T, new T.SphereGeometry(0.378, 4, 10, pS - 0.04, 0.04, 1.12, 0.61), dark, 0, 0.02, 0));
  g.add(M(T, new T.SphereGeometry(0.378, 4, 10, pS + pL, 0.04, 1.12, 0.61), dark, 0, 0.02, 0));
  const podM = mk({ color: 0x334155, metal: 0.5, rough: 0.5 });
  const ledM = mk({ color: 0x0891b2, emissive: 0x22d3ee, ei: 1.4, accent: true });
  [-1, 1].forEach((s) => {
    g.add(M(T, new T.CylinderGeometry(0.08, 0.08, 0.08, 14), podM, s * 0.37, 0.02, 0, { rot: [0, 0, Math.PI / 2] }));
    g.add(M(T, new T.SphereGeometry(0.02, 8, 6), ledM, s * 0.415, 0.02, 0, { noShadow: true }));
  });
  g.add(M(T, new T.CylinderGeometry(0.01, 0.01, 0.2, 6), dark, 0.2, 0.46, -0.1));
  g.add(M(T, new T.SphereGeometry(0.025, 8, 6), mk({ color: 0xdc2626, emissive: 0xef4444, ei: 1.5, accent: true }), 0.2, 0.57, -0.1, { noShadow: true }));
  return g;
}

function halo(X) {
  const { T, mk } = X;
  const g = new T.Group();
  const holder = new T.Group(); g.add(holder);
  holder.position.y = 0.5;
  const goldM = mk({ color: 0xf5c518, emissive: 0xfbbf24, ei: 0.8, rough: 0.55 });
  const ring = new T.Group(); ring.rotation.x = Math.PI / 2 + 0.1; holder.add(ring);
  ring.add(M(T, new T.TorusGeometry(0.3, 0.022, 10, 48), goldM, 0, 0, 0, { noShadow: true }));
  ring.add(M(T, new T.TorusGeometry(0.24, 0.008, 8, 48), goldM, 0, 0, 0, { noShadow: true }));
  const starM = mk({ color: 0xfde68a, emissive: 0xfbbf24, ei: 1.6, accent: true });
  const stars = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const s = M(T, new T.OctahedronGeometry(0.03, 0), starM, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0, { noShadow: true });
    ring.add(s); stars.push(s);
  }
  g.userData.update = (t) => {
    holder.position.y = 0.5 + Math.sin(t * 1.8) * 0.02;
    ring.rotation.z = t * 0.5;
    stars.forEach((s, i) => { s.rotation.y = t * 2 + i; s.rotation.x = t * 1.5; });
  };
  return g;
}

function katana(X) {
  const { T, mt, mk, bx } = X;
  const g = new T.Group();
  const wrap = tex(T, mt, 'p3_tsuka', 64, 128, (c) => {
    c.fillStyle = '#1e293b'; c.fillRect(0, 0, 64, 128);
    c.strokeStyle = '#475569'; c.lineWidth = 3;
    for (let y = 0; y < 128; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(32, y + 12); c.lineTo(64, y); c.stroke(); }
  });
  g.add(M(T, new T.CylinderGeometry(0.024, 0.024, 0.3, 12), mk({ color: 0xe2e8f0, map: wrap, rough: 0.8 }), 0, 0, 0));
  const gold = mk({ color: 0xd9a514, metal: 0.6, rough: 0.38 });
  g.add(M(T, new T.CylinderGeometry(0.065, 0.065, 0.014, 20), gold, 0, 0.157, 0));
  g.add(M(T, new T.SphereGeometry(0.03, 10, 8), gold, 0, -0.16, 0));
  g.add(bx(0.03, 0.04, 0.04, 0.01, gold, 0, 0.18, 0));
  const steel = mk({ color: 0xcbd5e1, metal: 0.6, rough: 0.3 });
  const n = 14, bl = 0.83, y0 = 0.2;
  const zAt = (t) => -0.12 * t * t;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const dy = bl * (t1 - t0), dz = zAt(t1) - zAt(t0);
    const len = Math.hypot(dy, dz);
    const w = 0.036 * (1 - 0.45 * t0);
    const seg = bx(0.012, len * 1.04, w, 0.003, steel, 0, y0 + bl * (t0 + t1) / 2, (zAt(t0) + zAt(t1)) / 2);
    seg.rotation.x = Math.atan2(dz, dy);
    g.add(seg);
  }
  const tip = M(T, new T.ConeGeometry(0.018, 0.07, 4), steel, 0, y0 + bl + 0.03, zAt(1));
  tip.rotation.x = Math.atan2(zAt(1) - zAt(13 / 14), bl / n); tip.scale.set(0.35, 1, 1);
  g.add(tip);
  return g;
}

function energyBlade(X, spec = {}) {
  const { T, mk, bx } = X;
  const g = new T.Group();
  const dark = mk({ color: 0x1e293b, metal: 0.5, rough: 0.45 });
  const grey = mk({ color: 0x64748b, metal: 0.55, rough: 0.4 });
  g.add(M(T, new T.CylinderGeometry(0.028, 0.03, 0.3, 14), dark, 0, 0, 0));
  [-0.08, 0, 0.08].forEach((y) => g.add(M(T, new T.CylinderGeometry(0.034, 0.034, 0.02, 14), grey, 0, y, 0)));
  g.add(M(T, new T.CylinderGeometry(0.042, 0.032, 0.06, 14), grey, 0, 0.18, 0));
  g.add(M(T, new T.SphereGeometry(0.03, 10, 8), grey, 0, -0.16, 0));
  g.add(M(T, new T.BoxGeometry(0.02, 0.03, 0.02), mk({ color: 0x16a34a, emissive: 0x22c55e, ei: 1.4, accent: true }), 0, 0.04, 0.03, { noShadow: true }));
  const c = spec.color !== undefined ? spec.color : 0x22d3ee;
  const L = 1.0, cy = 0.21 + L / 2;
  const coreM = mk({ color: 0xcffafe, emissive: c, ei: 0.85, rough: 0.6 });
  const glow1 = mk({ color: c, emissive: c, ei: 0.7, opacity: 0.3 });
  const glow2 = mk({ color: c, emissive: c, ei: 0.5, opacity: 0.12 });
  g.add(M(T, capsuleGeo(T, 0.022, L - 0.044), coreM, 0, cy, 0, { noShadow: true }));
  const gl = new T.Group(); gl.position.y = cy; g.add(gl);
  gl.add(M(T, capsuleGeo(T, 0.05, L - 0.1), glow1, 0, 0, 0, { noShadow: true }));
  gl.add(M(T, capsuleGeo(T, 0.085, L - 0.17), glow2, 0, 0, 0, { noShadow: true }));
  g.userData.update = (t) => {
    glow1.opacity = 0.3 + 0.05 * Math.sin(t * 22);
    glow2.opacity = 0.12 + 0.03 * Math.sin(t * 17 + 1);
  };
  return g;
}

function shieldShape(T, w, h, s) {
  const hw = (w / 2) * s, top = h * 0.45 * s, bot = -h * 0.55 * s, mid = -h * 0.28 * s;
  const S = new T.Shape();
  S.moveTo(-hw, top); S.lineTo(hw, top); S.lineTo(hw, 0);
  S.bezierCurveTo(hw, mid, hw * 0.45, bot * 0.8, 0, bot);
  S.bezierCurveTo(-hw * 0.45, bot * 0.8, -hw, mid, -hw, 0);
  S.closePath();
  return S;
}
function shield(X) {
  const { T, mk, bx } = X;
  const g = new T.Group();
  const gold = mk({ color: 0xd9a514, metal: 0.6, rough: 0.38 });
  const blue = mk({ color: 0x1d4ed8, rough: 0.7 });
  const ex = (d) => ({ depth: d, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 18 });
  g.add(M(T, new T.ExtrudeGeometry(shieldShape(T, 0.7, 0.9, 1), ex(0.05)), gold, 0, 0, 0));
  g.add(M(T, new T.ExtrudeGeometry(shieldShape(T, 0.7, 0.9, 0.84), ex(0.04)), blue, 0, 0.01, 0.045));
  g.add(bx(0.08, 0.56, 0.03, 0.01, gold, 0, 0.04, 0.11));
  g.add(bx(0.44, 0.08, 0.03, 0.01, gold, 0, 0.15, 0.11));
  g.add(M(T, new T.SphereGeometry(0.09, 14, 10), gold, 0, 0.15, 0.115, { scale: [1, 1, 0.55] }));
  g.add(bx(0.12, 0.05, 0.05, 0.01, mk({ color: 0x57534e, rough: 0.8 }), 0, 0.12, -0.04));
  g.add(bx(0.05, 0.3, 0.04, 0.01, mk({ color: 0x57534e, rough: 0.8 }), 0, -0.02, -0.04));
  return g;
}

function jetpack(X) {
  const { T, mk, bx } = X;
  const g = new T.Group();
  const grey = mk({ color: 0x64748b, metal: 0.55, rough: 0.45 });
  const dk = mk({ color: 0x334155, metal: 0.5, rough: 0.5 });
  const gold = mk({ color: 0xfacc15, rough: 0.6 });
  g.add(bx(0.6, 0.8, 0.22, 0.05, grey, 0, 0, -0.12));
  [-1, 1].forEach((s) => {
    g.add(bx(0.06, 0.7, 0.03, 0.01, dk, s * 0.22, 0, 0.0));
  });
  g.add(M(T, new T.BoxGeometry(0.05, 0.05, 0.02), mk({ color: 0x16a34a, emissive: 0x22c55e, ei: 1.4, accent: true }), 0, 0.2, -0.24, { noShadow: true }));
  const flameO = mk({ color: 0xfb923c, emissive: 0xfb923c, ei: 1.5, accent: true, opacity: 0.6 });
  const flameI = mk({ color: 0xfde68a, emissive: 0xfde68a, ei: 1.8, accent: true, opacity: 0.8 });
  const flames = [];
  [-1, 1].forEach((s, i) => {
    const x = s * 0.17;
    g.add(M(T, new T.CylinderGeometry(0.1, 0.1, 0.7, 16), dk, x, -0.05, -0.34));
    g.add(M(T, new T.SphereGeometry(0.1, 14, 8, 0, TAU, 0, Math.PI / 2), grey, x, 0.3, -0.34));
    [0.12, -0.2].forEach((y) => g.add(M(T, new T.CylinderGeometry(0.108, 0.108, 0.035, 16), gold, x, y, -0.34)));
    g.add(M(T, new T.CylinderGeometry(0.1, 0.13, 0.12, 16, 1, true), dk, x, -0.46, -0.34, { }));
    const f = new T.Group(); f.position.set(x, -0.52, -0.34); g.add(f);
    const co = M(T, new T.ConeGeometry(0.085, 0.4, 12), flameO, 0, -0.2, 0, { rot: [Math.PI, 0, 0], noShadow: true });
    const ci = M(T, new T.ConeGeometry(0.045, 0.26, 10), flameI, 0, -0.13, 0, { rot: [Math.PI, 0, 0], noShadow: true });
    f.add(co); f.add(ci); flames.push({ f, i });
  });
  g.userData.update = (t) => {
    flames.forEach(({ f, i }) => { f.scale.set(1, 1 + 0.25 * Math.sin(t * 30 + i * 2), 1); });
  };
  return g;
}

/* ============================== SKY ============================== */

function paintSky(c, W, H, cfg, seed, hz, sunX) {
  const r = mulberry32(seed);
  const g = c.createLinearGradient(0, 0, 0, H);
  cfg.stops.forEach((s) => g.addColorStop(clamp(s[0] * hz, 0, 1), s[1]));
  g.addColorStop(clamp(hz + 0.002, 0, 1), cfg.below);
  g.addColorStop(1, cfg.below);
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  if (cfg.stars) {
    c.fillStyle = 'rgba(200,215,235,.8)';
    for (let i = 0; i < cfg.stars; i++) c.fillRect(r() * W, r() * hz * H * 0.8, 1.5, 1.5);
  }
  if (cfg.sun) {
    const s = cfg.sun, sx = sunX * W, sy = hz * H * s.y;
    const rg = c.createRadialGradient(sx, sy, 0, sx, sy, s.r * W * 3.2);
    rg.addColorStop(0, s.glow0); rg.addColorStop(0.35, s.glow1); rg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);
    c.fillStyle = s.col; c.beginPath(); c.arc(sx, sy, s.r * W, 0, TAU); c.fill();
  }
  if (cfg.clouds) {
    const k = cfg.clouds;
    for (let i = 0; i < k.n; i++) {
      const x = r() * W, y = (k.yMin + r() * (k.yMax - k.yMin)) * hz * H, wid = (0.16 + 0.22 * r()) * W;
      c.fillStyle = k.col;
      for (let j = 0; j < 7; j++) {
        c.beginPath();
        c.ellipse(x + (j - 3) * wid * 0.13, y + (r() - 0.5) * wid * 0.05, wid * (0.12 + 0.08 * r()), wid * (0.035 + 0.03 * r()), 0, 0, TAU);
        c.fill();
      }
      if (k.rim) { c.fillStyle = k.rim; c.fillRect(x - wid * 0.4, y + wid * 0.045, wid * 0.8, wid * 0.008); }
    }
  }
  if (cfg.after) cfg.after(c, W, H, r, hz);
}

function addSky(X, g, name, cfg, seed) {
  const { T, mt } = X;
  const cardT = mt('p3_sky_' + name + '_card_' + seed, 720, 1280, (c) =>
    paintSky(c, 720, 1280, cfg, seed, 0.62, cfg.sun ? cfg.sun.x : 0));
  const card = new T.Mesh(new T.PlaneGeometry(76, 135),
    new T.MeshBasicMaterial({ map: cardT, color: capColor(T, 0xe2e8f0), fog: false, depthWrite: false }));
  card.position.set(0, 17.2, -44); card.renderOrder = -9; card.name = 'skyCard';
  const domeT = mt('p3_sky_' + name + '_dome_' + seed, 1024, 512, (c) => paintSky(c, 1024, 512, cfg, seed + 7, 0.5, 0.75));
  const dome = new T.Mesh(new T.SphereGeometry(100, 32, 16),
    new T.MeshBasicMaterial({ map: domeT, color: capColor(T, 0xe2e8f0), side: T.BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -10; dome.name = 'skyDome'; dome.frustumCulled = false;
  g.add(dome); g.add(card);
}

function finishEnv(g, name, lighting, updates) {
  g.name = 'p3_' + name;
  g.isStageEnv = true;
  g.userData.lighting = lighting;
  g.userData.update = (t) => updates.forEach((u) => u(t));
  g.traverse((o) => { if (o.isMesh && o.material && o.material.transparent) o.castShadow = false; });
  return g;
}

function annulusArc(T, rIn, rOut, p0, p1, h) {
  const S = new T.Shape();
  S.moveTo(rOut * Math.cos(p0), rOut * Math.sin(p0));
  S.absarc(0, 0, rOut, p0, p1, false);
  S.lineTo(rIn * Math.cos(p1), rIn * Math.sin(p1));
  S.absarc(0, 0, rIn, p1, p0, true);
  S.closePath();
  const geo = new T.ExtrudeGeometry(S, { depth: h, bevelEnabled: false, curveSegments: 48 });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/* ============================ BACKDROPS ============================ */

function arenaBattle(X, o) {
  const { T, mt, B, mk, bx } = X;
  const seed = o.seed !== undefined ? o.seed : 1;
  const R = mulberry32(seed * 31 + 5);
  const g = new T.Group(); const ups = [];
  addSky(X, g, 'arena', {
    stops: [[0, '#160b33'], [0.4, '#4c1d95'], [0.7, '#be3a1d'], [0.9, '#fb923c'], [1, '#fcd34d']],
    below: '#4a2012',
    sun: { x: 0.56, y: 0.9, r: 0.07, col: '#fff1c2', glow0: 'rgba(255,200,120,.9)', glow1: 'rgba(255,110,60,.35)' },
    clouds: { n: 10, col: 'rgba(70,24,60,.85)', rim: 'rgba(255,170,90,.7)', yMin: 0.3, yMax: 0.85 },
    after: (c, W, H, r, hz) => {
      c.fillStyle = '#2a1030'; c.beginPath(); c.moveTo(0, hz * H);
      for (let x = 0; x <= W; x += 6) c.lineTo(x, hz * H - (14 + 40 * Math.abs(Math.sin(x * 0.012) + 0.5 * Math.sin(x * 0.031 + 1))) * (H / 1280));
      c.lineTo(W, hz * H); c.fill();
    },
  }, seed);
  // sàn cát
  const sandT = tex(T, mt, 'p3_arenaSand_' + seed, 512, 512, (c) => {
    const rr = mulberry32(seed * 13 + 1);
    c.fillStyle = '#cfa46b'; c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1400; i++) { c.fillStyle = rr() < 0.5 ? '#b98d58' : '#dcb883'; c.fillRect(rr() * 512, rr() * 512, 2, 2); }
    c.strokeStyle = '#e6d3ae'; c.lineWidth = 6; c.beginPath(); c.arc(256, 256, 236, 0, TAU); c.stroke();
    c.strokeStyle = '#9a7340'; c.lineWidth = 3; c.beginPath(); c.arc(256, 256, 120, 0, TAU); c.stroke();
    c.beginPath(); c.moveTo(136, 256); c.lineTo(376, 256); c.moveTo(256, 136); c.lineTo(256, 376); c.stroke();
    for (let i = 0; i < 18; i++) { c.beginPath(); const x = rr() * 400 + 56, y = rr() * 400 + 56; c.moveTo(x, y); c.lineTo(x + (rr() - 0.5) * 60, y + (rr() - 0.5) * 60); c.stroke(); }
  });
  const sideM = mk({ color: 0x6b5b4b, rough: 0.9 });
  const floor = new T.Mesh(new T.CylinderGeometry(6.5, 6.6, 0.12, 64),
    [sideM, mk({ color: 0xe2e8f0, map: sandT, rough: 0.95 }), sideM]);
  floor.position.y = -0.06; floor.receiveShadow = true; g.add(floor);
  const outer = M(T, new T.CircleGeometry(44, 48), mk({ color: 0x5a3320, rough: 0.95 }), 0, -0.03, 0, { rot: [-Math.PI / 2, 0, 0], noShadow: true });
  g.add(outer);
  // khán đài
  const P0 = Math.PI / 2 - 2.27, P1 = Math.PI / 2 + 2.27;
  const tierCols = [0x8a7f74, 0x7d7268, 0x726860, 0x685f58, 0x5e564f];
  const hs = [0.5, 1.0, 1.5, 2.0, 2.5];
  const seats = [];
  for (let k = 0; k < 5; k++) {
    const rIn = 7.2 + k * 1.2, rOut = rIn + 1.2;
    g.add(M(T, annulusArc(T, rIn, rOut, P0, P1, hs[k] + 0.02), mk({ color: tierCols[k], rough: 0.9, flat: true }), 0, -0.02, 0));
    const rr = rIn + 0.6, arc = (P1 - P0) * rr, cnt = Math.floor(arc / 0.55 * clamp(o.density !== undefined ? o.density : 1, 0.1, 1));
    for (let i = 0; i < cnt; i++) {
      const ph = P0 + 0.05 + ((i + R() * 0.6) / cnt) * (P1 - P0 - 0.1);
      seats.push([rr * Math.cos(ph), hs[k], -rr * Math.sin(ph), Math.floor(R() * 6)]);
    }
  }
  g.add(M(T, annulusArc(T, 13.2, 13.7, P0, P1, 3.6), mk({ color: 0x4d453f, rough: 0.9, flat: true }), 0, -0.02, 0));
  if (seats.length) {
    const ib = new T.InstancedMesh(new T.CylinderGeometry(0.15, 0.19, 0.46, 8), mk({ color: 0xe2e8f0, rough: 0.85 }), seats.length);
    const ih = new T.InstancedMesh(new T.SphereGeometry(0.12, 8, 6), mk({ color: 0xe2e8f0, rough: 0.8 }), seats.length);
    const bodyC = [0x9f1239, 0x1d4ed8, 0xca8a04, 0x047857, 0x6d28d9, 0x9a3412].map((v) => new T.Color(v));
    const skin = [0xe0b089, 0xc68a5d, 0x8d5a3b, 0xf0c8a0].map((v) => new T.Color(v));
    const d = new T.Object3D();
    seats.forEach((s, i) => {
      const ry = Math.atan2(-s[0], -s[2]);
      d.rotation.set(0, ry, 0);
      d.position.set(s[0], s[1] + 0.23, s[2]); d.updateMatrix(); ib.setMatrixAt(i, d.matrix);
      d.position.set(s[0], s[1] + 0.58, s[2]); d.updateMatrix(); ih.setMatrixAt(i, d.matrix);
      ib.setColorAt(i, bodyC[s[3]]); ih.setColorAt(i, skin[s[3] % 4]);
    });
    ib.castShadow = false; ih.castShadow = false;
    g.add(ib); g.add(ih);
  }
  // trụ đá, lửa, cờ
  const stone = mk({ color: 0x7c746c, rough: 0.9 });
  const capM = mk({ color: 0x6b645d, rough: 0.9 });
  const rubble = mk({ color: 0xe2e8f0, rough: 0.92, flat: true, vertexColors: true });
  const fo = mk({ color: 0xfb923c, emissive: 0xfb923c, ei: 1.5, accent: true, opacity: 0.7 });
  const fi = mk({ color: 0xfde68a, emissive: 0xfde68a, ei: 1.8, accent: true, opacity: 0.85 });
  const bannerT = tex(T, mt, 'p3_banner', 128, 256, (c) => {
    c.fillStyle = '#9f1239'; c.fillRect(0, 0, 128, 256);
    c.strokeStyle = '#e2b714'; c.lineWidth = 6; c.strokeRect(8, 8, 112, 240);
    c.fillStyle = '#e2b714'; c.beginPath(); c.moveTo(64, 70); c.lineTo(104, 128); c.lineTo(64, 186); c.lineTo(24, 128); c.closePath(); c.fill();
    c.fillStyle = '#9f1239'; c.beginPath(); c.moveTo(64, 98); c.lineTo(84, 128); c.lineTo(64, 158); c.lineTo(44, 128); c.closePath(); c.fill();
  });
  const bannerM = mk({ color: 0xe2e8f0, map: bannerT, side: T.DoubleSide, rough: 0.85 });
  const flames = [], banners = [];
  for (let i = 0; i < 9; i++) {
    const ph = Math.PI / 2 + (i - 4) * 0.42, pr = 6.9;
    const x = pr * Math.cos(ph), z = -pr * Math.sin(ph);
    const broken = i % 4 === 2;
    const sh = broken ? 1.4 : 2.2;
    const pg = new T.Group(); pg.position.set(x, -0.02, z); g.add(pg);
    pg.add(bx(0.8, 0.25, 0.8, 0.04, capM, 0, 0.125, 0));
    pg.add(M(T, new T.CylinderGeometry(0.26, 0.3, sh, 10), stone, 0, 0.25 + sh / 2, 0));
    if (!broken) {
      pg.add(bx(0.8, 0.22, 0.8, 0.04, capM, 0, 0.25 + sh + 0.11, 0));
      if (i % 2 === 0) {
        const ty = 0.25 + sh + 0.22;
        pg.add(M(T, new T.CylinderGeometry(0.3, 0.17, 0.18, 10, 1, true), mk({ color: 0x1f2937, metal: 0.5, rough: 0.5, side: T.DoubleSide }), 0, ty + 0.09, 0));
        const f = new T.Group(); f.position.set(0, ty + 0.1, 0); pg.add(f);
        f.add(M(T, new T.ConeGeometry(0.2, 0.55, 8), fo, 0, 0.27, 0, { noShadow: true }));
        f.add(M(T, new T.ConeGeometry(0.11, 0.38, 8), fi, 0, 0.19, 0, { noShadow: true }));
        flames.push({ f, i });
      } else {
        const bn = M(T, new T.PlaneGeometry(0.7, 1.6), bannerM, 0, 1.55, 0, { noShadow: true });
        const rx = -pr * 0.0;
        bn.position.set(-Math.cos(ph) * 0.42, 1.55, Math.sin(ph) * 0.42);
        bn.rotation.y = Math.atan2(-x, -z);
        pg.add(bn); banners.push({ bn, i });
      }
    } else {
      const rk = M(T, rockGeo(T, 0.3, seed + i, [1, 0.7, 1], 0.2), rubble, 0.5, 0, 0.45);
      pg.add(rk);
    }
  }
  ups.push((t) => {
    flames.forEach(({ f, i }) => { f.scale.set(1 + 0.08 * Math.sin(t * 9 + i), 1 + 0.18 * Math.sin(t * 13 + i * 2), 1); });
    banners.forEach(({ bn, i }) => { bn.rotation.z = Math.sin(t * 1.5 + i) * 0.04; });
  });
  return finishEnv(g, 'arenaBattle', {
    background: 0x7c2d12,
    fog: { color: 0xd9772b, near: 20, far: 70 },
    ambient: { color: 0x6b5b95, intensity: 0.5 },
    hemi: { sky: 0xfdba74, ground: 0x3b1d12, intensity: 0.55 },
    key: { color: 0xffb677, intensity: 2.0, position: [-5, 7, 8], castShadow: true },
    rim: { color: 0xff5a36, intensity: 1.2, position: [4, 4, -9] },
    fill: { color: 0x7c6cf0, intensity: 0.5, position: [6, 2, 6] },
    exposure: 1.0,
  }, ups);
}

function cyberLab(X, o) {
  const { T, mt, B, mk, bx } = X;
  const seed = o.seed !== undefined ? o.seed : 1;
  const R = mulberry32(seed * 17 + 3);
  const g = new T.Group(); const ups = [];
  addSky(X, g, 'lab', {
    stops: [[0, '#020617'], [0.5, '#1e1b4b'], [0.82, '#581c87'], [1, '#db2777']],
    below: '#0b1020', stars: 120,
    clouds: { n: 4, col: 'rgba(30,20,70,.6)', yMin: 0.5, yMax: 0.9 },
    after: (c, W, H, r, hz) => {
      const base = hz * H;
      for (let x = 0; x < W; ) {
        const w = 18 + r() * 34, h = (30 + r() * 150) * (H / 1280);
        c.fillStyle = '#0a1024'; c.fillRect(x, base - h, w, h);
        for (let wy = base - h + 6; wy < base - 4; wy += 9) for (let wx = x + 3; wx < x + w - 4; wx += 7) {
          if (r() < 0.35) { c.fillStyle = r() < 0.7 ? '#67e8f9' : '#f0abfc'; c.fillRect(wx, wy, 3, 4); }
        }
        x += w + 2;
      }
    },
  }, seed);
  const gridMap = tex(T, mt, 'p3_labFloor', 512, 512, (c) => {
    c.fillStyle = '#0b1424'; c.fillRect(0, 0, 512, 512);
    c.strokeStyle = '#155e75'; c.lineWidth = 3;
    for (let i = 0; i <= 2; i++) { c.beginPath(); c.moveTo(i * 256, 0); c.lineTo(i * 256, 512); c.moveTo(0, i * 256); c.lineTo(512, i * 256); c.stroke(); }
    c.strokeStyle = '#0f2a3d'; c.lineWidth = 1;
    for (let i = 1; i < 8; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, 512); c.moveTo(0, i * 64); c.lineTo(512, i * 64); c.stroke(); }
  }, [7, 7]);
  const gridEm = tex(T, mt, 'p3_labFloorEm', 512, 512, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512);
    c.strokeStyle = '#22d3ee'; c.lineWidth = 3;
    for (let i = 0; i <= 2; i++) { c.beginPath(); c.moveTo(i * 256, 0); c.lineTo(i * 256, 512); c.moveTo(0, i * 256); c.lineTo(512, i * 256); c.stroke(); }
  }, [7, 7]);
  g.add(M(T, new T.PlaneGeometry(22, 22), mk({ color: 0xe2e8f0, map: gridMap, emissive: 0x22d3ee, emissiveMap: gridEm, ei: 0.55, rough: 0.6 }), 0, 0, 1, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  g.add(M(T, new T.PlaneGeometry(140, 60), mk({ color: 0x0b1020, rough: 0.9 }), 0, -0.05, -39, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  const wall = mk({ color: 0x111c33, metal: 0.4, rough: 0.55 });
  const frameM = mk({ color: 0x1e293b, metal: 0.5, rough: 0.45 });
  [-1, 1].forEach((s) => g.add(bx(0.3, 5.3, 20, 0.05, wall, s * 9.8, 2.65, 1, { noShadow: true })));
  g.add(bx(21, 0.2, 21, 0.03, wall, 0, 5.4, 1, { noShadow: true, noRecv: true }));
  // tường kính phía sau — khung hở
  for (let i = 0; i <= 8; i++) g.add(bx(0.2, 5.1, 0.2, 0.03, frameM, -10 + i * 2.5, 2.55, -9));
  g.add(bx(20.4, 0.25, 0.3, 0.03, frameM, 0, 5.1, -9)); g.add(bx(20.4, 0.3, 0.3, 0.03, frameM, 0, 0.15, -9));
  const glassM = mk({ color: 0x38bdf8, emissive: 0x0ea5e9, ei: 0.3, opacity: 0.1, side: T.DoubleSide });
  for (let i = 0; i < 8; i++) g.add(M(T, new T.PlaneGeometry(2.3, 4.8), glassM, -8.75 + i * 2.5, 2.55, -9, { noShadow: true }));
  // dải đèn trần (không đổ bóng)
  const lightM = mk({ color: 0xdbeafe, emissive: 0xbfdbfe, ei: 0.85 });
  [-3, 0, 3].forEach((x) => {
    g.add(bx(0.25, 0.06, 15, 0.02, lightM, x, 5.27, 1, { noShadow: true }));
    [-1, 1].forEach((s) => g.add(bx(0.04, 0.08, 15, 0.01, frameM, x + s * 0.17, 5.28, 1, { noShadow: true })));
  });
  [-4, 4].forEach((x) => g.add(M(T, new T.CylinderGeometry(0.12, 0.12, 18, 10), frameM, x, 4.85, 0, { rot: [Math.PI / 2, 0, 0], noShadow: true })));
  // tủ máy chủ hai bên
  [-1, 1].forEach((s, si) => {
    for (let i = 0; i < 5; i++) {
      const rk = makeRack(X, seed * 100 + si * 10 + i);
      rk.position.set(s * 5.4, 0, 3 - i * 2.2);
      rk.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      rk.scale.setScalar(1.15);
      g.add(rk); ups.push(rk.userData.update);
    }
  });
  // vòng sân khấu + dải dẫn đường
  const cy = mk({ color: 0x22d3ee, emissive: 0x22d3ee, ei: 0.8 });
  const mg = mk({ color: 0xe879f9, emissive: 0xe879f9, ei: 0.7 });
  g.add(M(T, new T.TorusGeometry(1.8, 0.03, 8, 64), cy, 0, 0.02, 0, { rot: [Math.PI / 2, 0, 0], noShadow: true }));
  g.add(M(T, new T.TorusGeometry(2.25, 0.02, 8, 64), mg, 0, 0.02, 0, { rot: [Math.PI / 2, 0, 0], noShadow: true }));
  [-2.6, 2.6].forEach((x) => g.add(bx(0.06, 0.02, 12, 0.005, cy, x, 0.015, -1, { noShadow: true })));
  // màn hình hologram — khung hở
  const scrT = tex(T, mt, 'p3_labScreen_' + seed, 256, 160, (c) => {
    const rr = mulberry32(seed + 99);
    c.fillStyle = '#020617'; c.fillRect(0, 0, 256, 160);
    c.strokeStyle = '#22d3ee'; c.lineWidth = 2; c.beginPath(); c.moveTo(10, 120);
    for (let x = 10; x < 246; x += 12) c.lineTo(x, 60 + rr() * 70);
    c.stroke();
    c.fillStyle = '#67e8f9'; for (let i = 0; i < 6; i++) c.fillRect(14 + i * 38, 140 - rr() * 24, 22, 20);
    c.strokeStyle = '#155e75'; c.strokeRect(4, 4, 248, 152);
  });
  const scrM = mk({ color: 0xe2e8f0, map: scrT, emissive: 0x22d3ee, emissiveMap: scrT, ei: 0.7, opacity: 0.88, side: T.DoubleSide });
  [-3.6, 0, 3.6].forEach((x, i) => {
    const sg = new T.Group(); sg.position.set(x, 2.5, -7.6); g.add(sg);
    sg.add(M(T, new T.PlaneGeometry(2.4, 1.5), scrM, 0, 0, 0, { noShadow: true }));
    sg.add(bx(2.5, 0.05, 0.05, 0.01, frameM, 0, 0.77, 0, { noShadow: true })); sg.add(bx(2.5, 0.05, 0.05, 0.01, frameM, 0, -0.77, 0, { noShadow: true }));
    sg.add(bx(0.05, 1.6, 0.05, 0.01, frameM, -1.22, 0, 0, { noShadow: true })); sg.add(bx(0.05, 1.6, 0.05, 0.01, frameM, 1.22, 0, 0, { noShadow: true }));
    ups.push((t) => { sg.position.y = 2.5 + Math.sin(t * 1.2 + i * 2) * 0.04; });
  });
  return finishEnv(g, 'cyberLab', {
    background: 0x050b1a,
    fog: { color: 0x050b1a, near: 12, far: 42 },
    ambient: { color: 0x1e3a5f, intensity: 0.55 },
    hemi: { sky: 0x38bdf8, ground: 0x020617, intensity: 0.5 },
    key: { color: 0x7dd3fc, intensity: 1.6, position: [3, 6, 6], castShadow: true },
    rim: { color: 0xe879f9, intensity: 1.4, position: [-5, 3, -6] },
    fill: { color: 0x22d3ee, intensity: 0.5, position: [-4, 2, 5] },
    exposure: 0.95,
  }, ups);
}

function islandBeach(X, o) {
  const { T, mt, B, mk, bx } = X;
  const seed = o.seed !== undefined ? o.seed : 1;
  const R = mulberry32(seed * 23 + 9);
  const g = new T.Group(); const ups = [];
  addSky(X, g, 'beach', {
    stops: [[0, '#2f9bea'], [0.55, '#5bbcf2'], [0.85, '#aee0f7'], [1, '#fdf3cf']],
    below: '#14b8a6',
    sun: { x: 0.7, y: 0.4, r: 0.05, col: '#fff7d6', glow0: 'rgba(255,248,210,.9)', glow1: 'rgba(255,240,180,.3)' },
    clouds: { n: 9, col: 'rgba(232,238,246,.92)', yMin: 0.25, yMax: 0.8 },
  }, seed);
  const sandT = tex(T, mt, 'p3_sand_' + seed, 256, 256, (c) => {
    const rr = mulberry32(seed + 5);
    c.fillStyle = '#e6c98c'; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) { c.fillStyle = rr() < 0.5 ? '#d4b377' : '#f0d9a2'; c.fillRect(rr() * 256, rr() * 256, 2, 2); }
  }, [18, 9]);
  g.add(M(T, new T.PlaneGeometry(140, 60), mk({ color: 0xe2e8f0, map: sandT, rough: 0.95 }), 0, 0, 24, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  const waterT = tex(T, mt, 'p3_water_' + seed, 512, 512, (c) => {
    const rr = mulberry32(seed + 11);
    const gr = c.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#14b8a6'); gr.addColorStop(1, '#0ea5b7');
    c.fillStyle = gr; c.fillRect(0, 0, 512, 512);
    c.strokeStyle = '#5eead4'; c.lineWidth = 2;
    for (let i = 0; i < 40; i++) { const x = rr() * 512, y = rr() * 512; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 20, y - 6, x + 44, y); c.stroke(); }
    c.fillStyle = '#d5f1f5'; for (let i = 0; i < 120; i++) c.fillRect(rr() * 512, rr() * 512, 2, 1.5);
  }, [14, 4]);
  g.add(M(T, new T.PlaneGeometry(140, 40), mk({ color: 0xe2e8f0, map: waterT, emissive: 0x0d9488, ei: 0.25, rough: 0.6 }), 0, -0.12, -26, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  g.add(M(T, new T.PlaneGeometry(140, 6), mk({ color: 0x5eead4, opacity: 0.55 }), 0, -0.1, -8.6, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  const wetT = tex(T, mt, 'p3_wet', 4, 64, (c) => {
    const gr = c.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(110,80,40,0)'); gr.addColorStop(1, 'rgba(110,80,40,.4)');
    c.fillStyle = gr; c.fillRect(0, 0, 4, 64);
  });
  g.add(M(T, new T.PlaneGeometry(140, 2.6), mk({ color: 0xe2e8f0, map: wetT, transparent: true }), 0, 0.004, -4.7, { rot: [-Math.PI / 2, 0, 0], noShadow: true }));
  const foamT = tex(T, mt, 'p3_foam_' + seed, 512, 64, (c) => {
    const rr = mulberry32(seed + 21);
    c.clearRect(0, 0, 512, 64); c.fillStyle = 'rgba(226,236,240,.85)';
    for (let x = 0; x < 512; x += 8) { const h = 14 + 10 * Math.sin(x * 0.05) + rr() * 8; c.beginPath(); c.arc(x, 40 + 4 * Math.sin(x * 0.08), h * 0.5, 0, TAU); c.fill(); }
  }, [6, 1]);
  const foamM = mk({ color: 0xe2e8f0, map: foamT, transparent: true, opacity: 0.9, rough: 0.8 });
  const foam = M(T, new T.PlaneGeometry(140, 1.8), foamM, 0, 0.012, -5.9, { rot: [-Math.PI / 2, 0, 0], noShadow: true });
  g.add(foam);
  // đảo xa
  const isl = new T.Group(); isl.position.set(16, -0.1, -33); g.add(isl);
  isl.add(M(T, new T.CylinderGeometry(6.5, 8, 0.6, 12), mk({ color: 0xd9c08a, rough: 0.95, flat: true }), 0, 0.2, 0, { noShadow: true }));
  [[0, 0, 5, 4.2], [-3, 1, 3.5, 3], [3.2, -1, 3, 2.6]].forEach(([x, z, r, h]) =>
    isl.add(M(T, new T.ConeGeometry(r, h, 8), mk({ color: 0x2f855a, rough: 0.9, flat: true }), x, 0.5 + h / 2, z, { noShadow: true })));
  // cây dừa & đá
  [[-4.2, -3.2, 1.15, 0.3, 1], [5.2, -4.0, 1.3, 3.4, 2], [-8.5, -2.0, 1.0, 1.0, 3], [8.8, 0.5, 1.1, 2.2, 4]].forEach(([x, z, s, ry, k]) => {
    const palm = buildPalm(ctx(T, mt, B, seed * 7 + k), {});
    palm.position.set(x, 0, z); palm.scale.setScalar(s); palm.rotation.y = x > 0 ? Math.PI + ry * 0.2 : ry * 0.2;
    g.add(palm); ups.push(palm.userData.update);
  });
  const rockM = mk({ color: 0xe2e8f0, rough: 0.92, flat: true, vertexColors: true });
  [[-2.4, -4.5, 0.7], [3.6, -5.0, 0.5], [7.5, -3.0, 0.6]].forEach(([x, z, s], i) => {
    const rk = M(T, rockGeo(T, s, seed + i * 5, [1.1, 0.8, 1], 0, { stone: [0x8a8178, 0x9a9187, 0x776e65] }), rockM, x, 0, z);
    rk.rotation.y = R() * TAU; g.add(rk);
  });
  ups.push((t) => { waterT.offset.x = t * 0.01; foam.position.z = -5.9 + Math.sin(t * 0.8) * 0.25; foamM.opacity = 0.75 + 0.15 * Math.sin(t * 0.8); });
  return finishEnv(g, 'islandBeach', {
    background: 0x7dd3fc,
    fog: { color: 0xbae6fd, near: 30, far: 85 },
    ambient: { color: 0xbfe3ff, intensity: 0.6 },
    hemi: { sky: 0x7dd3fc, ground: 0xfde68a, intensity: 0.6 },
    key: { color: 0xfff4d6, intensity: 2.4, position: [-4, 9, 6], castShadow: true },
    rim: { color: 0xfff7ed, intensity: 0.8, position: [5, 4, -8] },
    fill: { color: 0x93c5fd, intensity: 0.4, position: [4, 2, 6] },
    exposure: 1.0,
  }, ups);
}

/* ============================== EXPORTS ============================== */

const PROP_BUILDERS = {
  boulder, palmTree, portalAltar, serverRack, throne, laserGate,
  ninjaMask, visorHelmet, halo, katana, energyBlade, shield, jetpack,
};
const BACKDROP_BUILDERS = { arenaBattle, cyberLab, islandBeach };

export function buildPack3Prop(T, makeTex, bevelBoxGeo, kind, spec = {}) {
  const fn = PROP_BUILDERS[kind];
  if (!fn) throw new Error('[pack3] unknown prop/accessory kind: ' + kind);
  const X = ctx(T, makeTex, bevelBoxGeo, spec.seed !== undefined ? spec.seed : hashStr(kind));
  const g = fn(X, spec);
  g.name = 'p3_' + kind;
  g.userData.kind = kind;
  g.userData.pack = 3;
  if (spec.scale) g.scale.multiplyScalar(spec.scale);
  return g;
}

export function buildPack3Backdrop(T, makeTex, preset, o = {}) {
  const fn = BACKDROP_BUILDERS[preset];
  if (!fn) throw new Error('[pack3] unknown backdrop preset: ' + preset);
  const seed = o.seed !== undefined ? o.seed : hashStr(preset);
  const X = ctx(T, makeTex, o.bevelBoxGeo || defaultBevel(T), seed);
  return fn(X, o);
}

// Dự phòng nếu người gọi không truyền bevelBoxGeo qua o (dùng hộp thường, vẫn đúng kích thước).
function defaultBevel(T) {
  return (w, h, d) => new T.BoxGeometry(w, h, d);
}
