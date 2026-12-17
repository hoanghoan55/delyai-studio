/* ============================================================
 * Delyai Studio — Asset Code, Gói 2: Roblox đời thường / Brookhaven / Jailbreak / Obby
 * ES module thuần, hàm xác định (seed mulberry32). Không Math.random / Date.now / fetch / URL ngoài.
 *
 * Quy ước: nhân vật cao 2.05, chân y=0, tâm (0,0), mặt +Z.
 *  - Đạo cụ đứng đất: đáy y=0.
 *  - head: đáy y=0 mọc lên (riêng sunglasses quanh y=-0.20, z=+0.29).
 *  - hand: nắm tại (0,0,0), vật hướng +Y (hoặc +Z).
 *  - back: gốc giữa hai bả vai, mở rộng về -Z.
 *  - bevelBoxGeo(w,h,d,r) trả geometry căn giữa; makeTex(key,w,h,drawFn) trả CanvasTexture|null.
 * ============================================================ */

export const PACK2_GROUND_PROPS = [
  'jailBars', 'treasureChest', 'deskChair', 'cashRegister',
  'shopStall', 'obbyPlatform', 'portalGate', 'policeCar',
];
export const PACK2_ACCESSORIES = {
  head: ['policeHat', 'headphones', 'chefHat', 'sunglasses'],
  hand: ['moneyStack', 'phone', 'trophy', 'giftBox', 'key'],
  back: ['cape'],
};
export const PACK2_BACKDROPS = ['interiorRoom', 'cityStreet', 'obbySky', 'jailCell'];

/* ---------- Seed cố định (mulberry32) ---------- */
function rng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const C = {
  wood: 0x8b5e3c, woodDark: 0x5b3a26, steel: 0x94a3b8, iron: 0x334155, dark: 0x1f2937,
  gold: 0xd4a017, stone: 0x64748b, cream: 0xe2e8f0, red: 0xdc2626, orange: 0xf97316,
  yellow: 0xfacc15, green: 0x16a34a, cyan: 0x06b6d4, blue: 0x2563eb, purple: 0x9333ea, pink: 0xec4899,
};
const PALETTE = [C.red, C.orange, C.yellow, C.green, C.cyan, C.blue, C.purple, C.pink];

/* ---------- Bộ dựng chung: vật liệu an toàn Bloom + helper mesh ---------- */
function kit(T, makeTex, bevel) {
  // Kẹp trắng tinh (kiểm tra trên hex sRGB) về #e2e8f0.
  const safe = (color) => {
    const c = new T.Color(color);
    const h = c.getHex();
    if (((h >> 16) & 255) > 229 && ((h >> 8) & 255) > 229 && (h & 255) > 229) c.set(0xe2e8f0);
    return c;
  };
  const M = (color, o = {}) => {
    const metal = Math.min(o.metal || 0, 0.65);
    const rough = Math.max(o.rough ?? 0.7, metal > 0 ? 0.28 : 0.55);
    const m = new T.MeshStandardMaterial({ color: safe(color), metalness: metal, roughness: rough });
    if (o.map) m.map = o.map;
    if (o.side) m.side = o.side;
    if (o.glow !== undefined) {
      m.emissive = safe(o.glow);
      if (o.emap) m.emissiveMap = o.emap;
      m.emissiveIntensity = Math.min(o.ei ?? 0.6, o.small ? 1.8 : 0.85);
    }
    return m;
  };
  const glass = (color = 0x93c5fd, opacity = 0.3) => {
    const m = M(color, { rough: 0.55 });
    m.transparent = true;
    m.opacity = opacity;
    m.depthWrite = false;
    return m;
  };
  const tex = (key, w, h, draw, rx = 1, ry = 1) => {
    const t = makeTex ? makeTex(key, w, h, draw) : null;
    if (!t) return null;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(rx, ry);
    if (T.SRGBColorSpace) t.colorSpace = T.SRGBColorSpace;
    return t;
  };
  const add = (g, geo, mat, x = 0, y = 0, z = 0, rot) => {
    const me = new T.Mesh(geo, mat);
    me.position.set(x, y, z);
    if (rot) me.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    me.castShadow = true;
    me.receiveShadow = true;
    g.add(me);
    return me;
  };
  const box = (g, w, h, d, r, mat, x, y, z, rot) =>
    add(g, bevel(w, h, d, Math.min(r, Math.min(w, h, d) * 0.45)), mat, x, y, z, rot);
  const cyl = (g, rt, rb, h, seg, mat, x, y, z, rot) => add(g, new T.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, rot);
  const cone = (g, r, h, seg, mat, x, y, z, rot) => add(g, new T.ConeGeometry(r, h, seg), mat, x, y, z, rot);
  const sph = (g, r, mat, x, y, z) => add(g, new T.SphereGeometry(r, 16, 12), mat, x, y, z);
  const tor = (g, R, tube, arc, mat, x, y, z, rot) => add(g, new T.TorusGeometry(R, tube, 8, 28, arc), mat, x, y, z, rot);
  const plane = (g, w, h, mat, x, y, z, rot) => {
    const m = add(g, new T.PlaneGeometry(w, h), mat, x, y, z, rot);
    m.castShadow = false;
    return m;
  };
  const grp = (parent, x = 0, y = 0, z = 0) => {
    const q = new T.Group();
    q.position.set(x, y, z);
    parent.add(q);
    return q;
  };
  return { T, M, glass, tex, add, box, cyl, cone, sph, tor, plane, grp };
}

