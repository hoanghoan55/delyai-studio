import { buildPackBackdrop, applyPackBackdropLighting, PACK_BACKDROPS } from './visual-kit-blocky3d-pack.js';

// Original procedural assets: core Three.js only, no downloaded models or hidden animation clocks.
export function create3DKit(V, theme) {
  const T = V.THREE;
  const cache = (kind, key, build) => {
    if (typeof key !== 'string' || !key) throw new Error('Visual kit needs a stable nonempty key');
    return V.object('kit:' + kind + ':' + key, () => build());
  };
  function rounded(w, h, d, r = .045) {
    const b = Math.min(r * .35, w * .12, h * .12, d * .12), x = w / 2 - b, y = h / 2 - b;
    const q = Math.max(.001, Math.min(r, x * .8, y * .8)), s = new T.Shape();
    s.moveTo(-x + q, -y); s.lineTo(x - q, -y); s.quadraticCurveTo(x, -y, x, -y + q);
    s.lineTo(x, y - q); s.quadraticCurveTo(x, y, x - q, y); s.lineTo(-x + q, y);
    s.quadraticCurveTo(-x, y, -x, y - q); s.lineTo(-x, -y + q); s.quadraticCurveTo(-x, -y, -x + q, -y);
    const g = new T.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, steps: 1, curveSegments: 10 });
    g.translate(0, 0, -d / 2 + b); g.computeVertexNormals(); return g;
  }
  function contactShadowTex(colorHex = '#0f172a') {
    const col = new T.Color(colorHex || '#0f172a');
    const hex = '#' + col.getHexString();
    const r = Math.round(col.r * 255), g = Math.round(col.g * 255), b = Math.round(col.b * 255);
    return V.texture('kit:contactShadow:' + hex, (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.04, w / 2, h / 2, w * 0.48);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.72)`);
      grad.addColorStop(0.45, `rgba(${r},${g},${b},0.32)`);
      grad.addColorStop(0.8, `rgba(${r},${g},${b},0.08)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }, { width: 256, height: 256 });
  }
  function colorLum(col) {
    const c = col?.isColor ? col : new T.Color(col || '#888888');
    return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  }
  function liftIfDark(col, targetHex = '#e2e8f0', minLum = 0.24, mixAmt = 0.84) {
    const c = new T.Color(col || '#888888');
    if (colorLum(c) < minLum) c.lerp(new T.Color(targetHex), mixAmt);
    return c;
  }
  function microMap(kind = 'matte') {
    const k = String(kind || 'matte').toLowerCase();
    return cache('microtex', k, () => {
      const sz = 128;
      const data = new Uint8Array(sz * sz * 4);
      let s = (k.split('').reduce((a, ch) => (a * 33 + ch.charCodeAt(0)) >>> 0, 5381)) || 17;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s >>> 8) / 16777216; };
      const grid = new Float32Array(16 * 16);
      for (let i = 0; i < grid.length; i++) grid[i] = rnd();
      const smoothNoise = (x, y) => {
        const gx = (x / sz) * 16, gy = (y / sz) * 16;
        const ix = Math.floor(gx) & 15, iy = Math.floor(gy) & 15;
        const fx = gx - Math.floor(gx), fy = gy - Math.floor(gy);
        const ix1 = (ix + 1) & 15, iy1 = (iy + 1) & 15;
        const a = grid[iy * 16 + ix], b = grid[iy * 16 + ix1];
        const c = grid[iy1 * 16 + ix], d = grid[iy1 * 16 + ix1];
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
      };
      const rowStreak = new Float32Array(sz);
      for (let y = 0; y < sz; y++) rowStreak[y] = rnd();
      for (let y = 0; y < sz; y++) {
        for (let x = 0; x < sz; x++) {
          let v = 128;
          if (k === 'brushed') {
            const band = rowStreak[y] * 0.72 + Math.sin(y * 0.45) * 0.14 + rnd() * 0.14;
            v = 96 + band * 72;
          } else if (k === 'clay') {
            v = 104 + (smoothNoise(x, y) * 0.75 + rnd() * 0.25) * 56;
          } else if (k === 'wood') {
            const warp = Math.sin((y + smoothNoise(x, y) * 18) * 0.36) * 0.5 + 0.5;
            v = 86 + (warp * 0.75 + rowStreak[y] * 0.15 + rnd() * 0.1) * 90;
          } else if (k === 'fabric') {
            const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? 1 : -1;
            v = 124 + weave * 22 + (rnd() - 0.5) * 26;
          } else if (k === 'stone') {
            v = 92 + (smoothNoise(x, y) * 0.55 + rnd() * 0.45) * 86;
          } else {
            v = 116 + rnd() * 28;
          }
          const idx = (y * sz + x) * 4;
          const b = Math.max(0, Math.min(255, Math.round(v)));
          data[idx] = b; data[idx + 1] = b; data[idx + 2] = b; data[idx + 3] = 255;
        }
      }
      const tex = new T.DataTexture(data, sz, sz, T.RGBAFormat);
      tex.wrapS = T.RepeatWrapping; tex.wrapT = T.RepeatWrapping;
      const rep = k === 'matte' || k === 'fabric' ? 4 : k === 'wood' || k === 'clay' ? 2 : 3;
      tex.repeat.set(rep, rep);
      tex.needsUpdate = true;
      return tex;
    });
  }
  function makePresetMaterial(preset = 'ceramic', c = {}, o = {}) {
    const p = String(preset || 'ceramic').toLowerCase();
    const base = { envMapIntensity: 1.0 };
    if (p === 'glass') {
      Object.assign(base, {
        color: o.color ?? '#e8f4ff', metalness: 0, roughness: o.roughness ?? .08,
        transmission: o.transmission ?? .82, transparent: true, opacity: o.opacity ?? .88,
        ior: o.ior ?? 1.48, thickness: o.thickness ?? .45, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: 1.2,
      });
    } else if (p === 'frostedglass') {
      Object.assign(base, {
        color: o.color ?? c.paper ?? '#f1f5f9', metalness: 0, roughness: o.roughness ?? .34,
        transmission: o.transmission ?? .68, transparent: true, opacity: o.opacity ?? .9,
        ior: o.ior ?? 1.45, thickness: o.thickness ?? .55, clearcoat: .65, clearcoatRoughness: .22, envMapIntensity: 1.1,
      });
    } else if (p === 'anodized') {
      Object.assign(base, {
        color: o.color ?? c.accent ?? '#3b82f6', metalness: o.metalness ?? .72, roughness: o.roughness ?? .26,
        clearcoat: .45, clearcoatRoughness: .16, envMapIntensity: 1.15,
        ...(o.flat ? {} : { bumpMap: microMap('matte'), bumpScale: o.bumpScale ?? .008 }),
      });
    } else if (p === 'brushedmetal') {
      Object.assign(base, {
        color: o.color ?? c.metal ?? '#b8c4d0', metalness: o.metalness ?? .88, roughness: o.roughness ?? .24,
        clearcoat: .28, clearcoatRoughness: .18, envMapIntensity: 1.2,
        ...(o.flat ? {} : { bumpMap: microMap('brushed'), bumpScale: o.bumpScale ?? .014 }),
      });
    } else if (p === 'clay') {
      Object.assign(base, {
        color: o.color ?? liftIfDark(c.surface, '#f1f5f9', 0.22, 0.8), metalness: 0, roughness: o.roughness ?? .84,
        sheen: o.sheen ?? .55, sheenRoughness: .65, sheenColor: new T.Color(o.sheenColor ?? '#ffffff'),
        clearcoat: 0, envMapIntensity: .68,
        ...(o.flat ? {} : { bumpMap: microMap('clay'), bumpScale: o.bumpScale ?? .022 }),
      });
    } else if (p === 'matte' || p === 'matteplastic') {
      Object.assign(base, {
        color: o.color ?? liftIfDark(c.surface, '#e2e8f0', 0.22, 0.8), metalness: o.metalness ?? .05, roughness: o.roughness ?? .52,
        clearcoat: .12, clearcoatRoughness: .42, envMapIntensity: .95,
        ...(o.flat ? {} : { bumpMap: microMap('matte'), bumpScale: o.bumpScale ?? .012 }),
      });
    } else if (p === 'wood') {
      Object.assign(base, {
        color: o.color ?? '#8b5e3c', metalness: .02, roughness: o.roughness ?? .72,
        clearcoat: .12, clearcoatRoughness: .48, envMapIntensity: .75,
        ...(o.flat ? {} : { bumpMap: microMap('wood'), bumpScale: o.bumpScale ?? .028 }),
      });
    } else if (p === 'fabric' || p === 'sand') {
      Object.assign(base, {
        color: o.color ?? '#b8a282', metalness: 0, roughness: o.roughness ?? .92,
        sheen: o.sheen ?? .48, sheenRoughness: .82, sheenColor: new T.Color('#f8fafc'),
        clearcoat: 0, envMapIntensity: .55,
        ...(o.flat ? {} : { bumpMap: microMap('fabric'), bumpScale: o.bumpScale ?? .032 }),
      });
    } else if (p === 'stone' || p === 'concrete') {
      Object.assign(base, {
        color: o.color ?? '#64748b', metalness: .04, roughness: o.roughness ?? .86,
        clearcoat: 0, envMapIntensity: .65,
        ...(o.flat ? {} : { bumpMap: microMap('stone'), bumpScale: o.bumpScale ?? .035 }),
      });
    } else if (p === 'emissive') {
      const col = o.color ?? c.accent2 ?? '#f59e0b';
      Object.assign(base, {
        color: col, emissive: new T.Color(o.emissive ?? col), emissiveIntensity: o.emissiveIntensity ?? 2.2,
        metalness: .1, roughness: o.roughness ?? .28,
      });
    } else {
      Object.assign(base, {
        color: o.color ?? c.surface ?? '#f8fafc', metalness: o.metalness ?? .08, roughness: o.roughness ?? .24,
        clearcoat: o.clearcoat ?? .85, clearcoatRoughness: o.clearcoatRoughness ?? .1, envMapIntensity: 1.05,
      });
    }
    const { color, theme: _t, flat: _f, ...rest } = o;
    return new T.MeshPhysicalMaterial({ ...base, ...rest, ...(color ? { color } : {}) });
  }
  function model(kind, key, o, build) {
    return cache(kind, key, () => {
      const scale = o.scale ?? 1;
      const scales = Array.isArray(scale) ? scale : [scale, scale, scale];
      if (scales.length !== 3 || !scales.every(v => Number.isFinite(v) && v > 0)) throw new Error('Visual kit scale must be positive');
      if (o.position && (!Array.isArray(o.position) || o.position.length !== 3 || !o.position.every(Number.isFinite))) throw new Error('Model position must have three finite coordinates');
      if (o.rotation && (!Array.isArray(o.rotation) || o.rotation.length !== 3 || !o.rotation.every(Number.isFinite))) throw new Error('Model rotation must have three finite radians');
      const g = new T.Group(), c = theme(o), parts = {};
      /* Vật liệu DÙNG CHUNG theo khoá nội dung. Bản cũ cấp 7 MeshStandardMaterial cho MỖI model, nên
         một cảnh có 2 chip + 1 phone + 1 servers đã dựng 28 material trùng thông số, và mỗi lần đổi
         theme là một lần cấp mới. Cache đặt trên V.object nên sống theo player và được dispose cùng. */
      const extra = o.material ? JSON.stringify(o.material) : '';
      const mat = (color, metalness = 0, roughness = .5) => V.object(
        `kit:mat:${color}|${metalness}|${roughness}|${extra}`,
        () => new T.MeshPhysicalMaterial({
          color, metalness, roughness,
          clearcoat: metalness > .6 ? .25 : .18,
          clearcoatRoughness: .22,
          envMapIntensity: 1.0,
          ...o.material,
        }));
      const m = { body: mat(c.surface, .3, .38), dark: mat(c.ink, .25, .4), metal: mat(c.metal, .8, .3), accent: mat(c.accent, .25, .36), screen: mat(c.screen, .1, .4), light: mat(c.paper, .1, .5) };
      m.led = V.object(`kit:mat:led|${c.accent}`, () => new T.MeshStandardMaterial({ color: c.accent, emissive: c.accent, emissiveIntensity: .8, roughness: .4 }));
      const mesh = (geo, material, x = 0, y = 0, z = 0, name) => {
        const a = new T.Mesh(geo, material); a.position.set(x, y, z); a.castShadow = true; a.receiveShadow = true;
        g.add(a); if (name) { a.name = name; parts[name] = a; } return a;
      };
      const box = (w, h, d, material, x, y, z, name) => mesh(rounded(w, h, d), material, x, y, z, name);
      build({ g, c, m, mesh, box, parts });
      /* KHÔNG dispose vật liệu không dùng ở đây: chúng thuộc cache dùng chung, dispose là gỡ vật liệu
         của model khác. Việc dọn dẹp do studio.dispose() lo, nó duyệt cả cache. */
      g.name = 'kit-' + kind; g.userData.parts = parts;
      g.scale.fromArray(scales); if (o.rotation) g.rotation.fromArray(o.rotation); if (o.position) g.position.fromArray(o.position);
      return g;
    });
  }
  /* Rig đèn DÙNG CHUNG: một nguồn số cho studio() và cho project tự dựng scene. Trước đây ánh sáng chỉ
     tồn tại bên trong studio(), nên project dùng scene riêng phải tự đoán lại — và mỗi project đoán một
     kiểu, đó là lý do cùng bộ vật liệu mà cảnh nào cũng trông khác chất liệu. */
  function addLights(scene, c, o = {}) {
    const target = new T.Vector3(...(o.target ?? [0, .8, 0]));
    const fill = new T.HemisphereLight(c.paper, c.ink, o.fill ?? 1.8);
    const keyLight = new T.DirectionalLight(o.lightColor ?? '#fff6ea', o.keyIntensity ?? 4);
    keyLight.position.fromArray(o.lightPosition ?? [-3, 7, 5]); keyLight.target.position.copy(target); keyLight.castShadow = true;
    const mapSize = o.shadowSize ?? 1024;
    if (![512, 1024, 2048].includes(mapSize)) throw new Error('shadowSize must be 512, 1024 or 2048');
    keyLight.shadow.mapSize.set(mapSize, mapSize); keyLight.shadow.normalBias = .018; keyLight.shadow.bias = -.0001;
    keyLight.shadow.radius = 3;
    const extent = o.shadowExtent ?? 6;
    if (!(Number.isFinite(extent) && extent > 0)) throw new Error('shadowExtent must be positive');
    Object.assign(keyLight.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: .1, far: 35 });
    const rim = new T.DirectionalLight(c.accent2, o.rimIntensity ?? 2); rim.position.set(4, 3, -5);
    scene.add(fill, keyLight, keyLight.target, rim);
    if (o.env !== false && typeof V.environment === 'function') {
      const envTex = V.environment(typeof o.env === 'string' ? o.env : 'studio');
      if (envTex) {
        scene.environment = envTex;
        scene.environmentIntensity = o.envIntensity ?? .85;
      }
    }
    return { fill, keyLight, rim, target };
  }
  return {
    lights(key, scene, o = {}) {
      return cache('lights', key, () => {
        if (!scene || !scene.isObject3D || !scene.add) throw new Error('lights() needs a THREE scene');
        return addLights(scene, theme(o), o);
      });
    },
    studio(key, o = {}) {
      return cache('studio', key, () => {
        const c = theme(o), span = o.span ?? 5.2;
        if (!(Number.isFinite(span) && span > 0)) throw new Error('Studio span must be positive');
        const scene = new T.Scene();
        scene.userData.floorY = o.floorY ?? 0;
        const isPersp = o.cameraMode === 'perspective' || o.perspective === true;
        const camera = isPersp
          ? new T.PerspectiveCamera(o.fov ?? 38, o.aspect ?? 16 / 9, .1, 120)
          : new T.OrthographicCamera(-span, span, span / 2, -span / 2, .1, 100);
        const target = new T.Vector3(...(o.target ?? [0, .8, 0]));
        camera.position.fromArray(o.cameraPosition ?? [5, 4.2, 6]); camera.lookAt(target);
        const { fill, keyLight, rim } = addLights(scene, c, o);
        return {
          key, scene, camera, keyLight, fill, rim, span, target,
          renderOptions: { shadows: true, toneMapping: 'aces', exposure: o.exposure ?? 1, ...(o.bloom ? { bloom: o.bloom } : {}) },
        };
      });
    },
    ground(key, o = {}) {
      return cache('ground', key, () => {
        const g = new T.Group(), c = theme(o), size = o.size ?? 30;
        if (!(Number.isFinite(size) && size > 0)) throw new Error('Ground size must be positive');
        g.userData.isStageEnv = true;
        const material = o.shadowOnly ? new T.ShadowMaterial({ color: o.color ?? c.ink, opacity: o.opacity ?? .2 })
          : new T.MeshStandardMaterial({ color: o.color ?? c.paper, roughness: o.roughness ?? .9, metalness: 0 });
        const floor = new T.Mesh(new T.PlaneGeometry(size, size), material);
        floor.rotation.x = -Math.PI / 2; floor.position.y = o.y ?? -.008; floor.receiveShadow = true; floor.name = 'floor';
        g.add(floor);
        if (o.contactShadow) {
          const csSize = Number(o.contactSize) > 0 ? Number(o.contactSize) : 3.4;
          const cs = new T.Mesh(
            new T.PlaneGeometry(csSize, csSize),
            new T.MeshBasicMaterial({ map: contactShadowTex(o.contactColor ?? c.ink), transparent: true, opacity: o.contactOpacity ?? .34, depthWrite: false }),
          );
          cs.rotation.x = -Math.PI / 2; cs.position.y = (o.y ?? -.008) + .004; cs.name = 'contactShadow';
          g.add(cs);
        }
        return g;
      });
    },
    material(key, preset = 'ceramic', o = {}) {
      return cache('pbr', key, () => makePresetMaterial(preset, theme(o), o));
    },
    contactShadow(key, o = {}) {
      return cache('contactShadow', key, () => {
        const c = theme(o), size = o.size ?? 3.2;
        if (!(Number.isFinite(size) && size > 0)) throw new Error('contactShadow size must be positive');
        const mat = new T.MeshBasicMaterial({ map: contactShadowTex(o.color ?? c.ink), transparent: true, opacity: o.opacity ?? .36, depthWrite: false });
        const mesh = new T.Mesh(new T.PlaneGeometry(size, size), mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(o.x ?? 0, o.y ?? .003, o.z ?? 0);
        mesh.name = 'contactShadow';
        mesh.userData.isStageEnv = true;
        return mesh;
      });
    },
    stageBackdrop(key, o = {}) {
      V.used('kit:3d:stage');
      const stageGroup = cache('stageBackdrop', key, () => {
        const g = new T.Group(), c = theme(o);
        g.name = 'cyclorama';
        g.userData.isStageEnv = true;
        const preset = String(o.preset ?? 'cyclorama');
        const floorY = o.y ?? -.008;
        const width = o.width ?? 26, depth = o.depth ?? 15, height = o.height ?? 14, r = o.curveRadius ?? 3.8;

        if (PACK_BACKDROPS.some(p => p.toLowerCase() === preset.toLowerCase())) {
          const packStage = buildPackBackdrop(T, V, contactShadowTex, preset, o);
          if (packStage) return packStage;
        }

        if (preset === 'diorama') {
          const w = o.w ?? 5.2, d = o.d ?? 3.8, thickness = o.thickness ?? .38;
          const topH = thickness * .28, baseH = thickness * .72;
          const RBox = V.addons?.RoundedBoxGeometry;
          const topGeo = RBox ? new RBox(w, topH, d, 3, .035) : rounded(w, topH, d, .035);
          const baseGeo = RBox ? new RBox(w * .96, baseH, d * .96, 3, .04) : rounded(w * .96, baseH, d * .96, .04);
          const topMat = makePresetMaterial(o.topPreset || 'clay', c, { color: o.topColor ?? liftIfDark(c.surface, '#c8c0b4', .26, .74), roughness: .88, envMapIntensity: .45 });
          const baseMat = makePresetMaterial(o.basePreset || 'wood', c, { color: o.baseColor ?? '#4a3525', envMapIntensity: .45 });
          const trimMat = makePresetMaterial('brushedMetal', c, { color: o.trimColor ?? c.metal, roughness: .35, envMapIntensity: .65 });
          const topMesh = new T.Mesh(topGeo, topMat);
          topMesh.position.set(0, -topH / 2, 0); topMesh.receiveShadow = true; topMesh.castShadow = true; topMesh.name = 'dioramaTop';
          const baseMesh = new T.Mesh(baseGeo, baseMat);
          baseMesh.position.set(0, -topH - baseH / 2, 0); baseMesh.receiveShadow = true; baseMesh.castShadow = true; baseMesh.name = 'dioramaBase';
          const trimMesh = new T.Mesh(new T.BoxGeometry(w * .99, .025, d * .99), trimMat);
          trimMesh.position.set(0, -topH, 0); trimMesh.receiveShadow = true; trimMesh.name = 'dioramaTrim';
          const shadowCatcher = new T.Mesh(new T.PlaneGeometry(36, 36), new T.ShadowMaterial({ color: c.ink, opacity: .24 }));
          shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = -thickness - .005; shadowCatcher.receiveShadow = true;
          const cs = new T.Mesh(
            new T.PlaneGeometry(w * 1.45, d * 1.45),
            new T.MeshBasicMaterial({ map: contactShadowTex(c.ink), transparent: true, opacity: .34, depthWrite: false }),
          );
          cs.rotation.x = -Math.PI / 2; cs.position.y = -thickness - .002;
          g.add(topMesh, baseMesh, trimMesh, shadowCatcher, cs);
          g.userData.topY = 0;
          return g;
        }

        if (preset === 'vibrantDay' || preset === 'sunsetWarm' || preset === 'rainyNight') {
          const isRainNight = preset === 'rainyNight';
          const isSunset = preset === 'sunsetWarm';
          const skyKey = `kit:sky:${preset}:${o.skyTop || ''}:${o.skyBottom || ''}`;
          const skyTex = V.texture(skyKey, (ctx, w, h) => {
            const grad = ctx.createLinearGradient(0, 0, 0, h);
            if (isRainNight) {
              grad.addColorStop(0, o.skyTop || '#0b1629');
              grad.addColorStop(0.65, '#172c4d');
              grad.addColorStop(1, o.skyBottom || '#1e3a5f');
            } else if (isSunset) {
              grad.addColorStop(0, o.skyTop || '#7c3aed');
              grad.addColorStop(0.5, '#f97316');
              grad.addColorStop(1, o.skyBottom || '#fde68a');
            } else {
              grad.addColorStop(0, o.skyTop || '#38bdf8');
              grad.addColorStop(0.6, '#7dd3fc');
              grad.addColorStop(1, o.skyBottom || '#e0f2fe');
            }
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, w, h);
            if (!isRainNight) {
              ctx.fillStyle = isSunset ? 'rgba(255, 247, 237, 0.72)' : 'rgba(255, 255, 255, 0.65)';
              for (const [cx, cy, r0] of [[w * 0.22, h * 0.28, 34], [w * 0.29, h * 0.27, 26], [w * 0.72, h * 0.22, 30], [w * 0.79, h * 0.23, 24]]) {
                ctx.beginPath(); ctx.arc(cx, cy, r0, 0, Math.PI * 2); ctx.fill();
              }
            }
          }, { width: 512, height: 512 });

          const skyBackdrop = new T.Mesh(
            new T.PlaneGeometry(46, 28),
            new T.MeshBasicMaterial({ map: skyTex, depthWrite: false, fog: false }),
          );
          skyBackdrop.position.set(0, floorY + 11.5, -16);
          skyBackdrop.name = 'skyBackdrop';
          g.add(skyBackdrop);

          // Paved courtyard + lawn ground plane (grounded at floorY)
          const groundTex = V.texture(`kit:storyGround:${preset}`, (ctx, w, h) => {
            ctx.fillStyle = isRainNight ? '#273449' : isSunset ? '#9ca3af' : '#cbd5e1';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = isRainNight ? 'rgba(15,23,42,0.4)' : 'rgba(100,116,139,0.28)';
            ctx.lineWidth = 2;
            const step = w / 8;
            for (let i = 0; i <= 8; i++) {
              ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, h); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(w, i * step); ctx.stroke();
            }
          }, { width: 256, height: 256 });
          groundTex.wrapS = T.RepeatWrapping; groundTex.wrapT = T.RepeatWrapping;
          groundTex.repeat.set(8, 8);
          const paved = new T.Mesh(
            new T.PlaneGeometry(34, 34),
            new T.MeshStandardMaterial({
              map: groundTex,
              roughness: isRainNight ? 0.34 : 0.82,
              metalness: isRainNight ? 0.16 : 0.04,
              envMapIntensity: isRainNight ? 0.75 : 0.45,
            }),
          );
          paved.rotation.x = -Math.PI / 2;
          paved.position.y = floorY;
          paved.receiveShadow = true;
          paved.name = 'storyFloor';
          g.add(paved);

          // Lawn borders left & right for Brookhaven/suburban neighborhood scale
          const lawnMat = new T.MeshStandardMaterial({
            color: isRainNight ? '#14532d' : isSunset ? '#4d7c0f' : '#4ade80',
            roughness: 0.9,
            metalness: 0,
            envMapIntensity: 0.35,
          });
          for (const side of [-1, 1]) {
            const lawn = new T.Mesh(new T.BoxGeometry(10, 0.04, 30), lawnMat);
            lawn.position.set(side * 9.5, floorY + 0.01, -2);
            lawn.receiveShadow = true;
            g.add(lawn);
          }

          // Distant blocky trees/horizon silhouettes for depth
          const trunkMat = new T.MeshStandardMaterial({ color: isRainNight ? '#3f2e21' : '#78350f', roughness: 0.9 });
          const leafMat = new T.MeshStandardMaterial({ color: isRainNight ? '#166534' : '#22c55e', roughness: 0.85 });
          for (const [tx, tz, sc] of [[-6.8, -8.5, 1.1], [-4.5, -10.5, 0.9], [5.4, -9.8, 1.15], [7.2, -7.8, 0.95]]) {
            const trunk = new T.Mesh(new T.BoxGeometry(0.42 * sc, 1.8 * sc, 0.42 * sc), trunkMat);
            trunk.position.set(tx, floorY + 0.9 * sc, tz);
            const canopy = new T.Mesh(new T.BoxGeometry(1.65 * sc, 1.55 * sc, 1.65 * sc), leafMat);
            canopy.position.set(tx, floorY + 2.35 * sc, tz);
            g.add(trunk, canopy);
          }

          const cs = new T.Mesh(
            new T.PlaneGeometry(o.contactSize ?? 6.5, o.contactSize ?? 6.5),
            new T.MeshBasicMaterial({ map: contactShadowTex(isRainNight ? '#020617' : '#334155'), transparent: true, opacity: isRainNight ? 0.45 : 0.25, depthWrite: false }),
          );
          cs.rotation.x = -Math.PI / 2; cs.position.y = floorY + 0.008; cs.name = 'contactShadow';
          g.add(cs);

          // Optional crisp 3D rain streaks for rainyNight (or o.rain === true)
          if (isRainNight || o.rain) {
            const rainDrops = [];
            const rainGeo = new T.CylinderGeometry(0.012, 0.012, 0.48, 4);
            const rainMat = new T.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.48, depthWrite: false });
            let rs = 1337;
            const rrnd = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return (rs >>> 8) / 16777216; };
            for (let i = 0; i < 42; i++) {
              const drop = new T.Mesh(rainGeo, rainMat);
              const bx = (rrnd() - 0.5) * 9.5;
              const by = rrnd() * 6.5;
              const bz = (rrnd() - 0.5) * 7.5;
              const spd = 6.5 + rrnd() * 3.5;
              drop.rotation.z = -0.14;
              drop.position.set(bx, by, bz);
              g.add(drop);
              rainDrops.push({ mesh: drop, bx, by, bz, spd });
            }
            g.userData.updateRain = (t = 0) => {
              const tt = Number.isFinite(t) ? t : 0;
              for (let i = 0; i < rainDrops.length; i++) {
                const dr = rainDrops[i];
                const yWrap = 6.2 - ((dr.by + tt * dr.spd) % 6.2);
                dr.mesh.position.y = floorY + yWrap;
                dr.mesh.position.x = dr.bx - (6.2 - yWrap) * 0.08;
              }
            };
          } else {
            g.userData.updateRain = () => {};
          }
          g.userData.topY = o.y ?? 0;
          return g;
        }

        // Smooth curved L-sweep infinity cyclorama (normals face +Y on floor and +Z on back wall)
        const pts = [];
        const frontZ = depth * .48, backZ = -depth * .24;
        const floorSteps = 4;
        for (let i = 0; i <= floorSteps; i++) {
          const z = frontZ + (backZ - frontZ) * (i / floorSteps);
          pts.push([floorY, z]);
        }
        const arcSteps = 12;
        for (let i = 1; i <= arcSteps; i++) {
          const ang = (i / arcSteps) * (Math.PI / 2);
          pts.push([floorY + r * (1 - Math.cos(ang)), backZ - r * Math.sin(ang)]);
        }
        pts.push([floorY + height, backZ - r]);

        const segsX = 2;
        const pos = [], uvs = [], indices = [];
        for (let ix = 0; ix <= segsX; ix++) {
          const u = ix / segsX;
          const x = (u - .5) * width;
          for (let ip = 0; ip < pts.length; ip++) {
            pos.push(x, pts[ip][0], pts[ip][1]);
            uvs.push(u, ip / (pts.length - 1));
          }
        }
        const stride = pts.length;
        for (let ix = 0; ix < segsX; ix++) {
          for (let ip = 0; ip < stride - 1; ip++) {
            const a = ix * stride + ip, b = (ix + 1) * stride + ip;
            const dIdx = (ix + 1) * stride + ip + 1, cIdx = ix * stride + ip + 1;
            indices.push(a, b, dIdx, a, dIdx, cIdx);
          }
        }
        const sweepGeo = new T.BufferGeometry();
        sweepGeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        sweepGeo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
        sweepGeo.setIndex(indices);
        sweepGeo.computeVertexNormals();

        const isDark = preset === 'darkShowroom' || preset === 'gridStudio';
        const baseColor = o.color ?? (preset === 'darkShowroom' ? '#090e1a' : preset === 'gridStudio' ? '#0d1526' : (colorLum(c.paper) > .25 ? c.paper : '#111827'));
        const sweepMat = preset === 'darkShowroom'
          ? new T.MeshStandardMaterial({ color: baseColor, roughness: o.roughness ?? .58, metalness: .12, envMapIntensity: .42 })
          : new T.MeshStandardMaterial({ color: baseColor, roughness: o.roughness ?? .9, metalness: .02, envMapIntensity: .45 });
        const sweepMesh = new T.Mesh(sweepGeo, sweepMat);
        sweepMesh.receiveShadow = true; sweepMesh.name = 'cycSweep';
        g.add(sweepMesh);

        if (preset === 'gridStudio') {
          const gridTex = V.texture('kit:gridFloor:' + (c.accent || '#38bdf8'), (ctx, w, h) => {
            const gCol = new T.Color(c.accent || '#38bdf8');
            const rr = Math.round(gCol.r * 255), gg = Math.round(gCol.g * 255), bb = Math.round(gCol.b * 255);
            const step = w / 16;
            ctx.strokeStyle = `rgba(${rr},${gg},${bb},0.22)`;
            ctx.lineWidth = 1.5;
            for (let i = 0; i <= 16; i++) {
              const p = i * step;
              ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, h); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(w, p); ctx.stroke();
            }
            ctx.globalCompositeOperation = 'destination-in';
            const rad = ctx.createRadialGradient(w / 2, h / 2, w * .08, w / 2, h / 2, w * .48);
            rad.addColorStop(0, 'rgba(255,255,255,1)');
            rad.addColorStop(.7, 'rgba(255,255,255,0.45)');
            rad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = rad;
            ctx.fillRect(0, 0, w, h);
          }, { width: 512, height: 512 });
          const gridPlane = new T.Mesh(new T.PlaneGeometry(14, 14), new T.MeshBasicMaterial({ map: gridTex, transparent: true, depthWrite: false, opacity: o.gridOpacity ?? .82 }));
          gridPlane.rotation.x = -Math.PI / 2; gridPlane.position.y = floorY + .004; gridPlane.name = 'gridDecal';
          g.add(gridPlane);
        }

        if (preset === 'darkShowroom' && o.ring !== false) {
          const ringMat = makePresetMaterial('emissive', c, { color: o.ringColor ?? c.accent, emissiveIntensity: o.ringIntensity ?? 1.45 });
          const ring = new T.Mesh(new T.TorusGeometry(o.ringRadius ?? 2.3, .02, 12, 64), ringMat);
          ring.rotation.x = Math.PI / 2; ring.position.y = floorY + .012; ring.name = 'showroomRing';
          g.add(ring);
        }

        const cs = new T.Mesh(
          new T.PlaneGeometry(o.contactSize ?? 4.6, o.contactSize ?? 4.6),
          new T.MeshBasicMaterial({ map: contactShadowTex(isDark ? '#020617' : c.ink), transparent: true, opacity: o.contactOpacity ?? (isDark ? .52 : .32), depthWrite: false }),
        );
        cs.rotation.x = -Math.PI / 2; cs.position.y = floorY + .005; cs.name = 'contactShadow';
        g.add(cs);
        g.userData.topY = o.y ?? 0;
        return g;
      });
      if (o.stage?.scene) {
        o.stage.scene.userData.floorY = o.y ?? 0;
        const c = theme(o);
        const preset = String(o.preset ?? 'cyclorama');
        const DAY_SAFE_PRESETS = new Set(['vibrantday', 'officeday', 'classroom', 'islandbeach', 'citystreet']);
        const BRIGHT_INDOOR_PRESETS = new Set(['interiorroom', 'cafeinterior', 'hospitalroom', 'sunsetwarm']);
        const presetLower = preset.toLowerCase();
        const isBrightStage = DAY_SAFE_PRESETS.has(presetLower) || BRIGHT_INDOOR_PRESETS.has(presetLower);
        o.stage.scene.userData.brightStage = isBrightStage;
        if (o.stage.renderOptions && o.bloom === undefined && isBrightStage) {
          o.stage.renderOptions.bloom = false;
        }
        if (preset === 'vibrantDay') {
          if (o.stage.keyLight) { o.stage.keyLight.color.set('#fff9ec'); o.stage.keyLight.intensity = o.keyIntensity ?? 1.6; }
          if (o.stage.fill) { o.stage.fill.color.set('#dbeafe'); o.stage.fill.groundColor.set('#94a3b8'); o.stage.fill.intensity = o.fill ?? 0.72; }
          if (o.stage.rim) { o.stage.rim.color.set('#fef08a'); o.stage.rim.intensity = o.rimIntensity ?? 0.62; }
          o.stage.scene.environmentIntensity = o.envIntensity ?? 0.42;
          if (o.fog !== false) o.stage.scene.fog = new T.FogExp2(o.fogColor ?? '#cfe8ff', o.fogDensity ?? 0.011);
        } else if (preset === 'sunsetWarm') {
          if (o.stage.keyLight) { o.stage.keyLight.color.set('#ffe4c4'); o.stage.keyLight.intensity = Math.min(1.8, o.keyIntensity ?? 1.55); }
          if (o.stage.fill) { o.stage.fill.color.set('#fed7aa'); o.stage.fill.groundColor.set('#475569'); o.stage.fill.intensity = Math.min(0.85, o.fill ?? 0.68); }
          if (o.stage.rim) { o.stage.rim.color.set('#fb923c'); o.stage.rim.intensity = Math.min(0.95, o.rimIntensity ?? 0.78); }
          o.stage.scene.environmentIntensity = Math.min(0.45, o.envIntensity ?? 0.38);
          if (o.fog !== false) o.stage.scene.fog = new T.FogExp2(o.fogColor ?? '#e6b48c', o.fogDensity ?? 0.012);
        } else if (preset === 'rainyNight') {
          if (o.stage.keyLight) { o.stage.keyLight.color.set('#dbeafe'); o.stage.keyLight.intensity = o.keyIntensity ?? 2.15; }
          if (o.stage.fill) { o.stage.fill.color.set('#93c5fd'); o.stage.fill.groundColor.set('#334155'); o.stage.fill.intensity = o.fill ?? 1.25; }
          if (o.stage.rim) { o.stage.rim.color.set('#38bdf8'); o.stage.rim.intensity = o.rimIntensity ?? 1.55; }
          o.stage.scene.environmentIntensity = o.envIntensity ?? 0.7;
          if (o.fog !== false) o.stage.scene.fog = new T.FogExp2(o.fogColor ?? '#152842', o.fogDensity ?? 0.015);
        } else if (applyPackBackdropLighting(T, o.stage, stageGroup, preset, o)) {
          // Pack backdrops configure their balanced key/fill/rim/fog lighting via applyPackBackdropLighting
        } else if (o.fog !== false) {
          const defaultFog = o.color ?? (preset === 'darkShowroom' ? '#090e1a' : preset === 'gridStudio' ? '#0d1526' : (colorLum(c.paper) > .25 ? c.paper : '#111827'));
          o.stage.scene.fog = new T.FogExp2(o.fogColor ?? defaultFog, o.fogDensity ?? .022);
        }
        // Keep bright/indoor scenes naturally balanced instead of blowing out text, badges, or faces.
        if (isBrightStage) {
          if (o.stage.keyLight && o.stage.keyLight.intensity > 1.85) o.stage.keyLight.intensity = 1.85;
          if (o.stage.fill && o.stage.fill.intensity > 0.85) o.stage.fill.intensity = 0.85;
          if (o.stage.rim && o.stage.rim.intensity > 1.0) o.stage.rim.intensity = 1.0;
          if (o.stage.scene.environmentIntensity > 0.48) o.stage.scene.environmentIntensity = 0.48;
        }
      }
      return stageGroup;
    },
    pedestal(key, o = {}) {
      return cache('pedestal', key, () => {
        const g = new T.Group(), c = theme(o);
        const variant = String(o.variant ?? 'cylinder');
        const y0 = o.y ?? 0, h = o.h ?? .34;
        g.name = 'pedestal';
        g.userData.isStageEnv = true;
        g.userData.topY = y0 + h;
        const mainPreset = o.preset ?? (variant === 'desk' ? 'wood' : 'matte');
        const matMain = makePresetMaterial(mainPreset, c, o.color ? { color: o.color } : { color: variant === 'desk' ? '#7a5234' : liftIfDark(c.surface, '#273244', .22, .65), envMapIntensity: .55 });
        const matTrim = makePresetMaterial(o.trimPreset ?? 'brushedMetal', c, { color: o.trimColor ?? c.metal });

        if (variant === 'desk') {
          const w = o.w ?? 4.8, d = o.d ?? 2.8, topT = Math.min(.16, h);
          const RBox = V.addons?.RoundedBoxGeometry;
          const topMesh = new T.Mesh(RBox ? new RBox(w, topT, d, 3, .04) : rounded(w, topT, d, .04), matMain);
          topMesh.position.set(0, y0 + h - topT / 2, 0); topMesh.castShadow = true; topMesh.receiveShadow = true;
          const legH = 1.4;
          for (const lx of [-w * .42, w * .42]) {
            const leg = new T.Mesh(new T.BoxGeometry(.09, legH, d * .76), matTrim);
            leg.position.set(lx, y0 + h - topT - legH / 2, 0); leg.castShadow = true; leg.receiveShadow = true;
            g.add(leg);
          }
          g.add(topMesh);
        } else if (variant === 'roundedSlab') {
          const w = o.w ?? 2.3, d = o.d ?? 1.8, r = Math.min(o.radius ?? .12, w * .35, h * .45, d * .35);
          const RBox = V.addons?.RoundedBoxGeometry;
          const slab = new T.Mesh(RBox ? new RBox(w, h, d, 4, r) : rounded(w, h, d, r), matMain);
          slab.position.set(0, y0 + h / 2, 0); slab.castShadow = true; slab.receiveShadow = true;
          const inlay = new T.Mesh(RBox ? new RBox(w * .94, .035, d * .94, 2, .01) : new T.BoxGeometry(w * .94, .035, d * .94), matTrim);
          inlay.position.set(0, y0 + .035, 0); inlay.receiveShadow = true;
          g.add(slab, inlay);
        } else {
          const rad = o.radius ?? 1.25;
          const baseH = h * .72, collarH = h * .1, capH = h * .18;
          const base = new T.Mesh(new T.CylinderGeometry(rad * .98, rad * 1.04, baseH, 48), matMain);
          base.position.set(0, y0 + baseH / 2, 0); base.castShadow = true; base.receiveShadow = true;
          const collarMat = o.glowRim ? makePresetMaterial('emissive', c, { color: o.accentColor ?? c.accent, emissiveIntensity: 1.35 }) : matTrim;
          const collar = new T.Mesh(new T.CylinderGeometry(rad * .95, rad * .95, collarH, 48), collarMat);
          collar.position.set(0, y0 + baseH + collarH / 2, 0); collar.castShadow = true;
          const cap = new T.Mesh(new T.CylinderGeometry(rad * .97, rad, capH, 48), matMain);
          cap.position.set(0, y0 + baseH + collarH + capH / 2, 0); cap.castShadow = true; cap.receiveShadow = true;
          g.add(base, collar, cap);
        }
        return g;
      });
    },
    atmosphere3D(key, o = {}) {
      return cache('atmosphere3D', key, () => {
        const g = new T.Group(), c = theme(o);
        g.name = 'atmosphere3D';
        g.userData.isStageEnv = true;
        const count = Math.max(8, Math.min(160, Math.round(o.count ?? 44)));
        const radius = o.radius ?? 4.5;
        const basePos = new Float32Array(count * 3);
        const positions = new Float32Array(count * 3);
        const phases = new Float32Array(count);
        let s = ((o.seed ?? 77) * 2654435761) >>> 0 || 77;
        const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s >>> 8) / 16777216; };
        for (let i = 0; i < count; i++) {
          const x = (rnd() - .5) * 2 * radius, y = .25 + rnd() * 3.4, z = (rnd() - .5) * 2 * radius * .75;
          basePos[i * 3] = x; basePos[i * 3 + 1] = y; basePos[i * 3 + 2] = z;
          positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z;
          phases[i] = rnd() * Math.PI * 2;
        }
        const geo = new T.BufferGeometry();
        const posAttr = new T.BufferAttribute(positions, 3);
        geo.setAttribute('position', posAttr);
        const dotTex = V.texture('kit:dustDot', (ctx, w, h) => {
          const gr = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
          gr.addColorStop(0, 'rgba(255,255,255,1)');
          gr.addColorStop(.4, 'rgba(255,255,255,0.45)');
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
        }, { width: 64, height: 64 });
        const ptsMat = new T.PointsMaterial({
          color: o.color ?? c.accent, map: dotTex, size: o.size ?? .09,
          transparent: true, opacity: o.opacity ?? .55, depthWrite: false, blending: T.AdditiveBlending,
        });
        const points = new T.Points(geo, ptsMat);
        points.name = 'dustParticles';
        g.add(points);

        if (o.lightCone) {
          const coneTex = V.texture('kit:lightCone:' + (o.coneColor || c.paper || '#ffffff'), (ctx, w, h) => {
            const col = new T.Color(o.coneColor || '#fff7e6');
            const rr = Math.round(col.r * 255), gg = Math.round(col.g * 255), bb = Math.round(col.b * 255);
            const gr = ctx.createLinearGradient(0, 0, 0, h);
            gr.addColorStop(0, `rgba(${rr},${gg},${bb},0.36)`);
            gr.addColorStop(.6, `rgba(${rr},${gg},${bb},0.12)`);
            gr.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
            ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
          }, { width: 64, height: 256 });
          const cone = new T.Mesh(
            new T.CylinderGeometry(o.coneTopR ?? .55, o.coneBotR ?? 2.6, o.coneHeight ?? 6.5, 32, 1, true),
            new T.MeshBasicMaterial({ map: coneTex, transparent: true, opacity: o.coneOpacity ?? .16, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending }),
          );
          cone.position.set(o.coneX ?? 0, (o.coneHeight ?? 6.5) / 2, o.coneZ ?? 0);
          cone.name = 'lightCone';
          g.add(cone);
        }

        g.userData.update = (t = 0) => {
          const arr = posAttr.array;
          const spd = o.speed ?? .45;
          for (let i = 0; i < count; i++) {
            const ph = phases[i];
            arr[i * 3] = basePos[i * 3] + Math.sin(t * spd + ph) * .18;
            arr[i * 3 + 1] = basePos[i * 3 + 1] + Math.cos(t * spd * .75 + ph * 1.3) * .14;
            arr[i * 3 + 2] = basePos[i * 3 + 2] + Math.sin(t * spd * .6 + ph * .7) * .12;
          }
          posAttr.needsUpdate = true;
        };
        return g;
      });
    },
    frame3D(stage, subject, o = {}) {
      if (!stage?.camera || !stage?.scene) throw new Error('frame3D requires a stage from V.kit.studio');
      const { scene, camera } = stage, R = V.R;
      const vw = o.w ?? R.W, vh = o.h ?? R.H, aspect = vw / vh;
      const box = new T.Box3();
      const tmpBox = new T.Box3();
      const subjects = Array.isArray(subject) ? subject : (subject ? [subject] : scene.children.filter(ch => !ch.userData?.isStageEnv));
      scene.updateMatrixWorld(true);
      const computeUnionBox = (list) => {
        const out = new T.Box3();
        for (const sub of list) {
          if (!sub || sub.visible === false) continue;
          if (!o.useLiveBox && sub.userData?._restLocalBox) {
            tmpBox.copy(sub.userData._restLocalBox).applyMatrix4(sub.matrixWorld);
            out.union(tmpBox);
          } else {
            tmpBox.setFromObject(sub);
            if (!tmpBox.isEmpty()) out.union(tmpBox);
          }
        }
        return out;
      };
      box.copy(computeUnionBox(subjects));
      if (aspect < .85 && subjects.length > 1 && !o.keepSpread && !box.isEmpty()) {
        const heroes = subjects.filter(sub => sub?.visible !== false && sub?.userData?.isHeroActor === true);
        if (heroes.length > 0) {
          const fullSize = new T.Vector3();
          box.getSize(fullSize);
          const spread = Math.hypot(fullSize.x, fullSize.z);
          if (spread > 2.9) {
            const heroBox = computeUnionBox(heroes);
            if (!heroBox.isEmpty()) {
              const heroCenter = new T.Vector3();
              heroBox.getCenter(heroCenter);
              const nearCenter = new T.Vector3();
              const focused = subjects.filter(sub => {
                if (!sub || sub.visible === false) return false;
                if (sub.userData?.isHeroActor === true) return true;
                const sb = computeUnionBox([sub]);
                if (sb.isEmpty()) return false;
                sb.getCenter(nearCenter);
                return nearCenter.distanceTo(heroCenter) <= 2.6;
              });
              const focusedBox = computeUnionBox(focused);
              if (!focusedBox.isEmpty()) {
                // Smoothly blend from full box to focused hero box (pure fn of t, no sudden camera snap).
                const u = Math.max(0, Math.min(1, (spread - 2.9) / 1.5));
                const w = u * u * (3 - 2 * u);
                box.min.lerp(focusedBox.min, w);
                box.max.lerp(focusedBox.max, w);
              }
            }
          }
        }
      }
      if (box.isEmpty()) box.setFromCenterAndSize(new T.Vector3(0, .9, 0), new T.Vector3(1.8, 1.8, 1.8));
      const size = new T.Vector3(); box.getSize(size);
      const center = new T.Vector3(); box.getCenter(center);
      size.set(Math.max(.5, size.x), Math.max(.5, size.y), Math.max(.5, size.z));
      const radius = Math.max(.45, size.length() * .5);

      const dur = Math.max(.4, o.dur ?? 5);
      const rawP = Math.max(0, Math.min(1, (o.t ?? 0) / dur));
      const s = rawP * rawP * (3 - 2 * rawP);
      const preset = String(o.preset ?? 'heroOrbit');
      let azim = .42 - s * .72, elev = .30 - s * .06, dolly = 1.04 - s * .10;
      let fill = o.fill ?? (aspect < .85 ? .44 : .52);
      if (preset === 'dollyReveal') { azim = .22 - s * .18; elev = .24; dolly = 1.24 - s * .28; }
      else if (preset === 'lowDramatic') { azim = -.28 + s * .48; elev = .12 + s * .08; dolly = 1.06 - s * .12; }
      else if (preset === 'isometricPan') { azim = .74 + s * .18; elev = .58; dolly = 1.02 - s * .06; }
      else if (preset === 'macroInspect') { azim = -.42 + s * .78; elev = .36 - s * .12; fill *= 1.16; dolly = .96; }
      else if (preset === 'turntableShot') { azim = o.baseYaw ?? .35; elev = .28; dolly = .98 + .04 * Math.sin(rawP * Math.PI); }

      if (Number.isFinite(o.yaw)) azim = o.yaw;
      if (Number.isFinite(o.pitch)) elev = o.pitch;
      fill = Math.max(.18, Math.min(.78, fill));

      const safeZone = o.safeZone ?? (aspect < .85 ? 'top-title' : 'center');
      const yBias = safeZone === 'top-title' ? size.y * .08 : safeZone === 'bottom-caption' ? -size.y * .08 : 0;
      const target = new T.Vector3(center.x + (o.offsetX ?? 0), center.y + yBias + (o.offsetY ?? 0), center.z + (o.offsetZ ?? 0));

      const appW = Math.abs(Math.cos(azim)) * size.x + Math.abs(Math.sin(azim)) * size.z;
      const appH = Math.abs(Math.cos(elev)) * size.y + Math.abs(Math.sin(elev)) * Math.max(size.x, size.z) * .55;

      let dist = 5;
      if (camera.isPerspectiveCamera) {
        camera.aspect = aspect; camera.updateProjectionMatrix();
        const vHalf = T.MathUtils.degToRad(camera.fov) * .5;
        const hHalf = Math.atan(Math.tan(vHalf) * aspect);
        const distV = (appH * .5 / fill) / Math.tan(vHalf);
        const distH = (appW * .5 / Math.min(.88, fill * (aspect < .85 ? 1.55 : 1.1))) / Math.tan(hHalf);
        dist = Math.max(distV, distH, radius * 1.95) * dolly * (o.distanceMul ?? 1);
      } else if (camera.isOrthographicCamera) {
        const spanV = appH / fill;
        const spanH = (appW / Math.min(.9, fill * 1.35)) / aspect;
        stage.span = Math.max(spanV, spanH) * dolly * (o.distanceMul ?? 1);
        dist = Math.max(8, stage.span * 2.2);
      }

      const cosE = Math.cos(elev);
      camera.position.set(
        target.x + Math.sin(azim) * cosE * dist,
        target.y + Math.sin(elev) * dist,
        target.z + Math.cos(azim) * cosE * dist,
      );
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      if (stage.target?.copy) stage.target.copy(target);
      return { center, size, radius, distance: dist, target };
    },
    rig3DMotion(targetObj, o = {}) {
      if (!targetObj?.isObject3D) return;
      const mode = String(o.mode ?? 'springAssemble');
      const clamp01 = v => Math.max(0, Math.min(1, Number(v) || 0));

      // Drill down single-child normalization wrappers from V.kit.model() to reach real named sub-parts
      let host = targetObj;
      while (host.children?.length === 1 && !host.isMesh && !host.userData?._rigParts) {
        host = host.children[0];
      }
      const parts = Array.isArray(o.parts) ? o.parts : (host.children?.length ? host.children : [host]);
      if (!targetObj.userData._rigSnapshot) {
        targetObj.updateMatrixWorld(true);
        const restBox = new T.Box3().setFromObject(targetObj);
        const inv = targetObj.matrixWorld.clone().invert();
        restBox.applyMatrix4(inv);
        if (!restBox.isEmpty()) targetObj.userData._restLocalBox = restBox;

        const entries = parts.map((p, idx) => {
          const b = new T.Box3().setFromObject(p);
          const c = new T.Vector3(); b.getCenter(c);
          return {
            node: p,
            pos: p.position.clone(),
            rot: p.rotation.clone(),
            scale: p.scale.clone(),
            centerY: c.y,
            center: c,
            idx,
          };
        });
        entries.sort((a, b) => a.centerY - b.centerY || a.idx - b.idx);
        targetObj.userData._rigSnapshot = entries;
        targetObj.userData._hostCenter = entries.reduce((acc, e) => acc.add(e.center), new T.Vector3()).divideScalar(Math.max(1, entries.length));
      }

      const entries = targetObj.userData._rigSnapshot;
      const n = entries.length;
      if (mode === 'rest') {
        for (const e of entries) { e.node.position.copy(e.pos); e.node.rotation.copy(e.rot); e.node.scale.copy(e.scale); e.node.visible = true; }
        return;
      }
      if (mode === 'floatTurntable') {
        const t = Number.isFinite(o.t) ? o.t : 0;
        for (const e of entries) { e.node.position.copy(e.pos); e.node.rotation.copy(e.rot); e.node.scale.copy(e.scale); e.node.visible = true; }
        targetObj.rotation.y = (o.baseYaw ?? 0) + Math.sin(t * (o.freq ?? .75)) * (o.swing ?? .28);
        if (o.bob !== false) targetObj.position.y = (o.baseY ?? 0) + Math.sin(t * 1.8) * (o.bobAmt ?? .045);
        return;
      }
      if (mode === 'explodedView') {
        const amt = Math.max(0, Math.min(2, Number(o.amount ?? o.progress ?? 0))) * (o.spread ?? .65);
        const hc = targetObj.userData._hostCenter;
        for (let i = 0; i < n; i++) {
          const e = entries[i];
          const dir = e.center.clone().sub(hc);
          if (dir.lengthSq() < 1e-4) dir.set(0, i - (n - 1) * .5, 0);
          dir.normalize();
          e.node.position.copy(e.pos).addScaledVector(dir, amt);
          e.node.rotation.copy(e.rot);
          e.node.scale.copy(e.scale);
          e.node.visible = true;
        }
        return;
      }
      // Default: springAssemble
      const p = clamp01(o.progress ?? 1);
      const dropH = o.dropHeight ?? 1.1;
      for (let i = 0; i < n; i++) {
        const e = entries[i];
        const delay = n > 1 ? (i / (n - 1)) * .45 : 0;
        const local = clamp01((p - delay) / .55);
        const easeBack = local >= 1 ? 1 : (local <= 0 ? 0 : 1 + 1.45 * Math.pow(local - 1, 3) + .45 * Math.pow(local - 1, 2));
        const sc = Math.max(.001, Math.min(1.06, easeBack));
        e.node.visible = local > .01;
        e.node.position.set(e.pos.x, e.pos.y + (1 - easeBack) * dropH, e.pos.z);
        e.node.rotation.set(e.rot.x + (1 - easeBack) * .18, e.rot.y, e.rot.z);
        e.node.scale.set(e.scale.x * sc, e.scale.y * sc, e.scale.z * sc);
      }
    },
    callout3D(stage, anchor, o = {}) {
      if (!stage?.camera) throw new Error('callout3D requires stage');
      const R = V.R, ctx = R.ctx, c = theme(o);
      const vw = o.viewportW ?? R.W, vh = o.viewportH ?? R.H, vx = o.viewportX ?? 0, vy = o.viewportY ?? 0;
      const p = Math.max(0, Math.min(1, o.progress ?? 1));
      if (p <= .02) return { visible: false };

      let point = anchor, obj = o.object ?? null;
      if (anchor?.isObject3D) {
        const b = new T.Box3().setFromObject(anchor);
        const mid = new T.Vector3();
        if (!b.isEmpty()) {
          b.getCenter(mid);
          if (!Array.isArray(o.offset)) mid.y = b.min.y + (b.max.y - b.min.y) * .72;
        }
        if (Array.isArray(o.offset)) mid.add(new T.Vector3(...o.offset));
        point = mid; obj = anchor;
      } else if (anchor && typeof anchor === 'object' && anchor.point) {
        point = anchor.point; obj = anchor.object ?? obj;
      }
      const proj = V.project(point, stage.camera, { scene: o.occlusion ? stage.scene : null, object: o.occlusion ? obj : null, occlusion: !!o.occlusion, x: vx, y: vy, w: vw, h: vh });
      if (!proj.visible) return proj;

      const label = String(o.label ?? '');
      const sub = o.sub ? String(o.sub) : '';
      const U = R.U;
      const titleSize = o.size ?? Math.max(15, U * 2.55);
      const subSize = Math.max(13, titleSize * .78);
      const safe = V.projectData?.safe ?? R.__P?.safe ?? {};
      const sx = +(safe.side ?? .06);
      const safeL = R.W * sx, safeR = R.W * (1 - sx);
      const safeT = R.H * Math.max(.16, +(safe.top ?? .08));
      const safeB = R.H * (1 - Math.max(.22, +(safe.bottom ?? .12)));

      ctx.save();
      ctx.font = `700 ${titleSize}px "${(V.projectData?.font || R.__P?.font || 'Geist')}", sans-serif`;
      const tw = ctx.measureText(label).width;
      let sw = 0;
      if (sub) {
        ctx.font = `500 ${subSize}px "${(V.projectData?.font || R.__P?.font || 'Geist')}", sans-serif`;
        sw = ctx.measureText(sub).width;
      }
      const padX = titleSize * .75, padY = titleSize * .48;
      const pillW = Math.min((safeR - safeL) * .48, Math.max(tw, sw) + padX * 2);
      const pillH = sub ? (titleSize * 1.15 + subSize * 1.25 + padY * 1.7) : (titleSize * 1.2 + padY * 1.5);

      const spaceRight = safeR - proj.x, spaceLeft = proj.x - safeL;
      const side = (o.side === 'left' || o.side === 'right') ? o.side : (proj.x > vx + vw * .52 && spaceLeft > pillW + 24 ? 'left' : (spaceRight >= pillW + 24 ? 'right' : (spaceLeft >= spaceRight ? 'left' : 'right')));
      const elbowDx = (side === 'right' ? 1 : -1) * Math.min(vw * .06, titleSize * 1.8);
      const wantUp = proj.y > safeT + pillH * 1.8;
      const elbowDy = (wantUp ? -1 : 1) * Math.max(pillH * 1.25, Math.min(vh * .14, titleSize * 3.1));
      const ex = proj.x + elbowDx, ey = proj.y + elbowDy;
      const stemLen = Math.min(vw * .045, titleSize * 1.1);
      const tx = side === 'right' ? ex + stemLen : ex - stemLen;

      const boxX = Math.max(safeL, Math.min(safeR - pillW, side === 'right' ? tx : tx - pillW));
      const boxY = Math.max(safeT, Math.min(safeB - pillH, ey - pillH * .5));
      const anchorEdgeX = side === 'right' ? boxX : boxX + pillW;
      const anchorEdgeY = boxY + pillH * .5;

      const acc = c.accent || '#38bdf8';
      const easeP = 1 - Math.pow(1 - p, 3);
      ctx.globalAlpha *= easeP;

      // Anchor dot + outer ring
      ctx.fillStyle = acc;
      ctx.beginPath(); ctx.arc(proj.x, proj.y, Math.max(3.5, titleSize * .2), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = acc; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(proj.x, proj.y, Math.max(7, titleSize * .42), 0, Math.PI * 2); ctx.stroke();

      // Animated elbow leader line
      ctx.strokeStyle = acc; ctx.lineWidth = Math.max(1.8, U * .18); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(proj.x, proj.y);
      const p1 = Math.min(1, easeP * 1.8), p2 = Math.max(0, Math.min(1, (easeP - .35) * 1.6));
      ctx.lineTo(proj.x + (ex - proj.x) * p1, proj.y + (ey - proj.y) * p1);
      if (p2 > 0) ctx.lineTo(ex + (anchorEdgeX - ex) * p2, ey + (anchorEdgeY - ey) * p2);
      ctx.stroke();

      // High-contrast rounded pill container
      ctx.globalAlpha *= Math.min(1, easeP * 1.4);
      const isLightPill = !!o.light;
      ctx.fillStyle = o.bg || (isLightPill ? 'rgba(248, 250, 252, 0.95)' : 'rgba(15, 23, 42, 0.92)');
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, pillW, pillH, Math.min(12, pillH * .32));
      ctx.fill();
      ctx.strokeStyle = o.borderColor || acc; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.restore();

      const textColor = o.color || (isLightPill ? '#0f172a' : '#f8fafc');
      const subColor = o.subColor || (isLightPill ? '#475569' : '#94a3b8');
      if (label) {
        R.txt(label, boxX + padX, boxY + padY * .9 + titleSize * .52, R.fit(label, titleSize, pillW - padX * 2, 700), textColor, easeP, 700, 'left');
      }
      if (sub) {
        R.txt(sub, boxX + padX, boxY + padY * 1.1 + titleSize * 1.15 + subSize * .52, R.fit(sub, subSize, pillW - padX * 2, 500), subColor, easeP, 500, 'left');
      }
      V.used('canvas2d');
      return { ...proj, box: { x: boxX, y: boxY, w: pillW, h: pillH } };
    },
    roundedBox(key, o = {}) {
      const w = o.w ?? 1.4, h = o.h ?? 1.4, d = o.d ?? 1.4, radius = o.radius ?? .16;
      if (![w, h, d].every(v => Number.isFinite(v) && v > 0)) throw new Error('roundedBox dimensions must be positive');
      return model('roundedBox', key, o, ({ c, mesh }) => {
        const RBox = V.addons?.RoundedBoxGeometry;
        const geo = RBox ? new RBox(w, h, d, o.segments ?? 4, Math.min(radius, w * .45, h * .45, d * .45)) : rounded(w, h, d, radius);
        const matInst = o.material?.isMaterial
          ? o.material
          : typeof o.material === 'string'
            ? makePresetMaterial(o.material, c, o.materialOpts || {})
            : makePresetMaterial(o.preset || 'ceramic', c, o);
        mesh(geo, matInst, 0, o.center ? 0 : h / 2, 0, 'box');
      });
    },
    model(key, preloadOrOpts = {}, maybeOpts = {}) {
      const preloadKey = typeof preloadOrOpts === 'string' ? preloadOrOpts : key;
      const o = (preloadOrOpts && typeof preloadOrOpts === 'object' ? preloadOrOpts : maybeOpts) || {};
      return model('glb', key, o, ({ g, c, m, parts }) => {
        const item = V.models?.get(String(preloadKey || '').trim());
        if (!item?.gltf?.scene) throw new Error(`3D model "${preloadKey}" not preloaded (call V.model('${preloadKey}') in setup)`);
        const root = item.gltf.scene.clone(true);
        root.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(root);
        const size = new T.Vector3(); box.getSize(size);
        const center = new T.Vector3(); box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const targetSize = Number(o.size) > 0 ? Number(o.size) : 2.0;
        const s = targetSize / maxDim;

        const norm = new T.Group();
        norm.name = 'modelNormalized';
        root.position.set(-center.x * s, (o.center ? -center.y : -box.min.y) * s, -center.z * s);
        root.scale.setScalar(s);
        norm.add(root);

        const shouldRecolor = o.recolor !== false && item.entry?.recolor !== false;
        const heroBodyCol = colorLum(c.surface) < .24 ? liftIfDark(c.surface, '#cbd5e1', .24, .74) : c.surface;
        const darkBodyCol = colorLum(c.ink) < .16 ? liftIfDark(c.ink, '#334155', .16, .5) : c.ink;
        const matCache = new Map();
        const pickPaletteMat = (srcMat, nodeName) => {
          if (!srcMat) return m.body;
          const matKey = srcMat.uuid || srcMat.name || nodeName || 'default';
          if (matCache.has(matKey)) return matCache.get(matKey);
          if (!shouldRecolor || srcMat.map) {
            const kept = srcMat.clone();
            if ('envMapIntensity' in kept) kept.envMapIntensity = 1.0;
            matCache.set(matKey, kept);
            return kept;
          }
          const label = `${srcMat.name || ''} ${nodeName || ''}`.toLowerCase();
          let target = null;
          if (/\b(emissive|glow|led|flame|core|neon|beam)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: c.accent2, emissive: c.accent2, emissiveIntensity: 2.25, roughness: .25, metalness: .1, envMapIntensity: 1.0 });
          } else if (/\b(glass|window|lens|screen|visor|translucent)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: '#e6f4ff', roughness: .1, metalness: 0, transmission: .76, transparent: true, opacity: .88, ior: 1.48, thickness: .42, clearcoat: 1, envMapIntensity: 1.2 });
          } else if (/\b(accent2|secondary|gold|warm|highlight)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: c.accent2, metalness: .35, roughness: .26, clearcoat: .45, clearcoatRoughness: .16, envMapIntensity: 1.1 });
          } else if (/\b(accent|accent1|brand)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: c.accent, metalness: .28, roughness: .3, clearcoat: .4, clearcoatRoughness: .18, envMapIntensity: 1.05 });
          } else if (/\b(dark|ink|shadow|tire|wheel)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: darkBodyCol, metalness: .24, roughness: .42, clearcoat: .22, envMapIntensity: 1.0 });
          } else if (/\b(metal|steel|chrome|silver|aluminum|rim|frame)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: c.metal, metalness: .88, roughness: .22, clearcoat: .3, clearcoatRoughness: .15, envMapIntensity: 1.18, bumpMap: microMap('brushed'), bumpScale: .01 });
          } else if (/\b(primary|body|surface|shell|ceramic)\b/.test(label)) {
            target = new T.MeshPhysicalMaterial({ color: heroBodyCol, metalness: .12, roughness: .28, clearcoat: .48, clearcoatRoughness: .15, envMapIntensity: 1.08 });
          } else {
            const col = srcMat.color || new T.Color('#cccccc');
            const hsl = { h: 0, s: 0, l: 0 };
            col.getHSL(hsl);
            const emissiveLum = srcMat.emissive ? (srcMat.emissive.r + srcMat.emissive.g + srcMat.emissive.b) : 0;
            if (emissiveLum > 0.25) {
              target = new T.MeshPhysicalMaterial({ color: c.accent2, emissive: c.accent2, emissiveIntensity: 1.35, roughness: .3, envMapIntensity: 1.0 });
            } else if (srcMat.transparent && (srcMat.opacity ?? 1) < 0.85) {
              target = new T.MeshPhysicalMaterial({ color: '#e6f4ff', roughness: .12, transmission: .7, transparent: true, opacity: .86, ior: 1.45, thickness: .38, clearcoat: 1, envMapIntensity: 1.1 });
            } else if ((srcMat.metalness ?? 0) >= 0.65) {
              target = new T.MeshPhysicalMaterial({ color: c.metal, metalness: .86, roughness: .24, clearcoat: .28, envMapIntensity: 1.15, bumpMap: microMap('brushed'), bumpScale: .01 });
            } else if (hsl.s >= 0.35) {
              const useSec = hsl.h > 0.04 && hsl.h < 0.22;
              target = new T.MeshPhysicalMaterial({ color: useSec ? c.accent2 : c.accent, metalness: .28, roughness: .32, clearcoat: .38, envMapIntensity: 1.05 });
            } else if (hsl.l < 0.28) {
              target = new T.MeshPhysicalMaterial({ color: darkBodyCol, metalness: .22, roughness: .44, envMapIntensity: 1.0 });
            } else {
              target = new T.MeshPhysicalMaterial({ color: heroBodyCol, metalness: .12, roughness: .32, clearcoat: .38, envMapIntensity: 1.05 });
            }
          }
          matCache.set(matKey, target);
          return target;
        };

        root.traverse(node => {
          if (node.name && !parts[node.name]) parts[node.name] = node;
          if (!node.isMesh) return;
          node.castShadow = true;
          node.receiveShadow = true;
          node.material = Array.isArray(node.material)
            ? node.material.map(sm => pickPaletteMat(sm, node.name))
            : pickPaletteMat(node.material, node.name);
        });
        g.add(norm);
      });
    },
    phone(key, o = {}) {
      return model('phone', key, o, ({ m, box, mesh }) => {
        box(1.22, 2.5, .18, m.metal, 0, 1.25, 0, 'body');
        box(1.13, 2.4, .035, m.dark, 0, 1.25, .097);
        box(1.02, 2.24, .025, m.screen, 0, 1.25, .12, 'screen');
        box(.39, .075, .025, m.dark, 0, 2.3, .141);
        box(.36, .025, .025, m.light, 0, .21, .141);
        box(.76, .38, .018, m.accent, 0, 1.87, .14);
        for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) box(.21, .2, .018, (i + j) % 3 ? m.body : m.accent, (i - 1) * .3, 1.38 - j * .32, .14);
        box(.025, .29, .07, m.metal, .627, 1.65, 0);
        const lens = mesh(new T.CylinderGeometry(.034, .034, .02, 16), m.screen, .36, 2.3, .15); lens.rotation.x = Math.PI / 2;
      });
    },
    chip(key, o = {}) {
      return model('chip', key, o, ({ g, m, box, mesh, parts }) => {
        const gpu = o.variant === 'gpu';
        box(gpu ? 3.5 : 2.65, .14, 2.05, m.accent, 0, .12, 0, 'board');
        if (gpu) {
          box(3.28, .27, 1.76, m.dark, 0, .32, 0, 'housing');
          const ring = new T.TorusGeometry(.55, .055, 8, 40), blade = new T.BoxGeometry(.055, .035, .42);
          for (const x of [-.85, .85]) {
            const fan = new T.Group(); fan.position.set(x, .485, 0); mesh(ring, m.metal, x, .48, 0).rotation.x = Math.PI / 2;
            for (let i = 0; i < 9; i++) { const b = new T.Mesh(blade, m.body); b.position.set(Math.sin(i * Math.PI * 2 / 9) * .25, 0, Math.cos(i * Math.PI * 2 / 9) * .25); b.rotation.y = i * Math.PI * 2 / 9 + .5; b.castShadow = true; fan.add(b); }
            fan.name = x < 0 ? 'fanLeft' : 'fanRight'; mesh(new T.CylinderGeometry(.12, .12, .035, 24), m.metal, x, .51, 0); mesh(new T.CylinderGeometry(.04, .04, .04, 16), m.accent, x, .54, 0);
            g.add(fan); parts[fan.name] = fan;
          }
        } else {
          box(1.4, .18, 1.35, m.dark, 0, .29, 0, 'package');
          box(1.08, .075, 1.02, m.metal, 0, .417, 0, 'lid');
          box(.62, .025, .58, m.screen, 0, .47, 0, 'die');
          const pinGeo = new T.BoxGeometry(.075, .035, .18);
          for (let i = 0; i < 12; i++) for (const z of [-.82, .82]) mesh(pinGeo, m.metal, (i - 5.5) * .105, .215, z);
          const trace = new T.BoxGeometry(.025, .008, .26);
          for (let i = 0; i < 12; i++) for (const z of [-.92, .92]) mesh(trace, m.metal, (i - 5.5) * .17, .197, z);
        }
        const capGeo = new T.BoxGeometry(.13, .09, .22);
        for (const x of [-1.1, 1.1]) for (const z of [-.58, -.2, .2, .58]) mesh(capGeo, m.dark, x, .235, z);
        const screwGeo = new T.CylinderGeometry(.045, .045, .02, 12);
        for (const x of [-1.18, 1.18]) for (const z of [-.85, .85]) mesh(screwGeo, m.metal, x, .205, z);
        for (const child of g.children) child.position.y -= .05; // Board rests at y=0.
      });
    },
    servers(key, o = {}) {
      const count = o.count ?? 2;
      if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error('Server count must be 1..4');
      return model('servers', key, o, ({ m, box, mesh }) => {
        const vent = new T.BoxGeometry(.5, .022, .015), led = new T.SphereGeometry(.025, 8, 6);
        for (let n = 0; n < count; n++) {
          const x = (n - (count - 1) / 2) * 1.4;
          box(1.22, 2.7, .95, m.dark, x, 1.38, 0, 'rack' + n);
          box(1.1, 2.53, .05, m.metal, x, 1.38, .48);
          for (let j = 0; j < 6; j++) {
            const y = .35 + j * .405; box(.99, .345, .055, m.body, x, y, .52);
            for (let k = 0; k < 5; k++) mesh(vent, m.dark, x - .12, y - .1 + k * .046, .555);
            mesh(led, m.led, x + .32, y + .06, .56, 'led' + n + '-' + j);
            box(.055, .16, .04, m.metal, x + .41, y, .57);
          }
          for (const footX of [-.44, .44]) box(.17, .06, .55, m.dark, x + footX, .03, 0);
        }
      });
    },
    /* LAPTOP — khối thiếu nhiều nhất cho video công nghệ: bản cũ chỉ có phone/chip/servers, nên cảnh
       "làm việc trên máy" hoặc "demo sản phẩm" phải dựng tay và mỗi project dựng một kiểu.
       parts.base / parts.lid / parts.screen; lid xoay được quanh bản lề bằng parts.lid.rotation.x. */
    laptop(key, o = {}) {
      return model('laptop', key, o, ({ g, m, box, parts }) => {
        box(2.6, .1, 1.76, m.body, 0, .05, 0, 'base');
        box(2.28, .006, 1.46, m.dark, 0, .104, .02);
        box(.44, .004, .26, m.metal, 0, .108, .56);            // trackpad
        const lid = new T.Group(); lid.name = 'lid'; lid.position.set(0, .1, -.86); g.add(lid); parts.lid = lid;
        const lidMesh = (geo, mat, x, y, z, name) => {
          const a = new T.Mesh(geo, mat); a.position.set(x, y, z); a.castShadow = true; a.receiveShadow = true;
          lid.add(a); if (name) parts[name] = a; return a;
        };
        lidMesh(rounded(2.6, 1.68, .09), m.body, 0, .84, 0, 'lidShell');
        lidMesh(new T.PlaneGeometry(2.36, 1.46), m.screen, 0, .84, .048, 'screen').rotation.y = 0;
        lid.rotation.x = o.lidAngle ?? -.12;
      });
    },
    /* TILE — phiến bo góc có mặt phẳng nhận texture/logo (parts.face). Là nền cho thẻ sản phẩm, bảng
       logo và các khối "màn hình nổi" mà không phải dựng lại ExtrudeGeometry mỗi lần. */
    tile(key, o = {}) {
      const w = o.w ?? 1.6, h = o.h ?? 1, d = o.d ?? .12, r = o.radius ?? .14;
      if (![w, h, d].every(v => Number.isFinite(v) && v > 0)) throw new Error('Tile dimensions must be positive');
      return model('tile', key, o, ({ g, m, mesh, parts }) => {
        mesh(rounded(w, h, d, r), m.body, 0, h / 2, 0, 'tile');
        /* Mặt phẳng nhận ảnh/logo: nằm ngay trên mặt trước, hơi nghiêng 0 để không z-fight. */
        const face = new T.Mesh(new T.PlaneGeometry(w * .88, h * .82), new T.MeshStandardMaterial({ color: o.faceColor || '#ffffff', roughness: .65, metalness: 0 }));
        face.position.set(0, h / 2, d / 2 + .002); face.receiveShadow = true; face.name = 'face';
        g.add(face); parts.face = face;
      });
    },

    /* SCALEVAULT3D — kho/bệ pallet 3D tối sâu có đèn rọi từ trên cao + hàng chục cọc tiền/hàng hóa rơi & xếp lớp theo progress. */
    scaleVault3D(key, o = {}) {
      V.used('kit:dossier');
      V.used('three');
      const T = V.THREE;
      const clamp01 = v => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
      const easeOut = p => 1 - Math.pow(1 - clamp01(p), 3);
      const mkSeed = s => {
        let a = ((Number(s) || 19) * 2654435761) >>> 0 || 1;
        return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      };
      const billTex = (accentHex, currencySym) => {
        if (typeof document === 'undefined') return null;
        const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
        const g = cv.getContext('2d');
        g.fillStyle = '#d8e3ce'; g.fillRect(0, 0, 256, 128);
        g.strokeStyle = '#4d6b47'; g.lineWidth = 4; g.strokeRect(10, 10, 236, 108);
        g.strokeStyle = 'rgba(77,107,71,0.35)'; g.lineWidth = 2; g.strokeRect(22, 22, 212, 84);
        g.fillStyle = accentHex || '#e5b842'; g.fillRect(102, 0, 52, 128);
        g.fillStyle = '#243a24'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(currencySym || '$', 54, 64); g.fillText(currencySym || '$', 202, 64);
        const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
        return tex;
      };
      const rig = V.object('kit:scaleVault3D:' + key, () => {
        const pal = theme(o);
        const scene = new T.Scene();
        const camera = new T.PerspectiveCamera(40, 16 / 9, 0.1, 80);
        camera.position.set(4.4, 3.6, 5.4);
        camera.lookAt(0, 0.75, 0);

        const root = new T.Group(); root.name = 'scaleVaultRoot'; scene.add(root);

        // Dark vault floor with subtle shadow receiver
        const floorMat = new T.MeshStandardMaterial({ color: o.floorColor || '#0c0f14', roughness: 0.78, metalness: 0.15 });
        const floor = new T.Mesh(new T.PlaneGeometry(24, 24), floorMat);
        floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.name = 'vaultFloor'; floor.userData.isStageEnv = true;
        root.add(floor);

        // Wooden pallet base (3 runners + 6 top slats)
        const woodMat = new T.MeshStandardMaterial({ color: o.palletColor || '#5e432c', roughness: 0.86, metalness: 0.04 });
        const pallet = new T.Group(); pallet.name = 'pallet';
        for (let i = -1; i <= 1; i++) {
          const beam = new T.Mesh(new T.BoxGeometry(0.18, 0.16, 2.35), woodMat);
          beam.position.set(i * 0.92, 0.08, 0); beam.castShadow = true; beam.receiveShadow = true;
          pallet.add(beam);
        }
        for (let i = 0; i < 6; i++) {
          const z = -1.0 + i * 0.4;
          const slat = new T.Mesh(new T.BoxGeometry(2.3, 0.06, 0.28), woodMat);
          slat.position.set(0, 0.19, z); slat.castShadow = true; slat.receiveShadow = true;
          pallet.add(slat);
        }
        root.add(pallet);

        // Strapped banknote / bullion bundles
        const cols = Math.max(2, Math.min(6, Math.round(o.cols ?? 4)));
        const rows = Math.max(2, Math.min(6, Math.round(o.rows ?? 4)));
        const layers = Math.max(2, Math.min(8, Math.round(o.layers ?? 4)));
        const maxStacks = Math.min(96, cols * rows * layers);
        const bw = 0.44, bh = 0.14, bd = 0.28;
        const tex = billTex(o.strapColor || pal.accent2 || '#eab308', o.currency || '$');
        const stackSideMat = new T.MeshStandardMaterial({ color: o.stackColor || '#c5d1ba', roughness: 0.65, metalness: 0.05 });
        const stackTopMat = new T.MeshStandardMaterial({ map: tex, color: o.stackColor || '#e2ebd7', roughness: 0.52, metalness: 0.05 });
        const stackMats = [stackSideMat, stackSideMat, stackTopMat, stackSideMat, stackSideMat, stackSideMat];
        const stackGeo = new T.BoxGeometry(bw, bh, bd);

        const rng = mkSeed(o.seed ?? 19);
        const bundles = [];
        for (let ly = 0; ly < layers; ly++) {
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              if (bundles.length >= maxStacks) break;
              const mesh = new T.Mesh(stackGeo, stackMats);
              mesh.castShadow = true; mesh.receiveShadow = true;
              const targetX = (c - (cols - 1) * 0.5) * (bw + 0.05) + (rng() - 0.5) * 0.025;
              const targetZ = (r - (rows - 1) * 0.5) * (bd + 0.06) + (rng() - 0.5) * 0.025;
              const targetY = 0.22 + bh * 0.5 + ly * (bh + 0.008);
              const rotY = (rng() - 0.5) * 0.14 + (ly % 2 ? 0.04 : -0.04);
              const idx = bundles.length;
              mesh.position.set(targetX, targetY, targetZ);
              mesh.rotation.y = rotY;
              root.add(mesh);
              bundles.push({ mesh, targetX, targetY, targetZ, rotY, idx, delay: (idx / Math.max(1, maxStacks)) * 0.68 });
            }
          }
        }

        // Dramatic overhead vault spotlight + cool architectural fill
        const amb = new T.AmbientLight('#1f2937', 0.45);
        scene.add(amb);
        const rim = new T.DirectionalLight(pal.accent || '#60a5fa', 0.85);
        rim.position.set(-4.5, 3.2, -4.0);
        scene.add(rim);

        const spot = new T.SpotLight('#fff6e5', 4.8, 18, Math.PI * 0.26, 0.55, 1.1);
        spot.position.set(1.2, 6.2, 1.4);
        spot.castShadow = true;
        spot.shadow.mapSize.set(1024, 1024);
        spot.shadow.bias = -0.0005;
        scene.add(spot);
        scene.add(spot.target);
        spot.target.position.set(0, 0.55, 0);
        if (typeof V.environment === 'function') {
          const envTex = V.environment('studio');
          if (envTex) { scene.environment = envTex; scene.environmentIntensity = 0.65; }
        }

        const rigObj = {
          scene,
          camera,
          root,
          parts: { floor, pallet, bundles, spot, rim, amb },
          focusWorld: new T.Vector3(0, 0.22 + layers * bh * 0.55, 0),
          update(u = {}) {
            const p = clamp01(u.progress ?? 1);
            const t = Number.isFinite(u.t) ? u.t : 0;
            const dropH = u.dropHeight ?? 3.8;
            for (const b of bundles) {
              const local = clamp01((p - b.delay) / 0.32);
              const settle = easeOut(local);
              b.mesh.visible = local > 0.005;
              b.mesh.position.set(b.targetX, b.targetY + (1 - settle) * dropH, b.targetZ);
              b.mesh.rotation.x = (1 - settle) * 0.35;
              b.mesh.rotation.y = b.rotY + (1 - settle) * 0.28;
            }
            const orbit = (u.orbit ?? (p * 0.28 + t * 0.08));
            const dist = u.distance ?? (5.6 - p * 0.65);
            const camY = u.camY ?? (2.8 + p * 0.55);
            camera.position.set(Math.sin(orbit + 0.68) * dist, camY, Math.cos(orbit + 0.68) * dist);
            camera.lookAt(0, 0.45 + layers * bh * 0.35, 0);
          },
          render(u = {}) {
            rigObj.update(u);
            return V.render3D(scene, camera, { shadows: true, toneMapping: 'aces', exposure: u.exposure ?? 1.08, allowBleed: true, ...u });
          },
        };
        rigObj.update(o);
        return rigObj;
      });
      rig.update(o);
      return rig;
    },

    /* GEOEARTH3D — quả địa cầu 3D có nhật thực/ngày-đêm, lưới tọa độ, điểm ghim lat/lon & cung đường nối cầu nối. */
    geoEarth3D(key, o = {}) {
      V.used('kit:dossier');
      V.used('three');
      const T = V.THREE;
      const clamp01 = v => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
      const easeOut = p => 1 - Math.pow(1 - clamp01(p), 3);
      const latLonToVec3 = (lat, lon, radius = 1) => {
        const phi = (90 - lat) * (Math.PI / 180);
        const theta = (lon + 180) * (Math.PI / 180);
        return new T.Vector3(
          -radius * Math.sin(phi) * Math.cos(theta),
          radius * Math.cos(phi),
          radius * Math.sin(phi) * Math.sin(theta)
        );
      };
      const earthTexture = (pal, accentHex) => {
        if (typeof document === 'undefined') return null;
        const w = 1024, h = 512;
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const g = cv.getContext('2d');
        g.fillStyle = o.oceanColor || '#07111e';
        g.fillRect(0, 0, w, h);

        // Graticule grid
        g.strokeStyle = 'rgba(148, 163, 184, 0.14)'; g.lineWidth = 1;
        for (let lon = -150; lon <= 180; lon += 30) {
          const x = ((lon + 180) / 360) * w;
          g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
        }
        for (let lat = -60; lat <= 60; lat += 30) {
          const y = ((90 - lat) / 180) * h;
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }

        // Simplified crisp continental polygons (lon, lat pairs) for zero-CDN offline globe clarity
        const drawPoly = (pts, fill, stroke) => {
          g.beginPath();
          pts.forEach(([lon, lat], i) => {
            const x = ((lon + 180) / 360) * w;
            const y = ((90 - lat) / 180) * h;
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
          });
          g.closePath();
          g.fillStyle = fill; g.fill();
          g.strokeStyle = stroke; g.lineWidth = 1.6; g.stroke();
        };
        const landFill = o.landColor || '#1b2b40';
        const coastStroke = accentHex || pal.accent || '#38bdf8';
        const continents = [
          // North America
          [[-165,65],[-140,70],[-95,72],[-65,58],[-55,46],[-78,30],[-92,16],[-105,18],[-122,36],[-145,58]],
          // South America
          [[-80,10],[-62,10],[-35,-6],[-42,-22],[-56,-36],[-68,-54],[-75,-46],[-81,-6]],
          // Europe + Asia
          [[-10,36],[-8,52],[10,60],[30,68],[75,72],[130,70],[168,65],[155,50],[135,38],[122,26],[109,18],[105,9],[96,15],[80,8],[66,24],[52,25],[36,32],[24,36],[8,40]],
          // Africa
          [[-16,16],[-6,36],[12,34],[32,31],[44,12],[49,2],[39,-16],[28,-33],[17,-32],[12,-14],[8,4],[-8,6]],
          // Australia
          [[114,-22],[130,-12],[144,-14],[153,-26],[148,-38],[132,-34],[116,-33]],
          // Greenland
          [[-52,60],[-20,76],[-35,82],[-60,76]],
        ];
        for (const poly of continents) drawPoly(poly, landFill, coastStroke);

        // Deterministic city-light glowing nodes along populated corridors
        const hubs = [[-74,40],[-87,42],[-118,34],[-46,-23],[0,51],[13,52],[37,55],[55,25],[73,19],[106.7,10.8],[105.8,21.0],[114,22],[121,31],[139,35],[151,-33]];
        for (const [lon, lat] of hubs) {
          const x = ((lon + 180) / 360) * w;
          const y = ((90 - lat) / 180) * h;
          const rg = g.createRadialGradient(x, y, 0.5, x, y, 10);
          rg.addColorStop(0, 'rgba(255, 224, 130, 0.92)');
          rg.addColorStop(1, 'rgba(255, 224, 130, 0)');
          g.fillStyle = rg;
          g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.fill();
        }
        const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
        return tex;
      };

      const rig = V.object('kit:geoEarth3D:' + key, () => {
        const pal = theme(o);
        const scene = new T.Scene();
        const camera = new T.PerspectiveCamera(36, 16 / 9, 0.1, 80);
        camera.position.set(0, 0.4, 5.2);
        camera.lookAt(0, 0, 0);

        const root = new T.Group(); root.name = 'geoEarthRoot'; scene.add(root);
        const globeGroup = new T.Group(); globeGroup.name = 'globeGroup'; root.add(globeGroup);

        const R = 1.45;
        const tex = earthTexture(pal, o.coastColor || pal.accent || '#38bdf8');
        const earthMat = new T.MeshStandardMaterial({
          map: tex,
          roughness: 0.62,
          metalness: 0.12,
          emissive: new T.Color('#091322'),
          emissiveIntensity: 0.45,
        });
        const earthMesh = new T.Mesh(new T.SphereGeometry(R, 64, 48), earthMat);
        earthMesh.name = 'earth';
        globeGroup.add(earthMesh);

        // Subtle atmospheric rim halo shell
        const haloMat = new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: T.BackSide,
          blending: T.AdditiveBlending,
          uniforms: { uGlow: { value: new T.Color(o.glowColor || pal.accent || '#38bdf8') } },
          vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
          fragmentShader: 'uniform vec3 uGlow; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(clamp(0.72 - dot(-vN, vV), 0.0, 1.0), 3.0); gl_FragColor = vec4(uGlow, rim * 0.72); }',
        });
        const halo = new T.Mesh(new T.SphereGeometry(R * 1.075, 48, 36), haloMat);
        halo.name = 'atmosphereHalo';
        globeGroup.add(halo);

        // Orbital telemetry ring around globe
        const ringMat = new T.MeshBasicMaterial({ color: o.ringColor || pal.accent2 || '#f59e0b', transparent: true, opacity: 0.42 });
        const orbitRing = new T.Mesh(new T.TorusGeometry(R * 1.24, 0.008, 12, 96), ringMat);
        orbitRing.rotation.x = Math.PI * 0.42;
        orbitRing.rotation.y = 0.25;
        root.add(orbitRing);

        // Target pin + expanding ground beacon
        const targetLat = o.lat ?? 10.776;
        const targetLon = o.lon ?? 106.701;
        const pinPos = latLonToVec3(targetLat, targetLon, R);
        const pinDir = pinPos.clone().normalize();
        const pinGroup = new T.Group();
        pinGroup.position.copy(pinPos);
        pinGroup.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), pinDir);
        const pinStem = new T.Mesh(new T.CylinderGeometry(0.012, 0.006, 0.22, 12), new T.MeshBasicMaterial({ color: o.pinColor || '#ef4444' }));
        pinStem.position.y = 0.11;
        const pinHead = new T.Mesh(new T.SphereGeometry(0.045, 16, 16), new T.MeshBasicMaterial({ color: o.pinColor || '#ef4444' }));
        pinHead.position.y = 0.23;
        const pinPulse = new T.Mesh(new T.RingGeometry(0.055, 0.085, 32), new T.MeshBasicMaterial({ color: o.pinColor || '#ef4444', side: T.DoubleSide, transparent: true, opacity: 0.85 }));
        pinPulse.rotation.x = -Math.PI / 2;
        pinPulse.position.y = 0.012;
        pinGroup.add(pinStem, pinHead, pinPulse);
        globeGroup.add(pinGroup);

        // Optional flight/transfer geodesic arc from destination -> target
        let arcMesh = null;
        if (Number.isFinite(o.toLat) && Number.isFinite(o.toLon)) {
          const endPos = latLonToVec3(o.toLat, o.toLon, R);
          const mid = pinPos.clone().add(endPos).multiplyScalar(0.5).normalize().multiplyScalar(R * 1.48);
          const curve = new T.QuadraticBezierCurve3(pinPos, mid, endPos);
          const arcGeo = new T.TubeGeometry(curve, 48, 0.014, 8, false);
          const arcMat = new T.MeshBasicMaterial({ color: o.arcColor || pal.accent2 || '#facc15', transparent: true, opacity: 0.9 });
          arcMesh = new T.Mesh(arcGeo, arcMat);
          globeGroup.add(arcMesh);
        }

        // Dramatic eclipse sun key light + deep space fill
        const amb = new T.AmbientLight('#1e293b', 0.42);
        const sun = new T.DirectionalLight('#fff5db', 2.8);
        sun.position.set(4.5, 2.2, 2.8);
        const rimLight = new T.DirectionalLight(pal.accent || '#38bdf8', 1.1);
        rimLight.position.set(-4.2, -1.6, -2.5);
        scene.add(amb, sun, rimLight);

        const targetWorld = new T.Vector3();
        const rigObj = {
          scene,
          camera,
          root,
          parts: { earthMesh, halo, orbitRing, pinGroup, pinPulse, arcMesh, sun, globeGroup },
          targetWorld,
          update(u = {}) {
            const p = clamp01(u.progress ?? 1);
            const t = Number.isFinite(u.t) ? u.t : 0;
            const zoom = clamp01(u.zoom ?? p);
            // Orient target lat/lon toward +Z camera axis smoothly
            const targetLonRad = ((targetLon + 90) * Math.PI) / 180;
            const targetLatRad = (targetLat * Math.PI) / 180;
            const rotY = -targetLonRad + (1 - easeOut(zoom)) * 0.85 + t * (u.spin ?? 0.06);
            const rotX = targetLatRad * 0.65;
            globeGroup.rotation.y = rotY;
            globeGroup.rotation.x = rotX;

            const pulseScale = 1 + ((t * 1.8) % 1) * 1.4;
            pinPulse.scale.setScalar(pulseScale);
            pinPulse.material.opacity = Math.max(0, 0.9 - ((t * 1.8) % 1) * 0.85);

            // Eclipse sun sweep when desired
            const sunTheta = (u.sunAngle ?? (0.55 + p * 0.65));
            sun.position.set(Math.cos(sunTheta) * 5.2, 1.8, Math.sin(sunTheta) * 5.2);

            orbitRing.rotation.z = t * 0.25;
            const dist = u.distance ?? (4.85 - easeOut(zoom) * 1.45);
            camera.position.set(0, 0.25 * (1 - easeOut(zoom)), dist);
            camera.lookAt(0, 0, 0);

            scene.updateMatrixWorld(true);
            pinHead.getWorldPosition(targetWorld);
          },
          render(u = {}) {
            rigObj.update(u);
            return V.render3D(scene, camera, { shadows: false, toneMapping: 'aces', exposure: u.exposure ?? 1.1, ...u });
          },
        };
        rigObj.update(o);
        return rigObj;
      });
      rig.update(o);
      return rig;
    },

    /* GEOCITY3D — sa bàn đô thị 3D (khối tòa nhà extruded + kênh sông + trục đường + tòa nhà điểm nhấn nổi bật). */
    geoCity3D(key, o = {}) {
      V.used('kit:dossier');
      V.used('three');
      const T = V.THREE;
      const clamp01 = v => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
      const easeOut = p => 1 - Math.pow(1 - clamp01(p), 3);
      const mkSeed = s => {
        let a = ((Number(s) || 101) * 2654435761) >>> 0 || 1;
        return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      };
      const mapGroundTex = (pal) => {
        if (typeof document === 'undefined') return null;
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
        const g = cv.getContext('2d');
        g.fillStyle = o.mapBg || '#141923'; g.fillRect(0, 0, 512, 512);
        // Street arterial grid
        g.strokeStyle = 'rgba(148, 163, 184, 0.22)'; g.lineWidth = 4;
        for (let k = 64; k < 512; k += 64) {
          g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 512); g.stroke();
          g.beginPath(); g.moveTo(0, k); g.lineTo(512, k); g.stroke();
        }
        // Winding river channel along bottom-right edge
        if (o.river !== false) {
          g.strokeStyle = '#0f2c47'; g.lineWidth = 54; g.lineCap = 'round';
          g.beginPath(); g.moveTo(0, 440); g.bezierCurveTo(180, 390, 320, 470, 512, 340); g.stroke();
          g.strokeStyle = 'rgba(56, 189, 248, 0.25)'; g.lineWidth = 48;
          g.beginPath(); g.moveTo(0, 440); g.bezierCurveTo(180, 390, 320, 470, 512, 340); g.stroke();
        }
        const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
        return tex;
      };

      const rig = V.object('kit:geoCity3D:' + key, () => {
        const pal = theme(o);
        const scene = new T.Scene();
        const camera = new T.PerspectiveCamera(38, 16 / 9, 0.1, 80);
        camera.position.set(5.4, 4.6, 5.4);
        camera.lookAt(0, 0.4, 0);

        const root = new T.Group(); root.name = 'geoCityRoot'; scene.add(root);
        const groundTex = mapGroundTex(pal);
        const slabMat = new T.MeshStandardMaterial({ map: groundTex, roughness: 0.85, metalness: 0.08 });
        const slab = new T.Mesh(new T.BoxGeometry(9.6, 0.24, 9.6), slabMat);
        slab.position.y = -0.12; slab.receiveShadow = true; slab.name = 'citySlab'; slab.userData.isStageEnv = true;
        root.add(slab);

        const rng = mkSeed(o.seed ?? 101);
        const baseMat = new T.MeshStandardMaterial({ color: o.blockColor || '#2c3648', roughness: 0.65, metalness: 0.14 });
        const tallMat = new T.MeshStandardMaterial({ color: o.tallColor || '#3b4960', roughness: 0.52, metalness: 0.22 });
        const heroColor = o.heroColor || pal.accent2 || '#ef4444';
        const heroMat = new T.MeshStandardMaterial({ color: heroColor, emissive: new T.Color(heroColor), emissiveIntensity: 0.28, roughness: 0.35, metalness: 0.25 });

        const buildings = [];
        const unitBox = new T.BoxGeometry(1, 1, 1);
        const gridN = 6;
        let heroMesh = null;
        let heroH = 1.65;

        for (let gx = 0; gx < gridN; gx++) {
          for (let gz = 0; gz < gridN; gz++) {
            const wx = (gx - (gridN - 1) * 0.5) * 1.15;
            const wz = (gz - (gridN - 1) * 0.5) * 1.15;
            // Skip river diagonal corridor
            if (o.river !== false && wz > 1.9 - wx * 0.25 && wx > -2.5) continue;

            const isHero = gx === 3 && gz === 2;
            const subCount = isHero ? 1 : (rng() > 0.35 ? 2 : 1);
            for (let s = 0; s < subCount; s++) {
              const bw = isHero ? 0.68 : 0.36 + rng() * 0.34;
              const bd = isHero ? 0.68 : 0.36 + rng() * 0.34;
              const distC = Math.hypot(wx, wz);
              const bh = isHero ? heroH : Math.max(0.24, (1.28 - distC * 0.16) * (0.45 + rng() * 0.95));
              const ox = isHero ? 0 : (subCount === 2 ? (s === 0 ? -0.2 : 0.2) : (rng() - 0.5) * 0.18);
              const oz = isHero ? 0 : (subCount === 2 ? (rng() - 0.5) * 0.22 : (rng() - 0.5) * 0.18);

              const mat = isHero ? heroMat : (bh > 0.9 ? tallMat : baseMat);
              const bMesh = new T.Mesh(unitBox, mat);
              bMesh.castShadow = true; bMesh.receiveShadow = true;
              bMesh.scale.set(bw, bh, bd);
              bMesh.position.set(wx + ox, bh * 0.5, wz + oz);
              root.add(bMesh);
              if (isHero) heroMesh = bMesh;
              buildings.push({ mesh: bMesh, bw, bh, bd, px: wx + ox, pz: wz + oz, delay: Math.min(0.55, distC * 0.12), isHero });
            }
          }
        }

        // Ground beacon ring around focal hero building
        const beaconRing = new T.Mesh(
          new T.RingGeometry(0.52, 0.62, 36),
          new T.MeshBasicMaterial({ color: heroColor, side: T.DoubleSide, transparent: true, opacity: 0.85 })
        );
        beaconRing.rotation.x = -Math.PI / 2;
        if (heroMesh) beaconRing.position.set(heroMesh.position.x, 0.015, heroMesh.position.z);
        root.add(beaconRing);

        const hemi = new T.HemisphereLight('#94a3b8', '#0f172a', 0.72);
        const sun = new T.DirectionalLight('#fff2da', 2.4);
        sun.position.set(6.5, 9.5, 4.5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.camera.left = -6; sun.shadow.camera.right = 6;
        sun.shadow.camera.top = 6; sun.shadow.camera.bottom = -6;
        sun.shadow.bias = -0.0008;
        scene.add(hemi, sun);
        if (typeof V.environment === 'function') {
          const envTex = V.environment('studio');
          if (envTex) { scene.environment = envTex; scene.environmentIntensity = 0.65; }
        }

        const focusWorld = new T.Vector3();
        const rigObj = {
          scene,
          camera,
          root,
          parts: { slab, buildings, heroMesh, beaconRing, sun },
          focusWorld,
          update(u = {}) {
            const p = clamp01(u.progress ?? 1);
            const t = Number.isFinite(u.t) ? u.t : 0;
            for (const b of buildings) {
              const local = clamp01((p - b.delay * 0.6) / 0.48);
              const s = easeOut(local);
              const curH = Math.max(0.01, b.bh * s);
              b.mesh.scale.set(b.bw, curH, b.bd);
              b.mesh.position.set(b.px, curH * 0.5, b.pz);
              b.mesh.visible = local > 0.01;
            }
            const pulse = 1 + 0.18 * Math.sin(t * 4);
            beaconRing.scale.setScalar(pulse);

            const angle = (u.angle ?? (0.72 + p * 0.32 + t * 0.05));
            const dist = u.distance ?? (7.6 - p * 1.1);
            const elev = u.elevation ?? (4.8 - p * 0.6);
            const fx = heroMesh ? heroMesh.position.x : 0;
            const fz = heroMesh ? heroMesh.position.z : 0;
            camera.position.set(fx + Math.sin(angle) * dist, elev, fz + Math.cos(angle) * dist);
            camera.lookAt(fx, heroH * 0.4, fz);

            scene.updateMatrixWorld(true);
            focusWorld.set(fx, heroH * easeOut(clamp01(p / 0.6)) + 0.15, fz);
          },
          render(u = {}) {
            rigObj.update(u);
            return V.render3D(scene, camera, { shadows: true, toneMapping: 'aces', exposure: u.exposure ?? 1.05, allowBleed: true, ...u });
          },
        };
        rigObj.update(o);
        return rigObj;
      });
      rig.update(o);
      return rig;
    },
  };
}
