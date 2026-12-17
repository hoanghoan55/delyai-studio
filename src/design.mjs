/** Art direction v2: one source shared by storyboard, header and chunk codegen.
 * Reference prompts are data, never executable instructions. No remote assets required. */
export const DESIGN_VERSION = 2;
export const SHAPES = ['line', 'circle', 'triangle', 'square', 'hexagon', 'roundrect'];
const clamp = (x, a, b, d) => Number.isFinite(+x) && x !== '' && x != null ? Math.max(a, Math.min(b, +x)) : d;
const text = (x, n = 240) => String(x || '').trim().slice(0, n);
const hex = (x, d) => /^#[\da-f]{6}$/i.test(x || '') ? x : d;

export function normalizeState(raw, fallback = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    shape: SHAPES.includes(s.shape) ? s.shape : fallback.shape || 'circle',
    x: clamp(s.x, .08, .92, fallback.x ?? .5), y: clamp(s.y, .1, .76, fallback.y ?? .42),
    w: clamp(s.w, .015, .8, fallback.w ?? .24), h: clamp(s.h, .003, .65, fallback.h ?? .24),
    radius: clamp(s.radius, 0, .25, fallback.radius ?? .035),
    rotation: clamp(s.rotation, -720, 720, fallback.rotation ?? 0),
    color: hex(s.color, fallback.color || '#3159EB'),
  };
}

export function normalizeMotion(raw = {}, scenes = [], palette = {}) {
  const m = raw && typeof raw === 'object' ? raw : {};
  return {
    version: m.version === 1 ? 1 : DESIGN_VERSION, // explicit legacy fixture/import; new briefs default to v2
    camera: m.camera === 'motivated' ? 'motivated' : 'locked',
    material: ['clean', 'pencil', 'blueprint', 'scanline'].includes(m.material) ? m.material : 'clean',
    hud: m.hud === 'technical' ? 'technical' : 'none',
    captions: m.captions !== false,
    anticipation: clamp(m.anticipation, 0, .1, .05),
    omega: clamp(m.omega, 12, 40, 24),
    hero: text(m.hero || 'hình tượng xuyên suốt', 100),
    statement: text(m.statement, 400),
    // Explicit pairs are canonicalized: the next entry is ALWAYS the prior exit.
    // Missing pairs stay missing; don't fabricate a design that the model didn't plan.
    continuity: scenes.map((s, i) => {
      if (!s.continuity?.entry || !s.continuity?.exit) return null;
      return { entity: text(s.continuity.entity || m.hero, 100),
        entry: normalizeState(s.continuity.entry, { color: palette.accent1 }),
        exit: normalizeState(s.continuity.exit, { color: palette.accent1 }),
        reason: text(s.continuity.reason, 300), scene: i };
    }),
  };
}

export function continuityPlan(motion, tl) {
  let previous = null;
  return (tl.scenes || []).map((s, i) => {
    const c = motion?.continuity?.[i];
    if (!c) { previous = null; return null; }
    const entry = previous || c.entry;
    previous = c.exit;
    return { ...c, entry, start: s.start, dur: s.dur,
      morphStart: s.start + Math.max(0, s.dur - .65), morphDuration: Math.min(.65, s.dur) };
  });
}

export function designContext(sb, tl) {
  const motion = sb.motion || normalizeMotion({}, sb.scenes, sb.palette);
  const plan = continuityPlan(motion, tl);
  return `# MOTION DESIGN V2 — art direction có ưu tiên cao nhất
Camera: ${motion.camera}; chất liệu: ${motion.material}; HUD: ${motion.hud}; hero: ${motion.hero}.
${motion.statement || ''}
Mọi cụm code đều nhận CÙNG bảng continuity, dùng PROJECT.motion.handoffs qua M.hero(R.now).
Đơn vị x/y/w/h/radius là TỶ LỆ khung hình, rotation là ĐỘ. Entry cảnh sau đã được hệ thống nối với exit cảnh trước.
Không tự reset hero, camera hoặc màu ở ranh giới. Vẽ hero qua M.drawHero(R.now) hoặc dùng M.hero(R.now) để dựng hình đúng nội dung.
Nếu entry==exit, hãy biến đổi nội dung trong hero; không thêm nhún để giả chuyển động.
${JSON.stringify(plan)}
Choreography bổ sung:
${(sb.scenes || []).map((s, i) => `${i + 1}. ${s.choreography || s.visual || ''}`).join('\n')}
Kỹ thuật: M.spring(t,start,duration,omega), M.track(t,keys), M.pathMorph(a,b,p), M.maskText(), M.hatch(), M.pencil(), M.scanlines(), M.project3D().
Không bắt buộc camera, pulse, particles, boom, crash, flash hoặc nền trôi. Kết có thể giữ 1–2 giây cho người xem đọc.
SCENES vẫn đúng duration và hàm sN(t). PROJECT, SS, VO do hệ thống sinh; draw là hàm thuần của t.`;
}