/* ---------- Hàm vẽ texture nội bộ (ctx 2D, xác định) ---------- */
const draw = {
  planks(c, w, h) {
    const r = rng(5), rows = 8, ph = h / rows;
    c.fillStyle = '#a9794d'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < rows; i++) {
      c.fillStyle = i % 2 ? 'rgba(120,76,40,0.35)' : 'rgba(210,160,110,0.25)';
      c.fillRect(0, i * ph, w, ph);
      c.fillStyle = 'rgba(70,40,20,0.7)'; c.fillRect(0, i * ph, w, 2);
      const sx = r() * w; c.fillRect(sx, i * ph, 2, ph);
    }
  },
  bricks(c, w, h) {
    const r = rng(9), rows = 10, cols = 6, bh = h / rows, bw = w / cols;
    c.fillStyle = '#4b5563'; c.fillRect(0, 0, w, h);
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
      const x = i * bw + (j % 2 ? bw / 2 : 0), s = 95 + Math.floor(r() * 35);
      c.fillStyle = `rgb(${s},${s + 4},${s + 12})`;
      c.fillRect(x + 2, j * bh + 2, bw - 4, bh - 4);
    }
  },
  concrete(c, w, h) {
    const r = rng(3);
    c.fillStyle = '#7b8290'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) {
      c.fillStyle = r() > 0.5 ? 'rgba(60,66,78,0.3)' : 'rgba(170,178,190,0.25)';
      c.fillRect(r() * w, r() * h, 2, 2);
    }
    c.fillStyle = 'rgba(40,44,52,0.5)'; c.fillRect(0, h / 2, w, 2); c.fillRect(w / 2, 0, 2, h);
  },
  board(c, w, h) {
    c.fillStyle = '#1f4d3a'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(226,232,240,0.8)';
    c.font = 'bold 56px sans-serif';
    c.fillText('ABC  1+2=3', w * 0.08, h * 0.4);
    c.fillRect(w * 0.08, h * 0.55, w * 0.6, 4); c.fillRect(w * 0.08, h * 0.7, w * 0.45, 4);
  },
  wallArt(c, w, h) {
    c.fillStyle = '#243044'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(226,232,240,0.22)';
    c.lineWidth = 4;
    c.strokeRect(10, 10, w - 20, h - 20);
    c.fillStyle = '#334155';
    c.beginPath(); c.arc(w * 0.34, h * 0.54, h * 0.28, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#d4a017';
    c.beginPath(); c.arc(w * 0.62, h * 0.44, h * 0.16, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#94a3b8';
    c.fillRect(w * 0.18, h * 0.78, w * 0.64, 6);
  },
  screen(c, w, h) {
    c.fillStyle = '#0b3b2a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#4ade80'; c.font = 'bold 54px sans-serif'; c.fillText('$ 12.50', w * 0.12, h * 0.62);
  },
  policeText(c, w, h) {
    c.fillStyle = '#e2e8f0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1e3a8a'; c.font = 'bold 56px sans-serif'; c.fillText('POLICE', w * 0.2, h * 0.7);
  },
  swirl(c, w, h) {
    const g = c.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#e0f2fe'); g.addColorStop(0.5, '#6366f1'); g.addColorStop(1, '#4c1d95');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.lineWidth = 10;
    for (let a = 0; a < 4; a++) {
      c.strokeStyle = a % 2 ? 'rgba(125,211,252,0.7)' : 'rgba(196,181,253,0.7)';
      c.beginPath();
      for (let t = 0; t < 60; t++) {
        const ang = a * Math.PI / 2 + t * 0.14, rad = (t / 60) * (w / 2 - 6);
        const px = w / 2 + Math.cos(ang) * rad, py = h / 2 + Math.sin(ang) * rad;
        if (t === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.stroke();
    }
  },
  phone(c, w, h) {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#312e81'); g.addColorStop(1, '#0e7490');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    const cols = ['#f87171', '#fbbf24', '#4ade80', '#60a5fa'];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) {
      c.fillStyle = cols[(i + j) % 4]; c.fillRect(w * (0.12 + i * 0.3), h * (0.1 + j * 0.15), w * 0.2, w * 0.2);
    }
  },
  bill(c, w, h) {
    c.fillStyle = '#5a8f3a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d9f99d'; c.lineWidth = 4; c.strokeRect(6, 6, w - 12, h - 12);
    c.fillStyle = '#d9f99d'; c.font = 'bold 44px sans-serif'; c.fillText('$', w * 0.44, h * 0.68);
  },
  sign(label) {
    return (c, w, h) => {
      c.fillStyle = '#7c2d12'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fde68a'; c.font = 'bold 54px sans-serif'; c.fillText(label, w * 0.12, h * 0.68);
    };
  },
};

/* ============================================================
 * Đạo cụ đứng đất (đáy y = 0)
 * ============================================================ */
const GROUND = {
  /* Khung song sắt, cửa hé mở: g.userData.setOpen(0..1) */
  jailBars(k, g, r, s) {
    const iron = k.M(0x3f4756, { metal: 0.5, rough: 0.5 });
    const dark = k.M(0x1f2530, { metal: 0.4, rough: 0.6 });
    const H = 2.7;
    k.box(g, 2.1, 0.12, 0.14, 0.02, iron, -0.55, 0.06, 0);
    k.box(g, 3.2, 0.14, 0.14, 0.02, iron, 0, H - 0.07, 0);
    k.box(g, 0.14, H, 0.14, 0.02, iron, -1.53, H / 2, 0);
    k.box(g, 0.2, H, 0.18, 0.02, iron, 1.5, H / 2, 0);
    k.box(g, 0.1, H, 0.12, 0.02, iron, 0.45, H / 2, 0);
    for (let i = 0; i < 10; i++) k.cyl(g, 0.035, 0.035, 2.44, 10, iron, -1.35 + i * 0.19, 1.34, 0);
    k.box(g, 1.86, 0.07, 0.1, 0.015, iron, -0.53, 1.3, 0);
    const door = k.grp(g, 1.4, 0, 0); // bản lề bên phải, cửa nằm về -x
    [-0.045, -0.855].forEach((x) => k.box(door, 0.09, 2.46, 0.09, 0.015, iron, x, 1.33, 0));
    k.box(door, 0.9, 0.09, 0.09, 0.015, iron, -0.45, 2.51, 0);
    k.box(door, 0.9, 0.09, 0.09, 0.015, iron, -0.45, 0.145, 0);
    [-0.2, -0.35, -0.5, -0.65].forEach((x) => k.cyl(door, 0.03, 0.03, 2.3, 8, iron, x, 1.35, 0));
    k.box(door, 0.76, 0.06, 0.08, 0.01, iron, -0.45, 1.3, 0);
    k.box(door, 0.12, 0.2, 0.08, 0.02, dark, -0.82, 1.1, 0.07);
    k.sph(door, 0.018, k.M(0x0b0f14), -0.82, 1.1, 0.115);
    g.userData.door = door;
    g.userData.setOpen = (t) => {
      door.rotation.y = Math.min(1, Math.max(0, t)) * 1.75; // mở về phía +Z
    };
    g.userData.setOpen(s.open ?? 0.25);
  },

  /* Rương kho báu: g.userData.setOpen(0..1) */
  treasureChest(k, g, r, s) {
    const wood = k.M(0x6b3f22, { rough: 0.85 });
    const gold = k.M(C.gold, { metal: 0.6, rough: 0.3 });
    const coin = k.M(0xe0b020, { metal: 0.6, rough: 0.32, glow: 0xb7791f, ei: 0.25 });
    k.box(g, 1.0, 0.06, 0.62, 0.01, wood, 0, 0.03, 0);
    k.box(g, 1.0, 0.55, 0.05, 0.015, wood, 0, 0.275, 0.285);
    k.box(g, 1.0, 0.55, 0.05, 0.015, wood, 0, 0.275, -0.285);
    [-1, 1].forEach((sx) => k.box(g, 0.05, 0.55, 0.52, 0.015, wood, sx * 0.475, 0.275, 0));
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => k.box(g, 0.08, 0.57, 0.08, 0.015, gold, sx * 0.47, 0.285, sz * 0.285)));
    k.box(g, 1.02, 0.05, 0.06, 0.01, gold, 0, 0.545, 0.29);
    [-0.3, 0.3].forEach((x) => k.box(g, 0.08, 0.5, 0.03, 0.01, gold, x, 0.28, 0.31));
    for (let i = 0; i < 32; i++) { // đống đồng vàng bên trong
      const a = r() * Math.PI * 2, d = r() * 0.36;
      const x = Math.max(-0.4, Math.min(0.4, Math.cos(a) * d * 1.2)), z = Math.sin(a) * d * 0.6;
      const y = 0.08 + (1 - d / 0.36) * 0.28 + r() * 0.04;
      k.cyl(g, 0.07, 0.07, 0.02, 14, coin, x, y, z, [(r() - 0.5) * 0.8, 0, (r() - 0.5) * 0.8]);
    }
    k.add(g, new k.T.OctahedronGeometry(0.05), k.M(0xdc2626, { glow: 0xdc2626, ei: 0.5, small: true }), 0.15, 0.42, 0.05);
    const lid = k.grp(g, 0, 0.55, -0.31);
    k.box(lid, 1.0, 0.18, 0.62, 0.08, wood, 0, 0.09, 0.31);
    [-0.3, 0.3].forEach((x) => k.box(lid, 0.1, 0.2, 0.64, 0.03, gold, x, 0.09, 0.31));
    k.box(lid, 0.14, 0.2, 0.05, 0.015, gold, 0, 0.04, 0.64);
    k.sph(lid, 0.02, k.M(0x1f2937), 0, 0.03, 0.67);
    g.userData.lid = lid;
    g.userData.setOpen = (t) => { lid.rotation.x = -Math.min(1, Math.max(0, t)) * 1.9; };
    g.userData.setOpen(s.open ?? 0);
  },

  /* Bàn + ghế (ghế ở -Z, hướng về bàn +Z) */
  deskChair(k, g, r, s) {
    const wood = k.M(C.wood, { rough: 0.8 });
    const top = k.M(0xb98a5a, { rough: 0.75 });
    const iron = k.M(C.iron, { metal: 0.5, rough: 0.5 });
    const seat = k.M(s.color ?? C.blue, { rough: 0.8 });
    k.box(g, 1.3, 0.05, 0.65, 0.015, top, 0, 0.755, 0.3);
    [-0.6].forEach((x) => [0.04, 0.56].forEach((z) => k.box(g, 0.06, 0.73, 0.06, 0.01, wood, x, 0.365, z)));
    k.box(g, 0.45, 0.73, 0.55, 0.02, wood, 0.4, 0.365, 0.3);
    [0.2, 0.52].forEach((y) => {
      k.box(g, 0.38, 0.005, 0.02, 0.002, k.M(C.woodDark), 0.4, y, 0.585);
      k.box(g, 0.12, 0.03, 0.03, 0.01, iron, 0.4, y + 0.1, 0.59);
    });
    const colors = [C.red, C.green, C.blue, C.yellow];
    for (let i = 0; i < 3; i++) k.box(g, 0.28, 0.04, 0.2, 0.01, k.M(colors[(r() * 4) | 0], { rough: 0.8 }), -0.3, 0.8 + i * 0.04, 0.3);
    k.cyl(g, 0.012, 0.012, 0.18, 8, k.M(C.yellow), -0.05, 0.805, 0.45, [0, 0, Math.PI / 2]);
    const cz = -0.5; // ghế
    k.box(g, 0.5, 0.06, 0.5, 0.02, seat, 0, 0.46, cz);
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => k.box(g, 0.05, 0.43, 0.05, 0.01, iron, sx * 0.21, 0.215, cz + sz * 0.21)));
    k.box(g, 0.5, 0.45, 0.05, 0.02, seat, 0, 0.78, cz - 0.225);
    [-1, 1].forEach((sx) => k.box(g, 0.04, 0.35, 0.04, 0.008, iron, sx * 0.21, 0.6, cz - 0.225));
  },

  /* Quầy thu ngân + máy tính tiền + màn hình nhỏ */
  cashRegister(k, g, r, s) {
    const body = k.M(s.color ?? C.blue, { rough: 0.7 });
    const topM = k.M(0x475569, { rough: 0.6 });
    const dark = k.M(C.dark, { rough: 0.6 });
    k.box(g, 1.7, 1.0, 0.75, 0.04, body, 0, 0.5, 0);
    k.box(g, 1.8, 0.06, 0.85, 0.02, topM, 0, 1.03, 0.03);
    k.box(g, 1.72, 0.12, 0.02, 0.005, k.M(C.cream), 0, 0.7, 0.375);
    k.box(g, 0.56, 0.16, 0.44, 0.03, dark, -0.35, 1.14, 0.02);
    const kp = k.grp(g, -0.35, 1.25, 0.1);
    kp.rotation.x = 0.3;
    k.box(kp, 0.5, 0.04, 0.26, 0.01, dark, 0, 0, 0);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++)
      k.box(kp, 0.07, 0.03, 0.05, 0.008, k.M((i + j) % 2 ? C.cream : C.steel), -0.17 + i * 0.113, 0.03, -0.07 + j * 0.07);
    k.cyl(g, 0.025, 0.025, 0.27, 8, dark, -0.35, 1.345, -0.12);
    const scr = k.grp(g, -0.35, 1.62, -0.1);
    scr.rotation.x = -0.12;
    k.box(scr, 0.4, 0.28, 0.045, 0.02, dark, 0, 0, 0);
    const t = k.tex('p2_register_screen', 256, 160, draw.screen);
    const sm = t ? k.M(0xe2e8f0, { map: t, glow: 0xe2e8f0, emap: t, ei: 0.6 }) : k.M(0x0f3d2b, { glow: 0x22c55e, ei: 0.4 });
    k.plane(scr, 0.34, 0.22, sm, 0, 0, 0.024);
    k.box(g, 0.7, 0.04, 0.4, 0.01, dark, 0.45, 1.08, 0.15);
    const bill = k.M(0x5a8f3a, { rough: 0.8 });
    [0.25, 0.45, 0.65].forEach((x, i) => k.box(g, 0.18, 0.06, 0.12, 0.01, bill, x, 1.13, 0.15 + (i % 2) * 0.05));
  },

  /* Quầy bán hàng mái che sọc màu (spec.color, spec.label) */
  shopStall(k, g, r, s) {
    const wood = k.M(C.wood, { rough: 0.8 });
    const woodD = k.M(C.woodDark, { rough: 0.85 });
    const a = k.M(s.color ?? C.red, { rough: 0.8 }), b = k.M(C.cream, { rough: 0.8 });
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => k.box(g, 0.08, 2.5, 0.08, 0.015, woodD, sx * 1.1, 1.25, sz * 0.5)));
    k.box(g, 2.2, 0.9, 0.55, 0.03, wood, 0, 0.45, 0.3);
    k.box(g, 2.3, 0.06, 0.65, 0.02, k.M(0xb98a5a, { rough: 0.7 }), 0, 0.93, 0.3);
    const t = k.tex('p2_shop_sign_' + (s.label || 'SHOP'), 256, 96, draw.sign(s.label || 'SHOP'));
    if (t) k.plane(g, 1.6, 0.6, k.M(0xe2e8f0, { map: t }), 0, 0.45, 0.58);
    k.box(g, 2.2, 0.08, 0.3, 0.015, woodD, 0, 1.3, -0.45);
    const slope = Math.atan(0.3 / 1.4);
    for (let i = 0; i < 8; i++) {
      const x = -1.09375 + i * 0.3125, m = i % 2 ? b : a;
      k.box(g, 0.3125, 0.05, 1.4, 0.01, m, x, 2.45, 0.05, [slope, 0, 0]);
      k.box(g, 0.3125, 0.18, 0.04, 0.01, m, x, 2.2, 0.73);
    }
    const fruit = [C.red, C.orange, C.yellow, C.green];
    for (let i = 0; i < 3; i++) {
      k.box(g, 0.5, 0.1, 0.35, 0.02, woodD, -0.7 + i * 0.7, 1.0, 0.3);
      for (let j = 0; j < 5; j++) k.sph(g, 0.07, k.M(fruit[(r() * 4) | 0], { rough: 0.7 }), -0.7 + i * 0.7 + (r() - 0.5) * 0.35, 1.1 + r() * 0.04, 0.3 + (r() - 0.5) * 0.2);
    }
    for (let i = 0; i < 4; i++) k.box(g, 0.12, 0.2, 0.12, 0.02, k.M(PALETTE[(r() * 8) | 0], { rough: 0.75 }), -0.8 + i * 0.5, 1.44, -0.45);
  },

  /* 4 bậc nhảy Obby nhiều màu, viền sáng nhẹ */
  obbyPlatform(k, g, r, s) {
    const off = (r() * 8) | 0;
    for (let i = 0; i < 4; i++) {
      const col = s.colors ? s.colors[i % s.colors.length] : PALETTE[(i + off) % 8];
      const h = 0.35 * (i + 1), x = (i - 1.5) * 1.0;
      k.box(g, 1.0, h, 1.2, 0.05, k.M(col, { rough: 0.7 }), x, h / 2, 0);
      const rim = new k.T.Color(col).lerp(new k.T.Color(C.cream), 0.35).getHex();
      const rm = k.M(rim, { rough: 0.6, glow: col, ei: 0.55 });
      k.box(g, 1.0, 0.04, 0.07, 0.01, rm, x, h + 0.02, 0.565);
      k.box(g, 1.0, 0.04, 0.07, 0.01, rm, x, h + 0.02, -0.565);
      k.box(g, 0.07, 0.04, 1.06, 0.01, rm, x - 0.465, h + 0.02, 0);
      k.box(g, 0.07, 0.04, 1.06, 0.01, rm, x + 0.465, h + 0.02, 0);
    }
  },

  /* Cổng dịch chuyển: g.userData.update(t) xoay lõi */
  portalGate(k, g, r, s) {
    const stone = k.M(0x4b5563, { rough: 0.85 });
    const stoneL = k.M(0x6b7280, { rough: 0.85 });
    const rune = k.M(0x22d3ee, { glow: 0x22d3ee, ei: 1.2, small: true });
    k.box(g, 3.0, 0.2, 0.9, 0.04, stoneL, 0, 0.1, 0);
    [-1, 1].forEach((sx) => {
      k.box(g, 0.4, 2.6, 0.5, 0.05, stone, sx * 0.95, 1.5, 0);
      k.box(g, 0.5, 0.12, 0.6, 0.03, stoneL, sx * 0.95, 2.74, 0);
      for (let i = 0; i < 3; i++) k.box(g, 0.1, 0.1, 0.03, 0.01, rune, sx * 0.95, 0.9 + i * 0.5, 0.26);
    });
    k.box(g, 2.5, 0.4, 0.5, 0.05, stone, 0, 3.0, 0);
    k.add(g, new k.T.OctahedronGeometry(0.14), k.M(0x22d3ee, { glow: 0x22d3ee, ei: 1.4, small: true }), 0, 3.0, 0.3);
    const eg = k.grp(g, 0, 1.5, 0); // nhóm elip: scale để vừa ô cổng
    eg.scale.set(0.73, 1.28, 1);
    const spin = k.grp(eg, 0, 0, 0);
    const t = k.tex('p2_portal_swirl', 256, 256, draw.swirl);
    const cm = t ? k.M(0xe2e8f0, { map: t, glow: 0xe2e8f0, emap: t, ei: 0.8 }) : k.M(0x6d28d9, { glow: 0x8b5cf6, ei: 0.7 });
    cm.transparent = true; cm.opacity = 0.92; cm.side = k.T.DoubleSide;
    k.add(spin, new k.T.CircleGeometry(1, 48), cm).castShadow = false;
    const ringM = k.M(0x67e8f9, { glow: 0x22d3ee, ei: 1.0, small: true });
    const rings = [1.0, 0.7, 0.4].map((R) => k.tor(eg, R, 0.03, Math.PI * 2, ringM, 0, 0, 0.02));
    g.userData.update = (tm) => {
      spin.rotation.z = tm * 0.9;
      rings.forEach((m, i) => { m.rotation.z = -tm * (0.4 + i * 0.3); });
      cm.emissiveIntensity = 0.7 + 0.12 * Math.sin(tm * 2);
    };
    g.userData.update(0);
  },

  /* Xe cảnh sát blocky, mũi xe +Z: g.userData.update(t) nháy đèn còi */
  policeCar(k, g, r, s) {
    const body = k.M(s.color ?? 0x1f2937, { rough: 0.6 });
    const cream = k.M(C.cream, { rough: 0.65 });
    const tyre = k.M(0x111827, { rough: 0.9 });
    const hub = k.M(C.steel, { metal: 0.5, rough: 0.4 });
    const gl = k.glass(0x7dd3fc, 0.35);
    k.box(g, 2.0, 0.55, 4.2, 0.1, body, 0, 0.555, 0);
    k.box(g, 1.7, 0.57, 1.8, 0.12, body, 0, 1.115, -0.2);
    k.box(g, 1.74, 0.05, 1.84, 0.02, body, 0, 1.42, -0.2);
    [-1, 1].forEach((sx) => {
      k.box(g, 0.03, 0.4, 1.5, 0.01, cream, sx * 1.01, 0.56, 0.0);
      k.box(g, 0.035, 0.06, 1.5, 0.01, k.M(C.blue), sx * 1.012, 0.42, 0.0);
      k.box(g, 0.02, 0.4, 0.75, 0.01, gl, sx * 0.86, 1.14, -0.2);
      k.box(g, 0.02, 0.4, 0.75, 0.01, gl, sx * 0.86, 1.14, -0.95 + 0.0);
      k.box(g, 0.14, 0.1, 0.08, 0.02, body, sx * 1.07, 1.0, 0.65);
      [-1, 1].forEach((sz) => {
        const w = k.grp(g, sx * 0.95, 0.38, sz * 1.35);
        k.cyl(w, 0.38, 0.38, 0.3, 16, tyre, 0, 0, 0, [0, 0, Math.PI / 2]);
        k.cyl(w, 0.2, 0.2, 0.32, 12, hub, 0, 0, 0, [0, 0, Math.PI / 2]);
      });
      k.box(g, 0.34, 0.16, 0.05, 0.02, k.M(0xfde68a, { glow: 0xfde68a, ei: 1.2, small: true }), sx * 0.7, 0.66, 2.1);
      k.box(g, 0.3, 0.14, 0.05, 0.02, k.M(0xef4444, { glow: 0xef4444, ei: 1.0, small: true }), sx * 0.75, 0.66, -2.1);
    });
    k.box(g, 1.5, 0.4, 0.02, 0.01, gl, 0, 1.14, 0.71);
    k.box(g, 1.5, 0.4, 0.02, 0.01, gl, 0, 1.14, -1.11);
    k.box(g, 2.05, 0.2, 0.15, 0.04, k.M(0x111827), 0, 0.4, 2.15);
    k.box(g, 2.05, 0.2, 0.15, 0.04, k.M(0x111827), 0, 0.4, -2.15);
    k.box(g, 1.1, 0.2, 0.04, 0.01, k.M(0x0b0f14), 0, 0.62, 2.11);
    const t = k.tex('p2_police_text', 256, 64, draw.policeText);
    if (t) [-1, 1].forEach((sx) => k.plane(g, 1.1, 0.2, k.M(0xe2e8f0, { map: t }), sx * 1.03, 0.58, 0.0, [0, sx * Math.PI / 2, 0]));
    k.box(g, 1.0, 0.06, 0.32, 0.02, k.M(0x111827), 0, 1.48, -0.2);
    const red = k.M(0xef4444, { glow: 0xef4444, ei: 1.4, small: true });
    const blue = k.M(0x3b82f6, { glow: 0x3b82f6, ei: 1.4, small: true });
    k.box(g, 0.42, 0.14, 0.26, 0.03, red, -0.24, 1.58, -0.2);
    k.box(g, 0.42, 0.14, 0.26, 0.03, blue, 0.24, 1.58, -0.2);
    g.userData.update = (tm) => {
      const on = Math.floor(tm * 6) % 2 === 0;
      red.emissiveIntensity = on ? 1.6 : 0.25;
      blue.emissiveIntensity = on ? 0.25 : 1.6;
    };
    g.userData.update(0);
  },
};

