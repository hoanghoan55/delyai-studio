import { create3DKit } from './visual-kit-3d.js';
import { create2DKit } from './visual-kit-2d.js';
import { createUIKit } from './visual-kit-ui.js';
import { createMediaKit } from './visual-kit-media.js';
import { createReelKit } from './visual-kit-reel.js';
import { createCartoonKit } from './visual-kit-cartoon.js';
import { createDossierKit } from './visual-kit-dossier.js';
import { createLaunchKit } from './visual-kit-launch.js';
import { createChronicleKit } from './visual-kit-chronicle.js';
import { createStickmanKit } from './visual-kit-stickman.js';
import { createBlocky3DKit } from './visual-kit-blocky3d.js';

export class MotionVisualKit {
  constructor(V) {
    this.V = V;
    const theme = o => this.theme(o?.theme);
    Object.assign(this, create3DKit(V, theme), create2DKit(V, theme), createUIKit(V, theme), createMediaKit(V, theme), createReelKit(V, theme), createCartoonKit(V, theme), createDossierKit(V, theme), createLaunchKit(V, theme), createChronicleKit(V, theme), createStickmanKit(V, theme), createBlocky3DKit(V, theme));
  }
  theme(overrides = {}) {
    const p = this.V.projectData?.palette ?? this.V.R.__P?.palette ?? {};
    let defaultInk = p.ink ?? '#F8FAFC';
    let defaultSurface = p.paper ?? '#1E293B';
    const ctx = this.V.R?.ctx;
    if (ctx) {
      try {
        const px = ctx.getImageData(Math.round(this.V.R.W * 0.5), Math.round(this.V.R.H * 0.5), 1, 1).data;
        const lum = (px[0] * 299 + px[1] * 587 + px[2] * 114) / 1000;
        if (lum > 150) {
          defaultInk = p.ink ?? '#182635';
          defaultSurface = p.paper ?? '#f9fafb';
        }
      } catch (_) {}
    }
    return { paper: defaultSurface, ink: defaultInk, accent: p.accent1 ?? '#297c77', accent2: p.accent2 ?? '#df8657',
      surface: defaultSurface, metal: '#a9b5c2', screen: defaultInk, muted: defaultInk, border: '#a7b3bf', shadow: '#00000018', ...overrides };
  }
  layout(o = {}) {
    const { R } = this.V, safe = this.V.projectData?.safe ?? R.__P?.safe ?? {};
    const side = o.side ?? 'left', fraction = o.textFraction ?? .32;
    /* Lề ngang lấy từ PROJECT.safe.side (cùng nguồn với prompt + runtime zone), không cứng .06. */
    const sx = +(safe.side ?? .06);
    const x = o.x ?? R.W * sx, y = o.y ?? R.H * Math.max(.08, safe.top ?? 0);
    const w = o.w ?? R.W * (1 - 2 * sx), h = o.h ?? Math.max(0, R.H * (1 - Math.max(.18, safe.bottom ?? 0)) - y);
    const gap = o.gap ?? Math.min(R.W, R.H) * .04, stacked = w / h < 1.25;
    if (!['left', 'right'].includes(side) || ![x,y,w,h,gap,fraction].every(Number.isFinite) ||
        w <= 0 || h <= 0 || gap < 0 || fraction < .2 || fraction > .5 || gap >= Math.min(w,h)) throw new Error('Invalid visual/text layout');
    if (stacked) {
      const textH = (h - gap) * fraction;
      return { stacked, visual: { x,y,w,h:h-gap-textH }, text: { x,y:y+h-textH,w,h:textH } };
    }
    const textW = (w - gap) * fraction, visualW = w - gap - textW;
    return { stacked, text: { x:side==='left'?x:x+visualW+gap,y,w:textW,h },
      visual: { x:side==='left'?x+textW+gap:x,y,w:visualW,h } };
  }
  render(stage, opts = {}) {
    const { R } = this.V, aspect = (opts.w ?? R.W) / (opts.h ?? R.H), camera = stage.camera;
    if (camera.isOrthographicCamera) {
      // span is the vertical span; use opts.span to reframe a portrait composition explicitly.
      const span = opts.span ?? stage.span;
      if (!(Number.isFinite(span) && span > 0)) throw new Error('Studio span must be positive');
      camera.left = -span * aspect / 2; camera.right = span * aspect / 2; camera.top = span / 2; camera.bottom = -span / 2; camera.updateProjectionMatrix();
    }
    this.V.render3D(stage.scene, camera, { stageKey: stage.key, ...stage.renderOptions, ...opts });
  }
}
