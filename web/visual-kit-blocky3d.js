import { buildPackProp, resolvePackPropKind } from './visual-kit-blocky3d-pack.js';

// General-purpose 3D Blocky / Stylized Character Story kit (Roblox R6 proportions, expressive CanvasTexture faces,
// hair/outfit presets including Gold Armor, story props including mansion/gate/sportsCar/rustyBike/cake/padlock,
// off-face Holo Console, and deterministic 3D voxel dissolve).

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (!Number.isFinite(v) ? a : v < a ? a : v > b ? b : v);
const lerp = (a, b, p) => a + (b - a) * p;
const easeOut = p => 1 - Math.pow(1 - clamp(p), 3);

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

export function createBlocky3DKit(V, theme) {
  const T = V.THREE;
  const markUsed = () => { V.used('three'); V.used('kit:blocky3d'); };
  const cache = (kind, key, build) => {
    if (typeof key !== 'string' || !key) throw new Error('Blocky3D kit needs a stable nonempty key');
    return V.object('kit:blocky3d:' + kind + ':' + key, () => build());
  };

  function clampAlbedoHex(hex, maxLum = 0.76) {
    const col = new T.Color(hex || '#cbd5e1');
    const lum = 0.299 * col.r + 0.587 * col.g + 0.114 * col.b;
    if (lum > maxLum && lum > 1e-5) {
      const s = maxLum / lum;
      col.setRGB(col.r * s, col.g * s, col.b * s);
    }
    return '#' + col.getHexString();
  }

  function bevelBoxGeo(w, h, d, r = 0.04) {
    const k = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${r.toFixed(3)}`;
    return cache('geo:bevel', k, () => {
      const RBox = V.addons?.RoundedBoxGeometry;
      if (RBox) return new RBox(w, h, d, 3, Math.min(r, w * 0.25, h * 0.25, d * 0.25));
      return new T.BoxGeometry(w, h, d);
    });
  }

  function faceTexture(expr = 'neutral', skin = '#fcd5b5') {
    const e = String(expr || 'neutral').toLowerCase();
    const sk = clampAlbedoHex(String(skin || '#fcd5b5'), 0.82);
    return V.texture(`kit:blocky3d:face:${e}:${sk}`, (c, w, h) => {
      if (e === 'hollow') {
        c.fillStyle = '#101724';
        c.fillRect(0, 0, w, h);
        const cx = w * 0.5, eyeY = h * 0.44, sep = w * 0.19;
        for (const side of [-1, 1]) {
          const ex = cx + side * sep;
          c.fillStyle = '#04070d';
          c.beginPath();
          c.ellipse(ex, eyeY, w * 0.09, h * 0.115, 0, 0, TAU);
          c.fill();
          c.fillStyle = '#e2e8f0';
          c.beginPath();
          c.arc(ex, eyeY, w * 0.022, 0, TAU);
          c.fill();
        }
        return;
      }
      c.fillStyle = sk;
      c.fillRect(0, 0, w, h);
      const cx = w * 0.5, eyeY = h * 0.44, sep = w * 0.19;
      c.lineCap = 'round';
      c.lineJoin = 'round';

      // Subtle warm cheeks
      c.fillStyle = e === 'cold' ? 'rgba(56, 189, 248, 0.22)' : 'rgba(244, 63, 94, 0.16)';
      for (const s of [-1, 1]) {
        c.beginPath();
        c.ellipse(cx + s * sep * 1.25, eyeY + h * 0.12, w * 0.08, h * 0.04, 0, 0, TAU);
        c.fill();
      }

      const drawEye = (ex, ey, mode = 'normal') => {
        c.save();
        if (mode === 'happy') {
          c.strokeStyle = '#111827';
          c.lineWidth = w * 0.036;
          c.beginPath();
          c.arc(ex, ey + h * 0.02, w * 0.08, Math.PI * 1.15, Math.PI * 1.85);
          c.stroke();
        } else if (mode === 'shocked') {
          c.fillStyle = '#ffffff';
          c.strokeStyle = '#111827';
          c.lineWidth = w * 0.025;
          c.beginPath(); c.ellipse(ex, ey, w * 0.095, h * 0.11, 0, 0, TAU); c.fill(); c.stroke();
          c.fillStyle = '#0f172a';
          c.beginPath(); c.arc(ex, ey, w * 0.036, 0, TAU); c.fill();
        } else if (mode === 'crying') {
          c.fillStyle = '#38bdf8';
          c.fillRect(ex - w * 0.045, ey + h * 0.02, w * 0.09, h * 0.22);
          c.strokeStyle = '#111827';
          c.lineWidth = w * 0.035;
          c.beginPath();
          c.moveTo(ex - w * 0.07, ey - h * 0.04);
          c.lineTo(ex + w * 0.06, ey + h * 0.01);
          c.lineTo(ex - w * 0.07, ey + h * 0.06);
          c.stroke();
        } else {
          // Crisp stylized Roblox/anime glossy oval eye
          const eh = mode === 'cold' ? h * 0.065 : mode === 'smug' ? h * 0.085 : h * 0.105;
          c.fillStyle = '#0f172a';
          c.beginPath();
          c.ellipse(ex, ey, w * 0.075, eh, 0, 0, TAU);
          c.fill();
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.arc(ex - w * 0.024, ey - eh * 0.3, w * 0.024, 0, TAU);
          c.fill();
          c.beginPath();
          c.arc(ex + w * 0.022, ey + eh * 0.28, w * 0.012, 0, TAU);
          c.fill();
        }
        c.restore();
      };

      const drawBrow = (ex, ey, side, mode) => {
        c.save();
        c.strokeStyle = '#1e293b';
        c.lineWidth = w * 0.03;
        c.beginPath();
        if (mode === 'sad' || mode === 'crying') {
          c.moveTo(ex - side * w * 0.08, ey - h * 0.12);
          c.lineTo(ex + side * w * 0.07, ey - h * 0.17);
        } else if (mode === 'angry' || mode === 'smug') {
          c.moveTo(ex - side * w * 0.085, ey - h * 0.16);
          c.lineTo(ex + side * w * 0.07, ey - h * 0.10);
        } else if (mode === 'cold') {
          c.moveTo(ex - w * 0.08, ey - h * 0.11);
          c.lineTo(ex + w * 0.08, ey - h * 0.11);
        } else if (mode === 'shocked') {
          c.arc(ex, ey - h * 0.14, w * 0.08, Math.PI * 1.15, Math.PI * 1.85);
        } else {
          c.moveTo(ex - w * 0.07, ey - h * 0.14);
          c.lineTo(ex + w * 0.07, ey - h * 0.14);
        }
        c.stroke();
        c.restore();
      };

      for (const side of [-1, 1]) {
        const ex = cx + side * sep;
        drawEye(ex, eyeY, e);
        drawBrow(ex, eyeY, side, e);
      }

      // Expressive mouth
      c.strokeStyle = '#111827';
      c.lineWidth = w * 0.032;
      const my = h * 0.69;
      if (e === 'happy') {
        c.fillStyle = '#991b1b';
        c.beginPath();
        c.arc(cx, my - h * 0.03, w * 0.14, 0, Math.PI);
        c.closePath();
        c.fill(); c.stroke();
      } else if (e === 'smug') {
        c.beginPath();
        c.moveTo(cx - w * 0.11, my + h * 0.02);
        c.quadraticCurveTo(cx + w * 0.04, my + h * 0.04, cx + w * 0.14, my - h * 0.04);
        c.stroke();
      } else if (e === 'sad' || e === 'crying') {
        c.beginPath();
        c.arc(cx, my + h * 0.08, w * 0.11, Math.PI * 1.2, Math.PI * 1.8);
        c.stroke();
      } else if (e === 'shocked') {
        c.fillStyle = '#7f1d1d';
        c.beginPath();
        c.ellipse(cx, my + h * 0.01, w * 0.075, h * 0.095, 0, 0, TAU);
        c.fill(); c.stroke();
      } else if (e === 'angry') {
        c.fillStyle = '#ffffff';
        c.fillRect(cx - w * 0.13, my - h * 0.04, w * 0.26, h * 0.08);
        c.strokeRect(cx - w * 0.13, my - h * 0.04, w * 0.26, h * 0.08);
      } else if (e === 'cold') {
        c.beginPath();
        c.moveTo(cx - w * 0.1, my + h * 0.01);
        c.lineTo(cx + w * 0.1, my + h * 0.01);
        c.stroke();
      } else {
        c.beginPath();
        c.arc(cx, my - h * 0.02, w * 0.1, 0.15 * Math.PI, 0.85 * Math.PI);
        c.stroke();
      }
    }, { width: 256, height: 256 });
  }

  function shirtTexture(outfit = 'casual', primary = '#2563eb', secondary = '#f43f5e') {
    const o = String(outfit || 'casual').toLowerCase();
    return V.texture(`kit:blocky3d:shirt:${o}:${primary}:${secondary}`, (c, w, h) => {
      if (o === 'goldarmor') {
        const gr = c.createLinearGradient(0, 0, w, h);
        gr.addColorStop(0, '#facc15');
        gr.addColorStop(0.5, '#eab308');
        gr.addColorStop(1, '#ca8a04');
        c.fillStyle = gr;
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#92400e';
        c.lineWidth = 8;
        c.strokeRect(14, 14, w - 28, h - 28);
        c.fillStyle = '#fef08a';
        c.beginPath();
        c.moveTo(w * 0.5, h * 0.22);
        c.lineTo(w * 0.68, h * 0.42);
        c.lineTo(w * 0.5, h * 0.68);
        c.lineTo(w * 0.32, h * 0.42);
        c.closePath();
        c.fill();
        return;
      }
      if (o === 'luxury') {
        c.fillStyle = primary;
        c.fillRect(0, 0, w, h);
        // Inner silk blouse V + gold chain necklace
        c.fillStyle = '#e2d6da';
        c.beginPath();
        c.moveTo(w * 0.32, 0); c.lineTo(w * 0.68, 0); c.lineTo(w * 0.5, h * 0.48); c.closePath();
        c.fill();
        c.strokeStyle = '#facc15';
        c.lineWidth = 10;
        c.beginPath();
        c.arc(w * 0.5, h * 0.08, w * 0.19, 0.1 * Math.PI, 0.9 * Math.PI);
        c.stroke();
        c.fillStyle = '#facc15';
        for (const bx of [w * 0.44, w * 0.56]) {
          c.beginPath(); c.arc(bx, h * 0.62, 10, 0, TAU); c.fill();
          c.beginPath(); c.arc(bx, h * 0.80, 10, 0, TAU); c.fill();
        }
        return;
      }
      if (o === 'prison') {
        c.fillStyle = '#cfd7e3';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#334155';
        for (let y = 0; y < h; y += 44) c.fillRect(0, y, w, 20);
        return;
      }
      if (o === 'guard') {
        c.fillStyle = '#1e3a8a';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#0f172a';
        c.fillRect(w * 0.45, h * 0.1, w * 0.1, h * 0.78);
        c.fillStyle = '#facc15';
        c.beginPath(); c.arc(w * 0.72, h * 0.34, 20, 0, TAU); c.fill();
        return;
      }
      if (o === 'office') {
        c.fillStyle = primary;
        c.fillRect(0, 0, w, h);
        // Collared dress shirt V-panel
        c.fillStyle = '#cfd7e3';
        c.beginPath();
        c.moveTo(w * 0.32, 0); c.lineTo(w * 0.68, 0); c.lineTo(w * 0.5, h * 0.52); c.closePath();
        c.fill();
        // Necktie
        const tieCol = secondary || '#1e293b';
        c.fillStyle = tieCol;
        c.beginPath();
        c.moveTo(w * 0.46, 0);
        c.lineTo(w * 0.54, 0);
        c.lineTo(w * 0.55, h * 0.44);
        c.lineTo(w * 0.50, h * 0.56);
        c.lineTo(w * 0.45, h * 0.44);
        c.closePath();
        c.fill();
        // Crisp lapel lines + subtle pocket square
        c.strokeStyle = 'rgba(15, 23, 42, 0.35)';
        c.lineWidth = 6;
        c.beginPath();
        c.moveTo(w * 0.28, 0); c.lineTo(w * 0.48, h * 0.52);
        c.moveTo(w * 0.72, 0); c.lineTo(w * 0.52, h * 0.52);
        c.stroke();
        c.fillStyle = '#cbd5e1';
        c.fillRect(w * 0.68, h * 0.34, w * 0.12, h * 0.05);
        return;
      }
      if (o === 'shadow') {
        c.fillStyle = '#0e141f';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#070b12';
        c.lineWidth = 6;
        c.strokeRect(18, 18, w - 36, h - 36);
        return;
      }
      // 'casual' (Bacon Hair signature open jacket over tee)
      c.fillStyle = primary;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#cfd7e3';
      c.fillRect(w * 0.31, 0, w * 0.38, h);
      c.fillStyle = '#0f172a';
      for (let sy = 16; sy < h; sy += 36) c.fillRect(w * 0.31, sy, w * 0.38, 14);
      // Collar trim
      c.fillStyle = secondary;
      c.fillRect(w * 0.29, 0, w * 0.04, h);
      c.fillRect(w * 0.67, 0, w * 0.04, h);
    }, { width: 256, height: 256 });
  }

  /**
   * Articulated Roblox R6-style 3D character actor with expressive CanvasTexture face & swappable outfit.
   * Feet strictly touch y = 0; total standing height ~2.05 units.
   */
  function blockyActor(key, spec = {}) {
    markUsed();
    V.used('kit:blocky3d:actor');
    const actor = cache('actor', key, () => {
      const g = new T.Group();
      g.userData.isHeroActor = true;
      const c = theme(spec);
      const skin = clampAlbedoHex(spec.skinColor || '#fcd5b5', 0.82);
      const hairStyle = String(spec.hair || 'bacon').toLowerCase();
      const hairCol = spec.hairColor || (hairStyle === 'long' ? '#92400e' : hairStyle === 'spiky' ? '#1e293b' : '#7c4a2d');
      const initOutfit = String(spec.outfit || 'casual').toLowerCase();
      const primary = clampAlbedoHex(
        spec.primaryColor || (initOutfit === 'luxury' ? '#db2777' : initOutfit === 'shadow' ? '#0e141f' : '#2563eb'),
        0.74,
      );
      const secondary = spec.secondaryColor || c.accent2 || '#1e293b';
      const pantsCol = clampAlbedoHex(
        spec.pantsColor || (initOutfit === 'luxury' ? '#cfd7e3' : initOutfit === 'shadow' ? '#0b1019' : '#1e293b'),
        0.74,
      );
      const rawInitFace = String(spec.face || (initOutfit === 'shadow' ? 'hollow' : 'neutral')).toLowerCase();
      const initFace = (rawInitFace === 'hollow' && initOutfit !== 'shadow') ? 'tired' : rawInitFace;

      const body = new T.Group();
      body.name = 'actorBody';
      g.add(body);

      const isInitShadow = initOutfit === 'shadow';
      const skinMat = new T.MeshStandardMaterial({ color: isInitShadow ? '#101724' : skin, roughness: isInitShadow ? 0.86 : 0.65, metalness: 0.02, envMapIntensity: isInitShadow ? 0.22 : 0.6 });
      const pantsMat = new T.MeshStandardMaterial({ color: pantsCol, roughness: 0.78, metalness: 0.05, envMapIntensity: isInitShadow ? 0.22 : 0.55 });
      const shoeMat = new T.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7, metalness: 0.05 });
      const hairMat = new T.MeshStandardMaterial({ color: isInitShadow ? '#090d16' : hairCol, roughness: 0.58, metalness: 0.08, envMapIntensity: isInitShadow ? 0.22 : 0.65 });
      const armorMat = new T.MeshPhysicalMaterial({
        color: '#facc15', metalness: 0.58, roughness: 0.30, clearcoat: 0.35, clearcoatRoughness: 0.22,
        emissive: '#b45309', emissiveIntensity: 0.24, envMapIntensity: 0.85,
      });
      const chestGemMat = new T.MeshStandardMaterial({
        color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 0.85, roughness: 0.25,
      });

      const torsoMat = new T.MeshStandardMaterial({ color: primary, roughness: 0.72, metalness: 0.04, envMapIntensity: 0.38 });
      const shirtDecalMat = new T.MeshStandardMaterial({
        map: shirtTexture(initOutfit, primary, secondary), roughness: 0.74, metalness: 0.04, envMapIntensity: 0.35,
        polygonOffset: true, polygonOffsetFactor: -1,
      });
      const sleeveMat = new T.MeshStandardMaterial({ color: primary, roughness: 0.72, metalness: 0.04, envMapIntensity: 0.38 });

      // Legs (hip at y = 0.72 -> bottom at y = 0)
      const makeLeg = (px) => {
        const pv = new T.Group();
        pv.position.set(px, 0.72, 0);
        const leg = new T.Mesh(bevelBoxGeo(0.36, 0.62, 0.38, 0.035), pantsMat);
        leg.position.set(0, -0.31, 0); leg.castShadow = true; leg.receiveShadow = true;
        const shoe = new T.Mesh(bevelBoxGeo(0.37, 0.14, 0.43, 0.03), shoeMat);
        shoe.position.set(0, -0.65, 0.02); shoe.castShadow = true; shoe.receiveShadow = true;
        pv.add(leg, shoe);
        body.add(pv);
        return { pv, leg, shoe };
      };
      const leftLeg = makeLeg(-0.20);
      const rightLeg = makeLeg(0.20);

      // Torso (centered y = 1.10, size 0.78 x 0.76 x 0.42)
      const torsoMesh = new T.Mesh(bevelBoxGeo(0.78, 0.76, 0.42, 0.045), torsoMat);
      torsoMesh.position.set(0, 1.10, 0);
      torsoMesh.castShadow = true; torsoMesh.receiveShadow = true;
      const shirtFront = new T.Mesh(new T.PlaneGeometry(0.70, 0.68), shirtDecalMat);
      shirtFront.position.set(0, 1.10, 0.214);
      body.add(torsoMesh, shirtFront);

      // Gold armor breastplate (visible when outfit === 'goldarmor')
      const armorChest = new T.Group();
      const chestPlate = new T.Mesh(bevelBoxGeo(0.84, 0.72, 0.48, 0.05), armorMat);
      chestPlate.position.set(0, 1.11, 0); chestPlate.castShadow = true;
      const chestGem = new T.Mesh(bevelBoxGeo(0.20, 0.20, 0.08, 0.03), chestGemMat);
      chestGem.position.set(0, 1.17, 0.24); chestGem.rotation.z = Math.PI * 0.25;
      armorChest.add(chestPlate, chestGem);
      armorChest.visible = initOutfit === 'goldarmor';
      body.add(armorChest);

      // Arms (shoulder pivot y = 1.44, x = ±0.56)
      const makeArm = (px) => {
        const pv = new T.Group();
        pv.position.set(px, 1.44, 0);
        const upper = new T.Mesh(bevelBoxGeo(0.32, 0.42, 0.34, 0.035), sleeveMat);
        upper.position.set(0, -0.19, 0); upper.castShadow = true;
        const lower = new T.Mesh(bevelBoxGeo(0.30, 0.32, 0.32, 0.035), skinMat);
        lower.position.set(0, -0.52, 0); lower.castShadow = true;
        const pauldron = new T.Mesh(bevelBoxGeo(0.38, 0.22, 0.40, 0.05), armorMat);
        pauldron.position.set(0, -0.02, 0); pauldron.castShadow = true;
        pauldron.visible = initOutfit === 'goldarmor';
        const mount = new T.Group();
        mount.position.set(0, -0.66, 0.14);
        pv.add(upper, lower, pauldron, mount);
        body.add(pv);
        return { pv, upper, lower, pauldron, mount };
      };
      const leftArm = makeArm(-0.57);
      const rightArm = makeArm(0.57);

      // Head pivot (y = 1.50)
      const headPivot = new T.Group();
      headPivot.position.set(0, 1.50, 0);
      const headMesh = new T.Mesh(bevelBoxGeo(0.58, 0.56, 0.56, 0.09), skinMat);
      headMesh.position.set(0, 0.29, 0); headMesh.castShadow = true;
      const faceMat = new T.MeshStandardMaterial({
        map: faceTexture(initFace, skin),
        roughness: 0.65, metalness: 0.02, envMapIntensity: 0.6,
        polygonOffset: true, polygonOffsetFactor: -2,
      });
      const facePlane = new T.Mesh(new T.PlaneGeometry(0.46, 0.44), faceMat);
      facePlane.position.set(0, 0.29, 0.283);
      headPivot.add(headMesh, facePlane);

      // Stylized 3D Hair
      const hairGroup = new T.Group();
      if (hairStyle === 'bacon') {
        const cap = new T.Mesh(bevelBoxGeo(0.62, 0.16, 0.60, 0.04), hairMat);
        cap.position.set(0, 0.58, -0.02); hairGroup.add(cap);
        for (let i = -2; i <= 2; i++) {
          const lock = new T.Mesh(bevelBoxGeo(0.11, 0.22, 0.16, 0.03), hairMat);
          lock.position.set(i * 0.115, 0.52 - Math.abs(i) * 0.02, 0.26);
          lock.rotation.x = -0.22;
          lock.rotation.z = i * 0.08;
          hairGroup.add(lock);
        }
        const backHair = new T.Mesh(bevelBoxGeo(0.60, 0.42, 0.16, 0.04), hairMat);
        backHair.position.set(0, 0.36, -0.27); hairGroup.add(backHair);
        for (const s of [-1, 1]) {
          const sideHair = new T.Mesh(bevelBoxGeo(0.10, 0.32, 0.42, 0.03), hairMat);
          sideHair.position.set(s * 0.29, 0.42, -0.06); hairGroup.add(sideHair);
        }
      } else if (hairStyle === 'long') {
        const crown = new T.Mesh(bevelBoxGeo(0.63, 0.18, 0.61, 0.05), hairMat);
        crown.position.set(0, 0.57, -0.01); hairGroup.add(crown);
        const backCurtain = new T.Mesh(bevelBoxGeo(0.62, 0.72, 0.18, 0.04), hairMat);
        backCurtain.position.set(0, 0.22, -0.28); hairGroup.add(backCurtain);
        for (const s of [-1, 1]) {
          const bang = new T.Mesh(bevelBoxGeo(0.11, 0.52, 0.22, 0.03), hairMat);
          bang.position.set(s * 0.29, 0.31, 0.06); hairGroup.add(bang);
        }
      } else if (hairStyle === 'spiky') {
        const base = new T.Mesh(bevelBoxGeo(0.60, 0.16, 0.58, 0.04), hairMat);
        base.position.set(0, 0.56, -0.01); hairGroup.add(base);
        for (let i = -1; i <= 1; i++) {
          const sp = new T.Mesh(bevelBoxGeo(0.15, 0.24, 0.18, 0.03), hairMat);
          sp.position.set(i * 0.17, 0.67, 0.04);
          sp.rotation.z = -i * 0.25;
          hairGroup.add(sp);
        }
      } else if (hairStyle === 'cap') {
        const dome = new T.Mesh(bevelBoxGeo(0.62, 0.20, 0.62, 0.05), sleeveMat);
        dome.position.set(0, 0.56, 0); hairGroup.add(dome);
        const brim = new T.Mesh(bevelBoxGeo(0.58, 0.06, 0.28, 0.02), sleeveMat);
        brim.position.set(0, 0.48, 0.36); hairGroup.add(brim);
      }
      // Crown / Helm accessory for goldArmor
      const goldCrown = new T.Group();
      const helmBand = new T.Mesh(bevelBoxGeo(0.63, 0.12, 0.62, 0.03), armorMat);
      helmBand.position.set(0, 0.55, 0);
      const crest = new T.Mesh(bevelBoxGeo(0.14, 0.22, 0.36, 0.03), chestGemMat);
      crest.position.set(0, 0.68, 0);
      goldCrown.add(helmBand, crest);
      goldCrown.visible = initOutfit === 'goldarmor';
      const headMount = new T.Group();
      headMount.position.set(0, 0.62, 0);
      headPivot.add(hairGroup, goldCrown, headMount);
      body.add(headPivot);

      const backMount = new T.Group();
      backMount.position.set(0, 1.24, -0.22);
      body.add(backMount);

      const slotMounts = {
        hat: { mount: headMount, items: new Map(), active: '' },
        rightHand: { mount: rightArm.mount, items: new Map(), active: '' },
        leftHand: { mount: leftArm.mount, items: new Map(), active: '' },
        back: { mount: backMount, items: new Map(), active: '' },
      };
      const setSlot = (slotName, rawKind, color) => {
        const slot = slotMounts[slotName];
        if (!slot) return;
        const clean = String(rawKind || 'none').trim();
        if (!clean || clean.toLowerCase() === 'none') {
          if (slot.active) {
            for (const item of slot.items.values()) item.visible = false;
            slot.active = '';
          }
          return;
        }
        const canonical = resolvePackPropKind(clean) || clean;
        const cacheKey = `${canonical}|${color ?? ''}`;
        if (slot.active === cacheKey) return;
        for (const item of slot.items.values()) item.visible = false;
        let mesh = slot.items.get(cacheKey);
        if (!mesh) {
          const propSpec = color != null ? { color } : {};
          if (canonical === 'headphones') propSpec.earLevel = true;
          mesh = buildPackProp(T, V, bevelBoxGeo, canonical, propSpec);
          if (!mesh) return;
          if (slotName === 'rightHand' || slotName === 'leftHand') {
            if (canonical === 'sword' || canonical === 'katana' || canonical === 'energyBlade') mesh.rotation.x = Math.PI * 0.40;
            else if (canonical === 'staff') mesh.rotation.x = 0.14;
            else if (canonical === 'shield') { mesh.rotation.y = slotName === 'leftHand' ? -0.45 : 0.45; mesh.position.z = 0.12; }
          } else if (slotName === 'hat') {
            if (canonical === 'sunglasses') mesh.position.y = -0.09;
            else if (canonical === 'glasses') mesh.position.y = -0.06;
            else if (canonical === 'ninjaMask') mesh.position.y = -0.26;
            else if (canonical === 'visorHelmet') mesh.position.y = -0.22;
            else if (canonical === 'halo') mesh.position.y = -0.14;
            else if (canonical === 'headphones') mesh.position.y = -0.08;
          } else if (slotName === 'back') {
            if (canonical === 'jetpack' || canonical === 'cape') mesh.position.y = 0.10;
          }
          slot.mount.add(mesh);
          slot.items.set(cacheKey, mesh);
        }
        mesh.visible = true;
        slot.active = cacheKey;
      };

      g.userData.rig = {
        body, headPivot, leftArm, rightArm, leftLeg, rightLeg,
        headMount, backMount,
        faceMat, skin, skinMat, hairMat, hairCol, torsoMat, shirtDecalMat, sleeveMat, pantsMat,
        armorChest, goldCrown, primary, secondary, pantsCol,
        currentFace: initFace, currentOutfit: initOutfit,
      };
      g.setFace = (expr = 'neutral') => {
        const raw = String(expr || 'neutral').toLowerCase();
        // 'hollow' black face belongs exclusively to shadow entities; prevent normal characters from looking untextured/glitched.
        const target = (raw === 'hollow' && g.userData.rig.currentOutfit !== 'shadow') ? 'tired' : raw;
        if (g.userData.rig.currentFace === target) return;
        g.userData.rig.currentFace = target;
        faceMat.map = faceTexture(target, g.userData.rig.currentOutfit === 'shadow' ? '#101724' : skin);
        faceMat.needsUpdate = true;
      };
      g.setOutfit = (outfit = 'casual', pCol, sCol) => {
        const target = String(outfit || 'casual').toLowerCase();
        if (g.userData.rig.currentOutfit === target && !pCol) return;
        g.userData.rig.currentOutfit = target;
        const pri = clampAlbedoHex(
          pCol || (target === 'goldarmor' ? '#eab308' : target === 'luxury' ? '#db2777' : target === 'shadow' ? '#0e141f' : primary),
          0.74,
        );
        const sec = sCol || secondary;
        const isGold = target === 'goldarmor';
        const isShadow = target === 'shadow';
        shirtDecalMat.map = shirtTexture(target, pri, sec);
        shirtDecalMat.needsUpdate = true;
        torsoMat.color.set(pri);
        torsoMat.envMapIntensity = isShadow ? 0.22 : 0.38;
        sleeveMat.color.set(isGold ? '#eab308' : pri);
        sleeveMat.metalness = isGold ? 0.82 : 0.04;
        sleeveMat.roughness = isGold ? 0.25 : 0.72;
        sleeveMat.envMapIntensity = isShadow ? 0.22 : 0.38;
        pantsMat.color.set(isGold ? '#ca8a04' : isShadow ? '#0b1019' : pantsCol);
        pantsMat.metalness = isGold ? 0.8 : 0.05;
        skinMat.color.set(isShadow ? '#101724' : skin);
        skinMat.roughness = isShadow ? 0.86 : 0.65;
        hairMat.color.set(isShadow ? '#090d16' : hairCol);
        armorChest.visible = isGold;
        leftArm.pauldron.visible = isGold;
        rightArm.pauldron.visible = isGold;
        goldCrown.visible = isGold;
      };
      g.setHat = (kind = 'none', color) => setSlot('hat', kind, color);
      g.setHandItem = (kind = 'none', side = 'right', color) => setSlot(side === 'left' ? 'leftHand' : 'rightHand', kind, color);
      g.setBack = (kind = 'none', color) => setSlot('back', kind, color);
      return g;
    });
    if (spec.position) actor.position.fromArray(spec.position);
    if (spec.rotation) actor.rotation.fromArray(spec.rotation);
    if (spec.scale != null) actor.scale.setScalar(spec.scale);
    if (spec.face) actor.setFace(spec.face);
    if (spec.outfit) actor.setOutfit(spec.outfit);
    if (spec.hat !== undefined) actor.setHat(spec.hat, spec.hatColor ?? spec.accessoryColor);
    if (spec.handItem !== undefined) actor.setHandItem(spec.handItem, 'right', spec.handColor ?? spec.accessoryColor);
    if (spec.leftHandItem !== undefined) actor.setHandItem(spec.leftHandItem, 'left', spec.leftHandColor ?? spec.accessoryColor);
    if (spec.back !== undefined) actor.setBack(spec.back, spec.backColor ?? spec.accessoryColor);
    const targetScene = spec.stage?.scene || spec.scene;
    if (targetScene && actor.parent !== targetScene) targetScene.add(actor);
    return actor;
  }

  /** Deterministic articulated posing for blockyActor (feet remain grounded at y = 0 except heroHover). */
  function poseBlockyActor(actor, pose = 'idle', t = 0, opts = {}) {
    markUsed();
    const r = actor?.userData?.rig;
    if (!r) return;
    const tt = Number.isFinite(t) ? t : 0;
    const p = String(pose || 'idle').toLowerCase();

    // Reset baseline
    r.body.position.set(0, 0, 0);
    r.body.rotation.set(0, 0, 0);
    r.headPivot.rotation.set(0, 0, 0);
    r.leftArm.pv.rotation.set(0, 0, -0.05);
    r.rightArm.pv.rotation.set(0, 0, 0.05);
    r.leftLeg.pv.rotation.set(0, 0, 0);
    r.rightLeg.pv.rotation.set(0, 0, 0);

    if (p === 'walk') {
      const ph = tt * 6.5;
      const sw = Math.sin(ph) * 0.55;
      r.body.position.y = Math.abs(Math.sin(ph)) * 0.06;
      r.leftLeg.pv.rotation.x = sw;
      r.rightLeg.pv.rotation.x = -sw;
      r.leftArm.pv.rotation.x = -sw * 0.85;
      r.rightArm.pv.rotation.x = sw * 0.85;
    } else if (p === 'run') {
      const ph = tt * 11;
      const sw = Math.sin(ph) * 0.82;
      r.body.rotation.x = 0.14;
      r.body.position.y = Math.abs(Math.sin(ph)) * 0.1;
      r.leftLeg.pv.rotation.x = sw;
      r.rightLeg.pv.rotation.x = -sw;
      r.leftArm.pv.rotation.x = -sw;
      r.rightArm.pv.rotation.x = sw;
    } else if (p === 'pointmock') {
      r.body.rotation.x = 0.08;
      r.headPivot.rotation.y = Math.sin(tt * 3) * 0.12;
      r.rightArm.pv.rotation.set(-1.35 + Math.sin(tt * 8) * 0.08, 0, 0.12);
      r.leftArm.pv.rotation.set(0.25, 0, -0.32);
    } else if (p === 'kneel') {
      r.body.position.y = -0.36;
      r.body.rotation.x = 0.18;
      r.headPivot.rotation.x = 0.25;
      r.leftLeg.pv.rotation.x = 1.25;
      r.rightLeg.pv.rotation.x = 1.25;
      r.leftArm.pv.rotation.set(-0.35, 0, -0.22);
      r.rightArm.pv.rotation.set(-0.35, 0, 0.22);
    } else if (p === 'armscrossed') {
      r.leftArm.pv.rotation.set(-1.05, 0.55, 0);
      r.rightArm.pv.rotation.set(-1.05, -0.55, 0);
    } else if (p === 'raisehand') {
      r.rightArm.pv.rotation.set(-1.45 + Math.sin(tt * 3.5) * 0.08, -0.18, 0.08);
      r.leftArm.pv.rotation.set(0.1, 0, -0.12);
    } else if (p === 'shiver') {
      const sh = Math.sin(tt * 28) * 0.025;
      r.body.position.x = sh;
      r.body.rotation.x = 0.16;
      r.headPivot.rotation.x = 0.22;
      r.leftArm.pv.rotation.set(-0.85, 0.35, 0);
      r.rightArm.pv.rotation.set(-0.85, -0.35, 0);
    } else if (p === 'herohover') {
      r.body.position.y = 0.18 + Math.sin(tt * 2.8) * 0.08;
      r.body.rotation.x = -0.05;
      r.leftArm.pv.rotation.set(-0.2, 0, -0.28);
      r.rightArm.pv.rotation.set(-0.2, 0, 0.28);
    } else if (p === 'celebrate') {
      const hop = Math.abs(Math.sin(tt * 6)) * 0.18;
      r.body.position.y = hop;
      r.leftArm.pv.rotation.set(-2.7, 0, -0.25);
      r.rightArm.pv.rotation.set(-2.7, 0, 0.25);
    } else if (p === 'coverears') {
      r.body.rotation.x = 0.14;
      r.body.position.x = Math.sin(tt * 28) * 0.022;
      r.headPivot.rotation.x = 0.24;
      r.leftArm.pv.rotation.set(-2.45, 0.28, 0.52);
      r.rightArm.pv.rotation.set(-2.45, -0.28, -0.52);
    } else if (p === 'bowapologize') {
      r.body.position.y = -0.34;
      r.body.rotation.x = 0.34;
      r.headPivot.rotation.x = 0.52;
      r.leftLeg.pv.rotation.x = 1.28;
      r.rightLeg.pv.rotation.x = 1.28;
      r.leftArm.pv.rotation.set(-1.35, -0.38, 0.46);
      r.rightArm.pv.rotation.set(-1.35, 0.38, -0.46);
    } else if (p === 'cower') {
      r.body.position.y = -0.26;
      r.body.rotation.x = 0.22;
      r.body.position.x = Math.sin(tt * 24) * 0.02;
      r.headPivot.rotation.x = 0.30;
      r.leftArm.pv.rotation.set(-1.65, 0.58, -0.12);
      r.rightArm.pv.rotation.set(-1.65, -0.58, 0.12);
      r.leftLeg.pv.rotation.x = 0.55;
      r.rightLeg.pv.rotation.x = 0.55;
    } else if (p === 'lookback') {
      r.body.rotation.y = 0.50;
      r.headPivot.rotation.y = -0.72;
      r.leftArm.pv.rotation.z = -0.10;
      r.rightArm.pv.rotation.z = 0.10;
    } else if (p === 'sit') {
      r.body.position.y = -0.34 + Math.sin(tt * 2.2) * 0.012;
      r.leftLeg.pv.rotation.x = -1.45;
      r.rightLeg.pv.rotation.x = -1.45;
      r.leftArm.pv.rotation.set(-0.46, 0, -0.10);
      r.rightArm.pv.rotation.set(-0.46, 0, 0.10);
    } else if (p === 'sleep' || p === 'lie') {
      r.body.position.y = Number.isFinite(opts.bedY) ? opts.bedY : 0.24;
      r.body.position.z = Number.isFinite(opts.lieOffsetZ) ? opts.lieOffsetZ : 0.96;
      r.body.rotation.x = -Math.PI / 2;
      r.headPivot.rotation.set(0, 0, Math.sin(tt * 1.4) * 0.04 + 0.08);
      r.leftArm.pv.rotation.set(-0.14, 0, -0.12);
      r.rightArm.pv.rotation.set(-0.14, 0, 0.12);
      r.leftLeg.pv.rotation.x = 0.06 + Math.sin(tt * 1.6) * 0.015;
      r.rightLeg.pv.rotation.x = 0.04 - Math.sin(tt * 1.6) * 0.015;
    } else if (p === 'usephone') {
      if (opts.seated) {
        r.body.position.y = -0.34;
        r.leftLeg.pv.rotation.x = -1.45;
        r.rightLeg.pv.rotation.x = -1.45;
      } else {
        r.body.position.y = Math.sin(tt * 2.1) * 0.012;
      }
      r.body.rotation.x = 0.06;
      r.headPivot.rotation.x = 0.32 + Math.sin(tt * 2.0) * 0.03;
      r.rightArm.pv.rotation.set(-1.14 + Math.sin(tt * 3.2) * 0.04, -0.32, -0.14);
      r.leftArm.pv.rotation.set(-0.92, 0.28, 0.12);
    } else if (p === 'tired') {
      r.body.position.y = Math.sin(tt * 1.6) * 0.014;
      r.body.rotation.x = 0.20;
      r.headPivot.rotation.x = 0.32 + Math.sin(tt * 1.6) * 0.04;
      r.leftArm.pv.rotation.set(0.16, 0, -0.10);
      r.rightArm.pv.rotation.set(0.16, 0, 0.10);
    } else {
      // 'idle'
      r.body.position.y = Math.sin(tt * 2.4) * 0.015;
      r.leftArm.pv.rotation.z = -0.06 - Math.sin(tt * 2.4) * 0.02;
      r.rightArm.pv.rotation.z = 0.06 + Math.sin(tt * 2.4) * 0.02;
    }
    if (opts.lookX != null) r.headPivot.rotation.y += clamp(opts.lookX, -0.8, 0.8);
    if (opts.lookY != null) r.headPivot.rotation.x += clamp(opts.lookY, -0.6, 0.6);
  }

  /** Grounded beveled 3D storytelling props for Blocky/Stylized scenes. */
  function storyProp3D(key, kind = 'cake', spec = {}) {
    markUsed();
    const k = String(kind || 'cake').toLowerCase();
    const prop = cache(`prop:${k}`, key, () => {
      const g = new T.Group();
      g.userData.isHeroActor = true;
      const c = theme(spec);

      if (k === 'mansionfacade') {
        const wallMat = new T.MeshStandardMaterial({ color: spec.color || '#f8fafc', roughness: 0.72, metalness: 0.04, envMapIntensity: 0.5 });
        const trimMat = new T.MeshStandardMaterial({ color: spec.trimColor || '#cbd5e1', roughness: 0.5, metalness: 0.15 });
        const roofMat = new T.MeshStandardMaterial({ color: spec.roofColor || '#334155', roughness: 0.65, metalness: 0.1 });
        const winMat = new T.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 0.55, roughness: 0.35 });
        const doorMat = new T.MeshStandardMaterial({ color: '#78350f', roughness: 0.55, metalness: 0.15 });

        const mainBody = new T.Mesh(bevelBoxGeo(6.4, 3.6, 2.4, 0.06), wallMat);
        mainBody.position.set(0, 1.9, 0); mainBody.castShadow = true; mainBody.receiveShadow = true;
        const steps = new T.Mesh(bevelBoxGeo(2.8, 0.24, 1.2, 0.03), trimMat);
        steps.position.set(0, 0.12, 1.45); steps.receiveShadow = true;
        const roof = new T.Mesh(bevelBoxGeo(6.9, 0.65, 2.8, 0.08), roofMat);
        roof.position.set(0, 3.98, 0); roof.castShadow = true;
        const door = new T.Mesh(bevelBoxGeo(1.15, 1.85, 0.14, 0.03), doorMat);
        door.position.set(0, 1.15, 1.22);
        g.add(mainBody, steps, roof, door);

        for (const px of [-1.25, 1.25]) {
          const pillar = new T.Mesh(new T.CylinderGeometry(0.18, 0.2, 3.4, 16), wallMat);
          pillar.position.set(px, 1.85, 1.55); pillar.castShadow = true;
          g.add(pillar);
        }
        const canopy = new T.Mesh(bevelBoxGeo(3.1, 0.22, 1.2, 0.04), trimMat);
        canopy.position.set(0, 3.6, 1.45);
        g.add(canopy);
        for (const wx of [-2.25, 2.25]) {
          for (const wy of [1.45, 2.8]) {
            const win = new T.Mesh(bevelBoxGeo(0.95, 0.85, 0.12, 0.02), winMat);
            win.position.set(wx, wy, 1.22);
            g.add(win);
          }
        }
      } else if (k === 'mansiongate') {
        const pillarMat = new T.MeshStandardMaterial({ color: spec.pillarColor || '#e2e8f0', roughness: 0.78 });
        const ironMat = new T.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.75 });
        const lampMat = new T.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 0.6, roughness: 0.3 });

        for (const sx of [-2.05, 2.05]) {
          const p = new T.Mesh(bevelBoxGeo(0.55, 2.75, 0.55, 0.04), pillarMat);
          p.position.set(sx, 1.375, 0); p.castShadow = true; p.receiveShadow = true;
          const cap = new T.Mesh(bevelBoxGeo(0.68, 0.16, 0.68, 0.03), pillarMat);
          cap.position.set(sx, 2.80, 0);
          const lantern = new T.Mesh(bevelBoxGeo(0.28, 0.32, 0.28, 0.04), lampMat);
          lantern.position.set(sx, 3.02, 0);
          g.add(p, cap, lantern);
        }
        const makeLeaf = (hingeX, dir) => {
          const pv = new T.Group();
          pv.position.set(hingeX, 0, 0);
          const topBar = new T.Mesh(bevelBoxGeo(1.75, 0.12, 0.1, 0.02), ironMat);
          topBar.position.set(dir * 0.875, 2.25, 0);
          const botBar = new T.Mesh(bevelBoxGeo(1.75, 0.12, 0.1, 0.02), ironMat);
          botBar.position.set(dir * 0.875, 0.22, 0);
          pv.add(topBar, botBar);
          for (let b = 0; b < 5; b++) {
            const bar = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 2.15, 8), ironMat);
            bar.position.set(dir * (0.2 + b * 0.34), 1.25, 0); bar.castShadow = true;
            pv.add(bar);
          }
          g.add(pv);
          return pv;
        };
        const leftLeaf = makeLeaf(-1.76, 1);
        const rightLeaf = makeLeaf(1.76, -1);
        g.userData.setOpen = (ratio = 0) => {
          const ang = clamp(ratio) * 1.15;
          leftLeaf.rotation.y = ang;
          rightLeaf.rotation.y = -ang;
        };
      } else if (k === 'padlock') {
        const goldMat = new T.MeshPhysicalMaterial({ color: '#eab308', metalness: 0.85, roughness: 0.24, clearcoat: 0.4 });
        const steelMat = new T.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.85, roughness: 0.28 });
        const body = new T.Mesh(bevelBoxGeo(0.8, 0.72, 0.34, 0.06), goldMat);
        body.position.set(0, 0.36, 0); body.castShadow = true;
        const shackle = new T.Mesh(new T.TorusGeometry(0.24, 0.075, 12, 24, Math.PI), steelMat);
        shackle.position.set(0, 0.70, 0); shackle.castShadow = true;
        g.add(body, shackle);
        g.userData.setLocked = (locked = 1) => {
          shackle.position.y = lerp(0.88, 0.70, clamp(locked));
        };
      } else if (k === 'cake') {
        const plateMat = new T.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.62, metalness: 0.10 });
        const spongeMat = new T.MeshStandardMaterial({ color: '#fbcfe8', roughness: 0.68 });
        const creamMat = new T.MeshStandardMaterial({ color: '#fce7f3', roughness: 0.62 });
        const candleMat = new T.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.4 });
        const flameMat = new T.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 0.85 });

        const plate = new T.Mesh(new T.CylinderGeometry(0.54, 0.48, 0.06, 24), plateMat);
        plate.position.y = 0.03; plate.castShadow = true;
        const tier1 = new T.Mesh(new T.CylinderGeometry(0.42, 0.44, 0.28, 24), spongeMat);
        tier1.position.y = 0.20; tier1.castShadow = true;
        const icing = new T.Mesh(new T.CylinderGeometry(0.43, 0.43, 0.08, 24), creamMat);
        icing.position.y = 0.34;
        const tier2 = new T.Mesh(new T.CylinderGeometry(0.28, 0.30, 0.22, 24), creamMat);
        tier2.position.y = 0.48; tier2.castShadow = true;
        g.add(plate, tier1, icing, tier2);
        for (const [cx, cz] of [[-0.1, 0.06], [0.1, 0.06], [0, -0.1]]) {
          const can = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.16, 8), candleMat);
          can.position.set(cx, 0.67, cz);
          const fl = new T.Mesh(new T.SphereGeometry(0.035, 8, 8), flameMat);
          fl.position.set(cx, 0.78, cz);
          g.add(can, fl);
        }
      } else if (k === 'sportscar') {
        const bodyCol = spec.color || '#ef4444';
        const paintMat = new T.MeshPhysicalMaterial({ color: bodyCol, metalness: 0.45, roughness: 0.22, clearcoat: 0.85, clearcoatRoughness: 0.1 });
        const glassMat = new T.MeshPhysicalMaterial({ color: '#bae6fd', roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.72 });
        const tireMat = new T.MeshStandardMaterial({ color: '#0f172a', roughness: 0.85 });
        const rimMat = new T.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.85, roughness: 0.22 });
        const headMat = new T.MeshStandardMaterial({ color: '#fef9c3', emissive: '#facc15', emissiveIntensity: 0.75 });

        const chassis = new T.Mesh(bevelBoxGeo(2.8, 0.46, 1.34, 0.09), paintMat);
        chassis.position.set(0, 0.42, 0); chassis.castShadow = true;
        const cabin = new T.Mesh(bevelBoxGeo(1.25, 0.34, 1.12, 0.08), glassMat);
        cabin.position.set(-0.1, 0.78, 0);
        const spoiler = new T.Mesh(bevelBoxGeo(0.24, 0.08, 1.32, 0.02), paintMat);
        spoiler.position.set(-1.26, 0.78, 0);
        g.add(chassis, cabin, spoiler);
        for (const z of [-0.42, 0.42]) {
          const hl = new T.Mesh(bevelBoxGeo(0.08, 0.12, 0.24, 0.02), headMat);
          hl.position.set(1.38, 0.44, z);
          g.add(hl);
        }
        for (const [wx, wz] of [[-0.86, -0.68], [0.86, -0.68], [-0.86, 0.68], [0.86, 0.68]]) {
          const tire = new T.Mesh(new T.CylinderGeometry(0.28, 0.28, 0.2, 20), tireMat);
          tire.rotation.x = Math.PI / 2;
          tire.position.set(wx, 0.28, wz); tire.castShadow = true;
          const rim = new T.Mesh(new T.CylinderGeometry(0.15, 0.15, 0.22, 12), rimMat);
          rim.rotation.x = Math.PI / 2;
          rim.position.set(wx, 0.28, wz);
          g.add(tire, rim);
        }
      } else if (k === 'rustybike') {
        const rustMat = new T.MeshStandardMaterial({ color: spec.color || '#9a3412', roughness: 0.88, metalness: 0.35 });
        const tireMat = new T.MeshStandardMaterial({ color: '#1e293b', roughness: 0.9 });
        const seatMat = new T.MeshStandardMaterial({ color: '#451a03', roughness: 0.82 });

        // Rear & Front Bicycle Wheels grounded at y = 0 (radius = 0.36 -> center y = 0.36)
        for (const wx of [-0.58, 0.58]) {
          const tire = new T.Mesh(new T.TorusGeometry(0.35, 0.045, 10, 28), tireMat);
          tire.position.set(wx, 0.39, 0); tire.castShadow = true;
          g.add(tire);
          for (let s = 0; s < 4; s++) {
            const sp = new T.Mesh(new T.CylinderGeometry(0.01, 0.01, 0.66, 6), rustMat);
            sp.position.set(wx, 0.39, 0);
            sp.rotation.z = (s / 4) * Math.PI;
            g.add(sp);
          }
        }
        const bar = (x1, y1, x2, y2, r = 0.03) => {
          const dx = x2 - x1, dy = y2 - y1;
          const len = Math.hypot(dx, dy);
          const m = new T.Mesh(new T.CylinderGeometry(r, r, len, 8), rustMat);
          m.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0);
          m.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
          m.castShadow = true;
          g.add(m);
        };
        bar(-0.58, 0.39, -0.08, 0.39); // chainstay
        bar(-0.58, 0.39, -0.18, 0.88); // seatstay
        bar(-0.08, 0.39, -0.22, 0.98); // seat tube
        bar(-0.08, 0.39, 0.42, 0.88);  // down tube
        bar(-0.20, 0.88, 0.42, 0.88);  // top tube
        bar(0.58, 0.39, 0.38, 1.06);   // fork + stem
        const saddle = new T.Mesh(bevelBoxGeo(0.24, 0.07, 0.13, 0.02), seatMat);
        saddle.position.set(-0.24, 1.02, 0);
        const hbar = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.48, 8), rustMat);
        hbar.rotation.x = Math.PI / 2;
        hbar.position.set(0.38, 1.06, 0);
        g.add(saddle, hbar);
      } else {
        const packProp = buildPackProp(T, V, bevelBoxGeo, k, spec);
        if (packProp) return packProp;
        const woodMat = new T.MeshStandardMaterial({ color: '#92400e', roughness: 0.78 });
        const ironMat = new T.MeshStandardMaterial({ color: '#1e293b', metalness: 0.55, roughness: 0.4 });
        const seat = new T.Mesh(bevelBoxGeo(1.8, 0.09, 0.56, 0.02), woodMat);
        seat.position.set(0, 0.48, 0); seat.castShadow = true;
        for (const lx of [-0.72, 0.72]) {
          const leg = new T.Mesh(bevelBoxGeo(0.1, 0.46, 0.48, 0.02), ironMat);
          leg.position.set(lx, 0.23, 0); g.add(leg);
        }
        g.add(seat);
      }
      return g;
    });
    if (spec.position) prop.position.fromArray(spec.position);
    if (spec.rotation) prop.rotation.fromArray(spec.rotation);
    if (spec.scale != null) prop.scale.setScalar(spec.scale);
    const targetScene = spec.stage?.scene || spec.scene;
    if (targetScene && prop.parent !== targetScene) targetScene.add(prop);
    return prop;
  }

  /** Semi-transparent 3D hologram console with animated lines and off-face placement helper. */
  function holoPanel3D(key, spec = {}) {
    markUsed();
    const title = String(spec.title || 'ADMIN CONSOLE');
    const lines = Array.isArray(spec.lines) ? spec.lines : ['> EXECUTE COMMAND'];
    const accent = spec.accent || '#38bdf8';
    const w = spec.w ?? 1.65;
    const h = spec.h ?? 0.92;

    const panel = cache('holo', key, () => {
      const g = new T.Group();
      const frameMat = new T.MeshStandardMaterial({
        color: accent, emissive: accent, emissiveIntensity: 0.62,
        transparent: true, opacity: 0.85, roughness: 0.25,
      });
      const drawScreen = (reveal = 1) => {
        const rv = Math.round(clamp(reveal) * 10);
        return V.texture(`kit:holo:${key}:${title}:${lines.join('|')}:${accent}:${rv}`, (c, tw, th) => {
          c.clearRect(0, 0, tw, th);
          c.fillStyle = 'rgba(8, 28, 48, 0.86)';
          c.fillRect(0, 0, tw, th);
          c.strokeStyle = accent;
          c.lineWidth = 8;
          c.strokeRect(10, 10, tw - 20, th - 20);
          c.fillStyle = accent;
          c.fillRect(10, 10, tw - 20, 62);
          c.fillStyle = '#082032';
          let tPx = 34;
          const titleText = title.normalize('NFC');
          c.font = `bold ${tPx}px sans-serif`;
          while (c.measureText(titleText).width > tw - 56 && tPx > 18) {
            tPx -= 2;
            c.font = `bold ${tPx}px sans-serif`;
          }
          c.textBaseline = 'middle';
          c.fillText(titleText, 28, 42);
          const showCount = Math.max(1, Math.ceil((rv / 10) * lines.length));
          for (let i = 0; i < showCount && i < lines.length; i++) {
            const lineText = String(lines[i]).normalize('NFC');
            let lPx = 30;
            c.font = `bold ${lPx}px sans-serif`;
            while (c.measureText(lineText).width > tw - 56 && lPx > 16) {
              lPx -= 2;
              c.font = `bold ${lPx}px sans-serif`;
            }
            c.fillStyle = i === showCount - 1 ? '#fef08a' : '#e0f2fe';
            c.fillText(lineText, 28, 114 + i * 54);
          }
        }, { width: 512, height: 280 });
      };

      const screenMat = new T.MeshBasicMaterial({
        map: drawScreen(1), transparent: true, opacity: 0.94, side: T.DoubleSide,
      });
      const screen = new T.Mesh(new T.PlaneGeometry(w, h), screenMat);
      g.add(screen);
      const topBar = new T.Mesh(new T.BoxGeometry(w + 0.08, 0.04, 0.04), frameMat);
      topBar.position.y = h / 2 + 0.02;
      const botBar = new T.Mesh(new T.BoxGeometry(w + 0.08, 0.04, 0.04), frameMat);
      botBar.position.y = -h / 2 - 0.02;
      g.add(topBar, botBar);

      g.userData.setReveal = (p = 1) => {
        screenMat.map = drawScreen(p);
        screenMat.needsUpdate = true;
      };
      g.userData.placeBeside = (actor, opts = {}) => {
        const ax = actor ? actor.position.x : 0;
        const ay = actor ? actor.position.y : 0;
        const az = actor ? actor.position.z : 0;
        if (opts.side === 'above') {
          g.position.set(ax + (opts.xOffset ?? 0), ay + (opts.yOffset ?? 2.82), az + (opts.zOffset ?? 0.22));
          g.rotation.y = 0;
          return;
        }
        const side = opts.side === 'left' ? -1 : 1;
        g.position.set(ax + side * (opts.xOffset ?? 1.28), ay + (opts.yOffset ?? 1.18), az + (opts.zOffset ?? 0.72));
        g.rotation.y = side * -0.22;
      };
      return g;
    });
    if (spec.position) panel.position.fromArray(spec.position);
    if (spec.progress != null) panel.userData.setReveal(spec.progress);
    const targetScene = spec.stage?.scene || spec.scene;
    if (targetScene && panel.parent !== targetScene) targetScene.add(panel);
    return panel;
  }

  /** Deterministic 3D voxel disintegration effect for disappearing props/buildings. */
  function dissolveObject3D(group, progress = 0, opts = {}) {
    markUsed();
    if (!group) return;
    const p = clamp(progress);
    const seed = hashStr(group.name || opts.seed || 'dissolve');
    const objScale = Math.max(0.001, 1 - easeOut(clamp(p / 0.72)));
    if (!group.userData._dissolveBaseScale) {
      group.userData._dissolveBaseScale = group.scale.clone();
    }
    const baseScale = group.userData._dissolveBaseScale;
    group.scale.set(baseScale.x * objScale, baseScale.y * objScale, baseScale.z * objScale);
    group.visible = p < 0.72;

    if (!opts.parentScene) return;
    let cloud = group.userData._dissolveCloud;
    if (!cloud) {
      cloud = new T.Group();
      cloud.name = 'dissolveVoxels';
      const chunks = [];
      const col = opts.color || '#cbd5e1';
      const mat = new T.MeshStandardMaterial({ color: col, roughness: 0.6, metalness: 0.15, emissive: opts.emissive || '#38bdf8', emissiveIntensity: 0.35 });
      const geo = new T.BoxGeometry(0.24, 0.24, 0.24);
      const count = opts.count ?? 28;
      for (let i = 0; i < count; i++) {
        const m = new T.Mesh(geo, mat);
        const bx = (detRand(seed, i * 3) - 0.5) * (opts.spreadX ?? 3.6);
        const by = detRand(seed, i * 3 + 1) * (opts.spreadY ?? 2.8) + 0.3;
        const bz = (detRand(seed, i * 3 + 2) - 0.5) * (opts.spreadZ ?? 1.8);
        cloud.add(m);
        chunks.push({ m, bx, by, bz, delay: detRand(seed, i + 101) * 0.28 });
      }
      cloud.userData.chunks = chunks;
      group.userData._dissolveCloud = cloud;
      opts.parentScene.add(cloud);
    }
    cloud.position.copy(group.position);
    cloud.visible = p > 0.02 && p < 0.98;
    if (cloud.visible) {
      for (const ch of cloud.userData.chunks) {
        const lp = clamp((p - ch.delay) / 0.7);
        ch.m.position.set(ch.bx * (1 + lp * 0.45), ch.by + lp * 2.2, ch.bz * (1 + lp * 0.45));
        ch.m.rotation.set(lp * 3.2, lp * 2.4, lp * 1.8);
        const s = lp <= 0 ? 0.001 : Math.sin(lp * Math.PI) * 1.15;
        ch.m.scale.setScalar(Math.max(0.001, s));
      }
    }
  }

  return {
    blockyActor,
    poseBlockyActor,
    storyProp3D,
    holoPanel3D,
    dissolveObject3D,
  };
}