/* ============================================================
 * Phụ kiện gắn người (head / hand / back)
 * ============================================================ */
const ACC = {
  /* ----- head: đáy y=0, mọc lên ----- */
  policeHat(k, g, r, s) {
    const navy = k.M(s.color ?? 0x1e3a8a, { rough: 0.8 });
    const black = k.M(0x111827, { rough: 0.7 });
    const gold = k.M(C.gold, { metal: 0.6, rough: 0.3 });
    k.cyl(g, 0.3, 0.31, 0.2, 24, navy, 0, 0.1, 0);
    k.cyl(g, 0.36, 0.3, 0.06, 24, navy, 0, 0.23, 0);
    k.cyl(g, 0.315, 0.315, 0.035, 24, black, 0, 0.04, 0);
    k.box(g, 0.5, 0.03, 0.2, 0.012, black, 0, 0.025, 0.36);
    k.box(g, 0.1, 0.12, 0.03, 0.01, gold, 0, 0.14, 0.31);
    k.sph(g, 0.02, gold, 0, 0.145, 0.33);
  },

  // Mặc định cốc tai nằm trên đỉnh đầu (đáy y=0). spec.earLevel=true hạ xuống ngang tai.
  headphones(k, g, r, s) {
    const oy = s.earLevel ? -0.3 : 0;
    const band = k.M(0x1f2937, { rough: 0.6 });
    const cup = k.M(s.color ?? C.red, { rough: 0.6 });
    const arch = k.tor(g, 0.33, 0.03, Math.PI, band, 0, 0.12 + oy, 0);
    arch.scale.y = 0.45;
    [-1, 1].forEach((sx) => {
      k.cyl(g, 0.12, 0.12, 0.1, 24, cup, sx * 0.34, 0.12 + oy, 0, [0, 0, Math.PI / 2]);
      k.cyl(g, 0.09, 0.09, 0.03, 18, band, sx * 0.275, 0.12 + oy, 0, [0, 0, Math.PI / 2]);
    });
  },

  chefHat(k, g) {
    const m = k.M(C.cream, { rough: 0.85 });
    k.cyl(g, 0.27, 0.28, 0.18, 24, m, 0, 0.09, 0);
    k.sph(g, 0.28, m, 0, 0.4, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      k.sph(g, 0.18, m, Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.2);
    }
  },

  // Đặt quanh y=-0.20, z=+0.29 để khớp mắt
  sunglasses(k, g) {
    const frame = k.M(0x0b1220, { rough: 0.6 });
    const lens = k.M(0x111827, { rough: 0.55 });
    [-1, 1].forEach((sx) => {
      k.box(g, 0.22, 0.14, 0.04, 0.03, lens, sx * 0.14, -0.2, 0.29);
      k.box(g, 0.025, 0.025, 0.55, 0.008, frame, sx * 0.285, -0.17, 0.015);
    });
    k.box(g, 0.56, 0.03, 0.045, 0.01, frame, 0, -0.135, 0.29);
    k.box(g, 0.08, 0.03, 0.04, 0.01, frame, 0, -0.17, 0.29);
  },

  /* ----- hand: nắm tại (0,0,0) ----- */
  moneyStack(k, g, r) {
    const bill = k.M(0x5a8f3a, { rough: 0.8 });
    const band = k.M(C.cream, { rough: 0.8 });
    const t = k.tex('p2_bill', 128, 64, draw.bill);
    for (let i = 0; i < 3; i++) k.box(g, 0.36, 0.07, 0.18, 0.012, bill, 0, -0.07 + i * 0.07, 0, [0, (r() - 0.5) * 0.1, 0]);
    k.box(g, 0.07, 0.215, 0.2, 0.01, band, 0, 0, 0);
    if (t) k.plane(g, 0.34, 0.16, k.M(0xe2e8f0, { map: t }), 0, 0.106, 0, [-Math.PI / 2, 0, 0]);
  },

  phone(k, g) {
    const body = k.M(C.dark, { rough: 0.55 });
    k.box(g, 0.2, 0.38, 0.035, 0.03, body, 0, 0.12, 0);
    const t = k.tex('p2_phone_screen', 96, 192, draw.phone);
    const sm = t ? k.M(0xe2e8f0, { map: t, glow: 0xe2e8f0, emap: t, ei: 0.7 }) : k.M(0x1e3a8a, { glow: 0x38bdf8, ei: 0.6 });
    k.plane(g, 0.17, 0.34, sm, 0, 0.12, 0.0185);
    k.cyl(g, 0.018, 0.018, 0.01, 12, k.M(0x0b0f14), -0.05, 0.27, -0.021, [Math.PI / 2, 0, 0]);
  },

  trophy(k, g) {
    const gold = k.M(C.gold, { metal: 0.6, rough: 0.3 });
    gold.side = k.T.DoubleSide;
    const P = k.T.Vector2;
    const pts = [[0, 0], [0.06, 0.01], [0.05, 0.06], [0.09, 0.12], [0.17, 0.24], [0.21, 0.36], [0.2, 0.38], [0.18, 0.37], [0.15, 0.3], [0, 0.1]]
      .map(([x, y]) => new P(x, y));
    k.add(g, new k.T.LatheGeometry(pts, 20), gold, 0, 0.1, 0);
    k.cyl(g, 0.035, 0.035, 0.24, 10, gold, 0, 0.0, 0);
    k.sph(g, 0.06, gold, 0, 0, 0);
    k.box(g, 0.3, 0.07, 0.3, 0.015, k.M(0x1f2937), 0, -0.16, 0);
    k.box(g, 0.14, 0.04, 0.02, 0.005, gold, 0, -0.16, 0.155);
    [-1, 1].forEach((sx) => k.tor(g, 0.09, 0.02, Math.PI, gold, sx * 0.21, 0.33, 0, [0, 0, -sx * Math.PI / 2]));
  },

  giftBox(k, g, r, s) {
    const box = k.M(s.color ?? C.red, { rough: 0.7 });
    const rib = k.M(s.ribbon ?? C.yellow, { rough: 0.6 });
    k.box(g, 0.4, 0.34, 0.4, 0.02, box, 0, 0, 0);
    k.box(g, 0.44, 0.07, 0.44, 0.02, box, 0, 0.185, 0);
    k.box(g, 0.1, 0.36, 0.42, 0.008, rib, 0, 0, 0);
    k.box(g, 0.42, 0.36, 0.1, 0.008, rib, 0, 0, 0);
    k.box(g, 0.1, 0.075, 0.46, 0.008, rib, 0, 0.186, 0);
    k.box(g, 0.46, 0.075, 0.1, 0.008, rib, 0, 0.186, 0);
    [-1, 1].forEach((sx) => k.tor(g, 0.07, 0.022, Math.PI * 2, rib, sx * 0.075, 0.28, 0, [0, 0, sx * 0.5]));
    k.sph(g, 0.035, rib, 0, 0.24, 0);
  },

  key(k, g) {
    const gold = k.M(C.gold, { metal: 0.6, rough: 0.3 });
    k.tor(g, 0.13, 0.04, Math.PI * 2, gold, 0, -0.14, 0);
    k.cyl(g, 0.035, 0.035, 0.6, 10, gold, 0, 0.3, 0);
    k.box(g, 0.14, 0.07, 0.05, 0.012, gold, 0.08, 0.5, 0);
    k.box(g, 0.1, 0.07, 0.05, 0.012, gold, 0.06, 0.4, 0);
    k.cyl(g, 0.05, 0.05, 0.04, 12, gold, 0, 0.0, 0);
  },

  /* ----- back: gốc giữa bả vai, mở về -Z ----- */
  cape(k, g, r, s) {
    const H = 1.45, Wd = 0.82, top = 0.12;
    const geo = new k.T.PlaneGeometry(Wd, H, 14, 18);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) + top - H / 2, t = Math.max(0, Math.min(1, (top - y) / H));
      p.setXYZ(i, x * (1 + 0.38 * t), y, -0.07 - 0.3 * Math.pow(t, 1.3) + Math.sin(x * 7 + t * 3.2) * 0.045 * t);
    }
    geo.computeVertexNormals();
    k.add(g, geo, k.M(s.color ?? C.red, { rough: 0.85, side: k.T.DoubleSide }));
    k.box(g, 0.6, 0.08, 0.14, 0.03, k.M(s.color ?? C.red, { rough: 0.85 }), 0, top + 0.02, -0.08);
    const gold = k.M(C.gold, { metal: 0.6, rough: 0.3 });
    [-1, 1].forEach((sx) => k.cyl(g, 0.07, 0.07, 0.04, 14, gold, sx * 0.32, top, -0.03));
  },
};

