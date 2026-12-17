/* Genuine WebGL/SVG/GSAP layers, composed into the existing deterministic export surface. */
(function (global) {
  class Studio {
    constructor(R, opts = {}) {
      this.R = R; this.opts = opts; this.cache = new Map(); this.vectors = new Map(); this.images = new Map();
      this.models = new Map(); this._pendingModels = new Map(); this._envTargets = new Map(); this._bloomCanvas = null;
      this._composer = null; this._composerPasses = null; this._composerSize = { w: 0, h: 0 };
      this.frame3DBounds = []; this._diagBox = null; this._diagPartBox = null; this._diagVec = null; this._diagViewVec = null; this._diagSize = null;
      this.timelines = new Map(); this.animations = new Map(); this.textures = new Map(); this.bindings = []; this.jobs = []; this.usage = {}; this.frameUsage = new Set(); this.timelineNames = new Set(); this.frameTimelines = new Map(); this.frameEventBindings = new Set(); this.missingMedia = [];
      this.THREE = global.MotionLibraries?.THREE; this.gsap = global.MotionLibraries?.gsap; this.addons = global.MotionLibraries?.addons || {};
      this.kit = global.MotionVisualKit ? new global.MotionVisualKit(this) : null;
      this.materialShadowModes = new WeakMap();
      this.media = global.MotionMedia ? new global.MotionMedia(this) : null;
    }
    beginFrame() { this.frameUsage.clear(); this.timelineNames.clear(); this.frameTimelines.clear(); this.bindings = []; this.frameEventBindings.clear(); this.frameVisualDiagnostics = []; this.frame3DBounds = []; }
    recordMissingMedia(entry) {
      if (!entry || !entry.file) return;
      const k = `${entry.kind || 'media'}:${entry.key || ''}:${entry.file}`;
      if (!this.missingMedia.some(x => `${x.kind || 'media'}:${x.key || ''}:${x.file}` === k)) {
        this.missingMedia.push({
          key: String(entry.key || ''),
          file: String(entry.file),
          kind: String(entry.kind || 'media'),
          reason: String(entry.reason || ''),
        });
      }
    }
    used(name) { this.frameUsage.add(name); this.usage[name] = (this.usage[name] || 0) + 1; }
    object(key, factory) {
      if (!this.cache.has(key)) this.cache.set(key, factory(this.THREE));
      return this.cache.get(key);
    }
    timeline(key, factory) {
      if (!this.gsap) throw new Error('GSAP runtime missing. Run npm run build:runtime.');
      if (!this.timelines.has(key)) {
        const tl = this.gsap.timeline({ paused: true });
        try {
          const result = factory(tl);
          if (result !== tl && result instanceof this.gsap.core.Timeline) {
            result.kill();
            throw new Error(`V.timeline('${key}'): animate the supplied timeline; do not return a separate gsap.timeline(). Use V.animate for stable state.`);
          }
          tl.pause(0, true); this.timelines.set(key, tl);
        } catch (error) { tl.kill(); throw error; }
        finally { this.gsap.ticker.sleep(); }
      }
      this.timelineNames.add(key); this.used('gsap'); return this.timelines.get(key);
    }
    seek(key, t, factory) {
      const tl = this.timeline(key, factory); const seekT = Math.max(0, t); tl.totalTime(seekT, true); this.gsap.ticker.sleep();
      const dur = typeof tl.totalDuration === 'function' ? tl.totalDuration() : 0;
      const repeat = typeof tl.repeat === 'function' ? tl.repeat() : 0;
      if (this.frameTimelines) this.frameTimelines.set(key, { key, t: seekT, dur, repeat, progress: dur > 0 ? Math.min(1, seekT / dur) : 1 });
      return tl;
    }
    // State and choreography have the same lifetime. No frame-local target can escape this factory.
    animate(key, t, stateFactory, choreography) {
      if (!this.animations.has(key)) this.animations.set(key, stateFactory(this.THREE));
      const state = this.animations.get(key);
      this.seek('animate:' + key, t, tl => choreography(tl, state));
      return state;
    }
    event(id) {
      const e = ((this.projectData || this.R.__P)?.events || []).find(e => e.id === id);
      if (!e) throw new Error('Unknown semantic event: ' + id);
      return e;
    }
    eventTime(id, { local = false } = {}) { const e = this.event(id); return local ? e.t - (this.R.sceneStart || 0) : e.t; }
    eventElapsed(id, localT) {
      const e = this.event(id), scene = e.scene;
      if (!Number.isFinite(localT)) throw new Error('V.eventElapsed requires finite scene-local time');
      if (Number.isInteger(scene) && this.R.__sc && scene !== this.R.__sc - 1)
        throw new Error(`V.eventElapsed('${id}') called from scene ${this.R.__sc}, but event belongs to scene ${scene + 1}`);
      this.frameEventBindings.add(id);
      return Math.max(0, localT - (e.t - (this.R.sceneStart || 0)));
    }
    eventRemaining(id) {
      const e = this.event(id);
      const local = e.t - (this.R.sceneStart || 0);
      const dur = Number(this.R.sceneDur) || Number(this.projectData?.scenes?.[e.scene]?.dur) || 0;
      return dur > 0 ? Math.max(0, dur - local) : (Number.isFinite(e.remaining) ? Math.max(0, e.remaining) : 0);
    }
    eventProgress(id, localT, desiredDur = 0.35, hold = 0.35) {
      const el = this.eventElapsed(id, localT);
      if (el <= 0) return 0;
      const rem = this.eventRemaining(id);
      const want = Math.max(0.08, Number(desiredDur) || 0.35);
      const safeHold = Math.max(0, Number(hold) || 0);
      const safeDur = rem > 0 ? Math.max(0.12, Math.min(want, Math.max(0.12, rem - Math.min(safeHold, rem * 0.45)))) : want;
      return Math.max(0, Math.min(1, el / safeDur));
    }
    /* hitAt(eventId, level, opts) — trả về [localSeconds, level, opts] dùng thẳng trong R.cam hits.
       Tự chuyển từ giây tuyệt đối của event sang giây cục bộ của cảnh hiện tại, loại bỏ lỗi hai đồng hồ. */
    hitAt(id, level = 3, opts = {}) { const e = this.event(id); return [Math.max(0, e.t - (this.R.sceneStart || 0)), level, opts]; }
    shotAt(t = this.R.now) { return ((this.projectData || this.R.__P)?.shots || []).find(s => t >= s.start && t < s.start + s.dur) || null; }
    get rhythm() { return this.R.rhythmData || this.projectData?.rhythm || this.R.__P?.rhythm || null; }
    bgmBeat(t, decay = 4) { return typeof this.R.bgmBeat === 'function' ? this.R.bgmBeat(t, decay) : 0; }
    bgmBar(t, decay = 3) { return typeof this.R.bgmBar === 'function' ? this.R.bgmBar(t, decay) : 0; }
    bgmBass(t) { return typeof this.R.bgmBass === 'function' ? this.R.bgmBass(t) : 0; }
    bgmEnergy(t) { return typeof this.R.bgmEnergy === 'function' ? this.R.bgmEnergy(t) : 0; }
    bgmDrop(t, dur = 0.65) { return typeof this.R.bgmDrop === 'function' ? this.R.bgmDrop(t, dur) : 0; }
    bgmHit(t, dur = 0.35) { return typeof this.R.bgmHit === 'function' ? this.R.bgmHit(t, dur) : 0; }
    bgmNextBeat(localT = 0) { return typeof this.R.bgmNextBeat === 'function' ? this.R.bgmNextBeat(localT) : (localT || 0); }
    project(point, camera, opts = {}) {
      const T = this.THREE, R = this.R;
      if (!T || !camera?.isCamera) throw new Error('V.project requires a Three.js camera');
      const { object = null, scene = null, occlusion = false, x = 0, y = 0, w = R.W, h = R.H } = opts;
      if (!(w > 0 && h > 0)) throw new Error('Invalid projection viewport');
      const world = point?.isVector3 ? point.clone() : new T.Vector3(...(Array.isArray(point) ? point : [point?.x ?? 0, point?.y ?? 0, point?.z ?? 0]));
      scene?.updateMatrixWorld(true); object?.updateWorldMatrix(true, false);
      if (object) object.localToWorld(world);
      if (camera.isPerspectiveCamera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
      camera.updateMatrixWorld(true);
      const ndc = world.clone().project(camera), view = world.clone().applyMatrix4(camera.matrixWorldInverse);
      let sourceVisible = !object?.layers || object.layers.test(camera.layers);
      for (let p = object; p; p = p.parent) if (p.visible === false) sourceVisible = false;
      const inView = sourceVisible && view.z < 0 && [ndc.x, ndc.y, ndc.z].every(Number.isFinite) && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && Math.abs(ndc.z) <= 1;
      let occluded = false;
      if (inView && occlusion) {
        if (!scene) throw new Error('V.project occlusion requires scene');
        const ray = new T.Raycaster(); ray.layers.mask = camera.layers.mask; ray.setFromCamera(new T.Vector2(ndc.x, ndc.y), camera);
        const distance = ray.ray.origin.distanceTo(world);
        const belongs = mesh => { for (let p = mesh; p; p = p.parent) if (p === object) return true; return false; };
        const visible = mesh => { for (let p = mesh; p; p = p.parent) if (p.visible === false) return false; return true; };
        occluded = ray.intersectObjects(scene.children, true).some(hit => !belongs(hit.object) && visible(hit.object) && hit.distance < distance - (opts.epsilon ?? .001));
      }
      return { x: x + (ndc.x + 1) * .5 * w, y: y + (1 - ndc.y) * .5 * h, depth: ndc.z, visible: inView && !occluded, occluded };
    }
    label3D(text, point, camera, opts = {}) {
      const projected = this.project(point, camera, opts);
      this.bindings.push({ text: String(text), ...projected });
      if (projected.visible) this.R.txt(String(text), projected.x, projected.y, opts.size ?? this.R.U * 3,
        opts.color || '#ffffff', opts.alpha ?? 1, opts.weight ?? 500, opts.align || 'center');
      return projected;
    }
    texture(key, paint, { width = 512, height = 512 } = {}) {
      if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096)) throw new Error('Texture size must be 1..4096');
      if (!this.THREE) throw new Error('Three.js runtime missing');
      if (!this.textures.has(key)) {
        const canvas = document.createElement('canvas'), texture = new this.THREE.CanvasTexture(canvas);
        texture.colorSpace = this.THREE.SRGBColorSpace;
        this.textures.set(key, { canvas, texture });
      }
      const resource = this.textures.get(key), c = resource.canvas;
      if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
      const ctx = c.getContext('2d'); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height);
      try { paint(ctx, width, height); } finally { ctx.restore(); }
      resource.texture.needsUpdate = true;
      return resource.texture;
    }
    renderer() {
      if (!this.THREE) throw new Error('Three.js runtime missing. Run npm run build:runtime.');
      if (!this.gl) {
        this.gl = new this.THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        this.gl.setPixelRatio(1); this.gl.outputColorSpace = this.THREE.SRGBColorSpace;
        this.gl.debug.onShaderError = (gl, program, vs, fs) => {
          throw new Error('GLSL compile failed: ' + (gl.getProgramInfoLog(program) || '') + ' ' + gl.getShaderInfoLog(vs) + ' ' + gl.getShaderInfoLog(fs));
        };
      }
      return this.gl;
    }
    environment(preset = 'studio') {
      const key = String(preset || 'studio');
      if (this._envTargets.has(key)) return this._envTargets.get(key).texture;
      const T = this.THREE, RoomEnv = this.addons?.RoomEnvironment;
      if (!T || !RoomEnv) return null;
      const gl = this.renderer();
      const pmrem = new T.PMREMGenerator(gl);
      pmrem.compileEquirectangularShader();
      const envScene = new RoomEnv();
      if (key === 'warm' || key === 'cyber') {
        const tintA = new T.Color(key === 'warm' ? '#ffd9a8' : '#38bdf8');
        const tintB = new T.Color(key === 'warm' ? '#fff1db' : '#c084fc');
        let idx = 0;
        envScene.traverse(o => {
          if (o.isLight && o.color) { o.color.copy(idx++ % 2 === 0 ? tintA : tintB); }
          if (o.material?.color && o.material.type === 'MeshBasicMaterial') {
            o.material.color.lerp(idx % 2 === 0 ? tintA : tintB, 0.45);
          }
        });
      }
      const rt = pmrem.fromScene(envScene, 0.04);
      const freed = new Set();
      envScene.traverse(o => {
        if (o.geometry && !freed.has(o.geometry)) { freed.add(o.geometry); o.geometry.dispose(); }
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m && !freed.has(m)) { freed.add(m); m.dispose(); }
        }
      });
      pmrem.dispose();
      this._envTargets.set(key, rt);
      return rt.texture;
    }
    _record3DDiagnostic({ code, key, rect, message }) {
      if (rect && !['x', 'y', 'w', 'h'].every(k => Number.isFinite(rect[k]))) return;
      this.frameVisualDiagnostics ||= [];
      this.frameVisualDiagnostics.push({ code, key: String(key || 'three'), rect: rect || null, message, severity: 'warning' });
    }
    _diagnose3DLayer(scene, camera, opts = {}) {
      const T = this.THREE, R = this.R;
      if (!T || !scene || !camera || opts.skipDiagnostics || opts.diagnose === false) return;
      const vx = opts.x ?? 0, vy = opts.y ?? 0, vw = opts.w ?? R.W, vh = opts.h ?? R.H;
      if (!(vw > 0 && vh > 0)) return;
      const stageKey = opts.stageKey || scene.name || 'three';
      const heroBox = (this._diagBox || (this._diagBox = new T.Box3())).makeEmpty();
      const partBox = this._diagPartBox || (this._diagPartBox = new T.Box3());
      const vec = this._diagVec || (this._diagVec = new T.Vector3());
      const viewVec = this._diagViewVec || (this._diagViewVec = new T.Vector3());
      const sz = this._diagSize || (this._diagSize = new T.Vector3());
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);

      let heroMeshCount = 0;
      const actorRoots = [];
      const visit = (obj, inStageEnv, insideActor) => {
        if (!obj || obj.visible === false) return;
        const isStage = inStageEnv || obj.userData?.isStageEnv === true || /^(?:contactShadow|floor|vaultFloor|citySlab|atmosphereHalo|cyclorama|pedestal|dioramaSlab)$/.test(obj.name || '');
        if (isStage) return;
        let underActor = insideActor;
        if (!underActor && obj.userData?.isHeroActor === true) {
          actorRoots.push(obj);
          underActor = true;
        }
        if (obj.isMesh && obj.geometry && obj.layers.test(camera.layers)) {
          if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
          if (obj.geometry.boundingBox && !obj.geometry.boundingBox.isEmpty()) {
            partBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
            partBox.getSize(sz);
            if (Math.max(sz.x, sz.y, sz.z) > 1e-4) {
              heroBox.union(partBox);
              heroMeshCount++;
            }
          }
        }
        const ch = obj.children;
        for (let i = 0; i < ch.length; i++) visit(ch[i], isStage, underActor);
      };
      visit(scene, false, false);
      if (heroMeshCount === 0 || heroBox.isEmpty()) return;

      const projectWorldBox = (wb) => {
        const mn = wb.min, mx = wb.max;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, front = 0;
        for (let i = 0; i < 8; i++) {
          vec.set((i & 1) ? mx.x : mn.x, (i & 2) ? mx.y : mn.y, (i & 4) ? mx.z : mn.z);
          viewVec.copy(vec).applyMatrix4(camera.matrixWorldInverse);
          if (!camera.isPerspectiveCamera || viewVec.z < -0.01) {
            front++;
            vec.project(camera);
            if (Number.isFinite(vec.x) && Number.isFinite(vec.y)) {
              const px = vx + (vec.x + 1) * 0.5 * vw;
              const py = vy + (1 - vec.y) * 0.5 * vh;
              if (px < x0) x0 = px;
              if (px > x1) x1 = px;
              if (py < y0) y0 = py;
              if (py > y1) y1 = py;
            }
          }
        }
        return { x0, y0, x1, y1, front };
      };

      const { x0: minX, y0: minY, x1: maxX, y1: maxY, front: inFrontCount } = projectWorldBox(heroBox);
      const min = heroBox.min, max = heroBox.max;

      let emittedOffscreen = false;
      let emittedClipped = false;
      if (inFrontCount === 0 || !Number.isFinite(minX)) {
        emittedOffscreen = true;
        this._record3DDiagnostic({ code: '3d_offscreen', key: stageKey, message: `Khối 3D (${stageKey}) nằm sau hoặc ngoài góc camera — dùng V.kit.frame3D(stage, hero) để tự căn khung.` });
        return;
      }

      const ix0 = Math.max(vx, minX), iy0 = Math.max(vy, minY);
      const ix1 = Math.min(vx + vw, maxX), iy1 = Math.min(vy + vh, maxY);
      const iw = Math.max(0, ix1 - ix0), ih = Math.max(0, iy1 - iy0);
      const areaFrac = (iw * ih) / Math.max(1, vw * vh);
      const rect = { x: Math.round(ix0), y: Math.round(iy0), w: Math.round(iw), h: Math.round(ih) };
      this.frame3DBounds.push({ key: stageKey, rect, areaFrac, minY: min.y, maxY: max.y });

      if (iw <= 0 || ih <= 0) {
        emittedOffscreen = true;
        this._record3DDiagnostic({ code: '3d_offscreen', key: stageKey, message: `Khối 3D (${stageKey}) bị trôi hoàn toàn khỏi khung nhìn (${Math.round(vx)}..${Math.round(vx + vw)}).` });
      } else {
        if (!opts.allowTiny && areaFrac < 0.025) {
          this._record3DDiagnostic({ code: '3d_too_small', key: stageKey, rect, message: `Chủ thể 3D (${stageKey}) quá nhỏ (${(areaFrac * 100).toFixed(1)}% khung hình); gọi V.kit.frame3D(stage, hero, { fill: 0.44 }) để đưa vào tiêu điểm.` });
        }
        if (!opts.allowBleed) {
          const overflowEdges = (minX < vx - vw * 0.1 ? 1 : 0) + (maxX > vx + vw * 1.1 ? 1 : 0) + (minY < vy - vh * 0.1 ? 1 : 0) + (maxY > vy + vh * 1.1 ? 1 : 0);
          if (overflowEdges >= 3) {
            emittedClipped = true;
            this._record3DDiagnostic({ code: '3d_clipped_edges', key: stageKey, rect, message: `Chủ thể 3D (${stageKey}) quá sát ống kính và bị cắt cụt ${overflowEdges} cạnh; dùng V.kit.frame3D(stage, hero) để lùi camera vừa khung.` });
          }
        }
      }
      if (!opts.allowBelowFloor && Number.isFinite(scene.userData?.floorY) && min.y < scene.userData.floorY - 0.15) {
        this._record3DDiagnostic({ code: '3d_floor_penetration', key: stageKey, rect, message: `Khối 3D (${stageKey}) xuyên xuống dưới sàn (minY=${min.y.toFixed(2)} < floorY=${scene.userData.floorY}); kiểm tra vị trí y hoặc grounding.` });
      }

      if (actorRoots.length > 0 && (!emittedOffscreen || !emittedClipped)) {
        const aBox = new T.Box3();
        const collectActorBox = (node) => {
          if (!node || node.visible === false) return;
          if (node.isMesh && node.geometry && node.layers.test(camera.layers)) {
            if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
            if (node.geometry.boundingBox && !node.geometry.boundingBox.isEmpty()) {
              partBox.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld);
              partBox.getSize(sz);
              if (Math.max(sz.x, sz.y, sz.z) > 1e-4) aBox.union(partBox);
            }
          }
          const ch = node.children;
          for (let i = 0; i < ch.length; i++) collectActorBox(ch[i]);
        };
        for (const actorRoot of actorRoots) {
          aBox.makeEmpty();
          collectActorBox(actorRoot);
          if (aBox.isEmpty()) continue;
          const p = projectWorldBox(aBox);
          const aIx0 = Math.max(vx, p.x0), aIy0 = Math.max(vy, p.y0);
          const aIx1 = Math.min(vx + vw, p.x1), aIy1 = Math.min(vy + vh, p.y1);
          const aIw = Math.max(0, aIx1 - aIx0), aIh = Math.max(0, aIy1 - aIy0);
          if (p.front === 0 || !Number.isFinite(p.x0) || aIw <= 0 || aIh <= 0) {
            if (!emittedOffscreen) {
              emittedOffscreen = true;
              this._record3DDiagnostic({ code: '3d_offscreen', key: stageKey, rect, message: `Nhân vật 3D (${stageKey}) bị trôi hoàn toàn khỏi khung hình — căn lại bằng V.kit.frame3D(stage, actor).` });
            }
            break;
          }
          const visW = aIw / Math.max(1, p.x1 - p.x0);
          const visH = aIh / Math.max(1, p.y1 - p.y0);
          if (!opts.allowBleed && (visW < 0.58 || visH < 0.58) && !emittedClipped) {
            emittedClipped = true;
            this._record3DDiagnostic({ code: '3d_clipped_edges', key: stageKey, rect, message: `Nhân vật 3D (${stageKey}) bị cắt mất phần thân ở mép khung hình (${Math.round(Math.min(visW, visH) * 100)}% hiện trong khung) — không dịch camera thủ công lệch nhân vật sau V.kit.frame3D.` });
            break;
          }
        }
      }
    }
    _ensureComposer(gl, scene, camera, rw, rh) {
      const T = this.THREE, { EffectComposer, RenderPass, UnrealBloomPass, OutputPass } = this.addons || {};
      if (!T || !EffectComposer || !RenderPass || !UnrealBloomPass || !OutputPass) return null;
      if (!this._composer) {
        const samples = gl.capabilities?.isWebGL2 ? Math.min(4, gl.capabilities.maxSamples || 0) : 0;
        const rt = new T.WebGLRenderTarget(rw, rh, { type: T.HalfFloatType, samples });
        this._composer = new EffectComposer(gl, rt);
        this._composer.setPixelRatio(1);
        const renderPass = new RenderPass(scene, camera, null, new T.Color(0x000000), 0);
        const bloomPass = new UnrealBloomPass(new T.Vector2(rw, rh), 0.32, 0.28, 1.08);
        const outputPass = new OutputPass();
        outputPass.needsSwap = false;
        this._composer.addPass(renderPass);
        this._composer.addPass(bloomPass);
        this._composer.addPass(outputPass);
        this._composerPasses = { renderPass, bloomPass, outputPass };
        this._composerSize = { w: rw, h: rh };
      } else if (this._composerSize.w !== rw || this._composerSize.h !== rh) {
        this._composer.setSize(rw, rh);
        this._composerSize = { w: rw, h: rh };
      }
      this._composerPasses.renderPass.scene = scene;
      this._composerPasses.renderPass.camera = camera;
      return { composer: this._composer, ...this._composerPasses };
    }
    render3D(scene, camera, opts = {}) {
      const { R } = this, gl = this.renderer(), w = opts.w ?? R.W, h = opts.h ?? R.H;
      if (!(w > 0 && h > 0 && Number.isFinite(w + h))) throw new Error('Invalid WebGL layer size');
      const rw = Math.round(w), rh = Math.round(h);
      if (gl.domElement.width !== rw || gl.domElement.height !== rh) gl.setSize(rw, rh, false);
      if (camera.isPerspectiveCamera) { camera.aspect = rw / rh; camera.updateProjectionMatrix(); }
      // Every layer sets these explicitly: a kit shot cannot change a later legacy/shader shot.
      gl.shadowMap.enabled = opts.shadows === true; gl.shadowMap.type = this.THREE.PCFSoftShadowMap;
      // Three r186 does not invalidate a material program when only shadowMap.enabled changes.
      // Track per material (rather than per last layer), including a scene revisited after other shots.
      scene.traverse(o => { for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m && this.materialShadowModes.get(m) !== gl.shadowMap.enabled) {
          m.needsUpdate = true; this.materialShadowModes.set(m, gl.shadowMap.enabled);
        }
      } });
      const isBrightStage = scene.userData?.brightStage === true;
      const bVal = opts.bloom;
      const rawStrength = bVal && typeof bVal === 'object' ? (bVal.strength ?? 0.32) : (bVal === true ? 0.32 : (Number(bVal) || 0));
      const bCfg = {
        strength: Math.max(0, Math.min(isBrightStage ? 0.14 : 0.42, Number.isFinite(+rawStrength) ? +rawStrength : 0)),
        radius: Math.max(0.08, Math.min(0.55, Number.isFinite(+(bVal?.radius ?? 0.28)) ? +(bVal?.radius ?? 0.28) : 0.28)),
        threshold: Math.max(isBrightStage ? 1.55 : 1.28, Number.isFinite(+(bVal?.threshold ?? 1.32)) ? +(bVal?.threshold ?? 1.32) : 1.32),
      };
      const useAces = opts.toneMapping === 'aces' || (bCfg.strength > 0 && opts.toneMapping !== 'none');
      gl.toneMapping = useAces ? this.THREE.ACESFilmicToneMapping : this.THREE.NoToneMapping;
      const rawExp = opts.exposure == null ? (isBrightStage ? 0.90 : 1) : Number(opts.exposure);
      const maxExp = isBrightStage ? 0.92 : 1.35;
      gl.toneMappingExposure = Math.max(0.65, Math.min(maxExp, Number.isFinite(rawExp) ? rawExp : (isBrightStage ? 0.90 : 1)));
      if (bCfg.strength > 0) {
        scene.traverse(o => {
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (m && Number.isFinite(m.emissiveIntensity) && m.emissiveIntensity > 2.6 && !m.userData?.allowHighEmissive) {
              m.emissiveIntensity = 2.6;
            }
          }
        });
      }
      const post = bCfg.strength > 0 ? this._ensureComposer(gl, scene, camera, rw, rh) : null;
      if (post) {
        post.bloomPass.strength = bCfg.strength;
        post.bloomPass.radius = bCfg.radius;
        post.bloomPass.threshold = bCfg.threshold;
        gl.setClearColor(0x000000, 0);
        post.composer.render(0);
      } else {
        gl.setClearColor(0x000000, 0); gl.render(scene, camera);
      }
      if (gl.getContext().isContextLost()) throw new Error('WebGL context lost');
      R.ctx.save(); R.ctx.globalAlpha *= opts.alpha ?? 1;
      R.ctx.drawImage(gl.domElement, opts.x ?? 0, opts.y ?? 0, w, h); R.ctx.restore();
      if (!post && bCfg.strength > 0 && typeof document !== 'undefined') {
        const bc = this._bloomCanvas || (this._bloomCanvas = document.createElement('canvas'));
        const bw = Math.max(2, Math.round(rw * 0.5)), bh = Math.max(2, Math.round(rh * 0.5));
        if (bc.width !== bw || bc.height !== bh) { bc.width = bw; bc.height = bh; }
        const bctx = bc.getContext('2d');
        bctx.save();
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.clearRect(0, 0, bw, bh);
        const blurPx = Math.max(3, Math.round(Math.min(rw, rh) * 0.018 * Math.max(0.2, bCfg.radius || 1)));
        bctx.filter = `brightness(1.12) contrast(1.4) blur(${blurPx}px)`;
        bctx.drawImage(gl.domElement, 0, 0, bw, bh);
        bctx.restore();
        R.ctx.save();
        R.ctx.globalCompositeOperation = 'screen';
        R.ctx.globalAlpha = (opts.alpha ?? 1) * Math.min(0.85, bCfg.strength * 0.65);
        R.ctx.drawImage(bc, opts.x ?? 0, opts.y ?? 0, w, h);
        R.ctx.restore();
      }
      this._diagnose3DLayer(scene, camera, opts);
      this.used('three');
    }
    shader(key, fragment, uniforms = {}) {
      const rig = this.object('shader:' + key, T => {
        const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2); camera.position.z = 1;
        const material = new T.ShaderMaterial({ uniforms: {
          uTime: { value: 0 }, uResolution: { value: new T.Vector2(1, 1) }, ...uniforms },
          vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
          fragmentShader: fragment, depthTest: false, depthWrite: false });
        scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), material)); return { scene, camera, material };
      });
      return rig;
    }
    renderShader(rig, t, opts = {}) {
      rig.material.uniforms.uTime.value = t;
      rig.material.uniforms.uResolution.value.set(opts.w ?? this.R.W, opts.h ?? this.R.H);
      this.render3D(rig.scene, rig.camera, { ...opts, skipDiagnostics: true }); this.used('shader');
    }
    svg(key, markup) {
      if (this.vectors.has(key)) {
        if (this.hotReloading) return;
        throw new Error('Duplicate SVG key: ' + key);
      }
      if (typeof markup !== 'string' || markup.length > 2e6) throw new Error('Invalid SVG');
      const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
      if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') throw new Error('Invalid SVG markup: ' + key);
      for (const el of doc.querySelectorAll('*')) {
        if (['script', 'foreignObject', 'image', 'animate', 'animateTransform', 'set', 'style'].includes(el.localName)) throw new Error('Unsupported SVG element: ' + el.localName);
        for (const a of el.attributes) {
          const urls = [...a.value.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi)];
          const external = urls.some(m => !(m[1] ?? m[2] ?? m[3]).trim().startsWith('#'));
          if (/^on/i.test(a.name) || (/(?:href|src)$/i.test(a.name) && !a.value.startsWith('#')) || external) throw new Error('SVG external resources/events forbidden');
        }
      }
      const root = doc.documentElement;
      if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const parseDim = raw => {
        const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(?:px)?\s*$/i.exec(String(raw || ''));
        if (!m) return null;
        const n = Number(m[1]);
        return Number.isFinite(n) && n > 0 ? n : null;
      };
      const vb = String(root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const vbValid = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
      const rawW = parseDim(root.getAttribute('width')), rawH = parseDim(root.getAttribute('height'));
      let w = rawW, h = rawH;
      if (w && !h) h = vbValid ? (w * vb[3]) / vb[2] : w;
      else if (h && !w) w = vbValid ? (h * vb[2]) / vb[3] : h;
      else if (!w && !h) { w = vbValid ? vb[2] : 512; h = vbValid ? vb[3] : 512; }
      const fmtDim = n => String(Number(n.toFixed(2)) || 1);
      if (!rawW) root.setAttribute('width', fmtDim(w));
      if (!rawH) root.setAttribute('height', fmtDim(h));
      if (!vbValid) root.setAttribute('viewBox', `0 0 ${fmtDim(w)} ${fmtDim(h)}`);
      const svg = new XMLSerializer().serializeToString(root);
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const img = new Image(); this.vectors.set(key, img);
      this.jobs.push(new Promise((resolve, reject) => { img.onload = () => { URL.revokeObjectURL(url); resolve(); }; img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('SVG decode failed: ' + key)); }; img.src = url; }));
    }
    _isSafeProjectPath(p) {
      return typeof p === 'string' && /^[a-zA-Z0-9_./ -]+$/.test(p) && !p.startsWith('/') && !p.split('/').some(s => s === '..' || !s);
    }
    _normalizeProjectPath(rawPath) {
      if (rawPath && typeof rawPath === 'object' && typeof rawPath.file === 'string') rawPath = rawPath.file;
      if (typeof rawPath !== 'string') return '';
      let s = rawPath.trim();
      if (!s || /\0/.test(s)) return s;
      const baseClean = typeof this.opts.assetBase === 'string' ? this.opts.assetBase.trim().replace(/\/+$/, '') : '';
      const baseRel = baseClean.replace(/^\/+/, '');
      if (/^https?:\/\//i.test(s)) {
        if (!baseClean) return s;
        try {
          const u = new URL(s);
          const p = u.pathname || '';
          if (p.startsWith(baseClean + '/')) s = p.slice(baseClean.length + 1);
          else return s;
        } catch {
          return s;
        }
      }
      s = s.split(/[?#]/)[0].replace(/\\/g, '/').replace(/\/{2,}/g, '/');
      if (s.split('/').some(seg => seg === '..')) return rawPath.trim();
      if (baseClean && s.startsWith(baseClean + '/')) s = s.slice(baseClean.length + 1);
      else if (baseRel && s.startsWith(baseRel + '/')) s = s.slice(baseRel.length + 1);
      while (s.startsWith('./')) s = s.slice(2);
      if (s.startsWith('/')) {
        const stripped = s.replace(/^\/+/, '');
        if (/^(?:media|logos|assets|vo)\//i.test(stripped)) s = stripped;
      }
      if (s.includes('%')) {
        try {
          const decoded = decodeURIComponent(s);
          if (decoded && !decoded.split('/').some(seg => seg === '..')) s = decoded;
        } catch { /* keep undecoded */ }
      }
      return s;
    }
    async resolveAssetFallback(rawPath, expectedKind = '') {
      const rawOrig = typeof rawPath === 'string' ? rawPath.trim() : '';
      const raw = this._normalizeProjectPath(rawPath);
      if (!raw || !this.opts.assetBase || !this._isSafeProjectPath(raw)) return null;
      if (!this._visualAssetsPromise) {
        const base = String(this.opts.assetBase).replace(/\/+$/, '');
        this._visualAssetsPromise = fetch(base + '/visual-assets.json', { cache: 'no-store' })
          .then(r => (r.ok ? r.json() : null))
          .then(j => (Array.isArray(j) ? j : Array.isArray(j?.assets) ? j.assets : []))
          .catch(() => []);
      }
      const assets = (await this._visualAssetsPromise).filter(a => a && this._isSafeProjectPath(a.file));
      if (!assets.length) return null;
      const wantKind = expectedKind === 'video' || expectedKind === 'image' ? expectedKind : '';
      const kindOk = a => !wantKind || !a.kind || a.kind === wantKind;
      if (raw === rawOrig && assets.some(a => a.file === rawOrig && kindOk(a))) return null;
      const byFile = assets.find(a => kindOk(a) && a.file === raw);
      if (byFile) return byFile.file;
      const rawBase = raw.split('/').pop() || '';
      const rawStem = rawBase.replace(/\.[^.]+$/, '');
      const rawStemNoKind = rawStem.replace(/-(?:image|video|lottie)$/i, '');
      const byId = assets.find(a => {
        const aid = String(a.id || '').trim();
        return Boolean(aid && (aid === raw || (rawBase && aid === rawBase) || (rawStem && aid === rawStem)));
      });
      if (byId) return kindOk(byId) ? byId.file : null;
      const byBase = assets.filter(a => kindOk(a) && rawBase && a.file.split('/').pop() === rawBase);
      if (byBase.length === 1) return byBase[0].file;
      const byStem = assets.filter(a => {
        if (!kindOk(a)) return false;
        const baseName = a.file.split('/').pop() || '';
        const stem = baseName.replace(/\.[^.]+$/, '');
        return Boolean(stem && (stem === rawStem || (rawStemNoKind && stem === rawStemNoKind)));
      });
      if (byStem.length === 1) return byStem[0].file;
      return null;
    }
    image(key, relativePath) {
      const cleanPath = this._normalizeProjectPath(relativePath);
      if (!this.opts.assetBase || !this._isSafeProjectPath(cleanPath)) throw new Error('Image path must be inside this project');
      const img = new Image(); this.images.set(key, img);
      const url = this.opts.assetBase + '/' + cleanPath.split('/').map(encodeURIComponent).join('/');
      const titleText = String(this.projectData?.title || key || 'Visual Preview')
        .replace(/[&<>'"]/g, ' ')
        .trim()
        .slice(0, 64);
      const subText = String(cleanPath || key)
        .replace(/[&<>'"]/g, ' ')
        .trim()
        .slice(0, 80);
      const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="55%" stop-color="#1e293b"/>
            <stop offset="100%" stop-color="#090d16"/>
          </linearGradient>
          <linearGradient id="ac" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.85"/>
            <stop offset="100%" stop-color="#818cf8" stop-opacity="0.85"/>
          </linearGradient>
        </defs>
        <rect width="1920" height="1080" fill="url(#bg)"/>
        <rect x="80" y="72" width="1760" height="936" rx="28" fill="#0b1120" stroke="#334155" stroke-width="3"/>
        <rect x="80" y="72" width="1760" height="68" rx="28" fill="#1e293b"/>
        <circle cx="132" cy="106" r="10" fill="#ef4444"/>
        <circle cx="166" cy="106" r="10" fill="#f59e0b"/>
        <circle cx="200" cy="106" r="10" fill="#10b981"/>
        <rect x="260" y="90" width="680" height="32" rx="16" fill="#0f172a"/>
        <rect x="160" y="220" width="760" height="18" rx="9" fill="url(#ac)"/>
        <rect x="160" y="270" width="1120" height="64" rx="14" fill="#1e293b"/>
        <rect x="160" y="364" width="880" height="36" rx="10" fill="#1e293b" opacity="0.7"/>
        <rect x="160" y="460" width="500" height="440" rx="20" fill="#111827" stroke="#1f2937" stroke-width="2"/>
        <rect x="700" y="460" width="500" height="440" rx="20" fill="#111827" stroke="#1f2937" stroke-width="2"/>
        <rect x="1240" y="460" width="520" height="440" rx="20" fill="#111827" stroke="#1f2937" stroke-width="2"/>
        <text x="160" y="314" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="34" font-weight="700">${titleText}</text>
        <text x="284" y="112" fill="#94a3b8" font-family="monospace" font-size="18">${subText}</text>
      </svg>`;
      const fallbackUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(fallbackSvg);
      this.jobs.push(new Promise((resolve) => {
        let usedFallback = false;
        let triedResolve = false;
        img.onload = () => resolve();
        img.onerror = async () => {
          if (!triedResolve && !usedFallback) {
            triedResolve = true;
            try {
              const mapped = await this.resolveAssetFallback(relativePath, 'image');
              if (mapped && mapped !== cleanPath) {
                img.src = this.opts.assetBase + '/' + mapped.split('/').map(encodeURIComponent).join('/');
                return;
              }
            } catch { /* ignore resolution error */ }
          }
          if (!usedFallback) {
            usedFallback = true;
            console.warn('[Studio] Missing project image, using fallback card: ' + cleanPath);
            this.recordMissingMedia({ key, file: cleanPath, kind: 'image', reason: 'Không tải được ảnh nguồn' });
            img.src = fallbackUrl;
          } else {
            resolve();
          }
        };
        img.src = url;
      }));
    }
    /* LOGO THƯƠNG HIỆU — kho dùng chung /assets/logos, KHÔNG nằm trong thư mục project.
       id được tra trong manifest chứ không ghép vào URL: model chỉ chọn được cái repo đã đăng ký, nên
       không có đường nào để chuỗi từ prompt biến thành request ra ngoài kho. Manifest rỗng → ném lỗi
       rõ ràng ("chưa cài logo"), không âm thầm vẽ ô trống. */
    async logoManifest() {
      if (this._logoManifest) return this._logoManifest;
      this._logoManifest = (async () => {
        const readList = async baseUrl => {
          try {
            const r = await fetch(baseUrl + '/manifest.json', { cache: 'no-store' });
            if (!r.ok) return [];
            const j = await r.json();
            return (Array.isArray(j.logos) ? j.logos : [])
              .filter(l => l && /^[a-z0-9-]+$/.test(l.id) && /^[a-z0-9-]+\.svg$/.test(l.file || ''))
              .map(l => ({ ...l, _base: baseUrl }));
          } catch { return []; }
        };
        const base = this.opts.logoBase || '/assets/logos';
        const projBase = this.opts.assetBase ? String(this.opts.assetBase).replace(/\/+$/, '') + '/logos' : null;
        const [globalList, projList] = await Promise.all([
          readList(base),
          projBase && projBase !== base ? readList(projBase) : Promise.resolve([]),
        ]);
        const byId = new Map();
        for (const item of globalList) byId.set(item.id, item);
        for (const item of projList) byId.set(item.id, item);
        return [...byId.values()];
      })();
      return this._logoManifest;
    }
    logo(key, id) {
      const base = this.opts.logoBase || '/assets/logos';
      if (!/^[a-z0-9-]+$/.test(String(id || ''))) throw new Error('Logo id must be a-z, 0-9 and dashes');
      const img = new Image(); this.images.set(key, img);
      /* Trả promise để người gọi await được; prepare() vẫn chờ nó, nên setup(V) không cần await vẫn an toàn.
         Lỗi "chưa đăng ký" phải nổi lên ở đúng job — nếu chỉ nằm trong jobs thì trang vẫn __ready và ô logo
         biến thành khoảng trống im lặng, đúng thứ cần tránh. */
      const job = this.logoManifest().then(list => new Promise((resolve, reject) => {
        const entry = list.find(l => l.id === id);
        if (!entry) return reject(new Error(`Logo "${id}" chưa được đăng ký trong assets/logos/manifest.json — không vẽ lại logo; dùng wordmark bằng font của project`));
        img.onload = resolve; img.onerror = () => reject(new Error('Missing logo file: ' + entry.file));
        img.src = (entry._base || base) + '/' + entry.file;
      }));
      this.jobs.push(job);
      return job;
    }
    drawLogo(key, opts = {}) { this.drawAsset(this.images, key, { ...opts, fit: opts.fit ?? 'contain' }); this.used('logo'); }
    async modelManifest() {
      if (this._modelManifest) return this._modelManifest;
      this._modelManifest = (async () => {
        const readList = async baseUrl => {
          try {
            const r = await fetch(baseUrl + '/manifest.json', { cache: 'no-store' });
            if (!r.ok) return [];
            const j = await r.json();
            return (Array.isArray(j.models) ? j.models : [])
              .filter(m => m && /^[a-z0-9-]+$/.test(m.id || '') && /^[a-z0-9-]+\.glb$/.test(m.file || ''))
              .map(m => ({ ...m, _base: baseUrl }));
          } catch { return []; }
        };
        const base = this.opts.modelBase || '/assets/models';
        const projBase = this.opts.assetBase ? String(this.opts.assetBase).replace(/\/+$/, '') + '/models' : null;
        const [globalList, projList] = await Promise.all([
          readList(base),
          projBase && projBase !== base ? readList(projBase) : Promise.resolve([]),
        ]);
        const byId = new Map();
        for (const item of globalList) byId.set(item.id, item);
        for (const item of projList) byId.set(item.id, item);
        return [...byId.values()];
      })();
      return this._modelManifest;
    }
    model(keyOrId, maybeId) {
      const key = String(keyOrId || '').trim();
      const id = String(maybeId ?? keyOrId ?? '').trim();
      if (!key) throw new Error('Model key must be a non-empty string');
      if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Model id must be a-z, 0-9 and dashes');
      if (this.models.has(key)) {
        const existing = this.models.get(key);
        if (this.hotReloading || existing?.id === id) return Promise.resolve(existing);
        throw new Error('Duplicate model key: ' + key);
      }
      if (this._pendingModels.has(key)) {
        const pending = this._pendingModels.get(key);
        if (this.hotReloading || pending.id === id) return pending.job;
        throw new Error('Duplicate model key: ' + key);
      }
      if (!this.addons?.GLTFLoader) throw new Error('GLTFLoader missing. Run npm run build:runtime.');
      const base = this.opts.modelBase || '/assets/models';
      const job = this.modelManifest().then(async list => {
        const entry = list.find(m => m.id === id);
        if (!entry) throw new Error(`Mô hình 3D "${id}" chưa được đăng ký trong assets/models/manifest.json`);
        const url = (entry._base || base) + '/' + entry.file;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Missing model file (${res.status}): ${entry.file}`);
        const buf = await res.arrayBuffer();
        const loader = new this.addons.GLTFLoader();
        if (this.addons.MeshoptDecoder?.supported) {
          if (this.addons.MeshoptDecoder.ready) await this.addons.MeshoptDecoder.ready;
          loader.setMeshoptDecoder(this.addons.MeshoptDecoder);
        }
        const gltf = await loader.parseAsync(buf, '');
        const record = { id, entry, gltf };
        this.models.set(key, record);
        return record;
      }).finally(() => {
        this._pendingModels.delete(key);
      });
      this._pendingModels.set(key, { id, job });
      this.jobs.push(job);
      return job;
    }
    html(key, spec) { this.media.html.register(key,spec); }
    drawHTML(key, opts = {}) { this.media.html.draw(key,opts); }
    video(key, relativePath) { this.media.video.register(key,relativePath); }
    drawVideo(key, opts = {}) { this.media.video.draw(key,opts); }
    lottie(key, dataOrPath) { this.media.lottie.register(key,dataOrPath); }
    drawLottie(key, opts = {}) { this.media.lottie.draw(key,opts); }
    motionCanvas() { throw new Error('Motion Canvas đã ngừng hỗ trợ. Hãy chuyển cảnh cũ sang Canvas 2D, SVG hoặc Lottie trước khi dựng lại.'); }
    drawMotionCanvas() { throw new Error('Motion Canvas đã ngừng hỗ trợ. Hãy chuyển cảnh cũ sang Canvas 2D, SVG hoặc Lottie trước khi dựng lại.'); }
    chart(key, spec) { this.media.charts.register(key,spec); }
    drawChart(key, opts = {}) { this.media.charts.draw(key,opts); }
    drawSVG(key, opts = {}) { this.drawAsset(this.vectors, key, opts); this.used('svg'); }
    drawImage(key, opts = {}) { this.drawAsset(this.images, key, { ...opts, fit: opts.fit ?? 'contain' }); this.used('image'); }
    drawAsset(map, key, o) {
      const img = map.get(key); if (!img || !img.complete || !img.naturalWidth) throw new Error('Asset not prepared: ' + key);
      // A reveal animation can begin with a zero-width/height viewport. It is a valid empty frame,
      // not malformed media; skip the draw and let the next seekable frame reveal the asset.
      if (o && (o.w === 0 || o.h === 0)) return;
      global.MotionDrawSurface(this.R, img, o);
    }
    async prepare() { await Promise.all(this.jobs); }
    info() { return { threeRevision: this.THREE?.REVISION || null, gsapVersion: this.gsap?.version || null,
      webgl: !!this.gl, renderer: this.gl ? this.gl.getContext().getParameter(this.gl.getContext().RENDERER) : null,
      engines: Object.keys(this.usage), timelines: this.timelines.size, svgAssets: this.vectors.size, modelAssets: this.models.size,
      missingMedia: this.missingMedia.slice() }; }
    dispose() {
      this.media?.dispose();
      for (const tl of this.timelines.values()) tl.kill();
      const seen = new Set(); const free = x => { if (x?.dispose && !seen.has(x)) { seen.add(x); x.dispose(); } };
      for (const resource of this.textures.values()) free(resource.texture);
      for (const rt of this._envTargets.values()) free(rt);
      for (const item of this.models.values()) {
        item?.gltf?.scene?.traverse(o => { free(o.geometry); for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m) { for (const v of Object.values(m)) if (v?.isTexture) free(v); free(m); }
        } });
      }
      for (const rig of this.cache.values()) {
        if (rig?.dispose) free(rig);
        const scene = rig?.scene || (rig?.isObject3D ? rig : null);
        scene?.traverse(o => { free(o.shadow); free(o.geometry); for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m) { for (const v of Object.values(m)) if (v?.isTexture) free(v); free(m); }
        } });
      }
      if (this._composerPasses) {
        free(this._composerPasses.renderPass);
        free(this._composerPasses.bloomPass);
        free(this._composerPasses.outputPass);
      }
      free(this._composer?.renderTarget1);
      free(this._composer?.renderTarget2);
      free(this._composer?.copyPass);
      free(this._composer);
      this.gl?.dispose(); this.gl?.forceContextLoss(); this.cache.clear(); this.timelines.clear(); this.animations.clear(); this.textures.clear(); this.vectors.clear(); this.images.clear(); this.models.clear(); this._pendingModels.clear(); this._envTargets.clear(); this._bloomCanvas = null; this._composer = null; this._composerPasses = null; this._composerSize = { w: 0, h: 0 };
    }
  }
  global.MotionStudio = Studio;
})(globalThis);
