#!/usr/bin/env node
/* Sinh 16 mô hình 3D chuẩn CC0 (.glb tự chứa, không nén Draco) vào assets/models/ kèm manifest.json.
   Chạy: node scripts/build-builtin-models.mjs (hoặc npm run models:builtin). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeBlobFileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then(buf => { this.result = buf; this.onloadend?.(); }).catch(e => this.onerror?.(e));
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then(buf => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.();
      }).catch(e => this.onerror?.(e));
    }
  };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'assets', 'models');

function makeMaterials() {
  const mat = (name, props) => new THREE.MeshStandardMaterial({ name, ...props });
  return {
    primary: mat('primary', { color: '#f1f5f9', roughness: 0.34, metalness: 0.12 }),
    accent: mat('accent', { color: '#2563eb', roughness: 0.3, metalness: 0.28 }),
    accent2: mat('accent2', { color: '#f59e0b', roughness: 0.28, metalness: 0.35 }),
    dark: mat('dark', { color: '#1e293b', roughness: 0.44, metalness: 0.2 }),
    metal: mat('metal', { color: '#cbd5e1', roughness: 0.22, metalness: 0.88 }),
    glass: mat('glass', { color: '#e0f2fe', roughness: 0.12, metalness: 0.0, transparent: true, opacity: 0.55 }),
    emissive: mat('emissive', { color: '#f59e0b', emissive: new THREE.Color('#f59e0b'), emissiveIntensity: 1.4, roughness: 0.25 }),
  };
}

const addMesh = (parent, geo, mat, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], name = '' } = {}) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...scale);
  if (name) m.name = name;
  parent.add(m);
  return m;
};

const extrude = (shape, depth, bevel = 0.045) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
};

function starShape(outerR = 0.22, innerR = 0.095, points = 5) {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

const BUILDERS = [
  {
    id: 'coin-stack',
    name: 'Chồng đồng xu 3D',
    category: 'finance',
    tags: ['tiền', 'tài chính', 'doanh thu', 'lợi nhuận', 'coin', 'money', 'finance', 'revenue', 'crypto', 'giá'],
    build(M) {
      const g = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const coin = new THREE.Group();
        coin.name = `coin${i}`;
        const ox = (i % 2 === 0 ? -0.06 : 0.06) * (i > 0 ? 1 : 0);
        const oz = (i === 2 ? 0.05 : i === 3 ? -0.04 : 0);
        coin.position.set(ox, 0.11 + i * 0.22, oz);
        addMesh(coin, new THREE.CylinderGeometry(0.68, 0.68, 0.16, 36), M.accent2, { name: 'disc' });
        addMesh(coin, new THREE.TorusGeometry(0.66, 0.045, 14, 36), M.metal, { rot: [Math.PI / 2, 0, 0], pos: [0, 0.075, 0], name: 'rimTop' });
        addMesh(coin, new THREE.CylinderGeometry(0.42, 0.42, 0.175, 32), M.accent, { name: 'centerInlay' });
        g.add(coin);
      }
      const heroCoin = new THREE.Group();
      heroCoin.name = 'heroCoin';
      heroCoin.position.set(0.62, 0.62, 0.35);
      heroCoin.rotation.set(0.25, -0.35, 0.15);
      addMesh(heroCoin, new THREE.CylinderGeometry(0.46, 0.46, 0.11, 36), M.accent2, { rot: [Math.PI / 2, 0, 0] });
      addMesh(heroCoin, new THREE.TorusGeometry(0.44, 0.035, 12, 36), M.emissive);
      g.add(heroCoin);
      return g;
    },
  },
  {
    id: 'credit-card',
    name: 'Thẻ thanh toán 3D',
    category: 'finance',
    tags: ['thanh toán', 'thẻ', 'ngân hàng', 'trả góp', 'credit', 'card', 'payment', 'checkout', 'billing', 'stripe'],
    build(M) {
      const g = new THREE.Group();
      const card = new THREE.Group(); card.name = 'card';
      card.rotation.set(-0.22, 0.25, 0.06);
      addMesh(card, new RoundedBoxGeometry(2.2, 1.38, 0.1, 4, 0.12), M.accent, { name: 'body' });
      addMesh(card, new RoundedBoxGeometry(2.04, 0.22, 0.112, 2, 0.03), M.dark, { pos: [0, 0.36, 0], name: 'stripe' });
      addMesh(card, new RoundedBoxGeometry(0.36, 0.28, 0.125, 3, 0.05), M.accent2, { pos: [-0.66, -0.02, 0.01], name: 'chip' });
      addMesh(card, new RoundedBoxGeometry(0.9, 0.11, 0.12, 2, 0.03), M.primary, { pos: [-0.32, -0.38, 0.01], name: 'numberBar' });
      addMesh(card, new RoundedBoxGeometry(0.36, 0.2, 0.13, 3, 0.06), M.glass, { pos: [0.68, -0.36, 0.02], name: 'brandBadge' });
      g.add(card);
      return g;
    },
  },
  {
    id: 'shopping-cart',
    name: 'Giỏ hàng thương mại 3D',
    category: 'commerce',
    tags: ['mua sắm', 'giỏ hàng', 'thương mại', 'shopee', 'tiktok shop', 'affiliate', 'cart', 'ecommerce', 'shop', 'order'],
    build(M) {
      const g = new THREE.Group();
      const chassis = new THREE.Group(); chassis.name = 'chassis';
      addMesh(chassis, new RoundedBoxGeometry(1.55, 0.85, 1.05, 4, 0.12), M.primary, { pos: [0, 0.92, 0], name: 'basket' });
      addMesh(chassis, new RoundedBoxGeometry(1.62, 0.12, 1.12, 3, 0.04), M.accent, { pos: [0, 1.32, 0], name: 'rim' });
      for (let i = -1; i <= 1; i++) {
        addMesh(chassis, new RoundedBoxGeometry(1.2, 0.09, 1.09, 2, 0.02), M.metal, { pos: [0, 0.92 + i * 0.2, 0] });
      }
      addMesh(chassis, new RoundedBoxGeometry(1.35, 0.12, 0.86, 3, 0.04), M.metal, { pos: [0, 0.36, 0], name: 'baseFrame' });
      addMesh(chassis, new THREE.CylinderGeometry(0.055, 0.055, 0.45, 16), M.metal, { pos: [-0.82, 1.35, 0], rot: [0, 0, 0.55] });
      addMesh(chassis, new THREE.CylinderGeometry(0.075, 0.075, 0.96, 16), M.accent2, { pos: [-0.96, 1.54, 0], rot: [Math.PI / 2, 0, 0], name: 'handle' });
      const addWheel = (wx, wz, name) => {
        const w = new THREE.Group(); w.name = name; w.position.set(wx, 0.18, wz);
        addMesh(w, new THREE.CylinderGeometry(0.18, 0.18, 0.1, 24), M.dark, { rot: [Math.PI / 2, 0, 0] });
        addMesh(w, new THREE.CylinderGeometry(0.09, 0.09, 0.12, 18), M.metal, { rot: [Math.PI / 2, 0, 0] });
        chassis.add(w);
      };
      addWheel(-0.46, 0.38, 'wheelFL'); addWheel(0.48, 0.38, 'wheelFR');
      addWheel(-0.46, -0.38, 'wheelBL'); addWheel(0.48, -0.38, 'wheelBR');
      addMesh(chassis, new RoundedBoxGeometry(0.56, 0.52, 0.56, 3, 0.08), M.accent2, { pos: [0.16, 1.56, 0.06], rot: [0, 0.35, 0.08], name: 'package' });
      g.add(chassis);
      return g;
    },
  },
  {
    id: 'gift-box',
    name: 'Hộp quà ưu đãi 3D',
    category: 'commerce',
    tags: ['quà tặng', 'ưu đãi', 'khuyến mãi', 'sản phẩm', 'hộp', 'gói', 'gift', 'box', 'package', 'reward', 'bonus'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new RoundedBoxGeometry(1.42, 1.02, 1.42, 4, 0.14), M.accent, { pos: [0, 0.52, 0], name: 'box' });
      const lid = new THREE.Group(); lid.name = 'lid'; lid.position.set(0, 1.12, 0);
      addMesh(lid, new RoundedBoxGeometry(1.56, 0.28, 1.56, 4, 0.1), M.primary, { name: 'lidCap' });
      addMesh(lid, new RoundedBoxGeometry(0.28, 0.3, 1.59, 3, 0.04), M.accent2, { name: 'ribbonLidZ' });
      addMesh(lid, new RoundedBoxGeometry(1.59, 0.3, 0.28, 3, 0.04), M.accent2, { name: 'ribbonLidX' });
      const bow = new THREE.Group(); bow.name = 'bow'; bow.position.set(0, 0.26, 0);
      addMesh(bow, new THREE.TorusGeometry(0.24, 0.075, 16, 28), M.accent2, { pos: [-0.24, 0, 0], rot: [0.25, 0.4, 0.3] });
      addMesh(bow, new THREE.TorusGeometry(0.24, 0.075, 16, 28), M.accent2, { pos: [0.24, 0, 0], rot: [0.25, -0.4, -0.3] });
      addMesh(bow, new THREE.SphereGeometry(0.11, 18, 14), M.emissive);
      lid.add(bow);
      g.add(lid);
      addMesh(g, new RoundedBoxGeometry(0.28, 1.04, 1.45, 3, 0.04), M.accent2, { pos: [0, 0.52, 0], name: 'ribbonZ' });
      addMesh(g, new RoundedBoxGeometry(1.45, 1.04, 0.28, 3, 0.04), M.accent2, { pos: [0, 0.52, 0], name: 'ribbonX' });
      return g;
    },
  },
  {
    id: 'shield-check',
    name: 'Khiên bảo mật 3D',
    category: 'security',
    tags: ['bảo mật', 'an toàn', 'xác thực', 'tin cậy', 'chống', 'khiên', 'shield', 'security', 'trust', 'safe', 'verified'],
    build(M) {
      const g = new THREE.Group();
      const s = new THREE.Shape();
      s.moveTo(0, 1.08);
      s.quadraticCurveTo(0.55, 0.98, 0.88, 0.72);
      s.quadraticCurveTo(0.84, -0.25, 0, -1.04);
      s.quadraticCurveTo(-0.84, -0.25, -0.88, 0.72);
      s.quadraticCurveTo(-0.55, 0.98, 0, 1.08);
      addMesh(g, extrude(s, 0.22, 0.07), M.accent, { name: 'shield' });
      addMesh(g, extrude(s, 0.25, 0.04), M.primary, { scale: [0.8, 0.8, 1], pos: [0, 0.02, 0.02], name: 'innerPlate' });
      const check = new THREE.Group(); check.name = 'checkmark'; check.position.set(-0.04, -0.02, 0.19);
      addMesh(check, new RoundedBoxGeometry(0.42, 0.14, 0.1, 3, 0.04), M.accent2, { pos: [-0.14, -0.06, 0], rot: [0, 0, -0.78] });
      addMesh(check, new RoundedBoxGeometry(0.76, 0.14, 0.1, 3, 0.04), M.accent2, { pos: [0.16, 0.08, 0], rot: [0, 0, 0.78] });
      g.add(check);
      return g;
    },
  },
  {
    id: 'padlock',
    name: 'Ổ khóa bảo vệ 3D',
    category: 'security',
    tags: ['khóa', 'mật khẩu', 'riêng tư', 'mã hóa', 'lock', 'padlock', 'privacy', 'auth', 'encryption', 'key'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new RoundedBoxGeometry(1.36, 1.12, 0.56, 4, 0.16), M.primary, { pos: [0, 0.56, 0], name: 'body' });
      addMesh(g, new RoundedBoxGeometry(1.4, 0.22, 0.59, 3, 0.05), M.accent, { pos: [0, 0.88, 0], name: 'collar' });
      const shackleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.38, 1.04, 0),
        new THREE.Vector3(-0.38, 1.65, 0),
        new THREE.Vector3(0, 1.92, 0),
        new THREE.Vector3(0.38, 1.65, 0),
        new THREE.Vector3(0.38, 1.04, 0),
      ]);
      addMesh(g, new THREE.TubeGeometry(shackleCurve, 32, 0.11, 16, false), M.metal, { name: 'shackle' });
      const keyhole = new THREE.Group(); keyhole.name = 'keyhole'; keyhole.position.set(0, 0.52, 0.28);
      addMesh(keyhole, new THREE.CylinderGeometry(0.12, 0.12, 0.06, 20), M.emissive, { rot: [Math.PI / 2, 0, 0], pos: [0, 0.08, 0] });
      addMesh(keyhole, new RoundedBoxGeometry(0.11, 0.24, 0.06, 2, 0.02), M.emissive, { pos: [0, -0.06, 0] });
      g.add(keyhole);
      return g;
    },
  },
  {
    id: 'rocket',
    name: 'Tên lửa tăng tốc 3D',
    category: 'growth',
    tags: ['ra mắt', 'tăng tốc', 'phóng', 'nhanh', 'đột phá', 'rocket', 'launch', 'speed', 'boost', 'startup', 'growth'],
    build(M) {
      const g = new THREE.Group();
      const bodyPts = [
        new THREE.Vector2(0.24, 0.34),
        new THREE.Vector2(0.45, 0.62),
        new THREE.Vector2(0.5, 1.08),
        new THREE.Vector2(0.42, 1.52),
        new THREE.Vector2(0.2, 1.88),
        new THREE.Vector2(0.0, 2.1),
      ];
      addMesh(g, new THREE.LatheGeometry(bodyPts, 28), M.primary, { name: 'hull' });
      addMesh(g, new THREE.TorusGeometry(0.36, 0.032, 10, 28), M.accent, { pos: [0, 1.62, 0], rot: [Math.PI / 2, 0, 0], name: 'stripe' });
      addMesh(g, new THREE.SphereGeometry(0.22, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), M.accent, { pos: [0, 1.82, 0], scale: [1, 1.4, 1], name: 'noseCap' });
      addMesh(g, new THREE.TorusGeometry(0.21, 0.052, 12, 24), M.metal, { pos: [0, 1.18, 0.45], name: 'windowFrame' });
      addMesh(g, new THREE.SphereGeometry(0.18, 18, 14), M.glass, { pos: [0, 1.18, 0.41], scale: [1, 1, 0.5], name: 'window' });
      const fins = new THREE.Group(); fins.name = 'fins';
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0.42);
      finShape.quadraticCurveTo(0.48, 0.25, 0.54, -0.32);
      finShape.lineTo(0.38, -0.32);
      finShape.lineTo(0.08, 0.05);
      finShape.lineTo(0, 0.16);
      finShape.closePath();
      const finGeo = extrude(finShape, 0.06, 0.02);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        addMesh(fins, finGeo, M.accent, { pos: [Math.cos(a) * 0.34, 0.34, Math.sin(a) * 0.34], rot: [0, -a, 0] });
      }
      g.add(fins);
      addMesh(g, new THREE.CylinderGeometry(0.22, 0.29, 0.22, 22), M.dark, { pos: [0, 0.26, 0], name: 'nozzle' });
      const flame = new THREE.Group(); flame.name = 'flame'; flame.position.set(0, 0.14, 0);
      addMesh(flame, new THREE.ConeGeometry(0.18, 0.2, 18), M.emissive, { pos: [0, -0.02, 0], rot: [Math.PI, 0, 0] });
      g.add(flame);
      return g;
    },
  },
  {
    id: 'trophy',
    name: 'Cúp thành tựu 3D',
    category: 'growth',
    tags: ['thành công', 'chiến thắng', 'top', 'đứng đầu', 'xếp hạng', 'giải thưởng', 'trophy', 'award', 'winner', 'rank'],
    build(M) {
      const g = new THREE.Group();
      const cupPts = [
        new THREE.Vector2(0.0, 0.45),
        new THREE.Vector2(0.18, 0.48),
        new THREE.Vector2(0.14, 0.85),
        new THREE.Vector2(0.56, 1.1),
        new THREE.Vector2(0.68, 1.72),
        new THREE.Vector2(0.58, 1.72),
        new THREE.Vector2(0.48, 1.18),
        new THREE.Vector2(0.0, 1.0),
      ];
      addMesh(g, new THREE.LatheGeometry(cupPts, 32), M.accent2, { name: 'cup' });
      addMesh(g, new RoundedBoxGeometry(1.0, 0.28, 1.0, 4, 0.08), M.dark, { pos: [0, 0.14, 0], name: 'base' });
      addMesh(g, new RoundedBoxGeometry(0.76, 0.18, 0.76, 3, 0.05), M.primary, { pos: [0, 0.36, 0], name: 'plaque' });
      addMesh(g, new THREE.TorusGeometry(0.28, 0.065, 14, 24, Math.PI * 1.25), M.accent2, { pos: [-0.55, 1.38, 0], rot: [0, 0, Math.PI * 0.45], name: 'handleLeft' });
      addMesh(g, new THREE.TorusGeometry(0.28, 0.065, 14, 24, Math.PI * 1.25), M.accent2, { pos: [0.55, 1.38, 0], rot: [0, 0, -Math.PI * 0.7], name: 'handleRight' });
      addMesh(g, extrude(starShape(0.26, 0.11, 5), 0.08, 0.025), M.emissive, { pos: [0, 1.98, 0], name: 'star' });
      return g;
    },
  },
  {
    id: 'globe-network',
    name: 'Quả địa cầu kết nối 3D',
    category: 'network',
    tags: ['toàn cầu', 'thế giới', 'kết nối', 'mạng', 'internet', 'web', 'quốc gia', 'globe', 'world', 'network', 'global'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new THREE.CylinderGeometry(0.55, 0.72, 0.16, 28), M.dark, { pos: [0, 0.08, 0], name: 'stand' });
      const globe = new THREE.Group(); globe.name = 'globe'; globe.position.set(0, 1.15, 0);
      addMesh(globe, new THREE.SphereGeometry(0.74, 32, 24), M.accent, { name: 'sphere' });
      addMesh(globe, new THREE.TorusGeometry(0.95, 0.032, 12, 48), M.metal, { rot: [1.1, 0.4, 0], name: 'orbitA' });
      addMesh(globe, new THREE.TorusGeometry(1.06, 0.028, 12, 48), M.accent2, { rot: [-0.9, 0.6, 0.3], name: 'orbitB' });
      const nodes = new THREE.Group(); nodes.name = 'nodes';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addMesh(nodes, new THREE.SphereGeometry(0.085, 16, 12), M.emissive, { pos: [Math.cos(a) * 0.95, Math.sin(a) * 0.32, Math.sin(a) * 0.85] });
      }
      globe.add(nodes);
      g.add(globe);
      return g;
    },
  },
  {
    id: 'ai-core',
    name: 'Lõi trí tuệ nhân tạo 3D',
    category: 'tech',
    tags: ['ai', 'trí tuệ nhân tạo', 'agent', 'mô hình', 'llm', 'thông minh', 'tự động', 'brain', 'neural', 'core', 'gemini', 'claude'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new THREE.CylinderGeometry(0.62, 0.76, 0.14, 28), M.dark, { pos: [0, 0.07, 0], name: 'pedestal' });
      const coreGroup = new THREE.Group(); coreGroup.name = 'coreRig'; coreGroup.position.set(0, 1.15, 0);
      addMesh(coreGroup, new THREE.IcosahedronGeometry(0.44, 1), M.emissive, { name: 'core' });
      addMesh(coreGroup, new THREE.TorusGeometry(0.68, 0.045, 14, 42), M.metal, { rot: [Math.PI * 0.35, 0.2, 0], name: 'ring1' });
      addMesh(coreGroup, new THREE.TorusGeometry(0.84, 0.04, 14, 42), M.accent, { rot: [-Math.PI * 0.28, 0.8, 0], name: 'ring2' });
      addMesh(coreGroup, new THREE.TorusGeometry(0.98, 0.032, 12, 42), M.glass, { rot: [0.2, -0.5, 1.1], name: 'ring3' });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        addMesh(coreGroup, new RoundedBoxGeometry(0.18, 0.18, 0.18, 3, 0.05), M.primary, { pos: [Math.cos(a) * 0.92, Math.sin(a * 2) * 0.22, Math.sin(a) * 0.92], name: `node${i}` });
      }
      g.add(coreGroup);
      return g;
    },
  },
  {
    id: 'cloud-server',
    name: 'Hạ tầng đám mây 3D',
    category: 'tech',
    tags: ['đám mây', 'cloud', 'server', 'máy chủ', 'deploy', 'vercel', 'cloudflare', 'hosting', 'api', 'saas'],
    build(M) {
      const g = new THREE.Group();
      const blades = new THREE.Group(); blades.name = 'blades';
      for (let i = 0; i < 2; i++) {
        const y = 0.22 + i * 0.42;
        addMesh(blades, new RoundedBoxGeometry(1.48, 0.32, 1.02, 4, 0.08), M.dark, { pos: [0, y, 0], name: `blade${i}` });
        addMesh(blades, new RoundedBoxGeometry(1.1, 0.08, 1.05, 2, 0.02), M.metal, { pos: [-0.08, y, 0] });
        addMesh(blades, new THREE.SphereGeometry(0.055, 12, 10), M.emissive, { pos: [0.56, y, 0.52] });
      }
      g.add(blades);
      const cloud = new THREE.Group(); cloud.name = 'cloud'; cloud.position.set(0, 1.28, 0);
      addMesh(cloud, new RoundedBoxGeometry(1.5, 0.42, 0.72, 4, 0.2), M.primary);
      addMesh(cloud, new THREE.SphereGeometry(0.46, 24, 18), M.primary, { pos: [-0.36, 0.22, 0] });
      addMesh(cloud, new THREE.SphereGeometry(0.56, 24, 18), M.primary, { pos: [0.06, 0.34, 0] });
      addMesh(cloud, new THREE.SphereGeometry(0.42, 24, 18), M.primary, { pos: [0.46, 0.2, 0] });
      g.add(cloud);
      return g;
    },
  },
  {
    id: 'database',
    name: 'Cơ sở dữ liệu 3D',
    category: 'tech',
    tags: ['dữ liệu', 'database', 'lưu trữ', 'storage', 'sql', 'cache', 'bộ nhớ', 'data', 'kho', 'r2'],
    build(M) {
      const g = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const tier = new THREE.Group(); tier.name = `tier${i}`;
        const y = 0.26 + i * 0.56;
        addMesh(tier, new THREE.CylinderGeometry(0.78, 0.78, 0.38, 32), M.primary, { pos: [0, y, 0] });
        addMesh(tier, new THREE.TorusGeometry(0.76, 0.04, 12, 32), M.accent, { pos: [0, y + 0.16, 0], rot: [Math.PI / 2, 0, 0] });
        addMesh(tier, new THREE.CylinderGeometry(0.68, 0.68, 0.14, 28), M.dark, { pos: [0, y + 0.26, 0] });
        addMesh(tier, new THREE.SphereGeometry(0.06, 12, 10), M.emissive, { pos: [0.42, y, 0.66], name: `led${i}` });
        g.add(tier);
      }
      return g;
    },
  },
  {
    id: 'megaphone',
    name: 'Loa thông báo 3D',
    category: 'marketing',
    tags: ['marketing', 'quảng cáo', 'thông báo', 'truyền thông', 'chiến dịch', 'tin tức', 'loa', 'megaphone', 'campaign', 'ads'],
    build(M) {
      const g = new THREE.Group();
      const hornRig = new THREE.Group(); hornRig.name = 'horn'; hornRig.position.set(0, 1.05, 0); hornRig.rotation.set(0, -0.35, 0.18);
      const pts = [new THREE.Vector2(0.18, -0.7), new THREE.Vector2(0.24, -0.3), new THREE.Vector2(0.36, 0.2), new THREE.Vector2(0.68, 0.72), new THREE.Vector2(0.6, 0.72), new THREE.Vector2(0.28, 0.15)];
      addMesh(hornRig, new THREE.LatheGeometry(pts, 28), M.primary, { rot: [0, 0, -Math.PI / 2] });
      addMesh(hornRig, new THREE.TorusGeometry(0.66, 0.055, 14, 32), M.accent2, { pos: [0.72, 0, 0], rot: [0, Math.PI / 2, 0] });
      addMesh(hornRig, new RoundedBoxGeometry(0.38, 0.34, 0.34, 3, 0.08), M.accent, { pos: [-0.52, 0, 0] });
      addMesh(hornRig, new RoundedBoxGeometry(0.2, 0.56, 0.18, 3, 0.06), M.dark, { pos: [-0.25, -0.45, 0], rot: [0, 0, -0.22], name: 'handle' });
      const waves = new THREE.Group(); waves.name = 'waves'; waves.position.set(0.95, 0, 0);
      addMesh(waves, new THREE.TorusGeometry(0.32, 0.032, 10, 28, Math.PI * 0.8), M.emissive, { rot: [0, 0, -Math.PI * 0.4] });
      addMesh(waves, new THREE.TorusGeometry(0.54, 0.028, 10, 28, Math.PI * 0.8), M.emissive, { rot: [0, 0, -Math.PI * 0.4] });
      hornRig.add(waves);
      g.add(hornRig);
      return g;
    },
  },
  {
    id: 'target-arrow',
    name: 'Mục tiêu chính xác 3D',
    category: 'marketing',
    tags: ['mục tiêu', 'chính xác', 'tập trung', 'chuyển đổi', 'khách hàng', 'target', 'goal', 'focus', 'conversion', 'kpi'],
    build(M) {
      const g = new THREE.Group();
      const board = new THREE.Group(); board.name = 'board'; board.position.set(0, 1.05, 0); board.rotation.set(0, -0.25, 0);
      addMesh(board, new THREE.CylinderGeometry(0.92, 0.92, 0.14, 36), M.accent, { rot: [Math.PI / 2, 0, 0], name: 'outerRing' });
      addMesh(board, new THREE.CylinderGeometry(0.64, 0.64, 0.18, 32), M.primary, { rot: [Math.PI / 2, 0, 0], name: 'midRing' });
      addMesh(board, new THREE.CylinderGeometry(0.34, 0.34, 0.22, 28), M.accent2, { rot: [Math.PI / 2, 0, 0], name: 'bullseye' });
      const arrow = new THREE.Group(); arrow.name = 'arrow'; arrow.position.set(0.16, 0.16, 0.48); arrow.rotation.set(0.3, -0.35, 0);
      addMesh(arrow, new THREE.CylinderGeometry(0.045, 0.045, 1.05, 16), M.metal, { rot: [Math.PI / 2, 0, 0] });
      addMesh(arrow, new RoundedBoxGeometry(0.24, 0.04, 0.28, 2, 0.01), M.accent, { pos: [0, 0, 0.42] });
      addMesh(arrow, new RoundedBoxGeometry(0.04, 0.24, 0.28, 2, 0.01), M.accent, { pos: [0, 0, 0.42] });
      board.add(arrow);
      g.add(board);
      return g;
    },
  },
  {
    id: 'stopwatch',
    name: 'Đồng hồ tốc độ 3D',
    category: 'time',
    tags: ['thời gian', 'nhanh', 'tiết kiệm', 'tốc độ', 'phút', 'giây', 'đồng hồ', 'time', 'fast', 'speed', 'timer', 'latency'],
    build(M) {
      const g = new THREE.Group();
      const watch = new THREE.Group(); watch.name = 'watch'; watch.position.set(0, 1.02, 0); watch.rotation.set(-0.12, 0.2, 0);
      addMesh(watch, new THREE.CylinderGeometry(0.88, 0.88, 0.28, 36), M.metal, { rot: [Math.PI / 2, 0, 0], name: 'case' });
      addMesh(watch, new THREE.CylinderGeometry(0.74, 0.74, 0.3, 32), M.primary, { rot: [Math.PI / 2, 0, 0], name: 'dial' });
      addMesh(watch, new THREE.TorusGeometry(0.58, 0.045, 12, 32, Math.PI * 1.4), M.accent, { pos: [0, 0, 0.155], rot: [0, 0, Math.PI * 0.4], name: 'arc' });
      const hand = new THREE.Group(); hand.name = 'hand'; hand.position.set(0, 0, 0.17); hand.rotation.set(0, 0, -0.7);
      addMesh(hand, new RoundedBoxGeometry(0.075, 0.46, 0.05, 2, 0.02), M.accent2, { pos: [0, 0.18, 0] });
      addMesh(hand, new THREE.SphereGeometry(0.09, 14, 12), M.dark);
      watch.add(hand);
      addMesh(watch, new THREE.CylinderGeometry(0.14, 0.14, 0.22, 18), M.accent2, { pos: [0, 0.98, 0], name: 'crown' });
      addMesh(watch, new THREE.CylinderGeometry(0.08, 0.08, 0.18, 16), M.metal, { pos: [0.64, 0.72, 0], rot: [0, 0, -0.68], name: 'pusher' });
      g.add(watch);
      return g;
    },
  },
  {
    id: 'chart-pedestal',
    name: 'Biểu đồ tăng trưởng 3D',
    category: 'growth',
    tags: ['tăng trưởng', 'biểu đồ', 'thống kê', 'số liệu', 'báo cáo', 'doanh số', 'chart', 'growth', 'analytics', 'metrics', 'stats'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new RoundedBoxGeometry(1.9, 0.22, 1.15, 4, 0.07), M.dark, { pos: [0, 0.11, 0], name: 'base' });
      const heights = [0.55, 0.96, 1.44];
      const mats = [M.primary, M.accent, M.accent2];
      heights.forEach((bh, i) => {
        const bar = addMesh(g, new RoundedBoxGeometry(0.4, bh, 0.44, 4, 0.08), mats[i], { pos: [(i - 1) * 0.56, 0.2 + bh / 2, 0], name: `bar${i}` });
        if (i === 2) bar.name = 'bar2';
      });
      const trend = new THREE.Group(); trend.name = 'trendArrow'; trend.position.set(-0.08, 1.38, 0.34); trend.rotation.set(0, 0, 0.52);
      addMesh(trend, new RoundedBoxGeometry(1.32, 0.11, 0.1, 3, 0.03), M.emissive);
      addMesh(trend, new THREE.ConeGeometry(0.18, 0.34, 20), M.emissive, { pos: [0.72, 0, 0], rot: [0, 0, -Math.PI / 2] });
      g.add(trend);
      return g;
    },
  },
  {
    id: 'monitor-desk',
    name: 'Màn hình & Đèn kẹp 3D',
    category: 'tech',
    tags: ['màn hình', 'bàn làm việc', 'pc', 'máy tính', 'đèn màn hình', 'setup', 'desk', 'monitor', 'display', 'workspace', 'lightbar'],
    build(M) {
      const g = new THREE.Group();
      const stand = new THREE.Group(); stand.name = 'stand';
      addMesh(stand, new RoundedBoxGeometry(0.95, 0.08, 0.68, 3, 0.03), M.metal, { pos: [0, 0.04, 0] });
      addMesh(stand, new RoundedBoxGeometry(0.16, 0.72, 0.12, 3, 0.03), M.metal, { pos: [0, 0.4, -0.14], rot: [-0.08, 0, 0] });
      g.add(stand);
      const panel = new THREE.Group(); panel.name = 'panel'; panel.position.set(0, 1.05, 0.02);
      addMesh(panel, new RoundedBoxGeometry(2.24, 1.28, 0.1, 4, 0.05), M.dark, { name: 'bezel' });
      addMesh(panel, new RoundedBoxGeometry(2.08, 1.12, 0.04, 2, 0.02), M.primary, { pos: [0, 0.02, 0.042], name: 'screen' });
      addMesh(panel, new RoundedBoxGeometry(0.82, 0.42, 0.03, 2, 0.02), M.accent, { pos: [-0.48, 0.22, 0.06], name: 'cardUI' });
      addMesh(panel, new RoundedBoxGeometry(0.75, 0.14, 0.03, 2, 0.02), M.accent2, { pos: [0.46, 0.34, 0.06] });
      addMesh(panel, new RoundedBoxGeometry(0.75, 0.45, 0.03, 2, 0.02), M.glass, { pos: [0.46, -0.08, 0.06] });
      g.add(panel);
      const lightbar = new THREE.Group(); lightbar.name = 'lightbar'; lightbar.position.set(0, 1.72, 0.1);
      addMesh(lightbar, new THREE.CylinderGeometry(0.055, 0.055, 1.65, 18), M.dark, { rot: [0, 0, Math.PI / 2], name: 'tube' });
      addMesh(lightbar, new RoundedBoxGeometry(0.2, 0.12, 0.22, 2, 0.03), M.metal, { pos: [0, -0.04, -0.08], name: 'clamp' });
      addMesh(lightbar, new RoundedBoxGeometry(1.52, 0.035, 0.05, 2, 0.01), M.emissive, { pos: [0, -0.048, 0.02], name: 'glowStrip' });
      g.add(lightbar);
      return g;
    },
  },
  {
    id: 'headphones',
    name: 'Tai nghe Studio 3D',
    category: 'product',
    tags: ['tai nghe', 'âm thanh', 'nhạc', 'podcast', 'audio', 'headphones', 'music', 'sound', 'creator', 'studio'],
    build(M) {
      const g = new THREE.Group();
      const stand = new THREE.Group(); stand.name = 'stand';
      addMesh(stand, new THREE.CylinderGeometry(0.55, 0.62, 0.08, 28), M.dark, { pos: [0, 0.04, 0] });
      addMesh(stand, new THREE.CylinderGeometry(0.045, 0.05, 1.68, 16), M.metal, { pos: [0, 0.92, -0.14] });
      addMesh(stand, new RoundedBoxGeometry(0.38, 0.07, 0.18, 3, 0.03), M.metal, { pos: [0, 1.76, -0.06] });
      g.add(stand);
      const bandPts = [];
      for (let i = 0; i <= 16; i++) {
        const a = Math.PI * (0.1 + (i / 16) * 0.8);
        bandPts.push(new THREE.Vector3(Math.cos(a) * 0.62, 1.18 + Math.sin(a) * 0.66, 0.04));
      }
      addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bandPts), 28, 0.075, 12, false), M.primary, { name: 'headband' });
      for (const [side, x] of [['cupLeft', -0.64], ['cupRight', 0.64]]) {
        const cup = new THREE.Group(); cup.name = side; cup.position.set(x, 0.94, 0.04);
        addMesh(cup, new THREE.CylinderGeometry(0.28, 0.28, 0.14, 24), M.primary, { rot: [0, 0, Math.PI / 2], pos: [side === 'cupLeft' ? -0.05 : 0.05, 0, 0] });
        addMesh(cup, new THREE.TorusGeometry(0.24, 0.065, 12, 24), M.dark, { rot: [0, Math.PI / 2, 0], pos: [side === 'cupLeft' ? 0.04 : -0.04, 0, 0] });
        addMesh(cup, new THREE.TorusGeometry(0.21, 0.025, 10, 24), M.accent, { rot: [0, Math.PI / 2, 0], pos: [side === 'cupLeft' ? -0.12 : 0.12, 0, 0] });
        g.add(cup);
      }
      return g;
    },
  },
  {
    id: 'camera-lens',
    name: 'Máy ảnh & Ống kính 3D',
    category: 'product',
    tags: ['máy ảnh', 'quay phim', 'ống kính', 'hình ảnh', 'video', 'camera', 'lens', 'photo', 'vision', 'cinema'],
    build(M) {
      const g = new THREE.Group();
      const body = new THREE.Group(); body.name = 'body';
      addMesh(body, new RoundedBoxGeometry(1.75, 1.05, 0.62, 4, 0.11), M.dark, { pos: [0, 0.56, -0.12] });
      addMesh(body, new RoundedBoxGeometry(0.46, 0.88, 0.72, 3, 0.12), M.primary, { pos: [-0.62, 0.52, -0.02], name: 'grip' });
      addMesh(body, new RoundedBoxGeometry(0.68, 0.26, 0.5, 3, 0.06), M.metal, { pos: [0, 1.15, -0.14], name: 'viewfinder' });
      addMesh(body, new THREE.CylinderGeometry(0.11, 0.11, 0.08, 18), M.accent2, { pos: [-0.62, 1.05, 0.05], name: 'shutter' });
      g.add(body);
      const barrel = new THREE.Group(); barrel.name = 'barrel'; barrel.position.set(0.08, 0.56, 0.36);
      addMesh(barrel, new THREE.CylinderGeometry(0.42, 0.44, 0.48, 28), M.metal, { rot: [Math.PI / 2, 0, 0] });
      addMesh(barrel, new THREE.CylinderGeometry(0.45, 0.45, 0.14, 28), M.dark, { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 0.08] });
      addMesh(barrel, new THREE.TorusGeometry(0.42, 0.025, 10, 28), M.accent, { pos: [0, 0, 0.22] });
      addMesh(barrel, new THREE.SphereGeometry(0.32, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), M.glass, { pos: [0, 0, 0.12], rot: [Math.PI / 2, 0, 0], name: 'lensGlass' });
      addMesh(barrel, new THREE.TorusGeometry(0.18, 0.02, 8, 24), M.emissive, { pos: [0, 0, 0.16] });
      g.add(barrel);
      return g;
    },
  },
  {
    id: 'microphone',
    name: 'Micro Thu Âm 3D',
    category: 'marketing',
    tags: ['giọng nói', 'thu âm', 'thuyết minh', 'podcast', 'livestream', 'mic', 'microphone', 'voice', 'tts', 'creator'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new THREE.CylinderGeometry(0.56, 0.64, 0.1, 28), M.dark, { pos: [0, 0.05, 0], name: 'base' });
      const yoke = new THREE.Group(); yoke.name = 'yoke';
      addMesh(yoke, new THREE.CylinderGeometry(0.055, 0.055, 0.24, 14), M.metal, { pos: [0, 0.22, 0] });
      const armCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.42, 1.05, 0),
        new THREE.Vector3(-0.42, 0.42, 0),
        new THREE.Vector3(0, 0.34, 0),
        new THREE.Vector3(0.42, 0.42, 0),
        new THREE.Vector3(0.42, 1.05, 0),
      ]);
      addMesh(yoke, new THREE.TubeGeometry(armCurve, 24, 0.045, 12, false), M.metal);
      g.add(yoke);
      const mic = new THREE.Group(); mic.name = 'body'; mic.position.set(0, 1.12, 0);
      addMesh(mic, new THREE.CylinderGeometry(0.28, 0.28, 0.56, 26), M.primary, { pos: [0, -0.14, 0] });
      addMesh(mic, new THREE.TorusGeometry(0.285, 0.025, 10, 28), M.emissive, { pos: [0, 0.14, 0], rot: [Math.PI / 2, 0, 0], name: 'ringLed' });
      addMesh(mic, new THREE.CylinderGeometry(0.27, 0.28, 0.36, 26), M.dark, { pos: [0, 0.32, 0], name: 'grille' });
      addMesh(mic, new THREE.SphereGeometry(0.27, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), M.metal, { pos: [0, 0.5, 0] });
      g.add(mic);
      return g;
    },
  },
  {
    id: 'crown-emblem',
    name: 'Vương miện Đỉnh cao 3D',
    category: 'growth',
    tags: ['vua', 'vương miện', 'quyền lực', 'đế chế', 'thống trị', 'vip', 'crown', 'king', 'empire', 'luxury', 'top'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new THREE.CylinderGeometry(0.84, 0.9, 0.22, 32), M.dark, { pos: [0, 0.11, 0], name: 'base' });
      addMesh(g, new THREE.CylinderGeometry(0.76, 0.72, 0.28, 28), M.accent2, { pos: [0, 0.36, 0], name: 'band' });
      const peaks = new THREE.Group(); peaks.name = 'peaks';
      const gems = new THREE.Group(); gems.name = 'gems';
      const nPts = 6;
      for (let i = 0; i < nPts; i++) {
        const a = (i / nPts) * Math.PI * 2;
        const r = 0.68, x = Math.cos(a) * r, z = Math.sin(a) * r;
        addMesh(peaks, new THREE.ConeGeometry(0.2, 0.64, 6), M.accent2, { pos: [x, 0.8, z], rot: [Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16] });
        addMesh(gems, new THREE.SphereGeometry(0.095, 14, 12), M.emissive, { pos: [Math.cos(a) * (r + 0.08), 1.15, Math.sin(a) * (r + 0.08)] });
      }
      addMesh(gems, new THREE.OctahedronGeometry(0.14, 0), M.accent, { pos: [0, 0.38, 0.75] });
      g.add(peaks, gems);
      return g;
    },
  },
  {
    id: 'tactical-helmet',
    name: 'Mũ sắt Chiến trường 3D',
    category: 'history',
    tags: ['chiến tranh', 'quân sự', 'người lính', 'mũ sắt', 'thế chiến', 'chiến trường', 'lịch sử', 'helmet', 'soldier', 'military', 'tactical'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new RoundedBoxGeometry(1.42, 0.14, 1.42, 3, 0.04), M.dark, { pos: [0, 0.07, 0], name: 'plinth' });
      const helm = new THREE.Group(); helm.name = 'helmet'; helm.position.set(0, 0.14, 0); helm.rotation.set(-0.08, 0.25, 0);
      const pts = [
        new THREE.Vector2(0.76, 0.02),
        new THREE.Vector2(0.68, 0.1),
        new THREE.Vector2(0.66, 0.42),
        new THREE.Vector2(0.54, 0.72),
        new THREE.Vector2(0.28, 0.88),
        new THREE.Vector2(0.0, 0.92),
      ];
      addMesh(helm, new THREE.LatheGeometry(pts, 28), M.accent, { name: 'dome' });
      addMesh(helm, new THREE.TorusGeometry(0.69, 0.032, 10, 28), M.metal, { pos: [0, 0.16, 0], rot: [Math.PI / 2, 0, 0], name: 'rim' });
      addMesh(helm, new RoundedBoxGeometry(0.18, 0.22, 0.04, 2, 0.02), M.accent2, { pos: [0, 0.48, 0.65], rot: [-0.25, 0, 0], name: 'insignia' });
      const strapPts = [new THREE.Vector3(-0.62, 0.06, 0.05), new THREE.Vector3(-0.46, -0.02, 0.35), new THREE.Vector3(0.46, -0.02, 0.35), new THREE.Vector3(0.62, 0.06, 0.05)];
      addMesh(helm, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapPts), 16, 0.03, 8, false), M.primary, { name: 'strap' });
      g.add(helm);
      return g;
    },
  },
  {
    id: 'treasure-chest',
    name: 'Rương Kho báu 3D',
    category: 'finance',
    tags: ['kho báu', 'phần thưởng', 'rương', 'tích lũy', 'tài sản', 'mở khóa', 'chest', 'treasure', 'loot', 'vault', 'bonus'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new RoundedBoxGeometry(1.56, 0.74, 1.04, 3, 0.06), M.primary, { pos: [0, 0.37, 0], name: 'box' });
      for (const sx of [-0.62, 0.62]) {
        addMesh(g, new RoundedBoxGeometry(0.12, 0.77, 1.07, 2, 0.02), M.metal, { pos: [sx, 0.37, 0] });
      }
      addMesh(g, new RoundedBoxGeometry(0.24, 0.26, 0.1, 2, 0.03), M.accent2, { pos: [0, 0.58, 0.54], name: 'lock' });
      const coins = new THREE.Group(); coins.name = 'coins';
      for (let i = -2; i <= 2; i++) {
        addMesh(coins, new THREE.CylinderGeometry(0.16, 0.16, 0.14, 18), M.accent2, { pos: [i * 0.24, 0.76, (i % 2) * 0.1] });
      }
      addMesh(coins, new THREE.OctahedronGeometry(0.22, 0), M.emissive, { pos: [0, 0.9, 0.05], name: 'gem' });
      g.add(coins);
      const lid = new THREE.Group(); lid.name = 'lid'; lid.position.set(0, 0.74, -0.48); lid.rotation.x = -0.58;
      addMesh(lid, new RoundedBoxGeometry(1.6, 0.34, 1.06, 3, 0.12), M.accent, { pos: [0, 0.16, 0.48] });
      g.add(lid);
      return g;
    },
  },
  {
    id: 'lightning-bolt',
    name: 'Tia chớp Năng lượng 3D',
    category: 'growth',
    tags: ['năng lượng', 'điện', 'tia chớp', 'tức thì', 'siêu tốc', 'công suất', 'lightning', 'energy', 'power', 'flash', 'instant', 'fast'],
    build(M) {
      const g = new THREE.Group();
      addMesh(g, new THREE.CylinderGeometry(0.68, 0.78, 0.16, 8), M.dark, { pos: [0, 0.08, 0], name: 'pedestal' });
      addMesh(g, new THREE.TorusGeometry(0.92, 0.045, 12, 36), M.accent, { pos: [0, 1.08, 0], rot: [0.35, 0.3, 0], name: 'ring' });
      const s = new THREE.Shape();
      s.moveTo(0.12, 0.92); s.lineTo(-0.42, 0.08); s.lineTo(0.02, 0.08);
      s.lineTo(-0.18, -0.88); s.lineTo(0.46, 0.06); s.lineTo(0.02, 0.06); s.closePath();
      addMesh(g, extrude(s, 0.18, 0.04), M.emissive, { pos: [0, 1.08, 0], name: 'bolt' });
      return g;
    },
  },
];

fs.mkdirSync(OUT_DIR, { recursive: true });
const exporter = new GLTFExporter();
const materials = makeMaterials();
const entries = [];

for (const item of BUILDERS) {
  const scene = new THREE.Scene();
  const group = item.build(materials);
  group.name = item.id;
  scene.add(group);
  const glb = await exporter.parseAsync(scene, { binary: true });
  const buf = Buffer.from(glb);
  const file = `${item.id}.glb`;
  fs.writeFileSync(path.join(OUT_DIR, file), buf);
  entries.push({
    id: item.id,
    file,
    name: item.name,
    category: item.category,
    tags: item.tags,
    bytes: buf.length,
    recolor: true,
    license: 'CC0-1.0',
    source: 'Delyai Studio Built-in CC0',
  });
}

fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify({ version: 1, models: entries }, null, 2) + '\n');
const totalKb = (entries.reduce((s, e) => s + e.bytes, 0) / 1024).toFixed(1);
console.log(`Built ${entries.length} built-in CC0 .glb models into assets/models/ (${totalKb} KB total).`);