/* ============================================================
 * Dựng đạo cụ / phụ kiện
 * ============================================================ */
const defaultBevel = (T) => (w, h, d) => new T.BoxGeometry(w, h, d);

function makeProp(T, makeTex, bevel, kind, spec = {}) {
  const fn = GROUND[kind] || ACC[kind];
  if (!fn) throw new Error('buildPack2Prop: kind không hợp lệ: ' + kind);
  const g = new T.Group();
  g.name = kind;
  g.userData.kind = kind;
  g.userData.anchor = PACK2_ACCESSORIES.head.includes(kind) ? 'head'
    : PACK2_ACCESSORIES.hand.includes(kind) ? 'hand'
    : PACK2_ACCESSORIES.back.includes(kind) ? 'back' : 'ground';
  fn(kit(T, makeTex, bevel || defaultBevel(T)), g, rng(spec.seed ?? 1), spec);
  return g;
}

/**
 * buildPack2Prop(T, makeTex, bevelBoxGeo, kind, spec) => T.Group
 * spec: { seed?, color?, label?, open?, ribbon?, colors?, earLevel? }
 */
export function buildPack2Prop(T, makeTex, bevelBoxGeo, kind, spec = {}) {
  return makeProp(T, makeTex, bevelBoxGeo, kind, spec);
}

/* ============================================================
 * Bối cảnh (isStageEnv, topY = 0, lighting, bầu trời/trần kín)
 * ============================================================ */
function skyDome(T, top, mid, bottom, radius = 140) {
  const geo = new T.SphereGeometry(radius, 24, 16);
  const p = geo.attributes.position, cols = [];
  const ct = new T.Color(top), cm = new T.Color(mid), cb = new T.Color(bottom), c = new T.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / radius;
    if (y >= 0) c.copy(cm).lerp(ct, Math.pow(y, 0.6)); else c.copy(cm).lerp(cb, Math.min(1, -y * 3));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

function windowPane(k, g, cx, cy, cz, w, h, ry, paneM, frameM) {
  const q = k.grp(g, cx, cy, cz);
  q.rotation.y = ry;
  k.plane(q, w, h, paneM, 0, 0, 0.01);
  k.box(q, w + 0.2, 0.1, 0.1, 0.01, frameM, 0, h / 2 + 0.05, 0.05);
  k.box(q, w + 0.2, 0.1, 0.1, 0.01, frameM, 0, -h / 2 - 0.05, 0.05);
  [-1, 1].forEach((sx) => k.box(q, 0.1, h, 0.1, 0.01, frameM, sx * (w / 2 + 0.05), 0, 0.05));
  k.box(q, 0.06, h, 0.06, 0.01, frameM, 0, 0, 0.04);
  k.box(q, w, 0.06, 0.06, 0.01, frameM, 0, 0, 0.04);
}

// Đèn lồng khung hở: 4 cột + vòng, bóng đèn lộ ra
function lampCage(k, g, x, y, z, color) {
  const iron = k.M(C.iron, { metal: 0.5, rough: 0.5 });
  k.cyl(g, 0.012, 0.012, 0.5, 6, iron, x, y + 0.25, z);
  k.sph(g, 0.14, k.M(color, { glow: color, ei: 0.85 }), x, y - 0.25, z);
  k.box(g, 0.34, 0.04, 0.34, 0.01, iron, x, y, z);
  k.box(g, 0.34, 0.04, 0.34, 0.01, iron, x, y - 0.5, z);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => k.cyl(g, 0.014, 0.014, 0.5, 6, iron, x + sx * 0.16, y - 0.25, z + sz * 0.16)));
}

function cloud(k, g, r, x, y, z, s) {
  const m = k.M(C.cream, { rough: 0.95, glow: C.cream, ei: 0.3 });
  const q = k.grp(g, x, y, z);
  for (let i = 0; i < 5; i++) {
    const sp = k.sph(q, (0.9 + r() * 0.6) * s, m, (i - 2) * 1.1 * s, r() * 0.5 * s, (r() - 0.5) * 1.2 * s);
    sp.castShadow = false;
  }
}

const BACKDROP = {
  interiorRoom(k, g, r, P) {
    const wall = k.M(0xc8b295, { rough: 0.92 });
    const wallOneSide = k.M(0xc8b295, { rough: 0.92, side: P.T.FrontSide });
    const trim = k.M(0x8b6b4a, { rough: 0.8 });
    const fl = k.tex('p2_floor_planks', 256, 256, draw.planks, 3, 4);
    const f = k.add(g, new P.T.BoxGeometry(14, 0.2, 20.5), fl ? k.M(0xe2e8f0, { map: fl }) : k.M(0xa9794d, { rough: 0.8 }), 0, -0.1, 3.75);
    f.castShadow = false;
    k.add(g, new P.T.BoxGeometry(14.6, 6.2, 0.3), wall, 0, 3.1, -6.65);
    // Single-sided side walls and ceiling cull cleanly when an angled camera steps outside room bounds.
    k.plane(g, 20.5, 6.2, wallOneSide, -7.0, 3.1, 3.75, [0, Math.PI / 2, 0]);
    k.plane(g, 20.5, 6.2, wallOneSide, 7.0, 3.1, 3.75, [0, -Math.PI / 2, 0]);
    k.plane(g, 14.0, 20.5, k.M(0xe5ddd0, { rough: 0.9, side: P.T.FrontSide }), 0, 6.2, 3.75, [Math.PI / 2, 0, 0]);
    k.box(g, 14, 1.1, 0.06, 0.01, trim, 0, 0.55, -6.47);
    const pane = k.M(0xcbdff2, { glow: 0xcbdff2, ei: 0.08 });
    const frame = k.M(C.cream, { rough: 0.7 });
    [-3.2, 3.2].forEach((x) => windowPane(k, g, x, 3.4, -6.49, 2.0, 2.2, 0, pane, frame));
    const isClassroom = P.variant === 'classroom';
    const isShop = P.variant === 'shop';
    const bt = isClassroom
      ? k.tex('p2_blackboard', 256, 128, draw.board)
      : k.tex('p2_wallart', 256, 128, draw.wallArt);
    k.plane(g, 3.2, 1.6, bt ? k.M(0xe2e8f0, { map: bt }) : k.M(isClassroom ? 0x1f4d3a : 0x243044), 0, 2.5, -6.47);
    k.box(g, 3.4, 0.08, 0.08, 0.01, trim, 0, 1.66, -6.45);
    k.box(g, 3.4, 0.08, 0.08, 0.01, trim, 0, 3.34, -6.45);
    [-1, 1].forEach((sx) => k.box(g, 0.08, 1.7, 0.08, 0.01, trim, sx * 1.65, 2.5, -6.45));
    [-3, 3].forEach((z) => {
      const lm = k.M(0xfff1c9, { glow: 0xfff1c9, ei: 0.22 });
      k.box(g, 1.4, 0.05, 0.5, 0.01, lm, 0, 6.17, z);
      k.box(g, 1.5, 0.04, 0.04, 0.005, frame, 0, 6.16, z + 0.27);
      k.box(g, 1.5, 0.04, 0.04, 0.005, frame, 0, 6.16, z - 0.27);
    });
    const rug = k.cyl(g, 3, 3, 0.006, 40, k.M(0x9a3b3b, { rough: 0.95 }), 0, 0.003, 0.5);
    rug.castShadow = false;
    const spawned = [];
    if (isClassroom) spawned.push(P.prop('deskChair', -4.4, 0, -3.6, 0.35, { color: C.green }));
    if (isShop) spawned.push(P.prop('cashRegister', 4.4, 0, -4.2, -0.35));
    return { key: 0xfff0d6, ki: 1.25, fill: 0xcfe6ff, gnd: 0x8a6a4a, fi: 0.52, rim: 0xbfdbfe, ri: 0.58, fog: 0xdccbb2, fd: 0.005, _: spawned };
  },

  cityStreet(k, g, r, P) {
    g.add(skyDome(P.T, 0x3b82f6, 0x93c5fd, 0xdbeafe));
    const ground = k.add(g, new P.T.CircleGeometry(160, 40), k.M(0x6b8f5a, { rough: 0.95 }), 0, -0.02, -20, [-Math.PI / 2, 0, 0]);
    ground.castShadow = false;
    const road = k.add(g, new P.T.BoxGeometry(8, 0.2, 100), k.M(0x3f4452, { rough: 0.95 }), 0, -0.1, -30);
    road.castShadow = false;
    const line = k.M(C.cream, { rough: 0.8 });
    for (let z = 14; z > -68; z -= 3.2) k.add(g, new P.T.BoxGeometry(0.15, 0.006, 1.4), line, 0, 0.003, z).castShadow = false;
    [-3.6, 3.6].forEach((x) => k.add(g, new P.T.BoxGeometry(0.1, 0.006, 100), line, x, 0.003, -30).castShadow = false);
    for (let x = -3; x <= 3; x += 1) k.add(g, new P.T.BoxGeometry(0.5, 0.006, 3), line, x, 0.003, -9).castShadow = false;
    const walk = k.M(0x9aa3ad, { rough: 0.9 });
    [-1, 1].forEach((sx) => {
      k.add(g, new P.T.BoxGeometry(4, 0.28, 100), walk, sx * 6, 0, -30).castShadow = false;
      k.add(g, new P.T.BoxGeometry(0.12, 0.29, 100), k.M(0xb6bec8, { rough: 0.8 }), sx * 4.06, 0, -30).castShadow = false;
    });
    const pastel = [0xf2d5b0, 0xb5d3e7, 0xe8b4b4, 0xc9e0b6, 0xe6d7a3, 0xd1c1e6];
    const roofM = k.M(0x7c4a3a, { rough: 0.85 }), trimM = k.M(C.cream, { rough: 0.8 });
    const glassM = k.M(0x8ec5ee, { rough: 0.55 }), doorM = k.M(C.woodDark, { rough: 0.8 });
    [-1, 1].forEach((side) => {
      let z = 9;
      for (let i = 0; i < 11; i++) {
        const len = 5 + r() * 2.5, dep = 6, h = 5.2 + r() * 0.8;
        const col = pastel[(r() * pastel.length) | 0];
        const cx = side * (8.6 + dep / 2), cz = z - len / 2, fx = side * 8.56;
        k.box(g, dep, h, len, 0.05, k.M(col, { rough: 0.85 }), cx, h / 2 + 0.28, cz);
        k.box(g, dep + 0.4, 0.3, len + 0.4, 0.05, roofM, cx, h + 0.43, cz);
        k.box(g, dep + 0.1, 0.12, len + 0.1, 0.02, trimM, cx, 3.0, cz);
        k.box(g, 0.1, 2.0, 1.0, 0.02, doorM, fx, 1.28, cz);
        [-1, 1].forEach((sz) => [1.9, 4.2].forEach((y) => {
          k.box(g, 0.05, 1.15, 1.05, 0.01, trimM, fx, y, cz + sz * len * 0.3);
          k.box(g, 0.06, 1.0, 0.9, 0.01, glassM, fx - side * 0.02, y, cz + sz * len * 0.3);
        }));
        z -= len + 0.7;
      }
    });
    const leaf = [k.M(0x3f9e5a, { rough: 0.9 }), k.M(0x2f8a4a, { rough: 0.9 })];
    [-1, 1].forEach((sx) => {
      for (let z = 4; z > -62; z -= 9) {
        k.cyl(g, 0.12, 0.16, 1.6, 8, k.M(C.woodDark, { rough: 0.9 }), sx * 7.2, 1.1, z);
        k.sph(g, 1.0, leaf[0], sx * 7.2, 2.7, z);
        k.sph(g, 0.7, leaf[1], sx * 7.2, 3.5, z + 0.2);
      }
      for (let z = 8; z > -62; z -= 12) {
        k.cyl(g, 0.06, 0.07, 3.6, 8, k.M(C.iron, { metal: 0.5, rough: 0.5 }), sx * 4.6, 2.0, z);
        k.box(g, 0.5, 0.08, 0.1, 0.02, k.M(C.iron, { metal: 0.5, rough: 0.5 }), sx * 4.35, 3.75, z);
      }
    });
    const sky = [0x94a3b8, 0xa8b5c8, 0x8fa0b8];
    for (let x = -64; x < 64; x += 9) {
      const h = 8 + r() * 14;
      k.box(g, 7 + r() * 2, h, 8, 0.1, k.M(sky[(r() * 3) | 0], { rough: 0.9 }), x, h / 2, -84);
    }
    for (let x = -14; x < 14; x += 7) k.box(g, 7, 7 + r() * 3, 8, 0.1, k.M(pastel[(r() * 6) | 0], { rough: 0.85 }), x, 4, -74);
    for (let i = 0; i < 8; i++) cloud(k, g, r, -70 + i * 20 + r() * 8, 38 + r() * 16, -95 + r() * 30, 3 + r() * 2);
    const car = P.prop('policeCar', -2.1, 0, -16, 0.1);
    return { key: 0xfff4d6, ki: 2.2, fill: 0xbfdcff, gnd: 0x6b8f5a, fi: 1.0, rim: 0xffe8c0, ri: 1.0, fog: 0xc4def2, fd: 0.004, _: [car] };
  },

  obbySky(k, g, r, P) {
    g.add(skyDome(P.T, 0x3b9be8, 0x7cc4f5, 0xcfe9fb));
    const grass = k.M(0x5fbf6a, { rough: 0.9 }), dirt = k.M(C.wood, { rough: 0.95 });
    k.cyl(g, 5, 5, 0.4, 32, grass, 0, -0.2, 0);
    k.cone(g, 5, 4, 16, dirt, 0, -2.4, 0, [Math.PI, 0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = r() * Math.PI * 2, d = 2 + r() * 2;
      k.cone(g, 0.5 + r() * 0.4, 1.2 + r(), 6, k.M(C.stone, { rough: 0.9 }), Math.cos(a) * d, -3.6 - r(), Math.sin(a) * d, [Math.PI, 0, 0]);
    }
    k.tor(g, 1.25, 0.05, Math.PI * 2, k.M(0x67e8f9, { glow: 0x22d3ee, ei: 0.7 }), 0, 0.03, 0, [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + 0.4 + i * 0.6, d = 3.7 + r() * 0.6;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      k.cyl(g, 0.1, 0.14, 0.7, 8, k.M(C.woodDark, { rough: 0.9 }), x, 0.35, z);
      k.cone(g, 0.7, 1.3, 8, k.M(C.green, { rough: 0.85 }), x, 1.3, z);
    }
    k.cyl(g, 0.04, 0.04, 2.0, 8, k.M(C.steel, { metal: 0.5, rough: 0.4 }), -3, 1.0, 1.5);
    k.box(g, 0.7, 0.45, 0.03, 0.01, k.M(C.red, { rough: 0.8 }), -2.65, 1.75, 1.5);
    const off = (r() * 8) | 0, N = 11;
    const pad = (col, x, top, z, w, d, hh) => {
      k.box(g, w, hh, d, 0.06, k.M(col, { rough: 0.7 }), x, top - hh / 2, z);
      const rm = k.M(new P.T.Color(col).lerp(new P.T.Color(C.cream), 0.35).getHex(), { rough: 0.6, glow: col, ei: 0.55 });
      k.box(g, w, 0.04, 0.07, 0.01, rm, x, top + 0.02, z + d / 2 - 0.035);
      k.box(g, w, 0.04, 0.07, 0.01, rm, x, top + 0.02, z - d / 2 + 0.035);
      k.box(g, 0.07, 0.04, d, 0.01, rm, x - w / 2 + 0.035, top + 0.02, z);
      k.box(g, 0.07, 0.04, d, 0.01, rm, x + w / 2 - 0.035, top + 0.02, z);
    };
    let last = null;
    for (let i = 0; i < N; i++) {
      const narrow = i % 4 === 3;
      const x = Math.sin(i * 0.95 + (P.seed || 1) * 0.37) * 3.4, top = 0.5 + i * 0.6, z = -9 - i * 3.6;
      pad(PALETTE[(i + off) % 8], x, top, z, narrow ? 1.0 : 2.2, narrow ? 2.8 : 2.2, 0.4);
      last = { top, z };
    }
    const ez = last.z - 3.6, et = last.top + 0.6;
    pad(C.gold, 0, et, ez, 5, 5, 0.5);
    P.prop('portalGate', 0, et, ez - 0.8, 0);
    for (let i = 0; i < 22; i++) {
      const a = r() * Math.PI * 2, d = 12 + r() * 40;
      cloud(k, g, r, Math.cos(a) * d, -6 + r() * 14, Math.sin(a) * d - 20, 1.5 + r() * 1.5);
    }
    for (let i = 0; i < 12; i++) cloud(k, g, r, (r() - 0.5) * 80, -10 - r() * 3, (r() - 0.5) * 80 - 20, 3 + r() * 2);
    return { key: 0xfff6e0, ki: 2.4, fill: 0xbfe0ff, gnd: 0xcfe8ff, fi: 1.1, rim: 0xfff0c0, ri: 0.9, fog: 0xbfe3fb, fd: 0.003 };
  },

  jailCell(k, g, r, P) {
    g.add(skyDome(P.T, 0x111827, 0x1f2937, 0x111827));
    const bt = k.tex('p2_concrete', 256, 256, draw.concrete, 6, 6);
    const concrete = bt ? k.M(0xe2e8f0, { map: bt, rough: 0.9 }) : k.M(0x6b7280, { rough: 0.9 });
    const brickT = k.tex('p2_brick', 256, 256, draw.bricks, 5, 2);
    const brick = brickT ? k.M(0xe2e8f0, { map: brickT, rough: 0.9 }) : k.M(0x6b7280, { rough: 0.9 });
    const dark = k.M(C.iron, { metal: 0.5, rough: 0.5 });
    k.add(g, new P.T.BoxGeometry(18, 0.2, 20), concrete, 4, -0.1, 4).castShadow = false;
    k.add(g, new P.T.BoxGeometry(18.6, 5.6, 0.3), brick, 4, 2.8, -6.15);
    k.add(g, new P.T.BoxGeometry(0.3, 5.6, 20), brick, -5.15, 2.8, 4);
    k.add(g, new P.T.BoxGeometry(0.3, 5.6, 20), brick, 13.15, 2.8, 4);
    k.add(g, new P.T.BoxGeometry(18.6, 0.3, 20.6), concrete, 4, 5.75, 4);
    k.add(g, new P.T.BoxGeometry(0.3, 2.9, 13.4), concrete, 5, 4.15, 0.4);
    for (let i = 0; i < 4; i++) {
      const b = P.prop('jailBars', 5, 0, -4.4 + i * 3.2, Math.PI / 2, { open: i === 1 ? 0.3 : 0 });
      b.userData.setOpen(i === 1 ? 0.3 : 0);
    }
    windowPane(k, g, -1.5, 3.6, -5.98, 1.4, 0.8, 0, k.M(0xaecbea, { glow: 0xaecbea, ei: 0.8 }), dark);
    for (let i = 0; i < 5; i++) k.cyl(g, 0.025, 0.025, 0.9, 8, dark, -2.0 + i * 0.25, 3.6, -5.9);
    const mat = k.M(0x64748b, { rough: 0.9 }), blanket = k.M(0x475569, { rough: 0.9 });
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => k.box(g, 0.08, 2.1, 0.08, 0.01, dark, -4.2 + sx * 0.5, 1.05, -4.85 + sz * 1.05)));
    [0.45, 1.45].forEach((y) => {
      [-1, 1].forEach((sx) => k.box(g, 0.06, 0.1, 2.1, 0.01, dark, -4.2 + sx * 0.5, y, -4.85));
      k.box(g, 0.92, 0.14, 2.0, 0.04, mat, -4.2, y + 0.12, -4.85);
      k.box(g, 0.88, 0.05, 1.2, 0.02, blanket, -4.2, y + 0.2, -4.5);
      k.box(g, 0.5, 0.08, 0.3, 0.03, k.M(C.cream, { rough: 0.9 }), -4.2, y + 0.22, -5.65);
    });
    for (let i = 0; i < 4; i++) k.box(g, 0.06, 0.05, 0.05, 0.01, dark, -3.7, 0.4 + i * 0.35, -3.8);
    k.box(g, 0.05, 0.25, 1.4, 0.01, dark, -3.7, 1.85, -4.85);
    lampCage(k, g, 0, 5.6, -1, 0xffd9a0);
    lampCage(k, g, 9, 5.6, 0, 0xffd9a0);
    return { key: 0xffd9a8, ki: 1.0, fill: 0x94a3b8, gnd: 0x3f3f46, fi: 0.45, rim: 0x93c5fd, ri: 0.7, fog: 0x1b2330, fd: 0.018 };
  },
};

/**
 * buildPack2Backdrop(T, makeTex, preset, o) => T.Group
 * o: { seed? }  — bối cảnh không nhận bevelBoxGeo nên dùng BoxGeometry.
 * g.userData: isStageEnv=true, topY=0, lighting={ keyColor, keyIntensity, fillColor, groundColor,
 *   fillIntensity, rimColor, rimIntensity, fogColor, fogDensity }
 */
export function buildPack2Backdrop(T, makeTex, preset, o = {}) {
  const fn = BACKDROP[preset];
  if (!fn) throw new Error('buildPack2Backdrop: preset không hợp lệ: ' + preset);
  const seed = o.seed ?? 1;
  const g = new T.Group();
  g.name = 'backdrop_' + preset;
  g.userData.isStageEnv = true;
  g.userData.topY = 0;
  g.userData.kind = preset;
  const bevel = defaultBevel(T);
  const k = kit(T, makeTex, bevel);
  const P = {
    T, seed, variant: o.variant,
    prop: (kind, x, y, z, ry = 0, spec = {}) => {
      const p = makeProp(T, makeTex, bevel, kind, { seed, ...spec });
      p.position.set(x, y, z);
      p.rotation.y = ry;
      g.add(p);
      return p;
    },
  };
  const L = fn(k, g, rng(seed), P);
  g.userData.lighting = {
    keyColor: L.key, keyIntensity: L.ki, fillColor: L.fill, groundColor: L.gnd, fillIntensity: L.fi,
    rimColor: L.rim, rimIntensity: L.ri, fogColor: L.fog, fogDensity: L.fd,
  };
  return g;
}
