/* MotionRuntime
   Chạy file project (dạng claude_intro_project.js) trong trình duyệt:
   - cung cấp các helper canvas (seg, E, lay, L, txt, rr, pill, ...) cho code của project
   - dựng cảnh + wipe chuyển cảnh + HUD
   - synth WebAudio cho score(K): osc, nz, kick, hat, clap, bass, pluck, crash, boom, whoosh, blip, stab
   - phát preview (đồng bộ theo đồng hồ audio) và render offline (khung hình + WAV) cho headless Chromium
   Một runtime duy nhất => preview và video xuất ra giống hệt nhau. */
(function (global) {
'use strict';

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const seg = (t, s, d) => (d > 0 ? clamp((t - s) / d) : (t >= s ? 1 : 0));
const lockIn = (u, a = 0, b = 1) => (typeof u === 'number' ? clamp(u, a, b) : 1);
lockIn.valueOf = () => 1;
lockIn[Symbol.toPrimitive] = () => 1;

/* ---------- easing ---------- */
const E = {
  lin: p => p,
  in: p => p * p * p,
  out: p => 1 - Math.pow(1 - p, 3),
  io: p => (p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  expo: p => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p)),
  sine: p => 1 - Math.cos(p * Math.PI / 2),
  back: p => { if (p <= 0) return 0; if (p >= 1) return 1; const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); },
  elastic: p => (p <= 0 ? 0 : p >= 1 ? 1 : Math.pow(2, -10 * p) * Math.sin((p * 10 - .75) * (TAU / 3)) + 1),
  bounce: p => { const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + .75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + .9375; return n * (p -= 2.625 / d) * p + .984375; },
};

function rnd(seed) { /* mulberry32 — xác định, để render lặp lại được */
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- scope cho code của project (with(R){...}) ---------- */
const R = { ctx: null, W: 1920, H: 1080, S: 1080, U: 10.8, TAU, clamp, seg, lockIn, E, rnd };
/* new Function chỉ thấy scope toàn cục, không thấy const R của module này, nên bên trong
   with(R) cái tên `R` không tồn tại — code project viết R.sp(...) (dạng mọi tài liệu dùng) sẽ
   ReferenceError. Tự tham chiếu làm cả hai dạng `R.sp(i,.5)` và `sp(i,.5)` đều chạy. */
R.R = R;
R.lockIn = lockIn;
Object.defineProperty(R, 'c', {
  get() { return this.ctx; },
  enumerable: false,
  configurable: true,
});
/* ---------- Motion Design v2: analytic, seek-safe primitives ---------- */
const M = R.M = {};
// Mark an intentional wireframe/shape, not an empty UI container. Text gates still apply.
M.geometry = draw => { const prev=R.__layer;R.__layer='geometry';try{return draw();}finally{R.__layer=prev;} };
// Normalized critically damped response: exact endpoints, no overshoot.
M.spring = (t, start = 0, duration = .45, omega = 24) => {
  if (duration <= 0) return t >= start ? 1 : 0;
  if (t <= start) return 0;
  if (t >= start + duration - 1e-12) return 1;
  const x = clamp(t - start, 0, duration), w = clamp(omega, 12, 40);
  const step = v => 1 - (1 + w * v) * Math.exp(-w * v);
  return clamp(step(x) / step(duration));
};
M.beatTime = (index, bpm = R.bpm || 120) => index * 60 / Math.max(1, bpm);
M.land = (t, beat, duration = .4, omega = 24) => M.spring(t, beat - duration, duration, omega);
M.color = (a, b, p) => {
  const rgb = s => /^#[\da-f]{6}$/i.test(s || '') ? [1,3,5].map(i => parseInt(s.slice(i,i+2),16)) : [0,0,0];
  const aa = rgb(a), bb = rgb(b);
  return '#' + aa.map((x,i)=>Math.round(x+(bb[i]-x)*clamp(p)).toString(16).padStart(2,'0')).join('');
};
M.mix = (a, b, p) => {
  const out = {}, q = clamp(p);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k] ?? x;
    out[k] = typeof x === 'number' && typeof y === 'number' ? R.lerp(x,y,q)
      : /^#[\da-f]{6}$/i.test(x || '') && /^#[\da-f]{6}$/i.test(y || '') ? M.color(x,y,q)
      : (q < 1 ? x : y);
  }
  return out;
};
// keys must be sorted [{t, ...numbers/colors}]; no cumulative physics state.
M.track = (t, keys, omega = 24) => {
  if (!keys?.length) return {};
  if (t <= keys[0].t) return {...keys[0]};
  for (let i=1; i<keys.length; i++) if (t < keys[i].t) {
    return M.mix(keys[i-1],keys[i],M.spring(t,keys[i-1].t,keys[i].t-keys[i-1].t,omega));
  }
  return {...keys[keys.length-1]};
};
M.polygon = (n=6, count=96) => {
  const verts = Array.from({length:n},(_,i)=>[Math.cos(-Math.PI/2+i*TAU/n),Math.sin(-Math.PI/2+i*TAU/n)]);
  return Array.from({length:count},(_,i)=>{const f=i/count*n,j=Math.floor(f),p=f-j;return [R.lerp(verts[j][0],verts[(j+1)%n][0],p),R.lerp(verts[j][1],verts[(j+1)%n][1],p)];});
};
M.points = (shape, count=96, radius=.15) => {
  if (shape==='line') return Array.from({length:count},(_,i)=>[-1+2*i/(count-1),0]);
  if (shape==='circle') return Array.from({length:count},(_,i)=>[Math.cos(-Math.PI/2+i*TAU/count),Math.sin(-Math.PI/2+i*TAU/count)]);
  if (shape==='roundrect' || shape==='square') {
    const r=shape==='square'?0:clamp(radius,0,1), segments=[];
    const line=(a,b)=>segments.push({len:Math.hypot(b[0]-a[0],b[1]-a[1]),at:p=>[R.lerp(a[0],b[0],p),R.lerp(a[1],b[1],p)]});
    const arc=(x,y,angle)=>segments.push({len:r*Math.PI/2,at:p=>[x+r*Math.cos(angle+p*Math.PI/2),y+r*Math.sin(angle+p*Math.PI/2)]});
    // Uniform perimeter sampling, same top-center start and clockwise winding as circle.
    line([0,-1],[1-r,-1]);arc(1-r,-1+r,-Math.PI/2);
    line([1,-1+r],[1,1-r]);arc(1-r,1-r,0);
    line([1-r,1],[-1+r,1]);arc(-1+r,1-r,Math.PI/2);
    line([-1,1-r],[-1,-1+r]);arc(-1+r,-1+r,Math.PI);
    line([-1+r,-1],[0,-1]);
    const total=segments.reduce((a,s)=>a+s.len,0);
    return Array.from({length:count},(_,i)=>{let d=i/count*total;for(const s of segments){if(s.len>1e-9 && d<=s.len)return s.at(d/s.len);d-=s.len;}return [0,-1];});
  }
  return M.polygon(shape==='triangle'?3:6,count);
};
// a and b need equal vertex counts/winding/start vertex. Never morph raw SVG strings.
M.pathMorph = (a,b,p) => {
  if (!a?.length || a.length!==b?.length) throw new Error('M.pathMorph cần hai path cùng số điểm');
  if (p <= 0) return a.map(v=>[...v]);
  if (p >= 1) return b.map(v=>[...v]);
  return a.map((v,i)=>[R.lerp(v[0],b[i][0],clamp(p)),R.lerp(v[1],b[i][1],clamp(p))]);
};
M.path = (points, close=true) => {
  const c=R.ctx;c.beginPath();points.forEach((v,i)=>i?c.lineTo(v[0],v[1]):c.moveTo(v[0],v[1]));if(close)c.closePath();
};
M.hero = (t=R.now) => {
  const h=R.__P?.motion?.handoffs || [];
  let cur=null; for(const v of h) if(v && t>=v.start)cur=v;
  if(!cur)return null;
  const p=M.spring(t,cur.morphStart,cur.morphDuration,R.__P.motion.omega);
  return {...M.mix(cur.entry,cur.exit,p),from:cur.entry,to:cur.exit,p};
};
M.drawHero = (t=R.now, options={}) => M.geometry(() => {
  const s=M.hero(t);if(!s)return;
  const c=R.ctx;c.save();c.translate(s.x*R.W,s.y*R.H);c.rotate(s.rotation*Math.PI/180);
  const from=M.points(s.from.shape,96,s.from.radius/Math.max(.001,s.from.w)*2);
  const to=M.points(s.to.shape,96,s.to.radius/Math.max(.001,s.to.w)*2);
  const pts=M.pathMorph(from,to,s.p).map(v=>[v[0]*s.w*R.W/2,v[1]*s.h*R.H/2]);
  const open=(s.from.shape==='line' && s.p<1) || (s.to.shape==='line' && s.p>0);
  M.path(pts,!open);c.strokeStyle=options.color || s.color;c.lineWidth=options.width || R.U*.28;
  if(options.fill && !open){c.fillStyle=options.fill;c.fill();}
  c.stroke();
  if(options.hatch && !open){c.save();c.clip();M.hatch({x:-s.w*R.W/2,y:-s.h*R.H/2,w:s.w*R.W,h:s.h*R.H,color:options.color||s.color});c.restore();}
  c.restore();return s;
});
// Ink helpers only draw inside supplied bounds; caller clips non-rectangular shapes.
M.hatch = ({x,y,w,h,spacing=R.U*.9,angle=-Math.PI/4,color='#3159EB',width=R.U*.09,progress=1}) => {
  const c=R.ctx,step=Math.max(1,spacing),d=Math.hypot(w,h);c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
  c.translate(x+w/2,y+h/2);c.rotate(angle);c.strokeStyle=color;c.lineWidth=width;
  const n=Math.ceil(2*d/step);c.beginPath();for(let i=0;i<Math.ceil(n*clamp(progress));i++){const z=-d+i*step;c.moveTo(z,-d);c.lineTo(z,d);}c.stroke();c.restore();
};
M.scanlines = ({x,y,w,h,color='#45F0DD',pitch=R.U*.75,brightness=.65,progress=1}) => {
  const c=R.ctx;c.save();c.beginPath();c.rect(x,y,w,h);c.clip();c.strokeStyle=color;
  const step=Math.max(1,pitch),n=Math.ceil(h/step);for(let i=0;i<n*clamp(progress);i++){
    const b=typeof brightness==='function'?brightness(i/n):brightness;c.lineWidth=Math.max(.35,step*clamp(b)*.4);
    c.beginPath();c.moveTo(x,y+i*step);c.lineTo(x+w,y+i*step);c.stroke();}c.restore();
};
M.pencil = (points,{t=R.now,seed=1,color='#16161A',width=R.U*.24,wobble=R.U*.08,progress=1}={}) => {
  const c=R.ctx,phase=Math.floor(t*8),n=Math.max(1,Math.ceil(points.length*clamp(progress)));c.save();c.strokeStyle=color;
  for(let pass=0;pass<2;pass++){c.globalAlpha=pass?.4:.9;c.lineWidth=width*(pass?.5:1);c.beginPath();
    for(let i=0;i<n;i++){const a=points[i],dx=Math.sin(i*1.71+seed+phase*.13+pass)*wobble,dy=Math.sin(i*1.13+seed*2+phase*.11)*wobble; i?c.lineTo(a[0]+dx,a[1]+dy):c.moveTo(a[0]+dx,a[1]+dy);}c.stroke();}c.restore();
};
M.maskText = (s,x,y,size,color,p,{weight=800,maxW=R.W*.8,direction=1}={}) => {
  const c=R.ctx,sz=R.fit(s,size,maxW,weight),q=clamp(p);c.save();c.beginPath();c.rect(x-maxW/2,y-sz*.7,maxW,sz*1.4);c.clip();
  R.txt(s,x,y+(1-q)*sz*1.4*direction,sz,color,1,weight);c.restore();
};
// Pure perspective projection, not a Three.js/WebGL renderer.
M.project3D = ([x,y,z],{rx=0,ry=0,rz=0,focal=700,cx=R.W/2,cy=R.H*.43}={}) => {
  const sx=Math.sin(rx),cxr=Math.cos(rx),sy=Math.sin(ry),cyr=Math.cos(ry),sz=Math.sin(rz),cz=Math.cos(rz);
  const yy=y*cxr-z*sx,zz=y*sx+z*cxr,xx=x*cyr+zz*sy,z2=-x*sy+zz*cyr;
  const x2=xx*cz-yy*sz,y2=xx*sz+yy*cz,k=focal/Math.max(focal*.08,focal+z2);
  return [cx+x2*k,cy+y2*k,z2];
};
M.svgPath = (d,{x=0,y=0,scale=1,fill=null,stroke='#16161A',width=2}={}) => {
  const c=R.ctx;c.save();c.translate(x,y);c.scale(scale,scale);const p=new Path2D(d);
  if(fill){c.fillStyle=fill;c.fill(p);}if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(p);}c.restore();
};

/* Mẫu nhiễu hạt, sinh MỘT LẦN bằng PRNG có seed. Không dùng Math.random: runtime cấm nó để seek ngược
   phải ra đúng byte cũ, và lớp hoàn thiện không được là chỗ phá tính tất định đó. */
let GRAIN = null;
const grainPattern = ctx => {
  if (GRAIN === null) {
    const n = 128, cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n });
    const g = cv.getContext('2d'), img = g.createImageData(n, n);
    let s = 0x9e3779b9;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1664525 + 1013904223) >>> 0;                       // LCG, cùng chuỗi mỗi lần chạy
      const v = 128 + ((s >>> 24) - 128) * .6;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0); GRAIN = cv;
  }
  return ctx.createPattern(GRAIN, 'repeat');
};
let FONT_STACK = '"Unbounded", "Inter", system-ui, sans-serif';
const LAY = { size: 40, weight: 900 };

R.lerp = (a, b, p) => a + (b - a) * p;
R.zs = p => (p > 1e-3 ? p : 1e-3);
R.nfc = s => String(s).normalize('NFC');
R.mkPal = cols => { const f = i => cols[((i % cols.length) + cols.length) % cols.length]; f.cols = cols; return f; };
R.fnt = (sz, w = 500) => `${w} ${Math.max(.1, sz).toFixed(2)}px ${FONT_STACK}`;
/** Màu nền của cảnh = thứ cổng "hở nền" cần để so với mép khung. parseRgb hỗ trợ #rgb/#rrggbb/rgb() —
    không parse được thì để null, cổng tự im (đo sai còn hại hơn không đo). */
const parseRgb = s => {
  const t = String(s || '').trim(), h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t);
  if (h) { const g = h[1].length === 3 ? h[1].replace(/./g, c => c + c) : h[1]; return [parseInt(g.slice(0, 2), 16), parseInt(g.slice(2, 4), 16), parseInt(g.slice(4, 6), 16)]; }
  const r = /rgba?\(([^)]+)\)/i.exec(t);
  if (r) { const p = r[1].split(/[,\s/]+/).map(Number); return p.length >= 3 && p.slice(0, 3).every(Number.isFinite) ? p.slice(0, 3) : null; }
  return null;
};
R.bg = c => { R.__bg = parseRgb(c); const x = R.ctx; x.fillStyle = c; x.fillRect(0, 0, R.W, R.H); };
R.rr = (x, y, w, h, r) => { const c = R.ctx; c.beginPath(); c.roundRect(x, y, w, h, Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2))); };
R.txt = (s, x, y, sz, col, a = 1, w = 500, align = 'center') => {
  if (!(sz > 0) || !(a > 0)) return; const c = R.ctx; c.save(); c.globalAlpha = clamp(a); c.font = R.fnt(sz, w);
  c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(R.nfc(s), x, y); c.restore();
};
R.fit = (s, maxSize, maxW, w = 500) => { const c = R.ctx; c.save(); c.font = R.fnt(maxSize, w); const m = c.measureText(R.nfc(s)).width; c.restore(); return m > maxW ? maxSize * maxW / m : maxSize; };
/* R.type — chữ có TRACKING (khoảng cách chữ), thứ R.txt không đặt được. Thang chữ trong codegen-craft.md
   giao tracking âm cho tiêu đề lớn và dương cho nhãn IN HOA; không có hàm này thì lời dặn đó không thi
   hành được. `track` tính bằng em (0.06 = +6%). Trình duyệt không hỗ trợ letterSpacing thì vẽ như R.txt
   — mất tracking, không mất chữ. Mọi lời gọi vẫn đi qua fillText nên bốn cổng điểm ảnh đo được như cũ. */
R.type = (s, x, y, o = {}) => {
  const sz = +o.size, a = o.alpha == null ? 1 : +o.alpha;
  if (!(sz > 0) || !(a > 0)) return;
  const c = R.ctx, w = +o.weight || 500, align = o.align || 'center';
  c.save(); c.globalAlpha = clamp(a); c.font = R.fnt(sz, w); c.textAlign = align; c.textBaseline = o.baseline || 'middle';
  if (o.track) { try { c.letterSpacing = (sz * +o.track).toFixed(2) + 'px'; } catch (_) { /* trình duyệt cũ: bỏ tracking */ } }
  c.fillStyle = o.color || '#fff'; c.fillText(R.nfc(s), x, y); c.restore();
};
/* ---------- đồng hồ vần ----------
   R.clock.vo[i] = { t, d, x, scene?, syl?:[{c,t0,t1}] } — syl do pha analyze sinh (nhận dạng lại
   chính WAV), t0/t1 TƯƠNG ĐỐI so với đầu câu. Không có syl (project nhập tay, thiếu key STT) thì
   nội suy đều trên d — ba hàm dưới luôn trả số dùng được, không bao giờ NaN.
   Trả về giây CỤC BỘ của cảnh chứa câu đó, nên scene code dùng thẳng với seg(t, ...) được luôn. */
const sylCount = s => [...String(s || '').normalize('NFC').split(/[\s\-–—/]+/)].filter(Boolean).length;
const clockVO = i => (R.clock && R.clock.vo) ? R.clock.vo[i] : null;
const ownerOf = v => { const st = (R.clock && R.clock.starts) || [0]; if (v.scene != null && st[v.scene] != null) return v.scene; let k = 0; for (let i = 0; i < st.length; i++) if (st[i] <= v.t + 1e-6) k = i; return k; };
const sylOf = v => (v.syl && v.syl.length) ? v.syl : null;
/** giây của đầu câu, tính TRONG cảnh chứa nó — đơn vị mà scene code đang dùng. */
const lineBase = v => (v.t - (((R.clock && R.clock.starts) || [0])[ownerOf(v)] || 0));
/* Đếm lần code cảnh thật sự dùng đồng hồ vần — validate báo nếu có syl mà không dùng (tài liệu
   không đủ: model có thể viết cả video mà không nhắc tới R.sp). */
const CLOCK_USE = { n: 0 };
R.__clockUse = CLOCK_USE;
R.ns = i => { CLOCK_USE.n++; const v = clockVO(i); if (!v) return 0; const s = sylOf(v); return s ? s.length : sylCount(v.x || v.say || ''); };
R.st = (i, k) => {
  CLOCK_USE.n++;
  const v = clockVO(i); if (!v) return 0; const s = sylOf(v), n = R.ns(i);
  if (s) return lineBase(v) + s[Math.min(Math.max(Math.round(k) || 0, 0), s.length - 1)].t0;
  return lineBase(v) + (n ? Math.min(1, (k || 0) / n) : 0) * (v.d || 0);
};
/** phân đoạn 0..1 của câu → giây cục bộ; có syl thì đi theo đồng hồ thật (không đều). */
R.sp = (i, f) => {
  CLOCK_USE.n++;
  const v = clockVO(i); if (!v) return 0;
  const p = Math.min(1, Math.max(0, f || 0)), s = sylOf(v);
  if (!s) return lineBase(v) + p * (v.d || 0);
  const x = p * (s.length - 1), k = Math.floor(x), a = s[k], b = s[Math.min(k + 1, s.length - 1)];
  return lineBase(v) + a.t0 + (b.t0 - a.t0) * (x - k);
};
/* ---------- nhịp nhạc cho HÌNH ----------
   draw(t) chỉ nhận giây CỤC BỘ của cảnh, còn beat là lưới TUYỆT ĐỐI của cả video — nên runtime gán
   R.now / R.sceneStart mỗi khung hình và các hàm dưới tính từ đó. Không có chúng thì model không tự
   lấy 60/PROJECT.bpm: đo 4 video thật, SỐ CẢNH có phép toán nhịp trong draw() = 0 (mọi K.BT nằm trong score()). */
R.bpm = 120; R.now = 0; R.sceneStart = 0;
const BEAT_USE = { n: 0 };
R.__beatUse = BEAT_USE;
/* Bộ đo TẦN SỐ ĐẬP (13/10). `R.pulse` cho một cú mỗi PHÁCH — 128 bpm là 2,13 cú mỗi giây, và đó chính là
   thứ người xem gọi là "rung gây chóng mặt"; `R.downPulse` cho một cú mỗi Ô NHỊP (0,53 Hz).
   KHÔNG đếm ngưỡng đỉnh: cửa sổ đỉnh của `exp(-4·phase)` chỉ rộng ~0,08 s trong khi validate lấy mẫu
   0,25 s nên đỉnh bị bỏ sót tới 2/3 — đếm kiểu đó ra một con số SAI CÓ VẺ ĐÚNG. Thay vào đó ghi min/max
   thời gian code THỰC SỰ gọi từng loại, chia cho độ dài cảnh ra ĐỘ PHỦ: đập suốt cảnh = 1.0,
   chỉ đập đoạn cuối = ~0.2. */
const BEAT_SPAN = { k0: Infinity, k1: -Infinity, b0: Infinity, b1: -Infinity };
const beatSpan = (key, t) => { if (!(t >= 0)) return; if (t < BEAT_SPAN[key + '0']) BEAT_SPAN[key + '0'] = t; if (t > BEAT_SPAN[key + '1']) BEAT_SPAN[key + '1'] = t; };
/* Envelope RMS của GIỌNG ĐỌC (đợt 4): `energy.json` do harness dựng từ các WAV lời bình, lưới 50 ms,
   đã chuẩn hoá 0..1 và làm mượt. Nhạc có nhịp riêng của nó, nhưng thứ người xem đang NGHE là giọng —
   nền/chữ nhún theo `R.energy(t)` sẽ thở cùng câu đang đọc thay vì đập vô nghĩa giữa câu im lặng.
   Không có energy.json thì hàm trả 0 (video vẫn chạy, chỉ mất lớp thở này). */
const ENERGY_USE = { n: 0 };
R.__energyUse = ENERGY_USE;
R.energyData = null;
R.energy = t => {
  ENERGY_USE.n++;
  const e = R.energyData; if (!e || !Array.isArray(e.v) || !(e.step > 0)) return 0;
  const x = (Math.max(0, +t || 0)) / e.step, i = Math.floor(x);
  if (i >= e.v.length - 1) return e.v[e.v.length - 1] || 0;
  const f = x - i; return e.v[i] * (1 - f) + e.v[i + 1] * f;
};
/** mức lời đang đọc tại giây tuyệt đối: 0..1 — dùng làm gate (`.12` là ngưỡng chữ bắt đầu rõ). */
R.voiced = t => R.energy(t) > .12;

/* Seek-safe real-music rhythm & embedded-BGM helpers (`music-rhythm.json`). */
const _lastLe = (arr, t) => {
  if (!Array.isArray(arr) || !arr.length || t < arr[0]) return null;
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return arr[lo];
};
const _firstGt = (arr, t) => {
  if (!Array.isArray(arr) || !arr.length) return null;
  let lo = 0, hi = arr.length - 1, ans = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] > t + 1e-6) { ans = arr[mid]; hi = mid - 1; }
    else lo = mid + 1;
  }
  return ans;
};
const _sampleEnv = (arr, step, t) => {
  if (!Array.isArray(arr) || !arr.length || !(step > 0)) return 0;
  const x = Math.max(0, +t || 0) / step, i = Math.floor(x);
  if (i >= arr.length - 1) return arr[arr.length - 1] || 0;
  const f = x - i;
  return arr[i] * (1 - f) + arr[i + 1] * f;
};
const _rhythmNow = t => (Number.isFinite(+t) ? Math.max(0, +t) : Math.max(0, +(R.now || 0)));
const _rhythmBt = () => 60 / ((R.rhythmData?.bpm > 0 ? R.rhythmData.bpm : R.bpm) || 120);

R.rhythmData = null;
R.bgmBeat = (t, decay = 4) => {
  const absT = _rhythmNow(t), d = R.rhythmData, bt = _rhythmBt(), k = Math.max(0.25, +decay || 4);
  if (d && Array.isArray(d.beats) && d.beats.length) {
    const b = _lastLe(d.beats, absT);
    if (b == null) return 0;
    return Math.exp(-k * Math.max(0, absT - b) / bt);
  }
  const off = (d && Number.isFinite(+d.offset)) ? +d.offset : 0;
  const phase = (((absT - off) / bt) % 1 + 1) % 1;
  return Math.exp(-k * phase);
};
R.bgmBar = (t, decay = 3) => {
  const absT = _rhythmNow(t), d = R.rhythmData, bar = _rhythmBt() * 4, k = Math.max(0.25, +decay || 3);
  if (d && Array.isArray(d.bars) && d.bars.length) {
    const b = _lastLe(d.bars, absT);
    if (b == null) return 0;
    return Math.exp(-k * Math.max(0, absT - b) / bar);
  }
  const off = (d && Number.isFinite(+d.offset)) ? +d.offset : 0;
  const phase = (((absT - off) / bar) % 1 + 1) % 1;
  return Math.exp(-k * phase);
};
R.bgmBass = t => {
  const d = R.rhythmData;
  if (!d || !Array.isArray(d.bass) || !(d.step > 0)) return 0;
  return clamp(_sampleEnv(d.bass, d.step, _rhythmNow(t)));
};
R.bgmEnergy = t => {
  const d = R.rhythmData;
  if (!d || !Array.isArray(d.energy) || !(d.step > 0)) return 0;
  return clamp(_sampleEnv(d.energy, d.step, _rhythmNow(t)));
};
R.bgmDrop = (t, dur = 0.65) => {
  const absT = _rhythmNow(t), win = Math.max(0.08, +dur || 0.65);
  const list = R.rhythmData?.drops;
  if (!Array.isArray(list) || !list.length) return 0;
  let best = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i]; if (!item) continue;
    const dt = absT - (+item.t || 0);
    if (dt >= 0 && dt <= win) {
      const v = clamp(+item.strength || 0.85) * Math.exp(-4.5 * dt / win);
      if (v > best) best = v;
    }
  }
  return best;
};
R.bgmHit = (t, dur = 0.35) => {
  const absT = _rhythmNow(t), win = Math.max(0.06, +dur || 0.35);
  const list = R.rhythmData?.hits;
  if (!Array.isArray(list) || !list.length) return 0;
  let best = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i]; if (!item) continue;
    const dt = absT - (+item.t || 0);
    if (dt >= 0 && dt <= win) {
      const v = clamp(+item.strength || 0.75) * Math.exp(-4.5 * dt / win);
      if (v > best) best = v;
    }
  }
  return best;
};
R.bgmNextBeat = (localT = 0) => {
  const loc = Math.max(0, +localT || 0), d = R.rhythmData, start = R.sceneStart || 0;
  if (d && Array.isArray(d.beats) && d.beats.length) {
    const nb = _firstGt(d.beats, start + loc);
    if (nb != null) return nb - start;
  }
  const bt = _rhythmBt(), off = (d && Number.isFinite(+d.offset)) ? +d.offset : 0;
  const n = Math.floor((start + loc - off) / bt + 1e-6) + 1;
  return Math.max(loc, off + n * bt - start);
};

R.bt = () => 60 / (R.bpm || 120);
/** 1 ngay tại phách, về ~0 trước phách kế: Math.exp(-k·phase). k=4 cho kick, k=6 cho hi-hat.
    Mặc định CŨ của codegen — 2,13 cú mỗi giây ở 128 bpm, và validator báo "Nhịp đập … Hz" nếu nó phủ
    quá 60% cảnh. Muốn đập thưa thì dùng `R.downPulse` (bốn phách một cú). */
R.pulse = (k = 4) => {
  BEAT_USE.n++; beatSpan('k', R.now);
  return R.rhythmData ? R.bgmBeat(R.now, k) : Math.exp(-k * ((R.now / R.bt()) % 1));
};
/** như R.pulse nhưng theo đầu Ô NHỊP (downbeat) — cú đập mạnh hơn mà thưa gấp bốn, k=3 là vừa. */
R.downPulse = (k = 3) => {
  BEAT_USE.n++; beatSpan('b', R.now);
  return R.rhythmData ? R.bgmBar(R.now, k) : Math.exp(-k * ((R.now / (R.bt() * 4)) % 1));
};
/** vị trí trong phách 0..1 — dùng cho nền trôi đều theo nhịp (loop-able). */
R.beatPhase = () => {
  BEAT_USE.n++;
  const d = R.rhythmData;
  if (d) {
    const bt = _rhythmBt();
    if (Array.isArray(d.beats) && d.beats.length) {
      const prev = _lastLe(d.beats, R.now), next = _firstGt(d.beats, R.now);
      if (prev != null && next != null && next > prev) return clamp((R.now - prev) / (next - prev));
      if (prev != null) return clamp((R.now - prev) / bt);
    }
    return (((R.now - (+d.offset || 0)) / bt) % 1 + 1) % 1;
  }
  return (R.now / R.bt()) % 1;
};
/** vị trí trong ô nhịp 0..1 — cho parallax/sweep dài một bar. */
R.barPhase = () => {
  BEAT_USE.n++;
  const d = R.rhythmData;
  if (d) {
    const bar = _rhythmBt() * 4;
    if (Array.isArray(d.bars) && d.bars.length) {
      const prev = _lastLe(d.bars, R.now), next = _firstGt(d.bars, R.now);
      if (prev != null && next != null && next > prev) return clamp((R.now - prev) / (next - prev));
      if (prev != null) return clamp((R.now - prev) / bar);
    }
    return (((R.now - (+d.offset || 0)) / bar) % 1 + 1) % 1;
  }
  return (R.now / (R.bt() * 4)) % 1;
};
/** giây CỤC BỘ mà phách kế tiếp rơi tới — subdiv = số phần chia của MỘT phách (2 → 1/8 note,
    4 → 1/16 note), mốc để đặt anticipation: hiệu ứng bắt đầu 1–3 frame TRƯỚC đó để cú đập rơi đúng beat. */
R.nextBeat = (t = 0, subdiv = 1) => {
  BEAT_USE.n++;
  if (R.rhythmData && (!subdiv || subdiv === 1)) return R.bgmNextBeat(t);
  const bt = R.rhythmData ? _rhythmBt() : R.bt();
  const off = (R.rhythmData && Number.isFinite(+R.rhythmData.offset)) ? +R.rhythmData.offset : 0;
  const step = bt / Math.max(1 / 16, Math.min(16, subdiv || 1));
  return off + Math.ceil(((R.sceneStart + t) - off) / step) * step - R.sceneStart;
};
/* lay(chuỗi, cỡ chữ, bề rộng tối đa, (ký tự, x giữa, chỉ số, cỡ chữ)=>…, độ đậm) — rải từng ký tự, căn giữa theo W/2 */
R.lay = (str, size, maxW, fn, weight = 900) => {
  const c = R.ctx, chars = [...R.nfc(str)]; let z = size; c.save(); c.font = R.fnt(z, weight);
  let ws = chars.map(ch => c.measureText(ch).width), tot = ws.reduce((a, b) => a + b, 0);
  if (tot > maxW && tot > 0) { z = z * maxW / tot; c.font = R.fnt(z, weight); ws = chars.map(ch => c.measureText(ch).width); tot = ws.reduce((a, b) => a + b, 0); }
  c.restore(); LAY.size = z; LAY.weight = weight; let x = R.W / 2 - tot / 2;
  chars.forEach((ch, i) => { fn(ch, x + ws[i] / 2, i, z); x += ws[i]; });
};
/* L(ký tự, x, y, góc xoay, scale, màu, viền|null, alpha) — vẽ 1 ký tự theo cỡ chữ của lay() gần nhất */
R.L = (ch, x, y, rot = 0, sc = 1, col = '#fff', stroke = null, a = 1) => {
  if (ch === ' ' || !(a > 0)) return; const c = R.ctx; c.save(); c.translate(x, y); c.rotate(rot); c.scale(R.zs(sc), R.zs(sc));
  c.globalAlpha = clamp(a); c.font = R.fnt(LAY.size, LAY.weight); c.textAlign = 'center'; c.textBaseline = 'middle';
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = LAY.size * .04; c.strokeText(ch, 0, 0); }
  c.fillStyle = col; c.fillText(ch, 0, 0); c.restore();
};
R.spark = (cx, cy, r, rot, col, n = 12, wd = .16) => {
  const c = R.ctx; c.save(); c.translate(cx, cy); c.rotate(rot); c.strokeStyle = col; c.lineCap = 'round'; c.lineWidth = Math.max(.5, r * wd);
  for (let i = 0; i < n; i++) { const a = i / n * TAU, l = r * (.62 + .38 * (((i * 7) % 5) / 4)); c.beginPath(); c.moveTo(Math.cos(a) * r * .12, Math.sin(a) * r * .12); c.lineTo(Math.cos(a) * l, Math.sin(a) * l); c.stroke(); } c.restore();
};
R.pill = (label, x, y, sz, bgc, fg, p, left = false) => {
  if (!(p > 0)) return; label = R.nfc(label); const c = R.ctx; c.save(); c.font = R.fnt(sz, 900); const w = c.measureText(label).width + sz * 1.8, h = sz * 2.2; c.restore();
  c.save(); c.translate(left ? x + w / 2 : x, y); c.scale(R.zs(p), R.zs(p)); c.fillStyle = bgc; R.rr(-w / 2, -h / 2, w, h, h / 2); c.fill(); R.txt(label, 0, 0, sz, fg, 1, 900); c.restore();
};
R.burst = (cx, cy, r, p, col, n = 10) => {
  if (!(p > 0) || p >= 1) return; const c = R.ctx; c.strokeStyle = col; c.lineCap = 'round'; c.lineWidth = R.U * .5 * (1 - p);
  for (let i = 0; i < n; i++) { const a = i / n * TAU + .3, r0 = r * (1 + .5 * E.expo(p)), r1 = r0 + r * .35 * (1 - p); c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.stroke(); }
};

/* ---------- P5: KHUÔN MẪU VẼ SẴN — R.card / R.stat / R.bars / R.code ----------
   Bốn mẫu này được CHỌN THEO LỖI THẬT chứ không phải port 19 recipe TSX (Remotion, không chạy được
   trên Canvas 2D). Đo trên 58 build (script ở D:/tmp, số ghi trong README + plan 12/10): 38/50 build
   TỰ viết roundRect cho thẻ, 27 tự viết vòng lặp + fillRect cho biểu đồ cột, 25 tự measureText đo chữ;
   và đúng chỗ đó là nơi lỗi tập trung — NaN khi vẽ 23 lần, "hàm/biểu thức không tồn tại" 36,
   "bị dải phụ đề che" 28, "CẮT CỤT" 16, cùng 6/8 nhãn bị ĐÈ NHAU là CON SỐ viết rời khỏi đơn vị.
   Primitive KHÔNG phải lối tắt qua mặt validator: mọi chữ vẫn đi qua R.txt / fillText nên bốn cổng
   điểm ảnh vẫn đo y hệt; khác ở chỗ hộp chữ sinh ra ĐÃ kẹp vào vùng an toàn và ĐÃ tự thu cỡ. */

/* Vùng chữ SỐ ĐÔNG mà cả bốn primitive tự kẹp vào: lề thiết kế (PROJECT.safe) TRỪ dải phụ đề runtime.
   Project cũ chưa có hai trường đó thì dùng lề quen 6/8 % — thà mặc định hợp lý còn hơn trả NaN. */
const zone = () => {
  const P = R.__P || {}, sf = P.safe || {};
  const top = Math.min(.4, Math.max(.02, +sf.top > 0 ? +sf.top : .06)) * R.H;
  const bot = Math.min(.4, Math.max(.02, +sf.bottom > 0 ? +sf.bottom : .08)) * R.H;
  /* Lề NGANG lấy từ PROJECT.safe.side — cùng nguồn số với prompt (presets.mjs). Bản cũ cứng .045
     trong khi prompt in 6% và runtime-api.md dạy 5%: model theo prompt thì bị runtime kẹp ở chỗ khác,
     còn lề thiết kế thì không ai đo được bằng một con số. Project cũ không khai `side` rơi về .06. */
  const side = Math.min(.4, Math.max(0, +sf.side > 0 ? +sf.side : .06));
  const cap = P.captions && +P.captions.y > 0 ? R.H * Math.min(.97, +P.captions.y - .04) : R.H - bot;
  return { x0: R.W * side, x1: R.W * (1 - side), y0: top, y1: Math.max(top + R.H * .1, Math.min(R.H - bot, cap)) };
};
/** góc trên-trái (x,y) + (w,h) -> hộp đã kẹp vào vùng chữ; w/h vượt vùng thì THU, không dời tuỳ tiện. */
const clip = (x, y, w, h) => {
  const Z = zone(), mw = Z.x1 - Z.x0, mh = Z.y1 - Z.y0;
  const W2 = Math.min(Math.max(4, +w || mw), mw), H2 = Math.min(Math.max(4, +h || mh), mh);
  return { x: Math.min(Math.max(+x || Z.x0, Z.x0), Z.x1 - W2), y: Math.min(Math.max(+y || Z.y0, Z.y0), Z.y1 - H2), w: W2, h: H2 };
};
/* Bộ đếm theo CẢNH, cùng lối với CAM_USE: "capability model không gọi thì coi như chưa ship" —
   validator in ra số, không đồn đoán. */
const PRIM = { scenes: new Set(), calls: {} };
R.__prim = PRIM;
const usePrim = k => { PRIM_DEPTH++; PRIM.calls[k] = (PRIM.calls[k] || 0) + 1; if (R.__sc != null) PRIM.scenes.add(R.__sc); };
/* Bộ đếm "tự viết" PHẢI loại phần vẽ bên trong khuôn, nếu không R.card sẽ tự bị tính là thẻ thủ công.
   MỘT biến đếm độ sâu là đủ vì mỗi khuôn chỉ có MỘT đường ra sau khi tăng (mỗi khuôn thêm `}` ở cuối). */
let PRIM_DEPTH = 0;

/** R.wrap(chuỗi, bề rộng tối đa, cỡ chữ, độ đậm) -> mảng dòng vừa khung. Tiếng Việt có dấu nên đo
    bằng nfc(); trần 14 dòng chống lặp vô hạn khi bề rộng quá nhỏ so với một từ. */
R.wrap = (s, maxW, sz, w = 500) => {
  const c = R.ctx, out = []; let line = '';
  c.save(); c.font = R.fnt(Math.max(1, +sz || 1), w);
  for (const word of String(s == null ? '' : s).split(/\s+/).filter(Boolean)) {
    const t = line ? line + ' ' + word : word;
    if (c.measureText(R.nfc(t)).width > maxW && line) { out.push(line); line = word; } else line = t;
    if (out.length >= 14) break;
  }
  if (line) out.push(line);
  if (maxW > 0) {
    const split = [];
    for (const row of out) {
      const parts = []; let part = '';
      for (const ch of [...R.nfc(row)]) {
        if (part && c.measureText(R.nfc(part + ch)).width > maxW) { parts.push(part); part = ch; }
        else part += ch;
      }
      if (part) parts.push(part);
      split.push(...parts);
    }
    c.restore(); return split.slice(0, 14);
  }
  c.restore(); return out;
};
const fitLines = (lines, maxW, size, weight = 500) => lines.map(line => R.fit(line, size, maxW, weight));
const drawClippedLines = (ctx, bounds, draw) => {
  ctx.save(); ctx.beginPath(); ctx.rect(bounds.x, bounds.y, Math.max(0, bounds.w), Math.max(0, bounds.h)); ctx.clip();
  try { draw(); } finally { ctx.restore(); }
};
const wrappedCaption = (ctx, text, size, maxW, weight) => {
  const rows = R.wrap(text, maxW, size, weight), sizes = fitLines(rows, maxW, size, weight);
  return { rows, sizes, height: Math.max(1, rows.length) * size * 1.25 };
};
/* Kept separate for test harnesses and future alternate caption renderers. */
R.__layout = { wrappedCaption };

/** R.card({x,y,w,h,p,title,body,accent,fill,edge,ink,muted,size,weight,tag,badge}) — thẻ nội dung 2.0:
    bề mặt kính/gradient đa điểm, viền phản quang 1px, thanh nhấn bo tròn, tự căn giữa khối chữ theo chiều dọc
    khi thẻ thấp để không bao giờ sát mép dưới, hỗ trợ huy hiệu `tag`/`badge` ở góc. */
R.card = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  usePrim('card');
  const c = R.ctx, U = R.U, sz = +o.size || U * 2.9;
  const b = clip(+o.x || R.W * .1, +o.y || R.H * .28, +o.w || R.W * .8, +o.h || U * 20);
  const ac = o.accent || null, rad = Math.min(U * 1.45, b.w * .22, b.h * .28);
  c.save(); c.globalAlpha = p;
  if (!o.fill && typeof c.createLinearGradient === 'function') {
    const g = c.createLinearGradient(b.x, b.y, b.x + b.w * .35, b.y + b.h);
    g.addColorStop(0, 'rgba(255,255,255,.088)');
    g.addColorStop(1, 'rgba(255,255,255,.032)');
    c.fillStyle = g;
  } else {
    c.fillStyle = o.fill || 'rgba(255,255,255,.058)';
  }
  R.rr(b.x, b.y, b.w, b.h, rad); c.fill();
  c.strokeStyle = o.edge || ac || 'rgba(255,255,255,.22)'; c.lineWidth = Math.max(1, U * .15);
  R.rr(b.x, b.y, b.w, b.h, rad); c.stroke();
  if (typeof c.moveTo === 'function' && typeof c.lineTo === 'function' && b.w > rad * 2.5) {
    c.save();
    c.globalAlpha = p * .32;
    c.strokeStyle = ac || 'rgba(255,255,255,.65)';
    c.lineWidth = Math.max(1, U * .1);
    c.beginPath(); c.moveTo(b.x + rad, b.y + .5); c.lineTo(b.x + b.w - rad, b.y + .5); c.stroke();
    c.restore();
  }
  if (ac) { c.fillStyle = ac; R.rr(b.x + U * .36, b.y + U * .42, U * .44, Math.max(U * .8, b.h - U * .84), U * .22); c.fill(); }
  c.restore();

  const bar = ac ? U * 1.2 : 0, padX = Math.min(U * 2.2, b.w * .11);
  const left = b.x + bar + padX, right = b.x + b.w - padX;
  const inner = Math.max(0, right - left), cx = (left + right) / 2;
  const padY = Math.min(U * 1.35, b.h * .11), top = b.y + padY, bottom = b.y + b.h - padY;
  const availH = Math.max(0, bottom - top);
  const title = String(o.title || ''), body = Array.isArray(o.body) ? o.body.join('   ') : String(o.body == null ? '' : o.body);
  const wt = +o.weight || 500;
  const titleRatio = body ? .38 : .68;
  const titleSize = title ? Math.min(sz * 1.28, Math.max(1, availH * titleRatio)) : 0;
  const titleLines = title ? R.wrap(title, inner, titleSize, 900).slice(0, 2) : [];
  const titleLineH = titleSize * 1.12, titleHeights = fitLines(titleLines, inner, titleSize, 900).map(size => Math.min(size, titleLineH * .88));
  const titleH = titleLines.length * titleLineH;
  const gapH = (titleLines.length && body) ? Math.min(U * .75, availH * .06) : 0;
  const bodyMax = Math.max(0, availH - titleH - gapH);
  const requestedBodySize = Math.max(1, Math.min(Math.max(U * 1.65, sz * .78), bodyMax / 1.32));
  const bodyLines = body ? R.wrap(body, inner, requestedBodySize, wt) : [];
  const visibleBodyLines = bodyLines.slice(0, Math.max(0, Math.floor(bodyMax / (requestedBodySize * 1.32))));
  const bodySize = visibleBodyLines.length ? Math.min(requestedBodySize, bodyMax / (visibleBodyLines.length * 1.32)) : requestedBodySize;
  const bodyH = visibleBodyLines.length * bodySize * 1.32;
  const contentH = titleH + gapH + bodyH;
  const startY = top + Math.max(0, (availH - contentH) * .5);
  const bodyTop = startY + titleH + gapH;

  drawClippedLines(c, { x: left, y: top, w: inner, h: availH }, () => {
    titleLines.forEach((line, i) => R.txt(line, cx, startY + i * titleLineH + titleLineH / 2, titleHeights[i], o.ink || '#fff', p, 900));
    visibleBodyLines.forEach((line, i) => {
      const lp = clamp((p - i * .08) / .55);
      if (lp > .01) R.txt(line, cx, bodyTop + i * bodySize * 1.32 + bodySize * .62, R.fit(line, bodySize, inner, wt), o.muted || 'rgba(255,255,255,.84)', lp, wt);
    });
  });
  const badgeText = o.tag || o.badge;
  if (badgeText && b.w > U * 14 && b.h > U * 6) {
    const bsz = Math.min(U * 1.45, b.h * .16);
    R.pill(String(badgeText), b.x + b.w - padX - bsz * 2.2, b.y + padY + bsz * .85, bsz, ac || 'rgba(255,255,255,.14)', o.ink || '#fff', p);
  }
  PRIM_DEPTH--;
  return b;
};

/** R.stat({v,p,unit,label,x,y,size,col,muted,decimals,sep,maxW}) — con số ĐẾM LÊN. Số + đơn vị vẽ trong
    MỘT nhãn: 6/8 nhãn bị ĐÈ NHAU trên build thật là chữ số bị viết rời khỏi đơn vị. Cỡ chữ tự thu cho
    vừa bề rộng, phân tách hàng nghìn theo kiểu Việt Nam (dấu chấm), tâm chữ kẹp trong vùng chữ. */
R.stat = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  usePrim('stat');
  const U = R.U, Z = zone(), target = +o.v || 0;
  const d = o.decimals != null ? Math.max(0, Math.min(4, +o.decimals)) : (String(target).split('.')[1] || '').length;
  const grp = o.sep == null ? '.' : String(o.sep), dec = o.dec == null ? (grp === '.' ? ',' : '.') : String(o.dec);
  const parts = (target * easeOutExpo(p)).toFixed(d).split('.');
  if (Math.abs(target) >= 1e4) parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, grp);
  const s = parts.join(dec) + (o.unit ? ' ' + R.nfc(o.unit) : '');
  const maxW = +o.maxW || (Z.x1 - Z.x0), sz = R.fit(s, +o.size || U * 11, maxW, 900);
  const x = Math.min(Math.max(+o.x || R.W / 2, Z.x0 + sz * .6), Z.x1 - sz * .6);
  const y = Math.min(Math.max(+o.y || R.H / 2, Z.y0 + sz * .6), Z.y1 - sz * .6);
  R.txt(s, x, y, sz, o.col || '#fff', p, 900);
  if (o.label) {
    const ls = R.fit(o.label, U * 2.5, maxW * .92, 700);
    R.txt(o.label, x, Math.min(y + sz * .72 + ls, Z.y1 - ls * .6), ls, o.muted || 'rgba(255,255,255,.78)', p, 700);
  }
  PRIM_DEPTH--;
  return { x, y, size: sz, text: s };
};

/** R.bars({data,max,x,y,w,h,p,col,edge,unit,ink,muted,size,gap,values,labels}) — biểu đồ CỘT 2.0.
    data = [số] hoặc [{v,label}]; cột mọc so le theo p, giá trị trên đỉnh, nhãn dưới chân, và MỖI NHÃN
    tự thu cỡ cho vừa ô của nó (kể cả khi thẻ thấp) — không bao giờ đè số vào nhãn trục. */
R.bars = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  const raw = Array.isArray(o.data) ? o.data : []; if (!raw.length) return null;
  usePrim('bars');
  const c = R.ctx, U = R.U;
  const data = raw.map((d, i) => typeof d === 'number' ? { v: d, label: String(i + 1) }
    : { v: +d.v || 0, label: R.nfc(String(d.label == null ? (d.l == null ? i + 1 : d.l) : d.label)) });
  const b = clip(+o.x || R.W * .1, +o.y || R.H * .3, +o.w || R.W * .8, +o.h || U * 26);
  const mx = Math.max(1e-6, o.max != null ? +o.max : Math.max(...data.map(d => d.v)));
  const cols = Array.isArray(o.col) ? o.col : null;
  const slot = b.w / data.length, bw = Math.max(2, slot * (o.gap == null ? .58 : clamp(1 - +o.gap, .1, .95)));
  const labH = o.labels === false ? 0 : Math.min(U * 3, b.h * .22);
  const topHeadroom = o.values === false ? U * .6 : Math.min(U * 2.6, b.h * .22);
  const base = b.y + b.h - labH;
  const plotH = Math.max(4, base - b.y - topHeadroom);
  c.save(); c.globalAlpha = clamp(p * 1.2); c.strokeStyle = o.edge || 'rgba(255,255,255,.22)';
  c.lineWidth = Math.max(1, U * .12);
  if (typeof c.moveTo === 'function' && typeof c.lineTo === 'function') {
    c.beginPath(); c.moveTo(b.x, base); c.lineTo(b.x + b.w, base); c.stroke();
  }
  c.restore();
  data.forEach((d, i) => {
    const pi = clamp((p - i * .09) / .6); if (pi <= 0) return;
    const h = Math.max(1.5, (d.v / mx) * plotH * easeOutExpo(pi));
    const x = b.x + slot * i + (slot - bw) / 2, y = base - h;
    const baseCol = cols ? cols[i % cols.length] : (o.col || '#37d6ff');
    c.save();
    if (typeof c.createLinearGradient === 'function') {
      const g = c.createLinearGradient(x, y, x, base);
      g.addColorStop(0, baseCol);
      g.addColorStop(1, baseCol);
      c.fillStyle = g;
    } else {
      c.fillStyle = baseCol;
    }
    R.rr(x, y, bw, h, Math.min(bw * .28, U * .65, h * .35)); c.fill();
    c.restore();
    const vs = String(o.fmt ? o.fmt(d.v) : Math.round(d.v * 100) / 100) + (o.unit ? ' ' + R.nfc(o.unit) : '');
    if (o.values !== false) {
      const maxValFont = Math.min(U * 2.4, topHeadroom * .78, slot * .52);
      const vsz = R.fit(vs, Math.max(7, maxValFont), slot * .9, 900);
      R.txt(vs, x + bw / 2, Math.max(b.y + vsz * .55, y - vsz * .62), vsz, o.ink || '#fff', clamp(p * 1.4), 900);
    }
    if (labH && d.label) {
      const maxLabFont = Math.min(U * 2, labH * .72, slot * .48);
      const lsz = R.fit(d.label, Math.max(7, maxLabFont), slot * .92, 600);
      R.txt(d.label, x + bw / 2, base + labH * .54, lsz, o.muted || 'rgba(255,255,255,.8)', clamp(p * 1.4), 600);
    }
  });
  PRIM_DEPTH--;
  return b;
};

/* Bộ 3 họ chữ chuẩn Editorial & Tech: Monospace + Serif Italic + Condensed/Extended Display */
const MONO = '"Cascadia Mono", "Consolas", "DejaVu Sans Mono", ui-monospace, Menlo, monospace';
const SERIF = '"Instrument Serif", "Playfair Display", Georgia, "Times New Roman", serif';
const DISPLAY = '"Barlow Condensed", "Unbounded", "Syne", system-ui, sans-serif';
R.monoFont = MONO; R.serifFont = SERIF; R.displayFont = DISPLAY;

/** R.code({lines,x,y,w,h,p,title,hi,col,hiCol,fill,edge,size,cursor}) — thẻ code / terminal 2.0 (phong cách /profile.md):
    khung cửa sổ macOS 3 chấm tròn (#FF5F56, #FFBD2E, #27C93F), tự tô màu `key: value` hoặc dòng highlight,
    và con trỏ khối chữ nhật cam (`▊`) ở điểm đang gõ. */
R.code = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  const rows = (Array.isArray(o.lines) ? o.lines : String(o.lines || '').split('\n')).map(s => R.nfc(String(s))).filter((s, i, a) => i < a.length - 1 || s !== '' || a.length === 1);
  if (!rows.length) return null;
  usePrim('code');
  const c = R.ctx, U = R.U;
  const b = clip(+o.x || R.W * .08, +o.y || R.H * .26, +o.w || R.W * .84, +o.h || U * (9 + rows.length * 3.2));
  const pad = U * 1.8, inner = Math.max(U * 8, b.w - pad * 2), rad = U * 1.15;
  const setF = (px, wgt) => { c.font = wgt + ' ' + Math.max(1, px).toFixed(2) + 'px ' + MONO; };
  c.save(); c.globalAlpha = p;
  c.fillStyle = o.fill || 'rgba(12,14,20,.92)'; R.rr(b.x, b.y, b.w, b.h, rad); c.fill();
  c.strokeStyle = o.edge || 'rgba(255,255,255,.16)'; c.lineWidth = Math.max(1, U * .14);
  R.rr(b.x, b.y, b.w, b.h, rad); c.stroke();

  const headerH = U * 3.1;
  if (typeof c.arc === 'function' && b.h > U * 9) {
    const dotCols = ['#FF5F56', '#FFBD2E', '#27C93F'], dotR = Math.max(2, U * .38);
    dotCols.forEach((dc, idx) => {
      c.fillStyle = dc;
      c.beginPath(); c.arc(b.x + pad * .85 + idx * U * 1.25, b.y + headerH * .52, dotR, 0, TAU); c.fill();
    });
    if (typeof c.moveTo === 'function' && typeof c.lineTo === 'function') {
      c.strokeStyle = 'rgba(255,255,255,.09)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(b.x + 1, b.y + headerH); c.lineTo(b.x + b.w - 1, b.y + headerH); c.stroke();
    }
  }
  c.restore();

  let y = b.y + pad * .9;
  if (o.title) {
    const titleX = typeof c.arc === 'function' ? b.x + b.w / 2 : b.x + pad;
    const titleAlign = typeof c.arc === 'function' ? 'center' : 'left';
    R.txt(o.title, titleX, b.y + headerH * .52, U * 1.65, o.dim || 'rgba(255,255,255,.58)', p, 600, titleAlign);
    y = b.y + headerH + pad * .55;
  } else if (typeof c.arc === 'function' && b.h > U * 9) {
    y = b.y + headerH + pad * .55;
  }

  const room = Math.max(1, Math.floor((b.y + b.h - pad * .7 - y) / (U * 3.4)));
  const shown = rows.slice(0, room);
  let fs = +o.size || U * 2.4;
  shown.forEach(ln => { setF(fs, 500); const m = c.measureText(ln).width; if (m > inner) fs = fs * inner / m; });
  fs = Math.max(U * 1.1, fs);
  const totalChars = shown.join('').length;
  const budget = Math.round(totalChars * easeOutExpo(p)); let spent = 0;
  let lastTypedLine = -1, lastTypedText = '';
  shown.forEach((ln, i) => {
    const n = Math.max(0, Math.min(ln.length, budget - spent)); spent += ln.length;
    if (n > 0) { lastTypedLine = i; lastTypedText = ln.slice(0, n); }
    const hi = i === +o.hi;
    const slice = ln.slice(0, n);
    c.save(); setF(fs, hi ? 700 : 500); c.textAlign = 'left'; c.textBaseline = 'middle';
    c.globalAlpha = clamp(p * 1.2);
    c.fillStyle = hi ? (o.hiCol || '#ffd166') : (o.col || '#e2e8f0');
    c.fillText(slice, b.x + pad, y + fs * .6);
    c.restore();
    y += fs * 1.5;
  });
  if (o.cursor !== false && lastTypedLine >= 0 && typeof c.fillRect === 'function') {
    c.save(); setF(fs, 500);
    const cw = c.measureText(lastTypedText).width;
    const cy = (o.title || (typeof c.arc === 'function' && b.h > U * 9) ? b.y + headerH + pad * .55 : b.y + pad * .9) + lastTypedLine * fs * 1.5 + fs * .14;
    c.globalAlpha = p * .88;
    c.fillStyle = o.cursorCol || '#ef6c4d';
    c.fillRect(b.x + pad + cw + fs * .15, cy, Math.max(3, fs * .44), fs * .92);
    c.restore();
  }
  PRIM_DEPTH--;
  return b;
};

/** R.stamp({text,x,y,col,fill,angle,size,p}) — Con dấu đóng nghiêng có lực đập (như [RETIRED], [SAFE], [VERIFIED] ở Video 1 & 2). */
R.stamp = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  usePrim('stamp');
  const c = R.ctx, U = R.U;
  const label = R.nfc(String(o.text || o.label || 'VERIFIED')).toUpperCase();
  const sz = +o.size || U * 3.4;
  const col = o.col || o.color || '#EF4444';
  const angle = (o.angle == null ? -7 : +o.angle) * Math.PI / 180;
  const x = +o.x || R.W * .58, y = +o.y || R.H * .54;
  c.save(); c.font = R.fnt(sz, 900);
  const tw = c.measureText(label).width;
  const bw = tw + sz * 1.45, bh = sz * 1.62;
  const slamScale = p < .65 ? (1.55 - .55 * E.back(p / .65)) : 1;
  c.translate(x, y); c.rotate(angle); c.scale(R.zs(slamScale), R.zs(slamScale));
  c.globalAlpha = clamp(p * 1.5);
  if (o.fill) { c.fillStyle = o.fill; R.rr(-bw / 2, -bh / 2, bw, bh, U * .45); c.fill(); }
  c.strokeStyle = col; c.lineWidth = Math.max(2, sz * .13);
  R.rr(-bw / 2, -bh / 2, bw, bh, U * .45); c.stroke();
  R.txt(label, 0, 0, sz, col, 1, 900, 'center');
  c.restore();
  PRIM_DEPTH--;
  return { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh };
};

/** R.tokenPills({items,x,y,w,size,p,title}) — Dãy thẻ Token màu pastel kèm mã số token monospace bên dưới (Video 1). */
R.tokenPills = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  const raw = Array.isArray(o.items || o.tokens) ? (o.items || o.tokens) : [];
  if (!raw.length) return null;
  usePrim('tokenPills');
  const c = R.ctx, U = R.U, Z = zone();
  const palette = ['#D97757', '#7C9EFF', '#EAE5D9', '#9AE6B4', '#F6E05E', '#D6BCFA'];
  const items = raw.map((it, idx) => typeof it === 'string'
    ? { text: it, id: 1024 + idx * 631, col: palette[idx % palette.length] }
    : { text: String(it.text ?? it.label ?? ''), id: it.id ?? it.code ?? (1024 + idx * 631), col: it.col || it.color || palette[idx % palette.length] });
  const maxW = Math.min(+o.w || (Z.x1 - Z.x0) * .88, Z.x1 - Z.x0);
  const startX = +o.x || (R.W - maxW) / 2;
  let curX = startX, curY = +o.y || R.H * .42;
  const sz = +o.size || U * 3.5, pillH = sz * 1.75, gapX = sz * .38, gapY = sz * 2.55;
  if (o.title) {
    R.txt(String(o.title), R.W / 2, curY - sz * 1.35, sz * .58, o.muted || 'rgba(255,255,255,.72)', p, 500, 'center');
  }
  items.forEach((it, idx) => {
    const ip = clamp((p - idx * .07) / .55); if (ip <= 0) return;
    c.save(); c.font = `600 ${sz.toFixed(1)}px ${MONO}`;
    const tw = c.measureText(it.text).width;
    c.restore();
    const pw = Math.min(maxW, Math.max(sz * 1.8, tw + sz * 1.1));
    if (curX + pw > startX + maxW && curX > startX) {
      curX = startX;
      curY += gapY;
    }
    c.save();
    c.globalAlpha = ip;
    c.fillStyle = it.col;
    R.rr(curX, curY, pw, pillH, U * .75); c.fill();
    c.restore();
    R.txt(it.text, curX + pw / 2, curY + pillH * .52, R.fit(it.text, sz * .88, pw * .88, 700), '#111318', ip, 700, 'center');
    if (it.id != null) {
      R.txt(String(it.id), curX + pw / 2, curY + pillH + sz * .44, sz * .44, 'rgba(255,255,255,.52)', ip, 500, 'center');
    }
    curX += pw + gapX;
  });
  PRIM_DEPTH--;
  return { x: startX, y: +o.y || R.H * .42, w: maxW, h: (curY - (+o.y || R.H * .42)) + pillH + sz };
};

/** R.mixedTitle({kicker,lines,x,y,w,align,p,bgMarquee,t}) — Cụm tiêu đề phối 3 họ chữ (Tri-Font: Monospace Kicker +
    Heavy Sans + Editorial Serif Italic) kết hợp mặt nạ trượt từng dòng và chữ chìm trôi nền (Video 1 & Video 2). */
R.mixedTitle = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  usePrim('mixedTitle');
  const c = R.ctx, U = R.U, Z = zone();
  const align = o.align || 'center';
  const maxW = Math.min(+o.w || (Z.x1 - Z.x0) * .9, Z.x1 - Z.x0);
  const x = +o.x || (align === 'left' ? Z.x0 : align === 'right' ? Z.x1 : R.W / 2);
  let y = +o.y || R.H * .34;
  if (o.bgMarquee && typeof c.fillText === 'function') {
    const mq = String(o.bgMarquee).toUpperCase();
    const mSz = U * 13, tNow = +(o.t ?? R.now) || 0;
    const shift = ((tNow * U * 3.5) % (R.W * .65));
    c.save();
    c.globalAlpha = p * .055;
    c.font = `900 ${mSz.toFixed(1)}px ${DISPLAY}`;
    c.fillStyle = o.ink || '#fff';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.fillText(mq + '   ' + mq, R.W / 2 - shift * .3, R.H * .18);
    c.fillText(mq + '   ' + mq, R.W / 2 + shift * .3, R.H * .82);
    c.restore();
  }
  if (o.kicker) {
    const kSz = +o.kickerSize || U * 1.75;
    R.type(String(o.kicker).toUpperCase(), x, y, { size: R.fit(String(o.kicker), kSz, maxW, 600), weight: 600, color: o.muted || 'rgba(255,255,255,.64)', alpha: p, align, track: .12 });
    y += kSz * 2.2;
  }
  const rawLines = Array.isArray(o.lines) ? o.lines : [{ text: String(o.title || o.text || ''), serif: false }];
  rawLines.forEach((item, idx) => {
    const entry = typeof item === 'string' ? { text: item } : (item || {});
    const txt = R.nfc(String(entry.text || '')); if (!txt) return;
    const lp = clamp((p - idx * .1) / .65); if (lp <= 0) return;
    const isSerif = Boolean(entry.serif || entry.italic);
    const reqSz = +(entry.size || o.size) || (isSerif ? U * 7.2 : U * 6.8);
    const wt = entry.weight || (isSerif ? 400 : 900);
    const col = entry.col || entry.color || (isSerif ? (o.accent || '#EF6C4D') : (o.ink || '#fff'));
    const fam = isSerif ? SERIF : (entry.wide ? DISPLAY : FONT_STACK);
    const stylePrefix = isSerif ? 'italic ' : '';
    c.save();
    c.font = `${stylePrefix}${wt} ${reqSz.toFixed(2)}px ${fam}`;
    const m = c.measureText(txt).width;
    const sz = m > maxW && m > 0 ? reqSz * (maxW / m) * .96 : reqSz;
    const slideY = (1 - easeOutExpo(lp)) * sz * .55;
    c.beginPath(); c.rect(Z.x0, y - sz * .72, Z.x1 - Z.x0, sz * 1.5); c.clip();
    c.globalAlpha = clamp(lp * 1.25);
    c.font = `${stylePrefix}${wt} ${sz.toFixed(2)}px ${fam}`;
    c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col;
    c.fillText(txt, x, y + slideY);
    c.restore();
    y += sz * 1.24;
  });
  PRIM_DEPTH--;
  return { x, y };
};
R.kineticTitle = R.mixedTitle;

/** R.focusTable({title,rows,activeRow,flipProgress,popMetric,x,y,w,h,p,accent}) — Bảng giao dịch/dữ liệu thông minh
    (Video 3 taxtello): tự làm tối các dòng phụ (26% alpha), bật sáng dòng `activeRow` kèm viền sáng 1px,
    lật nhãn trạng thái (`fromStatus` vàng/đỏ -> `toStatus` xanh lục) và nhấc nổi con số `popMetric` lên tiền cảnh! */
R.focusTable = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  const rows = Array.isArray(o.rows) ? o.rows : [];
  if (!rows.length) return null;
  usePrim('focusTable');
  const c = R.ctx, U = R.U;
  const b = clip(+o.x || R.W * .08, +o.y || R.H * .22, +o.w || R.W * .84, +o.h || U * (8 + rows.length * 6.2));
  const rad = U * 1.35, pad = U * 2.0;
  c.save(); c.globalAlpha = p;
  c.fillStyle = o.fill || 'rgba(15,20,32,.92)'; R.rr(b.x, b.y, b.w, b.h, rad); c.fill();
  c.strokeStyle = o.edge || 'rgba(255,255,255,.14)'; c.lineWidth = 1;
  R.rr(b.x, b.y, b.w, b.h, rad); c.stroke();
  c.restore();

  let topY = b.y + pad;
  if (o.title) {
    const tSz = Math.min(U * 2.2, b.h * .11);
    R.txt(String(o.title), b.x + pad, topY + tSz * .4, R.fit(String(o.title), tSz, b.w - pad * 2, 700), o.ink || '#F8FAFC', p, 700, 'left');
    topY += tSz * 1.85;
  }
  const activeIdx = Number.isInteger(o.activeRow) ? o.activeRow : -1;
  const hasFocus = activeIdx >= 0 && activeIdx < rows.length;
  const flipP = clamp(o.flipProgress ?? (p > .55 ? (p - .55) / .35 : 0));
  const availH = Math.max(U * 4, b.y + b.h - pad * .8 - topY);
  const visRows = rows.slice(0, Math.min(5, rows.length));
  const rowH = availH / visRows.length;

  visRows.forEach((r, idx) => {
    const ry = topY + idx * rowH;
    const isFocused = hasFocus && idx === activeIdx;
    const rowAlpha = p * (hasFocus ? (isFocused ? 1 : .26) : .92);
    if (isFocused) {
      c.save(); c.globalAlpha = p;
      c.fillStyle = 'rgba(255,255,255,.055)';
      R.rr(b.x + pad * .55, ry + rowH * .08, b.w - pad * 1.1, rowH * .84, U * .75); c.fill();
      c.strokeStyle = o.accent || '#FACC15'; c.lineWidth = Math.max(1.2, U * .16);
      R.rr(b.x + pad * .55, ry + rowH * .08, b.w - pad * 1.1, rowH * .84, U * .75); c.stroke();
      c.restore();
    }
    const midY = ry + rowH * .5;
    const fontMain = Math.min(U * 2.0, rowH * .36);
    const labelStr = String(r.title || r.label || '');
    const subStr = String(r.sub || r.date || '');
    const valStr = String(r.amount || r.value || '');
    const leftX = b.x + pad;
    if (subStr) {
      R.txt(labelStr, leftX, midY - fontMain * .42, R.fit(labelStr, fontMain, b.w * .42, 700), o.ink || '#F8FAFC', rowAlpha, 700, 'left');
      R.txt(subStr, leftX, midY + fontMain * .55, R.fit(subStr, fontMain * .76, b.w * .42, 500), 'rgba(255,255,255,.54)', rowAlpha, 500, 'left');
    } else {
      R.txt(labelStr, leftX, midY, R.fit(labelStr, fontMain, b.w * .45, 700), o.ink || '#F8FAFC', rowAlpha, 700, 'left');
    }
    if (valStr) {
      const valCol = r.amountCol || (valStr.startsWith('+') ? '#34D399' : valStr.startsWith('-') ? '#F87171' : '#F8FAFC');
      R.txt(valStr, b.x + b.w * .68, midY, R.fit(valStr, fontMain * 1.05, b.w * .22, 800), valCol, rowAlpha, 800, 'right');
    }
    const rawStatus = isFocused && r.toStatus && flipP > .45 ? r.toStatus : (r.fromStatus || r.status || '');
    if (rawStatus) {
      const isGood = (isFocused && r.toStatus && flipP > .45) || r.statusTone === 'good' || /^✓|Bezahlt|SAFE|OK|Đã/i.test(rawStatus);
      const pillBg = isGood ? 'rgba(16,185,129,.18)' : 'rgba(245,158,11,.18)';
      const pillFg = isGood ? '#34D399' : '#FBBF24';
      R.pill(String(rawStatus), b.x + b.w - pad * .8 - b.w * .11, midY, Math.min(fontMain * .68, U * 1.35), pillBg, pillFg, rowAlpha);
    }
  });

  if (o.popMetric) {
    const popP = clamp(o.popProgress ?? (p > .25 && p < .85 ? Math.sin(((p - .25) / .6) * Math.PI) : 0));
    if (popP > .02) {
      const pm = String(o.popMetric);
      const pmSz = U * (4.8 + 1.4 * popP);
      const py = (hasFocus ? topY + (activeIdx + .5) * rowH : b.y + b.h * .5) - popP * U * 4.5;
      R.pill(pm, b.x + b.w * .56, py, pmSz * .48, 'rgba(15,23,42,.92)', '#5EEAD4', popP);
    }
  }
  PRIM_DEPTH--;
  return b;
};

/** R.scanExtract({title,sub,rows,highlights,x,y,w,h,p,scanP,flyTo,flyP}) — Tờ hóa đơn / thời khóa biểu giấy
    có tia Laser quét + khung chữ nhật khoanh vùng OCR tự động và thu nhỏ bay vào bảng (Video 2 & Video 3). */
R.scanExtract = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  usePrim('scanExtract');
  const c = R.ctx, U = R.U;
  const flyP = clamp(o.flyP || 0);
  const baseW = +o.w || U * 30, baseH = +o.h || U * 36;
  const baseX = +o.x || (R.W - baseW) * .78, baseY = +o.y || (R.H - baseH) * .36;
  const targetX = o.flyTo?.x ?? baseX, targetY = o.flyTo?.y ?? baseY;
  const curX = R.lerp(baseX, targetX, E.io(flyP));
  const curY = R.lerp(baseY, targetY, E.io(flyP));
  const sc = R.lerp(1, .28, E.io(flyP));
  const alpha = p * (1 - clamp((flyP - .7) / .3));
  if (alpha <= .01) { PRIM_DEPTH--; return null; }

  const b = { x: curX, y: curY, w: baseW * sc, h: baseH * sc };
  const pad = U * 1.6 * sc;
  c.save(); c.globalAlpha = alpha;
  c.fillStyle = o.paper || '#F5F2EB';
  R.rr(b.x, b.y, b.w, b.h, U * .6 * sc); c.fill();
  c.strokeStyle = 'rgba(15,23,42,.22)'; c.lineWidth = 1;
  R.rr(b.x, b.y, b.w, b.h, U * .6 * sc); c.stroke();
  c.restore();

  const ink = '#18181B';
  let ry = b.y + pad * 1.1;
  const title = String(o.title || 'RECEIPT · 2026');
  const tSz = Math.min(U * 2.1 * sc, b.h * .11);
  R.txt(title, b.x + b.w / 2, ry + tSz * .4, R.fit(title, tSz, b.w - pad * 2, 800), ink, alpha, 800, 'center');
  if (o.highlightTitle !== false) {
    c.save(); c.globalAlpha = alpha * clamp((p - .18) / .35);
    c.strokeStyle = o.accent || '#D97706'; c.lineWidth = Math.max(1.2, U * .16 * sc);
    R.rr(b.x + pad * .7, ry - tSz * .15, b.w - pad * 1.4, tSz * 1.2, U * .35 * sc); c.stroke();
    c.restore();
  }
  ry += tSz * 1.65;

  const lines = Array.isArray(o.rows || o.lines) ? (o.rows || o.lines) : [];
  const rowStep = Math.min(U * 2.6 * sc, Math.max(8, (b.y + b.h - pad - ry) / Math.max(1, lines.length)));
  lines.forEach((ln, idx) => {
    const ly = ry + idx * rowStep + rowStep * .45;
    const lSz = Math.min(U * 1.55 * sc, rowStep * .68);
    if (typeof ln === 'string') {
      R.txt(ln, b.x + pad, ly, R.fit(ln, lSz, b.w - pad * 2, 600), ink, alpha * .85, 600, 'left');
    } else if (ln) {
      R.txt(String(ln.label || ''), b.x + pad, ly, R.fit(String(ln.label || ''), lSz, b.w * .55, 600), ink, alpha * .82, 600, 'left');
      R.txt(String(ln.value || ''), b.x + b.w - pad, ly, R.fit(String(ln.value || ''), lSz, b.w * .34, 800), ink, alpha, 800, 'right');
      if (ln.highlight) {
        c.save(); c.globalAlpha = alpha * clamp((p - .28 - idx * .08) / .35);
        c.strokeStyle = o.accent || '#D97706'; c.lineWidth = Math.max(1.2, U * .15 * sc);
        R.rr(b.x + pad * .7, ly - rowStep * .42, b.w - pad * 1.4, rowStep * .84, U * .3 * sc); c.stroke();
        c.restore();
      }
    }
  });

  const scanP = o.scanP != null ? clamp(+o.scanP) : (p < .75 ? (p / .75) : -1);
  if (scanP >= 0 && scanP <= 1 && typeof c.fillRect === 'function') {
    const sy = b.y + b.h * scanP;
    c.save();
    c.globalAlpha = alpha * .92;
    c.fillStyle = o.laserCol || '#F43F5E';
    c.fillRect(b.x - U * .6 * sc, sy, b.w + U * 1.2 * sc, Math.max(2, U * .28 * sc));
    c.restore();
  }
  PRIM_DEPTH--;
  return b;
};

/** R.camFocus(t, stops, draw, opts) — Camera điện ảnh thông minh (Video 3 taxtello):
    tự động nội suy Pan + Dolly Zoom tới các vùng mục tiêu `stops: [{t, dur, x, y, w, h, zoom, dim, rimCol}]`,
    đồng thời tự làm tối vùng ngoài tiêu điểm (Selective Spotlight Dimming) + vẽ khung viền sáng 1px quanh vùng đang focus! */
R.camFocus = (t, stops, draw, o = {}) => {
  if (typeof draw !== 'function') return;
  const list = Array.isArray(stops) ? stops : [];
  if (!list.length) return R.cam(t, [], draw, o);

  const kf = [{ t: 0, x: 0, y: 0, zoom: 1, rot: 0, ease: 'io' }];
  let activeStop = null, focusStrength = 0;

  for (const s of list) {
    const at = +s.t || +s.at || 0;
    const dur = Math.max(.4, +s.dur || 1.8);
    const enter = Math.min(.45, dur * .28), leave = Math.min(.45, dur * .28);
    const cx = (+s.x || 0) + (+s.w || R.W * .4) / 2;
    const cy = (+s.y || 0) + (+s.h || R.H * .25) / 2;
    const z = Math.max(1.05, Math.min(2.4, +s.zoom || 1.38));
    const panX = ((R.W / 2 - cx) / R.U) * .55;
    const panY = ((R.H / 2 - cy) / R.U) * .55;
    const rot = +s.rot || 0;

    if (at > kf.at(-1).t + .05) {
      kf.push({ t: at, x: kf.at(-1).x, y: kf.at(-1).y, zoom: kf.at(-1).zoom, rot: kf.at(-1).rot, ease: 'io' });
    }
    kf.push({ t: at + enter, x: panX, y: panY, zoom: z, rot, ease: 'out' });
    kf.push({ t: at + dur - leave, x: panX, y: panY, zoom: z, rot, ease: 'io' });
    if (s.release !== false) {
      kf.push({ t: at + dur, x: 0, y: 0, zoom: 1, rot: 0, ease: 'io' });
    }

    if (t >= at && t <= at + dur) {
      const pIn = clamp((t - at) / enter);
      const pOut = s.release === false ? 1 : clamp((at + dur - t) / leave);
      const str = Math.min(pIn, pOut);
      if (str > focusStrength) {
        focusStrength = str;
        activeStop = s;
      }
    }
  }

  R.cam(t, kf, () => {
    draw();
    if (activeStop && focusStrength > .02 && Number.isFinite(activeStop.x) && Number.isFinite(activeStop.y)) {
      usePrim('camFocus');
      const c = R.ctx, U = R.U;
      const fx = +activeStop.x, fy = +activeStop.y, fw = +activeStop.w || R.W * .5, fh = +activeStop.h || R.H * .2;
      const dim = (activeStop.dim ?? .52) * focusStrength;
      if (dim > .01 && typeof c.fillRect === 'function') {
        c.save();
        c.fillStyle = `rgba(6,9,16,${dim.toFixed(3)})`;
        c.fillRect(0, 0, R.W, Math.max(0, fy));
        c.fillRect(0, fy + fh, R.W, Math.max(0, R.H - (fy + fh)));
        c.fillRect(0, fy, Math.max(0, fx), fh);
        c.fillRect(fx + fw, fy, Math.max(0, R.W - (fx + fw)), fh);
        c.restore();
      }
      c.save();
      c.globalAlpha = focusStrength * .92;
      c.strokeStyle = activeStop.rimCol || activeStop.accent || '#FACC15';
      c.lineWidth = Math.max(1.5, U * .18);
      R.rr(fx, fy, fw, fh, U * .85); c.stroke();
      c.restore();
      PRIM_DEPTH--;
    }
  }, o);
};

/** R.anchorMorph({fromX,fromY,fromR,fromCol,toX,toY,toR,toCol,brand,tagline,p}) — Chuyển cảnh bằng điểm neo biến hình
    (Video 3 taxtello): thu gọn vòng tròn tiến độ/điểm số thành vòng tròn chữ 'o' hoặc huy hiệu logo thương hiệu! */
R.anchorMorph = (o = {}) => {
  const p = clamp(o.p == null ? 1 : +o.p); if (!(p > 0)) return null;
  usePrim('anchorMorph');
  const c = R.ctx, U = R.U;
  const morphP = E.io(clamp(p / .62));
  const brandP = clamp((p - .48) / .48);
  const fx = +o.fromX || R.W * .64, fy = +o.fromY || R.H * .36, fr = +o.fromR || U * 9.5;
  const tx = +o.toX || (o.brand ? R.W * .58 : R.W * .5), ty = +o.toY || R.H * .46, tr = +o.toR || U * 2.1;
  const cx = R.lerp(fx, tx, morphP), cy = R.lerp(fy, ty, morphP), r = R.lerp(fr, tr, morphP);
  const ringCol = morphP < .5 ? (o.fromCol || '#34D399') : (o.toCol || '#FBBF24');

  if (typeof c.arc === 'function') {
    c.save();
    c.strokeStyle = ringCol;
    c.lineWidth = Math.max(2.5, r * R.lerp(.14, .34, morphP));
    c.beginPath(); c.arc(cx, cy, Math.max(2, r), 0, TAU); c.stroke();
    c.restore();
  }
  if (o.brand && brandP > .02) {
    const bSz = +o.size || U * 6.5;
    R.txt(String(o.brand), R.W / 2, ty, R.fit(String(o.brand), bSz, R.W * .8, 800), o.toCol || '#FBBF24', brandP, 800, 'center');
    if (o.tagline) {
      R.txt(String(o.tagline), R.W / 2, ty + bSz * .95, R.fit(String(o.tagline), bSz * .34, R.W * .82, 500), o.ink || 'rgba(255,255,255,.82)', brandP, 500, 'center');
    }
  }
  PRIM_DEPTH--;
  return { x: cx, y: cy, r };
};

/* ---------- trọng lượng: noise mượt + thang cú đập + camera nhiều lớp ----------
   Model không tự làm "một cú đập" vì phải tự viết 6 lớp với noise mượt. Runtime lo hết:
   project chỉ khai hit ở giây nào, level mấy. Mọi thứ là hàm thuần của t (không random từng frame)
   nên preview = render. */
const nhash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** value noise 1D mượt, -1..1 — rung tự nhiên là noise × envelope, không phải random() */
const noise1D = (x, seed = 0) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (nhash(i + seed) * (1 - u) + nhash(i + 1 + seed) * u) * 2 - 1; };
/* Thang level (guide §2.1): a = biên độ theo U (% cạnh ngắn), r = decay/giây, f = tần số rung theo Hz
   (cú nhỏ gắt nhanh, cú lớn nặng chậm), q = xoay (độ), pz = punch zoom, ring/flash = số lớp.
   f tính bằng Hz, KHÔNG theo "ô noise mỗi khung hình": công thức guide lấy t theo khung hình với frequency
   2.2 → hai khung hình liên tiếp cách nhau 2.2 ô, mất tương quan = giật random từng frame, đúng điều guide
   cấm ở §3.1. Chia Hz cho fps thì ra ~0.4–0.7 ô/frame: mượt mà vẫn đọc là một cú đập. */
const HIT_L = [null,
  { a: .14, r: 10.5, f: 18, q: .05, pz: .014, ring: 0, fl: 0, d: .26 },
  { a: .28, r: 8.5, f: 16, q: .12, pz: .022, ring: 1, fl: 0, d: .36 },
  { a: .55, r: 7.0, f: 14, q: .22, pz: .034, ring: 1, fl: .05, d: .48 },
  { a: 1.4, r: 5.4, f: 12, q: .45, pz: .052, ring: 2, fl: .10, d: .70 },
  { a: 3.6, r: 4.2, f: 10, q: .85, pz: .075, ring: 3, fl: .16, d: 1.00 }];
const hitLv = l => HIT_L[Math.max(1, Math.min(5, Math.round(+l || 3)))];
const CAM_USE = { n: 0 };
const HIT_LOG = new Map();          // 'canh|giây|level' → {scene, at, level} — validate đọc để đếm ngân sách
R.__hits = HIT_LOG; R.__camUse = CAM_USE;
const easeOutExpo = p => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p));

/** cam(t, keyframes, draw, opts) — camera điện ảnh + handheld + rung va đập + punch zoom, rồi vẽ lớp
    va đập (ring/flash/hạt) lên trên. keyframes: [{t, x=0, y=0, zoom=1, rot=0, ease='io'}] — t theo giây
    CỤC BỘ của cảnh, x/y theo đơn vị U (% cạnh ngắn, -8 = trôi 8%), rot theo ĐỘ.
    opts: { handheld:{amp U, freq} , hits:[[at, level 1..5, {cx,cy,color,warm,cool,axis:[x,y],rMax}]] }.
    Thứ tự cộng dồn theo guide §5.4: camera chính → handheld → shake → punch. */
R.cam = (t, kf, draw, o) => {
  if (typeof draw !== 'function') return;
  CAM_USE.n++;
  const c = R.ctx, hits = (o && o.hits) || [];
  let x = 0, y = 0, z = 1, rot = 0;
  if (Array.isArray(kf) && kf.length) {
    let i = 0; while (i < kf.length - 1 && t >= kf[i + 1].t) i++;
    const a = kf[i], b = kf[Math.min(i + 1, kf.length - 1)], span = Math.max(1e-6, b.t - a.t);
    const e = (E[b.ease || 'io'] || E.io)(clamp((t - a.t) / span));
    x = R.lerp(a.x || 0, b.x || 0, e); y = R.lerp(a.y || 0, b.y || 0, e);
    z = R.lerp(a.zoom || 1, b.zoom || 1, e); rot = R.lerp(a.rot || 0, b.rot || 0, e) * Math.PI / 180;
  }
  const hh = o && o.handheld;
  if (hh) {
    const A = Math.min(0.08, Math.max(0, +(hh.amp ?? .05) || 0));
    const fq = Math.min(1.2, Math.max(0.05, +(hh.freq ?? .35) || .35));
    const k = t * fq;
    x += noise1D(k, 911) * A;
    y += noise1D(k + 1.3, 923) * A;
  }
  const hasEmphNear = localAt => {
    const evs = R.__P?.events;
    if (!Array.isArray(evs) || !evs.length) return false;
    const absAt = (R.sceneStart || 0) + localAt;
    return evs.some(ev => ev && ev.emphasis && ev.scene === (R.__sc - 1) && Math.abs(absAt - ev.t) < 0.35);
  };
  for (const h of hits) {
    const at = +h[0], lv = hitLv(h[1]), dt = t - at, opt = h[2] || {};
    const key = R.__sc + '|' + at.toFixed(2) + '|' + Math.round(h[1] || 3);
    if (!HIT_LOG.has(key) && HIT_LOG.size < 400) HIT_LOG.set(key, { scene: R.__sc, at, level: Math.round(h[1] || 3) });
    if (hasEmphNear(at)) continue;
    if (dt >= -.09 && dt < 0) z *= .985;                                   // anticipation: hơi khuỵu trước khi đập
    if (dt >= 0 && dt <= lv.d) {
      const env = Math.exp(-lv.r * dt), fq = lv.f, bias = opt.axis || [1, 1.25];   // f đã là Hz → dt*f là ô noise
      x += noise1D(dt * fq, 101) * lv.a * bias[0] * env;
      y += noise1D(dt * fq + 7, 211) * lv.a * bias[1] * env;
      rot += noise1D(dt * fq * .8, 307) * lv.q * Math.PI / 180 * env;
      z *= 1 + lv.pz * Math.min(1, dt / .06) * env;                         // punch: lên trong ~2 frame rồi lắng
    }
  }
  /* Hở nền là lỗi HỆ THỐNG, không phải lỗi của cảnh (báo cáo thiết kế 182836 mục 3: dải đen ở mép cảnh
     1/3/5/6/7, đổi bên theo hướng camera). Nền thường vẽ đúng bằng khung hình mà nằm trong cùng phép biến
     đổi, nên chỉ cần xoay / trượt / thu là lộ viền trong suốt. cam() tự bù một lần cho mọi cảnh:
       · xoay θ → phóng thêm (W·cosθ+H·sinθ)/W (rect xoay muốn phủ khung thì phải to hơn khung);
       · 6% an toàn cho anticipation + overshoot — khuỵu .985 vẫn thấy vì trần 1.0 chỉ chặn zoom-out;
       · zoom < 1 (pull-out) bị kẹp về 1: "lùi ra để thấy nhiều hơn" chính là cách tạo ra viền đen;
       · pan/truck bị KẸP trong phần thừa đó — muốn trượt xa hơn thì phải zoom sâu hơn, đúng quan hệ
         vật lý của máy quay thật (báo cáo mục 3.3). */
  const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
  const zo = Math.max(z * 1.06, 1) * Math.max((R.W * cs + R.H * sn) / R.W, (R.W * sn + R.H * cs) / R.H);
  /* Pan phải kẹp THEO TRỤC CỦA CAMERA, không theo trục màn hình. Nền đã xoay là một chữ nhật nghiêng:
     phần thừa mỗi trục lệch nhau rất nhiều (960×540 xoay 7° → 97 px dọc trục ngang nhưng chỉ 19 px trục
     dọc). Kẹp ±(zo·W−W)/2 trên từng trục màn hình như bản đầu cho phép lệch chéo góc, và chính phép đo
     pixel bắt được: hàng y=504–534 đen 48 px ở t=0.2s của project mẫu (raw: 0 hàng đen). */
  const ca = Math.cos(rot), sa = Math.sin(rot);
  const ma = Math.max(0, (R.W * zo - (R.W * cs + R.H * sn)) / 2), mb = Math.max(0, (R.H * zo - (R.W * sn + R.H * cs)) / 2);
  let d1 = clamp(x * R.U * ca + y * R.U * sa, -ma, ma), d2 = clamp(-x * R.U * sa + y * R.U * ca, -mb, mb);
  const ox = d1 * ca - d2 * sa, oy = d1 * sa + d2 * ca;
  c.save(); c.translate(R.W / 2 + ox, R.H / 2 + oy); c.scale(R.zs(zo), R.zs(zo)); c.rotate(rot); c.translate(-R.W / 2, -R.H / 2);
  try { draw(); } finally { c.restore(); }
  for (const h of hits) if (!hasEmphNear(+h[0])) R.__hitFx(t, +h[0], h[1], h[2] || {});
};
/** Lớp va đập trên màn hình: vòng xung chấn (viền hai màu lệch = chromatic GIẢ, rẻ hơn RGB-split thật),
    flash ≤3 frame, hạt bắn tỏa vòng đời ≤1 beat, vignette pulse cho level ≥4. */
R.__hitFx = (t, at, raw, o) => {
  const lv = hitLv(raw), dt = t - at;
  if (dt < 0 || dt > lv.d) return;
  const c = R.ctx, diag = Math.hypot(R.W, R.H);
  /* NHẬN CẢ HAI hệ đơn vị: build thật 150604, model viết `cx:W*.51, rMax:U*42` (pixel, như mọi helper khác
     của runtime) trong khi tài liệu ghi `cx:.5` (phân số) → ring bị đẩy ra 1.2 triệu pixel, vô hình mà
     validator không báo (nó chỉ đếm hit đã khai). Quá bán kính/1.5 thì hiểu là pixel. */
  const px = (v, d, def) => (v == null ? def * d : (v > 1.5 ? v : v * d));
  const cx = px(o.cx, R.W, .5), cy = px(o.cy, R.H, .5);
  const rMax = o.rMax == null ? .62 * diag : (o.rMax > 2 ? o.rMax : o.rMax * diag), col = o.color || '#ffffff';
  /* Ring/hạt vẽ bằng source-over, KHÔNG phải screen: đo trên video thật (cảnh 6 nền giấy sáng) thì vòng
     trắng blend screen cho ra đúng bằng nền = vô hình. Flash vẫn screen vì bản chất nó là ánh sáng cộng thêm. */
  c.save();
  /* FLASH trước, ring SAU: vẽ ring rồi đè flash trắng lên là hai vòng đầu bị nuốt sạch. Trần alpha .20
     là con số ĐO bằng probe điểm ảnh (selftest "trọng lượng nhìn thấy được"): trên nền tối, alpha .42
     cộng thêm +85/255 độ sáng TOÀN KHUNG = hai frame trắng xoá, mất nội dung thay vì nhấn. */
  if (lv.fl) { const f = dt < .034 ? lv.fl : lv.fl * Math.exp(-16 * (dt - .034)); if (f > .008) { c.globalCompositeOperation = 'screen'; c.globalAlpha = Math.min(.2, f); c.fillStyle = o.flash || '#fff'; c.fillRect(0, 0, R.W, R.H); c.globalCompositeOperation = 'source-over'; } }
  for (let i = 0; i < lv.ring; i++) {
    const q = (dt - i * .045) / (lv.d * .92); if (q <= 0 || q >= 1) continue;
    const r = rMax * easeOutExpo(q), th = Math.max(1, R.U * 2.2 * Math.pow(1 - q, 1.5)), al = Math.pow(1 - q, 2);
    /* Viền tối mỏng ĐẰNG SAU: màu mặc định là trắng và project thật có cảnh nền giấy sáng — ring trắng
       trên nền giấy gần như vô hình (đã soi khung hình). Bóng tối làm ring đọc được trên cả hai nền. */
    c.globalAlpha = al * .22; c.lineWidth = th * 1.5; c.strokeStyle = o.shade || 'rgba(12,10,20,1)';
    c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
    c.lineWidth = th;
    c.globalAlpha = al * .6; c.strokeStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
    c.lineWidth = th * .65; c.globalAlpha = al * .18;   // viền lệch pha chỉ là FRINGE — để .32 thì ring một màu bị thành cầu vồng
    c.strokeStyle = o.warm || '#ff5a3c'; c.beginPath(); c.arc(cx + th * .8, cy, r, 0, TAU); c.stroke();
    c.strokeStyle = o.cool || '#37d6ff'; c.beginPath(); c.arc(cx - th * .8, cy, r, 0, TAU); c.stroke();
  }
  const np = lv.ring ? 8 * lv.ring : 0;
  for (let i = 0; i < np; i++) {
    const q = dt / (lv.d * .8); if (q >= 1) break;
    const an = nhash(i * 7.3 + 1.7) * TAU, sp = (.35 + nhash(i * 3.1) * .65) * rMax * .5 * easeOutExpo(q);
    const px = cx + Math.cos(an) * sp, py = cy + Math.sin(an) * sp, sz = R.U * (.5 + nhash(i * 11.7));
    c.globalAlpha = Math.pow(1 - q, 2) * .8; c.fillStyle = o.spark || col; c.fillRect(px, py, sz, sz);
  }
  if (raw >= 4) {
    const g = c.createRadialGradient(R.W / 2, R.H / 2, Math.min(R.W, R.H) * .32, R.W / 2, R.H / 2, diag * .62);
    const vp = .18 * Math.exp(-lv.r * dt);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + vp.toFixed(3) + ')');
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = g; c.fillRect(0, 0, R.W, R.H);
  }
  c.restore();
};

/* ---------- biên dịch project ---------- */
function compile(code) {
  const assetSetups = [...new Set([...code.matchAll(/\b(?:function\s+(setup\d+)\s*\(|(?:const|let|var)\s+(setup\d+)\s*=)/g)].map(m => m[1] || m[2]))];
  const setupList = assetSetups.map(n => 'typeof '+n+'==="function"?'+n+':null').join(',');
  const body = 'with(__rt){\n' + code + '\n;return {PROJECT:typeof PROJECT!=="undefined"?PROJECT:null,SCENES:typeof SCENES!=="undefined"?SCENES:null,' +
    'setups:[' + setupList + '],setup:typeof setup==="function"?setup:null,score:typeof score==="function"?score:null,VO:typeof VO!=="undefined"?VO:null,SS:typeof SS!=="undefined"?SS:null};\n}';
  return new Function('__rt', body)(R);
}
/* Chrome thêm 2 dòng đầu cho new Function + 1 dòng "with(__rt){" => dòng code = dòng stack - 3 */
function mapStack(stack) { return String(stack || '').split('\n').slice(0, 4).map(l => l.replace(/<anonymous>:(\d+):(\d+)/g, (_, a, b) => `project.js:${Math.max(1, +a - 3)}:${b}`)).join('\n'); }

/* ---------- font ---------- */
const FONT_ADDED = new Set();
async function loadFonts(family, base) {
  try {
    const man = await fetch(base + '/fonts.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    const e = man[family];
    /* KHÔNG dùng document.fonts.check() làm cổng: Chromium trả về TRUE với mọi family kể cả tên bịa
       ("Zzz Not A Font") vì nó xét glyph coverage cả hệ thống dự phòng. Đợi nó hết true thì webfont
       không bao giờ được nạp và video âm thầm render bằng font dự phòng + measureText sai. */
    if (e && !FONT_ADDED.has(family)) { const f = new FontFace(family, `url(${base}/${encodeURIComponent(e.file)})`, { weight: e.weight || '200 900' }); await f.load(); document.fonts.add(f); FONT_ADDED.add(family); }
  } catch (err) { console.warn('font:', err.message); }
  FONT_STACK = `"${family}", "Inter", system-ui, "Segoe UI", sans-serif`;
  try { await document.fonts.load(`500 24px "${family}"`); await document.fonts.load(`900 24px "${family}"`); await document.fonts.ready; } catch (_) {}
  return fontAvailable(family);
}
/* font có thật sự được dùng không? so độ rộng chữ với 2 font dự phòng khác nhau */
function fontAvailable(family) {
  const c = document.createElement('canvas').getContext('2d'), s = 'Wiqđợ#@mMlI1';
  return ['monospace', 'serif'].some(fb => { c.font = `700 40px ${fb}`; const a = c.measureText(s).width; c.font = `700 40px "${family}", ${fb}`; return Math.abs(c.measureText(s).width - a) > .5; });
}

/* =====================================================================
   ÂM THANH — K cho score(K)
   Quy ước envelope: attack tuyến tính → decay mũ xuống 20% trong `dec` → release về 0 trong `rel`.
   osc(type,f0,f1,t,atk,dec,vol,rel=.08,lp=0)       dao động, tần số trượt f0→f1 trong atk+dec, lowpass tuỳ chọn
   nz(t,atk,dec,filter,f0,f1,vol,Q=1,rel=.05)       nhiễu qua biquad, tần số cắt trượt f0→f1
   ===================================================================== */
const SUS = .2;
function makeK(ac, o) {
  const from = o.from || 0, base = o.base || 0, dry = !!o.dry, bpm = o.bpm || 120, BT = 60 / bpm, BAR = BT * 4, total = o.dur || 60;
  const stats = { events: 0 }, issues = [];
  const master = ac.createGain(); master.gain.value = o.masterGain ?? .9;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -11; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = .003; comp.release.value = .18;
  const lim = ac.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .09; /* limiter chặn đỉnh, tránh clip */
  const outG = ac.createGain(); outG.gain.value = .9;
  const previewGain = ac.createGain(); previewGain.gain.value = Number.isFinite(o.previewVolume) ? Math.max(0, Math.min(1, o.previewVolume)) : 1;
  if (o.linear) master.connect(outG); else { master.connect(comp); comp.connect(lim); lim.connect(outG); }
  outG.connect(previewGain);
  previewGain.connect(ac.destination);
  const cutG = ac.createGain(); cutG.gain.value = 1; cutG.connect(master);
  const duckG = ac.createGain(); duckG.connect(cutG);
  /* Nhạc và SFX phải đi hai bus riêng. Trước đây mọi preset đều đổ vào `mus` → khi có giọng, SFX bị
     kéo xuống .45 CÙNG LÚC với nhạc (= .135 hệ số, −17 dB) trong lúc VO phủ 55–76% video: điểm nhấn
     hình mất tiếng đúng chỗ nó cần nhất. `carve` bớt dải 2.5 kHz của nhạc khi có giọng để lời lọt qua
     mà không phải giảm cả giường nhạc. */
  const carve = ac.createBiquadFilter(); carve.type = 'peaking'; carve.frequency.value = 2500; carve.Q.value = .9; carve.gain.value = 0;
  carve.connect(duckG);
  const musShelf = ac.createBiquadFilter(); musShelf.type = 'lowshelf'; musShelf.frequency.value = 220; musShelf.Q.value = .7; musShelf.gain.value = 0;
  musShelf.connect(carve);
  const mus = ac.createGain(); mus.gain.value = o.mute?.music ? 0 : (o.musicGain ?? .62); mus.connect(musShelf);
  const duckS = ac.createGain(); duckS.connect(master);
  const sfx = ac.createGain(); sfx.gain.value = o.mute?.sfx ? 0 : (o.sfxGain ?? .7); sfx.connect(duckS);
  const voB = ac.createGain(); voB.gain.value = o.mute?.vo ? 0 : (o.voGain ?? 1); voB.connect(master);
  /* KHÔNG GIAN (đợt 3): một send reverb chung cho bus SFX, IR sinh thủ tục seeded (không file tải về —
     giữ deterministic và không thêm runtime thứ ba). Mặc định .12 để MỌI video có chiều sâu mà model
     không cần làm gì; `K.space(0)` tắt, `K.space(.3)` cho hang động. Trước đây createConvolver = 0. */
  const verb = ac.createConvolver(), wet = ac.createGain(), preDelay = ac.createDelay(0.1);
  preDelay.delayTime.value = 0.018;
  const reverbTime = Math.min(4, Math.max(0.2, Number(o.reverbTime ?? o.spaceTime ?? 1.5) || 1.5));
  const buildIR = secs => {
    const sr = ac.sampleRate, n = Math.max(1, Math.floor(sr * secs)), ir = ac.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch), r = rnd(977 + ch * 13);
      for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / n, 2.8); }
    return ir;
  };
  wet.gain.value = o.mute?.sfx ? 0 : (o.space ?? .12);
  try { verb.buffer = buildIR(reverbTime); } catch (_) {}
  sfx.connect(preDelay); preDelay.connect(verb); verb.connect(wet); wet.connect(master);
  const MUS_BASE = mus.gain.value, SFX_BASE = sfx.gain.value;
  /* Nối vào bus, có pan sang StereoPanner khi được truyền x. Trước đây createStereoPanner = 0: mọi thứ
     dồn giữa, trong khi chữ/mộc chạy ngang màn hình. pan ∈ [-1..1] = (x/W)*2-1. */
  const to = (node, dest, pan) => {
    const p = Math.max(-1, Math.min(1, +pan || 0));
    if (!(Math.abs(p) > .02) || dry) { node.connect(dest); return null; }
    const sp = ac.createStereoPanner(); sp.pan.value = p; node.connect(sp); sp.connect(dest); return sp;
  };
  /* Auto-pan nhe de SFX co chuyen dong ma van mono-compatible: LFO sine 0.25Hz,
     sau +-0.12 quanh pan goc, dung osc xac dinh theo thoi gian T (khong random). */
  const toMove = (node, dest, pan, T, dur = .5, amt = .12) => {
    const p = Math.max(-1, Math.min(1, +pan || 0));
    if (dry) { node.connect(dest); return null; }
    const sp = ac.createStereoPanner(); sp.pan.setValueAtTime(p, T);
    try {
      const lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.type = 'sine'; lfo.frequency.value = .25;
      lg.gain.value = Math.min(.2, Math.max(0, amt));
      lfo.connect(lg); lg.connect(sp.pan);
      lfo.start(T); lfo.stop(T + Math.max(.1, dur) + .1);
      lfo.onended = () => { try { lfo.disconnect(); lg.disconnect(); } catch (_) {} };
    } catch (_) { sp.pan.value = p; }
    node.connect(sp); sp.connect(dest); return sp;
  };

  const nb = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * 2)), ac.sampleRate); { const d = nb.getChannelData(0), r = rnd(11); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }
  const w = t => base + Math.max(0, t - from);
  const ok = (name, ...nums) => {
    for (const n of nums) if (!Number.isFinite(n)) { if (issues.length < 40) issues.push(`K.${name}: tham số không hợp lệ (${nums.join(', ')})`); return false; }
    return true;
  };
  const live = (name, t, ...nums) => {
    if (!ok(name, t, ...nums)) return false;
    if (dry && (t < -.01 || t > total + 1.5) && issues.length < 40) issues.push(`K.${name}: thời điểm t=${t.toFixed(2)}s nằm ngoài video (0..${total}s)`);
    if (t < from - 1e-4) return false; stats.events++; return !dry;
  };
  const env = (g, T, atk, dec, rel, vol) => {
    atk = Math.max(atk, .001); dec = Math.max(dec, .001); rel = Math.max(rel, .01);
    g.gain.setValueAtTime(1e-4, T); g.gain.linearRampToValueAtTime(vol, T + atk);
    g.gain.exponentialRampToValueAtTime(Math.max(vol * SUS, 1e-4), T + atk + dec); g.gain.exponentialRampToValueAtTime(1e-4, T + atk + dec + rel);
    return T + atk + dec + rel + .05;
  };
  const sustained = (g, T, atk, dur, rel, vol, hold = 1) => {
    atk = Math.max(atk, .002); g.gain.setValueAtTime(1e-4, T); g.gain.linearRampToValueAtTime(vol, T + atk);
    g.gain.setValueAtTime(vol * hold, T + Math.max(dur, atk + .01)); g.gain.exponentialRampToValueAtTime(1e-4, T + Math.max(dur, atk + .01) + rel); return T + dur + rel + .05;
  };

  const K = { BT, BAR, bpm, dur: total, mtof: m => 440 * Math.pow(2, (m - 69) / 12) };
  /* Khoá giọng (đợt 3): blip/shimmer/riser + hợp âm mặc định của stab phải về ĐÚNG GIỌNG của video,
     không thì SFX "sạch" nhưng lệch hòa âm — nghe như hai bài khác nhau đánh chồng. Model khai một lần
     trong score(): `K.setKey(45,'minor')` (MIDI + tên thang). K.qt(f) đổi tần số bất kỳ về bậc gần nhất. */
  const SCALES = { minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], pentMin: [0, 3, 5, 7, 10], pentMaj: [0, 2, 4, 7, 9] };
  K.key = { root: 45, scale: 'minor' };
  K.setKey = (root, scale) => { const r = Math.round(+root); K.key = { root: Number.isFinite(r) ? Math.max(12, Math.min(108, r)) : 45, scale: SCALES[scale] ? scale : 'minor' }; return K.key; };
  K.qt = f => {
    const x = +f; if (!(x > 0)) return x;
    const st = SCALES[K.key.scale] || SCALES.minor, semi = 69 + 12 * Math.log2(x / 440);
    let best = x, bd = Infinity;
    for (let o = -4; o <= 4; o++) for (const s of st) { const m = K.key.root + o * 12 + s, d = Math.abs(m - semi); if (d < bd) { bd = d; best = m; } }
    return +(440 * Math.pow(2, (best - 69) / 12)).toFixed(2);
  };
  /* DIP (đợt 3): nhường chỗ cho cú đập. Nhạc nền đang đầy mà một cú boom rơi vào đó thì cả hai đều bết —
     kéo gain xuống `db` trong `ms` giây QUANH thời điểm đập (bắt đầu sớm hơn một chút để đỉnh tiếng sạch).
     Validator đo: mọi cú level ≥4 phải có một dip phía trước (cổng "Cú đập lớn không có dip"). */
  K.dip = (t, ms = .14, db = -7, bus = 'music') => {
    if (!live('dip', t, ms, db) || !(ms > 0)) return;
    const g = bus === 'sfx' ? sfx : mus, base = bus === 'sfx' ? SFX_BASE : MUS_BASE;
    const T = w(t), v = Math.max(.02, base * Math.pow(10, Math.min(0, +db || 0) / 20));
    g.gain.setValueAtTime(base, T - ms); g.gain.linearRampToValueAtTime(v, T - ms * .3);
    g.gain.setValueAtTime(v, T + ms * .3); g.gain.linearRampToValueAtTime(base, T + ms * 1.8);
  };
  const scheduledMusicCuts = [];
  const flushMusicCuts = () => {
    if (dry || o.mute?.music || !scheduledMusicCuts.length) return;
    const minGain = 0.0001;
    const merged = [];
    const sorted = [...scheduledMusicCuts].sort((a, b) => a.start - b.start);
    for (const c of sorted) {
      const prev = merged[merged.length - 1];
      if (prev && c.start - c.fadeOut <= prev.end + prev.fadeIn + 0.02) {
        prev.end = Math.max(prev.end, c.end);
        prev.fadeIn = Math.max(prev.fadeIn, c.fadeIn);
      } else {
        merged.push({ ...c });
      }
    }
    const points = [];
    for (const c of merged) {
      if (c.end <= from) continue;
      const s0 = Math.max(0, c.start - c.fadeOut);
      const e1 = c.end + c.fadeIn;
      points.push([s0, 1], [c.start, minGain], [c.end, minGain], [e1, 1]);
    }
    const gainAt = t => {
      if (!points.length || t <= points[0][0]) return 1;
      for (let i = 1; i < points.length; i++) {
        const [ta, va] = points[i - 1], [tb, vb] = points[i];
        if (t <= tb) {
          if (tb === ta) return vb;
          const p = (t - ta) / (tb - ta);
          return va === vb ? va : va * Math.pow(vb / va, p);
        }
      }
      return 1;
    };
    cutG.gain.cancelScheduledValues(base);
    cutG.gain.setValueAtTime(Math.max(minGain, gainAt(from)), base);
    let lastT = from;
    for (const [t, val] of points) {
      if (t <= lastT + 1e-4) continue;
      cutG.gain.exponentialRampToValueAtTime(Math.max(minGain, val), w(t));
      lastT = t;
    }
  };
  K.musicCut = (start, end, { fadeOutMs = 65, fadeInMs = 220 } = {}) => {
    if (dry || o.mute?.music) return;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    if (end <= from) return;
    const fadeOut = Math.max(0.005, Math.min(0.25, (+fadeOutMs || 65) / 1000));
    const fadeIn = Math.max(0.005, Math.min(0.4, (+fadeInMs || 220) / 1000));
    scheduledMusicCuts.push({ start, end, fadeOut, fadeIn });
    flushMusicCuts();
  };
  K.space = v => { wet.gain.value = Math.max(0, Math.min(.6, +v || 0)); };
  K.reverbTime = secs => {
    const s = Math.min(4, Math.max(.2, Number(secs) || reverbTime));
    if (!dry) { try { verb.buffer = buildIR(s); } catch (_) {} }
    return s;
  };
  /* Hai bus để code tự chọn (K.osc/K.nz mặc định = music). SFX nhịp/nền nên để music, điểm nhấn khoảnh
     khắc nên để sfx — nếu không nó bị giảm theo giọng đúng lúc nó cần nổi.
     Tham số cuối `pan` (-1..1) chỉ dùng khi tiếng gắn với một vị trí trên màn hình. */
  K.BUS = { music: mus, sfx };
  const sweepCurve = (f0, f1, n = 48) => {
    const a = Math.max(20, +f0 || 20), b = Math.max(20, +f1 || 20), m = Math.max(2, Math.round(n));
    const out = new Float32Array(m);
    for (let i = 0; i < m; i++) out[i] = a * Math.pow(b / a, i / (m - 1));
    return out;
  };
  K.osc = (type, f0, f1, t, atk, dec, vol, rel = .08, lp = 0, dest = mus, pan = 0) => {
    if (!live('osc', t, f0, f1, atk, dec, vol, rel) || !(vol > 0)) return; const T = w(t);
    const o1 = ac.createOscillator(), g = ac.createGain(); o1.type = type; o1.frequency.setValueAtTime(f0, T);
    if (f1 !== f0) o1.frequency.exponentialRampToValueAtTime(Math.max(1, f1), T + atk + dec);
    let n = o1; if (lp > 0) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = .7; o1.connect(f); n = f; }
    n.connect(g); to(g, dest, pan); const end = env(g, T, atk, dec, rel, vol); o1.start(T); o1.stop(end);
  };
  K.nz = (t, atk, dec, ftype, f0, f1, vol, Q = 1, rel = .05, dest = mus, pan = 0) => {
    if (!live('nz', t, atk, dec, f0, f1, vol, Q, rel) || !(vol > 0)) return; const T = w(t);
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; const f = ac.createBiquadFilter(); f.type = ftype; f.Q.value = Q; f.frequency.setValueAtTime(f0, T);
    if (f1 !== f0) { try { f.frequency.setValueCurveAtTime(sweepCurve(f0, f1, 48), T, Math.max(.02, atk + dec)); } catch (_) { f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), T + atk + dec); } } const g = ac.createGain(); s.connect(f); f.connect(g); to(g, dest, pan);
    const end = env(g, T, atk, dec, rel, vol); s.start(T, (t * 7.31) % 1.5); s.stop(end);
  };
  K.kick = (t, vol = 1) => {
    if (!live('kick', t, vol) || !(vol > 0)) return; const T = w(t), o1 = ac.createOscillator(), g = ac.createGain(); o1.type = 'sine';
    o1.frequency.setValueAtTime(185, T); o1.frequency.exponentialRampToValueAtTime(52, T + .045); o1.frequency.exponentialRampToValueAtTime(38, T + .3);
    g.gain.setValueAtTime(1e-4, T); g.gain.linearRampToValueAtTime(vol * .95, T + .0015); g.gain.exponentialRampToValueAtTime(vol * .38, T + .11); g.gain.exponentialRampToValueAtTime(1e-4, T + .38);
    o1.connect(g); g.connect(mus); o1.start(T); o1.stop(T + .42); K.nz(t, .001, .008, 'highpass', 4200, 4200, vol * .14, .7, .008);
  };
  K.hat = (t, vol = .1) => K.nz(t, .001, .035, 'highpass', 7800, 7800, vol, .7, .025);
  K.clap = (t, vol = .5) => { for (let i = 0; i < 3; i++) K.nz(t + i * .011, .001, .01, 'bandpass', 1500, 1500, vol * .7, 1.2, .012); K.nz(t + .033, .001, .14, 'bandpass', 1400, 1400, vol * .8, 1, .06); K.osc('triangle', 195, 160, t + .033, .001, .09, vol * .35, .06, 0, mus); };
  K.snare = (t, vol = .5) => K.clap(t, vol);
  K.crash = (t, vol = .3) => { K.nz(t, .003, 1.7, 'highpass', 4200, 4200, vol * .85, .55, .5); K.nz(t, .002, 1.1, 'bandpass', 9000, 8200, vol * .45, 1.2, .4); };
  K.boom = (t, dur = 1, vol = 1, pan = 0) => {
    if (!live('boom', t, dur, vol) || !(vol > 0)) return; const T = w(t), o1 = ac.createOscillator(), g = ac.createGain(); o1.type = 'sine';
    o1.frequency.setValueAtTime(78, T); o1.frequency.exponentialRampToValueAtTime(32, T + dur * .55);
    g.gain.setValueAtTime(1e-4, T); g.gain.linearRampToValueAtTime(vol * .55, T + .004); g.gain.exponentialRampToValueAtTime(1e-4, T + dur);
    o1.connect(g); to(g, sfx, pan); o1.start(T); o1.stop(T + dur + .05); K.nz(t, .002, dur * .5, 'lowpass', 600, 70, vol * .32, .8, .1, sfx, pan);
  };
  /* whoosh MỀM hơn bản đầu — user báo trên video thật (182836) rằng SFX chuyển cảnh chói. Ba thứ gây chói
     đều nằm ở đây: đỉnh to (vol*1.3), trần quét 3.8 kHz (đúng vùng tai nhạy nhất), và đuôi cắt phắt .06 s.
     Đổi: đỉnh −5.4 dB, quét 180→2200 Hz, Q rộng .7 (bớt cộng hưởng), đuôi dài theo dur. */
  /* whoosh MỀM hơn bản đầu — user báo trên video thật (182836) rằng SFX chuyển cảnh chói. Ba thứ gây chói
     đều nằm ở đây: đỉnh to (vol*1.3), trần quét 3.8 kHz (đúng vùng tai nhạy nhất), và đuôi cắt phắt .06 s.
     Đổi: đỉnh −5.4 dB, quét 180→2200 Hz, Q rộng .7 (bớt cộng hưởng), đuôi dài theo dur.
     Phase 1: sweep mượt bằng sweepCurve trong K.nz + auto-pan nhẹ qua toMove để có chuyển động. */
  K.whoosh = (t, dur = .45, vol = .16, pan = 0) => {
    if (!live('whoosh', t, dur, vol) || !(vol > 0)) return; const T = w(t);
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = .7;
    f.frequency.setValueAtTime(180, T);
    try { f.frequency.setValueCurveAtTime(sweepCurve(180, 2200, 64), T, Math.max(.02, dur)); }
    catch (_) { f.frequency.exponentialRampToValueAtTime(2200, T + Math.max(.02, dur)); }
    const g = ac.createGain(); s.connect(f); f.connect(g); toMove(g, sfx, pan, T, dur, .12);
    const end = env(g, T, dur * .6, dur * .4, dur * .5, vol * .7); s.start(T, (t * 7.31) % 1.5); s.stop(end);
  };
  K.blip = (t, f, vol = .1, dur = .2, pan = 0) => { const q = K.qt(f); K.osc('sine', q, q, t, .003, dur * .6, vol, dur * .4, 0, sfx, pan); K.osc('sine', q * 2, q * 2, t, .003, dur * .4, vol * .3, dur * .3, 0, sfx, pan); };
  K.bass = (t, f, dur, vol = .4) => {
    if (!live('bass', t, f, dur, vol) || !(vol > 0)) return; const T = w(t);
    const sub = ac.createOscillator(), sg = ac.createGain(); sub.type = 'sine'; sub.frequency.value = f; sub.connect(sg); sg.connect(mus); const e1 = sustained(sg, T, .008, dur * .7, .08, vol * .8, .8); sub.start(T); sub.stop(e1);
    const sw = ac.createOscillator(), lf = ac.createBiquadFilter(), g2 = ac.createGain(); sw.type = 'sawtooth'; sw.frequency.value = f; lf.type = 'lowpass'; lf.Q.value = 3;
    lf.frequency.setValueAtTime(700, T); lf.frequency.exponentialRampToValueAtTime(200, T + Math.max(dur, .1)); sw.connect(lf); lf.connect(g2); g2.connect(mus);
    const e2 = sustained(g2, T, .006, dur * .6, .08, vol * .5, .6); sw.start(T); sw.stop(e2);
  };
  K.pluck = (t, f, vol = .1) => {
    if (!live('pluck', t, f, vol) || !(vol > 0)) return; const T = w(t), lf = ac.createBiquadFilter(), g = ac.createGain(); lf.type = 'lowpass'; lf.Q.value = 2;
    lf.frequency.setValueAtTime(4600, T); lf.frequency.exponentialRampToValueAtTime(550, T + .2);
    [[-7, .5, 'sawtooth'], [0, .34, 'sawtooth'], [7, .3, 'square']].forEach(([cent, mix, ty]) => { const o1 = ac.createOscillator(), og = ac.createGain(); o1.type = ty; o1.frequency.value = f; o1.detune.value = cent; og.gain.value = mix; o1.connect(og); og.connect(lf); o1.start(T); o1.stop(T + .55); });
    lf.connect(g); g.connect(mus); g.gain.setValueAtTime(1e-4, T); g.gain.linearRampToValueAtTime(vol, T + .004); g.gain.exponentialRampToValueAtTime(1e-4, T + .4);
  };
  const CH = [[220, 261.63, 329.63, 440], [174.61, 220, 261.63, 349.23], [261.63, 329.63, 392, 523.25], [196, 246.94, 293.66, 392]];
  K.stab = (t, dur = 1, vol = .08, notes) => {
    if (!live('stab', t, dur, vol) || !(vol > 0)) return; const T = w(t); notes = notes || CH[((Math.floor(t / BAR + 1e-6) % 4) + 4) % 4];
    const lf = ac.createBiquadFilter(), g = ac.createGain(); lf.type = 'lowpass'; lf.Q.value = 1; lf.frequency.setValueAtTime(3000, T); lf.frequency.exponentialRampToValueAtTime(1000, T + Math.min(dur, .6));
    lf.connect(g); g.connect(mus); const per = vol * 1.6 / notes.length; let end = T + dur;
    notes.forEach(f => [-7, 7].forEach(cent => { const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f; o1.detune.value = cent; const og = ac.createGain(); og.gain.value = .5; o1.connect(og); og.connect(lf); o1.start(T); o1.stop(T + dur + .4); }));
    g.gain.setValueAtTime(1e-4, T); g.gain.linearRampToValueAtTime(per * notes.length, T + .02); g.gain.exponentialRampToValueAtTime(per * notes.length * .6, T + .3);
    g.gain.setValueAtTime(per * notes.length * .6, T + Math.max(dur, .32)); g.gain.exponentialRampToValueAtTime(1e-4, T + Math.max(dur, .32) + .3); void end;
  };

  /* SFX preset dựng sẵn — cue theo sự kiện hình: chuyển cảnh, điểm nhấn, hoàn tất, căng trước cao trào */
  /* Riser: sweep muot bang sweepCurve + auto-pan nhe, giu mono-compatible. */
  K.riser = (t, dur = .8, vol = .16, pan = 0) => {
    if (!live('riser', t, dur, vol) || !(vol > 0)) return; const T = w(t);
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(280, T);
    try { f.frequency.setValueCurveAtTime(sweepCurve(280, 5200, 64), T, Math.max(.02, dur)); }
    catch (_) { f.frequency.exponentialRampToValueAtTime(5200, T + Math.max(.02, dur)); }
    const g = ac.createGain(); s.connect(f); f.connect(g); toMove(g, sfx, pan, T, dur, .1);
    const end = env(g, T, dur * .8, dur * .2, .04, vol); s.start(T, (t * 7.31) % 1.5); s.stop(end);
    K.osc('sawtooth', 110, K.qt(640), t, dur * .85, dur * .15, vol * .5, .02, 3200, sfx, pan);
  };
  K.pop = (t, vol = .22, f = 900, pan = 0) => { const q = K.qt(f); K.osc('sine', q, q * .42, t, .002, .07, vol, .03, 0, sfx, pan); K.nz(t, .001, .015, 'bandpass', 2300, 1700, vol * .5, 1, .01, sfx, pan); };
  K.punch = (t, vol = .4, pan = 0) => { K.boom(t, .5, vol, pan); K.nz(t, .001, .07, 'lowpass', 2600, 320, vol * .8, .8, .03, sfx, pan); };
  K.shimmer = (t, vol = .12, n = 5, pan = 0) => { for (let i = 0; i < n; i++) K.blip(t + i * .06, 1250 * Math.pow(1.26, i % 3), vol * (1 - i / n), .12, pan); };
  K.glitch = (t, vol = .14, n = 6, pan = 0) => { for (let i = 0; i < n; i++) { const f = 800 + ((i * 617) % 2400); K.nz(t + i * .045, .002, .03, 'bandpass', f, f, vol * (i % 2 ? 1 : .55), 3, .01, sfx, pan); } };
  K.drop = (t, vol = .3, pan = 0) => { K.osc('sine', 210, 38, t, .02, .5, vol, .12, 0, sfx, pan); K.nz(t, .001, .1, 'lowpass', 1200, 120, vol * .5, .8, .05, sfx, pan); };

  /* Cue sheet: mỗi lần gọi preset ghi một dòng {t, kind, bus}. Ghi cả ở chế độ dry (vòng kiểm tra không
     phát tiếng) nên cổng đo âm thanh chạy TRƯỚC render. `depth` để một cú punch (bên trong nó gọi boom)
     chỉ tính MỘT cue — không có nó thì cổng "SFX nổi dồn beat" báo giả trên mọi chuyển cảnh hợp lệ. */
  const PRESET_BUS = { kick: 'music', hat: 'music', clap: 'music', snare: 'music', crash: 'music', bass: 'music', pluck: 'music', stab: 'music', whoosh: 'sfx', boom: 'sfx', punch: 'sfx', riser: 'sfx', pop: 'sfx', shimmer: 'sfx', glitch: 'sfx', drop: 'sfx', blip: 'sfx', dip: 'dip' };
  stats.cues = []; let depth = 0;
  for (const name of Object.keys(PRESET_BUS)) {
    const f = K[name]; if (typeof f !== 'function') continue;
    K[name] = (...a) => {
      const outer = depth++ === 0;
      try { const t = +a[0]; if (outer && stats.cues.length < 4000 && Number.isFinite(t)) stats.cues.push({ t: +t.toFixed(3), k: name, b: PRESET_BUS[name] }); return f(...a); }
      finally { depth--; }
    };
  }

  /* giọng đọc + ducking nhạc dưới giọng */
  K.addVoice = (list, buffers, fullTrackBuf = null) => {
    const ranges = [];
    const pre = o.balanced ? .12 : .06, post = o.balanced ? .2 : .12, hold = o.balanced ? .8 : .4;
    [...list].filter(v => Number.isFinite(v.t) && Number.isFinite(v.d) && v.d > 0).sort((a,b)=>a.t-b.t)
      .forEach(v => { const s = Math.max(0,v.t - pre), e = v.t + v.d + post, l = ranges[ranges.length - 1]; if (l && s - l.e < hold) l.e = Math.max(l.e, e); else ranges.push({ s, e }); });
    const duck = o.duck ?? .45, dSfx = o.duckSfx ?? (o.balanced ? .84 : .5), cDb = o.carveDb ?? (o.balanced ? -2 : -5), shelfDb = o.shelfDb ?? (o.balanced ? -1.5 : -4);
    const attack = o.balanced ? .1 : .04, release = o.balanced ? .65 : .22;
    stats.voiceDucking = { ranges, attack, release, hold };
    // Preserve the envelope at a preview seek, including an unfinished release after speech.
    const automate = (param, high, low, atk, rel) => {
      const steps = ranges.flatMap(r => [{t:r.s,v:low,tau:atk},{t:r.e,v:high,tau:rel}]);
      let value=high,target=high,last=0,tau=atk;
      for (const step of steps) {
        if (step.t > from) break;
        value=target+(value-target)*Math.exp(-(step.t-last)/tau); target=step.v;tau=step.tau;last=step.t;
      }
      value=target+(value-target)*Math.exp(-(from-last)/tau);
      param.setValueAtTime(value,base); param.setTargetAtTime(target,base,tau);
      for (const step of steps) if (step.t > from) param.setTargetAtTime(step.v,w(step.t),step.tau);
    };
    automate(duckG.gain,1,duck,attack,release);
    automate(duckS.gain,1,dSfx,.05,o.balanced?.4:.25);
    automate(carve.gain,0,cDb,.06,o.balanced?.65:.3);
    automate(musShelf.gain,0,shelfDb,.06,o.balanced?.65:.3);
    if (dry || o.mute?.vo) return;
    if (fullTrackBuf) {
      if (from < fullTrackBuf.duration) {
        const s = ac.createBufferSource(); s.buffer = fullTrackBuf; s.connect(voB);
        s.onended = () => { try { s.disconnect(); } catch (_) {} };
        if (from <= 0) s.start(w(0));
        else s.start(base, from);
      }
      return;
    }
    list.forEach((v, i) => {
      const b = buffers[i]; if (!b || v.t + b.duration <= from) return; const s = ac.createBufferSource(); s.buffer = b; s.connect(voB);
      s.onended = () => { try { s.disconnect(); } catch (_) {} };
      if (v.t >= from) s.start(w(v.t)); else s.start(base, from - v.t);
    });
  };
  K.addVideoClips = (cues, buffers) => {
    if (dry || !Array.isArray(cues) || !cues.length) return;
    cues.forEach((cue, i) => {
      const buf = buffers?.[i];
      if (!cue || !buf || !(buf.duration > 0.02)) return;
      const safeRate = Math.max(0.5, Math.min(4, Number(cue.rate) || 1));
      const srcIn = Math.max(0, Math.min(buf.duration - 0.02, Number(cue.clipIn) || 0));
      const srcOut = Math.min(buf.duration, Number.isFinite(cue.clipOut) && cue.clipOut > srcIn ? Number(cue.clipOut) : buf.duration);
      const srcSpan = Math.max(0.05, srcOut - srcIn);
      const maxTimelineSpan = Math.max(0.1, Number(cue.timelineDur) || (srcSpan / safeRate));
      const playedDur = cue.loop ? maxTimelineSpan : Math.min(maxTimelineSpan, srcSpan / safeRate);
      if (playedDur <= 0.05 || (cue.timelineStart + playedDur) <= from) return;

      const src = ac.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = safeRate;
      if (cue.loop) {
        src.loop = true;
        src.loopStart = srcIn;
        src.loopEnd = srcOut;
      }
      const g = ac.createGain();
      const db = Number.isFinite(cue.audioDb) ? Math.max(-30, Math.min(6, Number(cue.audioDb))) : -6;
      const gainLin = Math.pow(10, db / 20);
      src.connect(g);
      g.connect(master);

      if (cue.timelineStart >= from) {
        const startAt = w(cue.timelineStart);
        const fadeIn = Math.min(0.05, playedDur * 0.25);
        const fadeOut = Math.min(0.08, playedDur * 0.3);
        g.gain.setValueAtTime(0.0001, startAt);
        g.gain.linearRampToValueAtTime(gainLin, startAt + fadeIn);
        g.gain.setValueAtTime(gainLin, Math.max(startAt + fadeIn, startAt + playedDur - fadeOut));
        g.gain.linearRampToValueAtTime(0.0001, startAt + playedDur);
        src.start(startAt, srcIn);
        src.stop(startAt + playedDur + 0.01);
      } else {
        const elapsed = from - cue.timelineStart;
        const rem = playedDur - elapsed;
        if (rem <= 0.05) return;
        const offset = cue.loop ? srcIn + ((elapsed * safeRate) % srcSpan) : (srcIn + elapsed * safeRate);
        if (!cue.loop && offset >= srcOut - 0.02) return;
        const fadeIn = Math.min(0.02, rem * 0.2);
        const fadeOut = Math.min(0.08, rem * 0.3);
        g.gain.setValueAtTime(0.0001, base);
        g.gain.linearRampToValueAtTime(gainLin, base + fadeIn);
        g.gain.setValueAtTime(gainLin, Math.max(base + fadeIn, base + rem - fadeOut));
        g.gain.linearRampToValueAtTime(0.0001, base + rem);
        src.start(base, offset);
        src.stop(base + rem + 0.01);
      }
    });
  };
  // Managed plans use one named contract and a linear master, so stems sum to the mix.
  const planNormalization = new Map();
  K.plan = (plan, planOpts = null) => {
    const win = planOpts?.liveWindow || null;
    const scheduled = planOpts?.scheduledSet || null;
    if (!dry && !o.mute?.music && Array.isArray(plan.musicCuts) && !planOpts?.cutsApplied) {
      for (const c of plan.musicCuts) K.musicCut(c.start, c.end, c);
      if (planOpts) planOpts.cutsApplied = true;
    }
    const events = plan.events || [];
    for (let idx = 0; idx < events.length; idx++) {
      const e = events[idx];
      if (!scheduled) {
        stats.events++; stats.cues.push({ t: e.t, k: e.kind, b: e.bus, id: e.id, eventId: e.eventId, sampleId: e.sampleId, bgmId: e.bgmId, groupId: e.groupId, actionType: e.actionType, duckOverride: e.duckOverride });
      }
      if (dry || e.t + e.dur <= from) continue;
      if (e.bus === 'music' && o.mute?.music) continue;
      if (e.bus === 'sfx' && o.mute?.sfx) continue;
      if (win) {
        if (e.t >= win[1] || e.t + e.dur <= win[0]) continue;
        if (scheduled) {
          if (scheduled.has(idx)) continue;
          scheduled.add(idx);
          stats.events++;
        }
      }
      const elapsed = Math.max(0, from - e.t), begin = Math.max(e.t, from), end = e.t + e.dur;
      /* duckOverride: cue quan trọng (impact, success) không bị duck dưới VO — nối thẳng vào master
         thay vì qua duckS. Giá trị .05..1 là mức duck tối đa cho phép (1 = không duck). */
      const bypassDuck = e.bus === 'sfx' && e.duckOverride != null && e.duckOverride >= .9;
      const dest = e.bus === 'music' ? mus : (bypassDuck ? master : sfx), g = ac.createGain(), filter = ac.createBiquadFilter();
      filter.type = e.filterType || 'lowpass'; filter.frequency.value = Math.min(ac.sampleRate / 2, e.filterHz); filter.connect(g);
      const panNode = e.panAuto ? toMove(g, dest, e.pan, w(begin), end - begin) : to(g, dest, e.pan);
      const cleanup = (src) => {
        if (base <= 0) return;
        src.onended = () => {
          try { src.disconnect(); } catch (_) {}
          try { filter.disconnect(); } catch (_) {}
          try { g.disconnect(); } catch (_) {}
          if (panNode) { try { panNode.disconnect(); } catch (_) {} }
        };
      };
      const decay = e.decay ?? Math.min(.08, Math.max(0, (e.dur - e.attack - e.release) / 2));
      const points = [[0, 0], [e.attack, 1], [e.attack + decay, e.sustain], [e.dur - e.release, e.sustain], [e.dur, 0]];
      const level = x => { for (let i = 1; i < points.length; i++) if (x <= points[i][0]) {
        const [a, va] = points[i - 1], [b, vb] = points[i]; return va + (vb - va) * (b === a ? 1 : (x - a) / (b - a));
      } return 0; };
      let node;
      const sampled = e.kind === 'sample' || e.kind === 'bgm';
      const sampleFolder = e.kind === 'bgm' ? (e.bgmSource === 'user' ? 'user-bgm' : 'bgm') : 'sfx';
      const buffer = sampled && o.samples?.get(`${sampleFolder}/${e.file}`);
      let gain = e.gain;
      if (o.balanced && (e.kind === 'bgm' || e.kind === 'sample')) {
        // Section gain is relative to the nominal .35, rather than another -9 dB trim.
        if (e.kind === 'bgm') gain = Math.min(2, gain / .35);
        if (buffer && !planNormalization.has(buffer)) {
          let sum = 0, peak = 0;
          for (let ch = 0; ch < buffer.numberOfChannels; ch++) for (const x of buffer.getChannelData(ch)) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
          const rms = Math.sqrt(sum / (buffer.length * buffer.numberOfChannels));
          planNormalization.set(buffer, rms > 1e-6 ? Math.min(8, .2 / rms, .95 / Math.max(peak, 1e-6)) : 1);
        }
        gain *= buffer ? planNormalization.get(buffer) : (e.kind === 'bgm' ? .2 : .5);
      }
      g.gain.setValueAtTime(gain * level(elapsed), w(begin));
      for (const [offset, value] of points) if (offset > elapsed) g.gain.linearRampToValueAtTime(gain * value, w(e.t + offset));
      if (buffer) {
        const rate = e.playbackRate || 1, offset = elapsed * rate;
        if (e.kind === 'sample' && offset >= buffer.duration) {
          try { filter.disconnect(); g.disconnect(); if (panNode) panNode.disconnect(); } catch (_) {}
          continue;
        }
        node = ac.createBufferSource(); node.buffer = buffer; node.loop = e.kind === 'bgm'; node.playbackRate.value = rate;
        node.connect(filter); cleanup(node); node.start(w(begin), node.loop ? offset % buffer.duration : offset); node.stop(w(end));
        continue;
      }
      if (sampled) issues.push(`${e.kind} ${e.sampleId || e.bgmId}: thiếu WAV hoặc decode thất bại; dùng synth dự phòng`);
      if (e.kind === 'noise' || e.kind === 'sample') { node = ac.createBufferSource(); node.buffer = nb; node.loop = true; }
      else { node = ac.createOscillator(); node.type = e.wave;
        if (e.kind === 'bgm') node.type = 'sine';
        const startHz = e.kind === 'bgm' ? 110 : K.mtof(e.midi), endHz = e.kind === 'bgm' ? 110 : K.mtof(e.endMidi);
        node.frequency.setValueAtTime(startHz * Math.pow(endHz / startHz, elapsed / e.dur), w(begin));
        node.frequency.exponentialRampToValueAtTime(endHz, w(end)); }
      node.connect(filter); cleanup(node);
      if (e.kind === 'noise' || e.kind === 'sample') node.start(w(begin), elapsed % nb.duration); else node.start(w(begin));
      node.stop(w(end));
    }
  };
  K.issues = issues; K.stats = stats; K.ac = ac; K.previewGain = previewGain;
  return K;
}

/* ---------- WAV ---------- */
function b64(u8) {
  const chunks = [];
  for (let i = 0; i < u8.length; i += 0x8000) chunks.push(String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)));
  return btoa(chunks.join(''));
}
function wavBase64(buf, float = false) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, bytes = float ? 4 : 2, dv = new DataView(new ArrayBuffer(44 + n * ch * bytes)), ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * bytes, true); ws(8, 'WAVE'); ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, float ? 3 : 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * bytes, true); dv.setUint16(32, ch * bytes, true); dv.setUint16(34, bytes * 8, true); ws(36, 'data'); dv.setUint32(40, n * ch * bytes, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c)); let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    if (float) dv.setFloat32(o, data[c][i], true);
    else { const v = clamp(data[c][i], -1, 1); dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7FFF, true); }
    o += bytes;
  }
  return b64(new Uint8Array(dv.buffer));
}

/** Display cues are independent of TTS utterances; long paragraphs keep one natural audio file. */
function captionCuesFor(vo, maxChars = 65, opts = {}) {
  const maxWords = Number.isFinite(opts?.maxWords) && opts.maxWords > 0 ? opts.maxWords : 10;
  const maxDur = Number.isFinite(opts?.maxDur) && opts.maxDur > 0 ? opts.maxDur : 3.5;
  const minPunctWords = Number.isFinite(opts?.minPunctWords) && opts.minPunctWords > 0 ? opts.minPunctWords : 3;
  const cues = [];
  for (const v of vo) {
    const words = String(v.x || '').split(/\s+/).filter(Boolean);
    const tokens = v.syl?.length ? v.syl : words.map((c, i) => ({ c, t0: i * v.d / words.length, t1: (i + 1) * v.d / words.length }));
    let group = [], text = '';
    const flush = () => {
      if (group.length) {
        cues.push({
          ...v,
          t: v.t + group[0].t0,
          d: Math.max(.08, group.at(-1).t1 - group[0].t0),
          x: text.trim(),
          sourceUtteranceId: v.utteranceId,
          tokens: group.map(tk => ({ c: tk.c, t0: v.t + tk.t0, t1: v.t + tk.t1, u: tk.u })),
        });
        group = []; text = '';
      }
    };
    for (let i = 0; i < tokens.length; i++) {
      const token = { ...tokens[i], u: i, t0: Number.isFinite(tokens[i].t0) ? tokens[i].t0 : i * v.d / tokens.length, t1: Number.isFinite(tokens[i].t1) ? tokens[i].t1 : (i + 1) * v.d / tokens.length };
      if (group.length && (group.length >= maxWords || text.length + token.c.length + 1 > maxChars || token.t1 - group[0].t0 > maxDur)) flush();
      group.push(token); text += (text ? ' ' : '') + token.c;
      if (group.length >= minPunctWords && /[.!?;:]$/.test(token.c)) flush();
    }
    flush();
  }
  return cues;
}

function runtimeBust(url) {
  const s = String(url || '');
  return s + (s.includes('?') ? '&' : '?') + '_t=' + Date.now();
}
function runtimeAuthFetch(url, opts = {}) {
  let token = '';
  try { token = global.localStorage?.getItem?.('ma_token') || ''; } catch (_) {}
  const headers = { ...(opts.headers || {}) };
  if (token && !headers.Authorization) headers.Authorization = 'Bearer ' + token;
  return fetch(url, { credentials: 'same-origin', ...opts, headers });
}

/* ---------- Player ---------- */
class Player {
  /* opts: {canvas, codeUrl|code, timelineUrl, assetBase, fontsBase, width, height, mute} */
  constructor(opts) { this.o = opts; this.canvas = opts.canvas; this.t = 0; this.playing = false; this.listeners = []; this.errors = []; this.mute = opts.mute || {}; }
  async init() {
    const o = this.o, code = o.code ?? await runtimeAuthFetch(runtimeBust(o.codeUrl), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('Không tải được project: ' + r.status); return r.text(); });
    this.setSize(o.width || 1280, o.height || 720);
    this.studio = global.MotionStudio ? new global.MotionStudio(R, o) : null;
    R.V = this.studio; R.THREE = this.studio?.THREE;
    this.code = code; this.proj = compile(code); const P = this.proj.PROJECT;
    if (this.studio) this.studio.projectData = P;
    if (!P || !Array.isArray(this.proj.SCENES)) throw new Error('Project phải định nghĩa PROJECT và SCENES');
    this.fps = P.fps || 30; this.dur = P.dur; this.bpm = P.bpm || 120;
    R.fps = this.fps; R.bpm = this.bpm;
    this.starts = []; let a = 0; this.proj.SCENES.forEach(s => { this.starts.push(a); a += s.dur; }); this.total = a;
    this.fontOk = await loadFonts(P.font || 'Unbounded', o.fontsBase || '/assets/fonts');
    this.timeline = null; this.voRaw = []; this._voFiles = []; this._editorAudio = { music: 1, sfx: 1, vo: 1 };
    this._playSeq = 0; this._seekSeq = 0; this.volume = Number.isFinite(o.volume) ? Math.max(0, Math.min(1, o.volume)) : 1;
    await this._loadTimelineAndVo(true);
    /* gắn đồng hồ vần cho R.ns/R.st/R.sp + bpm cho nhịp hình (R.pulse/R.nextBeat) */
    R.clock = { vo: this.timeline ? this.timeline.vo : (this.proj.VO || []), starts: this.starts };
    R.bpm = this.bpm || 120;
    /* P5: R.card/R.stat/R.bars/R.code đọc PROJECT qua R.__P để tự kẹp vào vùng an toàn. Module scope
       không nhìn thấy `const PROJECT` của file project (nó nằm trong with(__rt)), nên phải đưa ra
       một lần ở đây — nếu thiếu, primitive chỉ dùng lề mặc định 6/8 % thay vì lề của nền tảng. */
    R.__P = P;
    /* envelope giọng (đợt 4): file phụ Tuỳ Chọn — thiếu thì R.energy trả 0, không được chặn init. */
    R.energyData = null; this.energy = null;
    if (o.assetBase && o.energyUrl !== null) {
      try {
        const e = await runtimeAuthFetch(runtimeBust(o.energyUrl || (o.assetBase + '/energy.json')), { cache: 'no-store' }).then(r => (r.ok ? r.json() : null));
        if (e && Array.isArray(e.v) && e.v.length > 2 && e.step > 0) { this.energy = e; R.energyData = e; }
      } catch (_) { /* không có energy.json — bỏ qua có chủ đích */ }
    }
    /* phân tích nhịp & bass nhạc nền (từ file nhạc tải lên hoặc nhạc lẫn trong VO) */
    R.rhythmData = null; this.rhythm = null;
    if (o.assetBase && o.rhythmUrl !== null) {
      try {
        const ry = await runtimeAuthFetch(runtimeBust(o.rhythmUrl || (o.assetBase + '/music-rhythm.json')), { cache: 'no-store' }).then(r => (r.ok ? r.json() : null));
        if (ry && typeof ry === 'object' && (Array.isArray(ry.beats) || ry.bpm > 0)) {
          this.rhythm = ry; R.rhythmData = ry;
          if (ry.bpm > 0 && P.creative?.mode !== 'reel') {
            this.bpm = ry.bpm; R.bpm = this.bpm;
          }
        }
      } catch (_) { /* không có music-rhythm.json — bỏ qua có chủ đích */ }
    }
    this._executedSetups = new Set();
    if (this.proj.setup) {
      if (!this.studio) throw new Error('Studio runtime missing');
      this._executedSetups.add('setup:' + String(this.proj.setup));
      await this.proj.setup(this.studio);
    }
    for (let i = 0; i < (this.proj.setups || []).length; i++) {
      const setup = this.proj.setups[i];
      if (setup) {
        this._executedSetups.add(`setup${i}:${String(setup)}`);
        await setup(this.studio);
      }
    }
    if (this.studio) await this.studio.prepare();
    return this;
  }
  async hotUpdateCode(code, opts = {}) {
    if (!code || this._unloaded || code === this.code) return false;
    let nextProj;
    try { nextProj = compile(code); } catch (_) { return false; }
    const P = nextProj?.PROJECT;
    if (!P || !Array.isArray(nextProj.SCENES) || !nextProj.SCENES.length) return false;
    this.code = code;
    this.proj = nextProj;
    R.__P = P;
    if (this.studio) {
      this.studio.projectData = P;
      this.studio.hotReloading = true;
      try {
        for (const tl of this.studio.timelines.values()) { try { tl.kill(); } catch (_) {} }
        this.studio.timelines.clear();
        this.studio.animations.clear();
        if (!this._executedSetups) this._executedSetups = new Set();
        if (nextProj.setup) {
          const sig = 'setup:' + String(nextProj.setup);
          if (!this._executedSetups.has(sig)) {
            this._executedSetups.add(sig);
            try { await nextProj.setup(this.studio); } catch (_) {}
          }
        }
        for (let i = 0; i < (nextProj.setups || []).length; i++) {
          const fn = nextProj.setups[i];
          if (!fn) continue;
          const sig = `setup${i}:${String(fn)}`;
          if (!this._executedSetups.has(sig)) {
            this._executedSetups.add(sig);
            try { await fn(this.studio); } catch (_) {}
          }
        }
        if (this.studio.jobs?.length) {
          await Promise.allSettled(this.studio.jobs);
        }
      } finally {
        this.studio.hotReloading = false;
      }
    }
    this.starts = []; let a = 0;
    this.proj.SCENES.forEach(s => { this.starts.push(a); a += s.dur; });
    this.total = a;
    this.dur = P.dur || a;
    if (!this.timeline || !Array.isArray(this.timeline.vo)) {
      await this._loadTimelineAndVo(false);
    }
    R.clock = { vo: this.timeline ? this.timeline.vo : (this.proj.VO || []), starts: this.starts };
    if (Number.isInteger(opts?.staticSceneIndex) && this.starts.length) {
      const idx = Math.max(0, Math.min(this.starts.length - 1, opts.staticSceneIndex));
      const scStart = this.starts[idx] || 0;
      const scDur = Math.max(0.5, this.proj?.SCENES?.[idx]?.dur || 4);
      this.t = Math.max(0, Math.min(this.dur || 0, scStart + Math.min(scDur * 0.45, Math.max(0.2, scDur - 0.1))));
    } else if (Number.isFinite(opts?.targetTime)) {
      this.t = Math.max(0, Math.min(this.dur || 0, opts.targetTime));
    }
    if (!this.playing && !opts?.skipDraw) {
      try { await this.previewAt(this.t); } catch (_) {}
    }
    return true;
  }
  async _fetchAudioBytes(url, retries = 2) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const r = await runtimeAuthFetch(url, { cache: attempt > 0 ? 'no-store' : 'default' });
        if (r.ok) {
          const buf = await r.arrayBuffer();
          if (buf && buf.byteLength > 44) return buf;
        }
      } catch (_) {}
      if (attempt < retries) await new Promise(res => setTimeout(res, 160 * (attempt + 1)));
    }
    return null;
  }
  async _loadTimelineAndVo(force = false) {
    const o = this.o;
    if (!o.timelineUrl) return;
    if (this._voLoadPromise) {
      await this._voLoadPromise;
      if (!force) return;
    }
    const run = async () => {
      if (force || !this.timeline || !Array.isArray(this.timeline.vo)) {
        try {
          const tl = await runtimeAuthFetch(runtimeBust(o.timelineUrl), { cache: 'no-store' }).then(r => (r.ok ? r.json() : null));
          if (tl) this.timeline = tl;
        } catch (_) {}
      }
      if (o.assetBase && !this._editorAudioLoaded) {
        this._editorAudioLoaded = true;
        try {
          const a = await runtimeAuthFetch(runtimeBust(o.assetBase + '/editor-audio.json'), { cache: 'no-store' }).then(r => (r.ok ? r.json() : null));
          if (a) this._editorAudio = { music: Number(a.music) || 0, sfx: Number(a.sfx) || 0, vo: Number(a.vo) || 0 };
        } catch (_) {}
      }
      const trackFile = String(this.timeline?.customVoTrack?.file || '');
      if (trackFile && o.assetBase) {
        if (this._customVoTrackFile !== trackFile || !this._customVoTrackRaw || this._customVoTrackRaw.byteLength <= 44) {
          this._customVoTrackFile = trackFile;
          this._customVoTrackRaw = await this._fetchAudioBytes(o.assetBase + '/' + trackFile, 2);
        }
      } else {
        this._customVoTrackFile = '';
        this._customVoTrackRaw = null;
      }
      const voList = Array.isArray(this.timeline?.vo) ? this.timeline.vo : [];
      if (!voList.length) {
        this.voRaw = [];
        this._voFiles = [];
        return;
      }
      if (!Array.isArray(this._voFiles)) this._voFiles = [];
      const nextRaw = new Array(voList.length).fill(null);
      const nextFiles = new Array(voList.length).fill('');
      for (let i = 0; i < voList.length; i++) {
        const file = String(voList[i]?.file || '');
        nextFiles[i] = file;
        if (file && this._voFiles[i] === file && this.voRaw[i] && this.voRaw[i].byteLength > 44) {
          nextRaw[i] = this.voRaw[i];
        }
      }
      this.voRaw = nextRaw;
      this._voFiles = nextFiles;
      await Promise.all(voList.map(async (v, i) => {
        if (this.voRaw[i] && this.voRaw[i].byteLength > 44) return;
        if (!v?.file || !o.assetBase) return;
        const bytes = await this._fetchAudioBytes(o.assetBase + '/' + v.file, 2);
        if (bytes) this.voRaw[i] = bytes;
      }));
    };
    this._voLoadPromise = run().finally(() => { this._voLoadPromise = null; });
    await this._voLoadPromise;
  }
  async refreshAudio() {
    await this._loadTimelineAndVo(false);
    R.clock = { vo: this.timeline ? this.timeline.vo : (this.proj.VO || []), starts: this.starts };
  }
  setVolume(vol) {
    const v = Number.isFinite(Number(vol)) ? Math.max(0, Math.min(1, Number(vol))) : 1;
    this.volume = v;
    if (this._K?.previewGain && this.ac && this.ac.state !== 'closed') {
      try { this._K.previewGain.gain.setTargetAtTime(v, this.ac.currentTime, 0.015); } catch (_) {
        this._K.previewGain.gain.value = v;
      }
    }
  }
  setSize(w, h) { this.canvas.width = w; this.canvas.height = h; R.W = w; R.H = h; R.S = Math.min(w, h); R.U = R.S / 100; }
  _c() { return this._ctx || (this._ctx = this.canvas.getContext('2d', { alpha: false })); }
  on(fn) { this.listeners.push(fn); }
  sceneAt(T) { let i = 0; for (let k = 0; k < this.starts.length; k++) if (T >= this.starts[k] - 1e-9) i = k; return i; }
  /* vẽ khung hình tại thời điểm T (giây tuyệt đối). strict=true: ném lỗi thay vì vẽ banner lỗi */
  drawAt(T, strict = false, ctxOverride = null) {
    R.V = this.studio; R.THREE = this.studio?.THREE; R.__P = this.proj.PROJECT;
    R.W=this.canvas.width; R.H=this.canvas.height; R.S=Math.min(R.W,R.H); R.U=R.S/100;
    R.fps = this.fps || 60; R.bpm = this.bpm || 120;
    R.clock = { vo: this.timeline ? this.timeline.vo : (this.proj.VO || []), starts: this.starts };
    R.energyData = this.energy || null;
    R.rhythmData = this.rhythm || null;
    this.studio?.beginFrame();
    const ctx = ctxOverride || this._c(), W = R.W, H = R.H, S = this.proj.SCENES; T = clamp(T, 0, Math.max(0, this.total - 1e-6));
    const i = this.sceneAt(T), sc = S[i]; R.ctx = ctx; R.now = T; R.sceneStart = this.starts[i]; R.sceneDur = Number(sc?.dur) || 0; R.__sc = i + 1; R.__bg = null; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H);
    const emph = this._emphasisFrame(T, i);
    if (emph.zoom !== 1) { ctx.translate(W / 2, H / 2); ctx.scale(emph.zoom, emph.zoom); ctx.translate(-W / 2, -H / 2); }
    // sceneAt accepts a tiny boundary epsilon; never pass its negative residue to generated geometry.
    try { sc.draw(Math.max(0, T - this.starts[i])); }
    catch (e) { if (strict) { ctx.restore(); e.scene = i + 1; e.sceneT = T - this.starts[i]; throw e; } this._err(e, i); }
    ctx.restore(); ctx.save();
    R.__layer = 'fx'; this._emphasisFx(ctx, T, i, emph);
    /* LỚP HOÀN THIỆN nằm GIỮA cảnh và phụ đề: hạt/nhiễu phải phủ hình nhưng KHÔNG được rơi lên chữ —
       chữ và phụ đề là lớp đọc, giữ sắc. Lớp này vẫn nằm trong ảnh mà validate và render cùng đọc
       (cả hai đều đi qua drawAt), nên cổng điểm ảnh đo đúng thứ người xem thấy. */
    R.__layer = 'finish'; this._finish(ctx, T);
    /* dán nhãn lớp để validate biết chữ nào của CODE CẢNH, chữ nào do harness vẽ */
    R.__layer = 'cap'; this._captions(ctx, T);
    R.__layer = 'hud'; this._hud(ctx, T, i);
    R.__layer = 'fx'; this._wipes(ctx, T);
    R.__layer = ''; ctx.restore();
  }
  async drawFrame(T, strict = false, ctxOverride = null) {
    const video=this.studio?.media?.video;
    if(!video?.layers.size)return this.drawAt(T,strict,ctxOverride);
    if(!strict && !ctxOverride && video.liveMode){
      if(this._unloaded)return;
      video.beginLiveFrame?.();
      try{this.drawAt(T,false,null);}finally{video.endLiveFrame?.();}
      return;
    }
    const run=async()=>{
      if(this._unloaded)return;
      if(video.liveMode)video.setLiveMode?.(false);
      if(!this._prepareCanvas)this._prepareCanvas=document.createElement('canvas');
      const scratch=this._prepareCanvas;scratch.width=this.canvas.width;scratch.height=this.canvas.height;
      video.begin();
      try{this.drawAt(T,strict,scratch.getContext('2d'));}finally{video.end();}
      await video.prepareFrame();
      if(!this._unloaded)this.drawAt(T,strict,ctxOverride);
    };
    const job=(this._frameQueue || Promise.resolve()).catch(()=>{}).then(run);this._frameQueue=job;return job;
  }
  async previewAt(T) {
    this._previewTime=T;
    if(this._previewJob)return this._previewJob;
    this._previewJob=(async()=>{while(this._previewTime!==null&&!this._unloaded){const t=this._previewTime;this._previewTime=null;await this.drawFrame(t);}})();
    try{await this._previewJob;}finally{this._previewJob=null;}
  }
  _err(e, i) {
    const k = i + ':' + e.message; if (!this._seen) this._seen = new Set(); if (!this._seen.has(k)) { this._seen.add(k); console.error('Lỗi cảnh ' + (i + 1) + ': ' + e.message); this.errors.push(e.message); }
    const c = R.ctx; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = 'rgba(180,20,20,.9)'; c.fillRect(0, 0, R.W, R.U * 7); c.fillStyle = '#fff'; c.font = `600 ${R.U * 2.2}px monospace`; c.textBaseline = 'middle';
    c.fillText(`Lỗi cảnh ${i + 1}: ${e.message}`.slice(0, 120), R.U * 2, R.U * 3.5); c.restore();
  }
  /* phụ đề tự động từ VO — vẽ NGOÀI camera; project cũ không có PROJECT.captions thì bỏ qua (tránh đúp với cap() tự viết) */
  /* ---------- LỚP HOÀN THIỆN HÌNH ----------
     PROJECT.finish = { grain, vignette, grade } (0..1). Thiếu finish thì KHÔNG vẽ gì — project cũ ra
     ảnh y hệt từng byte, đó là điều kiện để đổi được lớp này mà không phá kho video đã có.

     TRẦN CỨNG, không phải khẩu vị: vignette ≤ .18. Cổng HỞ NỀN báo lỗi khi mép khung có kênh lớn nhất
     < 12 (xem edgeProbe, ngưỡng `isBlack`). Với nền sáng, .18 nhân vào vẫn giữ kênh > 12; với nền gần
     đen cổng đã tự bỏ qua theo `R.__bg`. Nâng trần này lên là biến cổng thành dương giả ngay. */
  /* ---------- NHẤN GIỌNG (ElevenLabs emphasis) ----------
     PROJECT.events[].emphasis = {word, level 1..3, emotion, d} do event-plan sinh từ đồng hồ âm tiết thật.
     Runtime tự vẽ để cú nhấn KHÔNG phụ thuộc code cảnh: punch camera quanh cả khung (chỉ phóng ≥1 nên không
     hở nền), ring/chớp theo level, và ghi binding event để cổng "SFX/animation cùng event clock" đo được.
     Cảm xúc khẽ (whispers/sad/warm): đẩy máy chậm vào rồi nhả — không đập, không chớp. */
  _emphasisEvents() {
    const evs = this.proj?.PROJECT?.events;
    if (this._emphList === undefined || this._emphSrc !== evs) { this._emphSrc = evs; this._emphList = Array.isArray(evs) ? evs.filter(e => e && e.emphasis && Number.isFinite(e.t)) : []; }
    return this._emphList;
  }
  _emphasisFrame(T, sceneIdx) {
    const list = this._emphasisEvents(); let zoom = 1; const active = [];
    if (!list.length) return { zoom, active };
    const SOFT = { whispers: 1, sad: 1, warm: 1 };
    for (const e of list) {
      if (e.scene !== sceneIdx) continue;
      this.studio?.frameEventBindings?.add(e.id);
      const em = e.emphasis, lv = Math.max(1, Math.min(3, Math.round(+em.level || 2))), dt = T - e.t;
      if (SOFT[em.emotion]) {
        const hold = Math.max(.3, +em.d || .4), span = hold + .9;
        if (dt < -.1 || dt > span) continue;
        const up = E.io(clamp((dt + .1) / .9)), down = 1 - E.io(clamp((dt - hold) / .9));
        zoom = Math.max(zoom, 1 + .008 * lv * Math.min(up, down));
        active.push({ e, lv, dt, soft: true });
      } else {
        if (dt < -.04 || dt > .68) continue;
        const rise = E.out(clamp((dt + .04) / .16)), fall = 1 - E.io(clamp((dt - .12) / .56));
        const amp = [0, .006, .011, .017][lv];
        zoom = Math.max(zoom, 1 + amp * Math.min(rise, fall));
        active.push({ e, lv, dt, soft: false });
      }
    }
    return { zoom: zoom > 1.0002 ? zoom : 1, active };
  }
  _emphasisFx(ctx, T, sceneIdx, frame) {
    if (!frame?.active?.length) return;
    const P = this.proj.PROJECT, accent = P.palette?.accent1 || '#38bdf8', start = this.starts[sceneIdx] || 0;
    for (const { e, lv, soft } of frame.active) {
      if (soft || lv < 3) continue;
      const local = e.t - start, key = (sceneIdx + 1) + '|' + local.toFixed(2) + '|' + lv;
      if (R.__hits && !R.__hits.has(key) && R.__hits.size < 400) R.__hits.set(key, { scene: sceneIdx + 1, at: local, level: lv });
      R.__hitFx(T - start, local, lv, { color: accent, rMax: .38 });
    }
  }
  _finish(ctx, T) {
    const f = this.proj.PROJECT?.finish; if (!f) return;
    const grain = Math.min(1, Math.max(0, +f.grain || 0)), vig = Math.min(1, Math.max(0, +f.vignette || 0)) * .18;
    const grade = Math.min(1, Math.max(0, +f.grade || 0)), tint = f.tint || this.proj.PROJECT?.palette?.accent1;
    const W = R.W, H = R.H;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (vig > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .32, W / 2, H / 2, Math.hypot(W, H) * .58);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${vig.toFixed(3)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (grade > 0 && tint) {
      ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = grade * .04;
      ctx.fillStyle = tint; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    if (grain > 0) {
      const pat = grainPattern(ctx); if (pat) {
        /* Dịch mẫu nhiễu theo frame để hạt "sống" — đứng im một chỗ trông như bẩn ống kính. */
        const off = Math.floor(T * 24) % 256;
        ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = grain * .06;
        ctx.translate(-off, -off); ctx.fillStyle = pat; ctx.fillRect(off, off, W + 256, H + 256);
      }
    }
    ctx.restore();
  }
  _captions(ctx, T) {
    this._lastCaptionText = '';
    const P = this.proj.PROJECT, C = P.captions; if (!C) return;
    let vo = this.timeline && this.timeline.vo; if (!vo || !vo.length) return;
    const style = String(C.style || 'classic').toLowerCase();
    const isPortrait = R.H > R.W;
    if (style === 'shorts_pop' || style === 'hormozi' || style === 'cinema' || style === 'minimal_tag' || P.creative?.planningVersion === 4) {
      const sz = style === 'shorts_pop'
        ? Math.min(R.U * 5.2, R.W * (isPortrait ? .08 : .046))
        : style === 'hormozi'
          ? Math.min(R.U * 4.6, R.W * (isPortrait ? .068 : .042))
          : Math.min(R.U * 4, R.W * .04);
      const chars = style === 'shorts_pop'
        ? 16
        : style === 'hormozi'
          ? 26
          : Math.max(20, Math.min(65, Math.floor(R.W * .78 / (sz * .56))));
      const key = `${R.W}:${R.H}:${P.font}:${style}:${P.creative?.planningVersion || 0}`;
      if (this._captionKey !== key) {
        this._captionKey = key;
        this._captionCues = style === 'shorts_pop'
          ? captionCuesFor(vo, chars, { maxWords: 2, maxDur: 1.15, minPunctWords: 1 })
          : style === 'hormozi'
            ? captionCuesFor(vo, chars, { maxWords: 3, maxDur: 1.65, minPunctWords: 2 })
            : captionCuesFor(vo, chars);
      }
      vo = this._captionCues;
    }
    let cue = null; for (const v of vo) if (T >= v.t - .04) cue = v; if (!cue) return;
    const end = cue.t + cue.d + .3; if (T > end) return;
    const alpha = Math.min(seg(T, cue.t - .04, .12), 1 - seg(T, end - .15, .15)); if (alpha <= 0) return;
    const text = String(cue.x);
    this._lastCaptionText = text;
    const size = style === 'shorts_pop'
      ? Math.min(R.U * 5.2, R.W * (isPortrait ? .08 : .046))
      : style === 'hormozi'
        ? Math.min(R.U * 4.6, R.W * (isPortrait ? .068 : .042))
        : (style === 'cinema' || style === 'minimal_tag')
          ? Math.min(R.U * 3.8, R.W * (isPortrait ? .043 : .035))
          : (P.creative?.planningVersion === 4 ? Math.min(R.U * 4, R.W * .04) : Math.min(R.U * 3.2, R.W * .032));
    const weight = (style === 'shorts_pop' || style === 'hormozi') ? 900 : (style === 'cinema' || style === 'minimal_tag') ? 600 : 500;
    const safe = P.safe || {}, side = Math.min(.2, Math.max(0, +safe.side || .06)), top = Math.min(.35, Math.max(.02, +safe.top || .04));
    const bottom = Math.min(.35, Math.max(.02, +safe.bottom || .08));
    const maxW = Math.max(size * 2, R.W * (1 - side * 2) * ((style === 'shorts_pop' || style === 'hormozi') ? .92 : 1));
    const layout = wrappedCaption(ctx, text, size, maxW, weight);
    const lineFactor = style === 'hormozi' ? 1.32 : style === 'cinema' ? 1.3 : style === 'shorts_pop' ? 1.28 : style === 'minimal_tag' ? 1.26 : 1.25;
    const lineH = size * lineFactor;
    const blockH = Math.max(layout.height, Math.max(1, layout.rows.length) * lineH);
    const bandTop = R.H * top + blockH / 2, bandBottom = R.H * (1 - bottom) - blockH / 2;
    const desired = R.H * (C.y || .9) + (1 - E.out(seg(T, cue.t - .04, .2))) * R.U * 1.2;
    const yy = bandBottom < bandTop ? R.H / 2 : clamp(desired, bandTop, bandBottom);

    // Active word token timing (measured syllable timestamps or cue.tokens fallback)
    const rawTokens = cue.tokens || (Array.isArray(cue.syl) ? cue.syl.map(tk => ({ c: tk.c, t0: cue.t + tk.t0, t1: cue.t + tk.t1 })) : null);
    let activeWordIdx = -1;
    if (rawTokens && rawTokens.length) {
      for (let k = 0; k < rawTokens.length; k++) {
        if (T >= rawTokens[k].t0 - .03 && T <= rawTokens[k].t1 + .12) activeWordIdx = k;
      }
    }
    const accentCol = C.accent || P.palette?.accent1 || '#38bdf8';
    const isEmphWord = (rowStart, k) => {
      const em = cue.emphasis;
      if (!em || !rawTokens || !rawTokens.length) return false;
      const tk = rawTokens[rowStart + k];
      if (!tk) return false;
      const u = Number.isInteger(tk.u) ? tk.u : rowStart + k;
      return u >= em.unit && u < em.unit + (em.units || 1) && T >= tk.t0 - .03;
    };

    const drawStrokedText = (rowTxt, x, y, rowSz, w, strokeCol, strokeW, fillCol, align = 'center') => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = R.fnt(rowSz, w);
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      if (strokeW > 0) {
        ctx.save();
        ctx.globalAlpha = alpha * .55;
        ctx.strokeStyle = 'rgba(0,0,0,.6)';
        ctx.lineWidth = strokeW * 1.06;
        ctx.strokeText(R.nfc(rowTxt), x, y + rowSz * .06);
        ctx.restore();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = strokeW;
        ctx.strokeText(R.nfc(rowTxt), x, y);
      }
      ctx.fillStyle = fillCol;
      ctx.fillText(R.nfc(rowTxt), x, y);
      ctx.restore();
    };

    ctx.save();
    if (style === 'shorts_pop') {
      const pop = .88 + .12 * E.out(seg(T, cue.t - .03, .11));
      ctx.translate(R.W / 2, yy);
      ctx.scale(pop, pop);
      ctx.translate(-R.W / 2, -yy);
      let wordCursor = 0;
      layout.rows.forEach((line, i) => {
        const rowY = yy + (i - (layout.rows.length - 1) / 2) * lineH;
        const rowSz = layout.sizes[i];
        const rowWords = String(line).split(/\s+/).filter(Boolean);
        const rowStart = wordCursor;
        wordCursor += rowWords.length;
        const strokeW = Math.max(3, rowSz * .2);
        const hasEmph = rowWords.some((_, k) => isEmphWord(rowStart, k));
        if (!hasEmph || rowWords.length <= 1) {
          drawStrokedText(line, R.W / 2, rowY, rowSz, weight, '#090B10', strokeW, hasEmph ? '#FFE14D' : (C.color || '#FFFFFF'), 'center');
        } else {
          ctx.save();
          ctx.font = R.fnt(rowSz, weight);
          const fullW = ctx.measureText(R.nfc(line)).width;
          ctx.restore();
          for (let k = 0; k < rowWords.length; k++) {
            ctx.save();
            ctx.font = R.fnt(rowSz, weight);
            const prefix = rowWords.slice(0, k).join(' ');
            const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
            ctx.restore();
            drawStrokedText(rowWords[k], R.W / 2 - fullW / 2 + prefixW, rowY, rowSz, weight, '#090B10', strokeW, isEmphWord(rowStart, k) ? '#FFE14D' : (C.color || '#FFFFFF'), 'left');
          }
        }
      });
      ctx.restore();
      return;
    }

    if (style === 'hormozi') {
      let wordCursor = 0;
      layout.rows.forEach((line, i) => {
        const rowY = yy + (i - (layout.rows.length - 1) / 2) * lineH;
        const rowSz = layout.sizes[i];
        const rowWords = String(line).split(/\s+/).filter(Boolean);
        const rowStart = wordCursor;
        wordCursor += rowWords.length;
        ctx.save();
        ctx.font = R.fnt(rowSz, weight);
        const fullW = ctx.measureText(R.nfc(line)).width;
        ctx.restore();
        for (let k = 0; k < rowWords.length; k++) {
          ctx.save();
          ctx.font = R.fnt(rowSz, weight);
          const prefix = rowWords.slice(0, k).join(' ');
          const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
          const wordW = ctx.measureText(R.nfc(rowWords[k])).width;
          ctx.restore();
          const wx = R.W / 2 - fullW / 2 + prefixW;
          const isAct = (rowStart + k) === activeWordIdx;
          const isEmph = isEmphWord(rowStart, k);
          if (isAct) {
            const padX = rowSz * .22;
            const bx = wx - padX, by = rowY - rowSz * .6, bw = wordW + padX * 2, bh = rowSz * 1.2;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = '#FACC15';
            R.rr(bx, by, bw, bh, rowSz * .22);
            ctx.fill();
            ctx.strokeStyle = '#090B10';
            ctx.lineWidth = Math.max(1.5, rowSz * .07);
            R.rr(bx, by, bw, bh, rowSz * .22);
            ctx.stroke();
            ctx.restore();
            drawStrokedText(rowWords[k], wx, rowY, rowSz, weight, '#090B10', 0, '#090B10', 'left');
          } else {
            drawStrokedText(rowWords[k], wx, rowY, rowSz, weight, '#090B10', Math.max(2.6, rowSz * .17), isEmph ? '#FDE047' : '#FFFFFF', 'left');
          }
        }
      });
      ctx.restore();
      return;
    }

    if (style === 'cinema') {
      let wordCursor = 0;
      layout.rows.forEach((line, i) => {
        const rowY = yy + (i - (layout.rows.length - 1) / 2) * lineH;
        const rowSz = layout.sizes[i];
        const rowWords = String(line).split(/\s+/).filter(Boolean);
        const rowStart = wordCursor;
        wordCursor += rowWords.length;
        const strokeW = Math.max(2.2, rowSz * .14);
        const hasEmph = rowWords.some((_, k) => isEmphWord(rowStart, k));
        if (!hasEmph || rowWords.length <= 1) {
          drawStrokedText(line, R.W / 2, rowY, rowSz, weight, 'rgba(8,10,15,.94)', strokeW, hasEmph ? '#FFFFFF' : (C.color || '#FDE047'), 'center');
        } else {
          ctx.save();
          ctx.font = R.fnt(rowSz, weight);
          const fullW = ctx.measureText(R.nfc(line)).width;
          ctx.restore();
          for (let k = 0; k < rowWords.length; k++) {
            ctx.save();
            ctx.font = R.fnt(rowSz, weight);
            const prefix = rowWords.slice(0, k).join(' ');
            const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
            ctx.restore();
            drawStrokedText(rowWords[k], R.W / 2 - fullW / 2 + prefixW, rowY, rowSz, weight, 'rgba(8,10,15,.94)', strokeW, isEmphWord(rowStart, k) ? '#FFFFFF' : (C.color || '#FDE047'), 'left');
          }
        }
      });
      ctx.restore();
      return;
    }

    if (style === 'minimal_tag') {
      let widest = 0;
      layout.rows.forEach((line, i) => {
        ctx.save();
        ctx.font = R.fnt(layout.sizes[i], weight);
        widest = Math.max(widest, ctx.measureText(R.nfc(line)).width);
        ctx.restore();
      });
      const boxW = Math.min(maxW + size * 1.6, Math.max(size * 3, widest + size * 1.5), R.W - R.W * side * 2);
      const boxH = blockH + size * .65;
      const boxX = (R.W - boxW) / 2, boxY = clamp(yy - boxH / 2, R.H * top, R.H * (1 - bottom) - boxH);
      const rad = Math.min(boxH / 2, size * .45);
      ctx.globalAlpha = alpha * .94;
      ctx.fillStyle = C.bg || '#F8FAFC';
      R.rr(boxX, boxY, boxW, boxH, rad); ctx.fill();
      ctx.globalAlpha = alpha * .18;
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(1, R.U * .1);
      R.rr(boxX, boxY, boxW, boxH, rad); ctx.stroke();
      let wordCursor = 0;
      ctx.globalAlpha = alpha;
      layout.rows.forEach((line, i) => {
        const rowY = yy + (i - (layout.rows.length - 1) / 2) * lineH;
        const rowSz = layout.sizes[i];
        const rowWords = String(line).split(/\s+/).filter(Boolean);
        const rowStart = wordCursor;
        wordCursor += rowWords.length;
        if (activeWordIdx >= rowStart && activeWordIdx < rowStart + rowWords.length) {
          const localIdx = activeWordIdx - rowStart;
          ctx.save();
          ctx.font = R.fnt(rowSz, weight);
          const fullW = ctx.measureText(R.nfc(line)).width;
          const prefix = rowWords.slice(0, localIdx).join(' ');
          const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
          const wordW = ctx.measureText(R.nfc(rowWords[localIdx])).width;
          const wx = R.W / 2 - fullW / 2 + prefixW - rowSz * .18;
          const wy = rowY - rowSz * .56;
          ctx.globalAlpha = alpha * .16;
          ctx.fillStyle = '#2563EB';
          R.rr(wx, wy, wordW + rowSz * .36, rowSz * 1.12, rowSz * .24); ctx.fill();
          ctx.restore();
        }
        R.txt(line, R.W / 2, rowY, rowSz, C.color || '#0F172A', alpha, weight);
        for (let k = 0; k < rowWords.length; k++) {
          if (rowStart + k !== activeWordIdx && !isEmphWord(rowStart, k)) continue;
          ctx.save(); ctx.font = R.fnt(rowSz, weight);
          const fullW = ctx.measureText(R.nfc(line)).width;
          const prefix = rowWords.slice(0, k).join(' ');
          const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
          ctx.restore();
          R.txt(rowWords[k], R.W / 2 - fullW / 2 + prefixW, rowY, rowSz, '#1D4ED8', alpha, 700, 'left');
        }
      });
      ctx.restore();
      return;
    }

    // Default 'classic' dark karaoke pill
    const boxW = Math.min(maxW + size * 2, R.W - R.W * side * 2), boxH = layout.height + size * .65;
    const boxX = (R.W - boxW) / 2, boxY = clamp(yy - boxH / 2, R.H * top, R.H * (1 - bottom) - boxH);
    const rad = Math.min(boxH / 2, size * 1.15);
    ctx.globalAlpha = alpha * .88; ctx.fillStyle = C.bg || '#10121C';
    R.rr(boxX, boxY, boxW, boxH, rad); ctx.fill();
    ctx.globalAlpha = alpha * .24; ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = Math.max(1, R.U * .12);
    R.rr(boxX, boxY, boxW, boxH, rad); ctx.stroke();

    let wordCursor = 0;
    ctx.globalAlpha = alpha;
    layout.rows.forEach((line, i) => {
      const rowY = yy + (i - (layout.rows.length - 1) / 2) * lineH;
      const rowSz = layout.sizes[i];
      const rowWords = String(line).split(/\s+/).filter(Boolean);
      if (activeWordIdx >= wordCursor && activeWordIdx < wordCursor + rowWords.length) {
        const localIdx = activeWordIdx - wordCursor;
        ctx.save();
        ctx.font = R.fnt(rowSz, 500);
        const fullW = ctx.measureText(R.nfc(line)).width;
        const prefix = rowWords.slice(0, localIdx).join(' ');
        const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
        const wordW = ctx.measureText(R.nfc(rowWords[localIdx])).width;
        const wx = R.W / 2 - fullW / 2 + prefixW - rowSz * .22;
        const wy = rowY - rowSz * .58;
        const ww = wordW + rowSz * .44, wh = rowSz * 1.16;
        ctx.globalAlpha = alpha * .28;
        ctx.fillStyle = accentCol;
        R.rr(wx, wy, ww, wh, rowSz * .28); ctx.fill();
        ctx.globalAlpha = alpha * .85;
        R.rr(wx + rowSz * .08, wy + wh - Math.max(1.5, rowSz * .09), Math.max(2, ww - rowSz * .16), Math.max(1.5, rowSz * .09), 1); ctx.fill();
        ctx.restore();
      }
      wordCursor += rowWords.length;
      R.txt(line, R.W / 2, rowY, rowSz, C.color || '#F8FAFC', alpha, 500);
      /* Từ nhấn giọng: phủ lại đúng glyph bằng màu nhấn (cùng font/cỡ/độ đậm nên trùng khít), sáng từ lúc
         được đọc tới hết cue — mắt thấy đúng chữ tai vừa nghe được nhấn. */
      const rowStart = wordCursor - rowWords.length;
      for (let k = 0; k < rowWords.length; k++) {
        if (!isEmphWord(rowStart, k)) continue;
        ctx.save(); ctx.font = R.fnt(rowSz, 500);
        const fullW = ctx.measureText(R.nfc(line)).width;
        const prefix = rowWords.slice(0, k).join(' ');
        const prefixW = prefix ? ctx.measureText(R.nfc(prefix + ' ')).width : 0;
        ctx.restore();
        R.txt(rowWords[k], R.W / 2 - fullW / 2 + prefixW, rowY, rowSz, accentCol, alpha, 500, 'left');
      }
    });
    ctx.restore();
  }
  _hud(ctx, T, i) {
    const P = this.proj.PROJECT; if (P.motion?.version >= 2 && P.motion.hud !== 'technical') return;
    const sc = this.proj.SCENES[i], col = sc.hud || '#fff', U = R.U, W = R.W, H = R.H;
    const totalScenes = Math.max(1, this.proj.SCENES.length);
    const barY = 0, barH = U * .55, gap = Math.max(2, W * .004);
    const segW = (W - gap * (totalScenes - 1)) / totalScenes;
    for (let sIdx = 0; sIdx < totalScenes; sIdx++) {
      const sx = sIdx * (segW + gap);
      const sStart = this.starts[sIdx] || 0;
      const sDur = Math.max(.01, this.proj.SCENES[sIdx]?.dur || 1);
      const sp = clamp((T - sStart) / sDur);
      ctx.globalAlpha = .16; ctx.fillStyle = col; ctx.fillRect(sx, barY, segW, barH);
      if (sp > 0) {
        ctx.globalAlpha = .92; ctx.fillStyle = P.palette?.accent1 || col; ctx.fillRect(sx, barY, segW * sp, barH);
      }
    }
    ctx.globalAlpha = 1;
    if (typeof ctx.arc === 'function') {
      ctx.save(); ctx.fillStyle = P.palette?.accent1 || '#EF6C4D'; ctx.globalAlpha = .88;
      ctx.beginPath(); ctx.arc(W * .055, H * .04, Math.max(2.5, U * .45), 0, TAU); ctx.fill();
      ctx.restore();
    }
    R.txt(String(P.hud || P.title || '').toUpperCase(), W * .07, H * .04, U * 1.5, col, .75, 600, 'left');
    R.txt(String(i + 1).padStart(2, '0') + ' / ' + String(totalScenes).padStart(2, '0'), W * .93, H * .04, U * 1.5, col, .75, 600, 'right');
  }
  _wipes(ctx, T) {
    if (this.proj.PROJECT.motion?.version >= 2) return; // v2 transitions belong to the scene geometry
    const WD = .15, W = R.W, H = R.H, sk = H * .22;
    for (let j = 1; j < this.starts.length; j++) {
      const b = this.starts[j]; let m = -1, p = 0;
      if (T >= b - WD && T < b) { m = 0; p = (T - (b - WD)) / WD; } else if (T >= b && T < b + WD) { m = 1; p = (T - b) / WD; } if (m < 0) continue;
      const e = E.io(p), x0 = -sk - 2, span = W + 2 * sk + 4, col = this.proj.SCENES[j - 1].wipe || '#fff', hc = this.proj.SCENES[m ? j : j - 1].hud || '#fff';
      const Lx = m ? x0 + e * span : x0, Rx = m ? W + sk + 2 : x0 + e * span;
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(Lx + sk, 0); ctx.lineTo(Rx + sk, 0); ctx.lineTo(Rx - sk, H); ctx.lineTo(Lx - sk, H); ctx.closePath(); ctx.fill();
      const ex = m ? Lx : Rx, sw = W * .018; ctx.globalAlpha = .85; ctx.fillStyle = hc; ctx.beginPath(); ctx.moveTo(ex + sk - (m ? 0 : sw), 0); ctx.lineTo(ex + sk + (m ? sw : 0), 0);
      ctx.lineTo(ex - sk + (m ? sw : 0), H); ctx.lineTo(ex - sk - (m ? 0 : sw), H); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    }
  }
  /* ----- audio ----- */
  voList() { return this.timeline ? this.timeline.vo.map(v => ({ t: v.t, d: v.d })) : []; }
  async _decode(ac) { return Promise.all(this.voRaw.map(raw => (raw ? ac.decodeAudioData(raw.slice(0)).catch(() => null) : null))); }
  async _decodeSamples(ac, plan) {
    if (!this._sampleRaw) this._sampleRaw = new Map();
    const entries = new Map();
    for (const e of plan?.events || []) if (e.kind === 'sample' || e.kind === 'bgm') {
      if (!/^[a-z0-9-]+\.(?:wav|mp3|ogg|m4a)$/.test(e.file)) continue;
      const folder = e.kind === 'bgm' ? (e.bgmSource === 'user' ? 'user-bgm' : 'bgm') : 'sfx';
      const key = `${folder}/${e.file}`;
      if (entries.has(key)) continue;
      // The shared library is served at /assets, user uploaded BGM at /user-bgm, while assetBase points at /projects/<id> for VO.
      const urlPath = folder === 'user-bgm'
        ? `/user-bgm/${e.file}`
        : `${this.o.audioAssetsBase || '/assets'}/${key}`;
      if (!this._sampleRaw.has(key)) {
        const job = this._fetchAudioBytes(urlPath, 2).then(buf => {
          if (!buf) this._sampleRaw.delete(key); // Never permanently cache a transient fetch failure
          return buf;
        });
        this._sampleRaw.set(key, job);
      }
      entries.set(key, this._sampleRaw.get(key));
    }
    return new Map(await Promise.all([...entries].map(async ([key, pending]) => {
      const raw = await pending;
      return [key, raw ? await ac.decodeAudioData(raw.slice(0)).catch(() => null) : null];
    })));
  }
  _collectClipAudioCues() {
    if (!this._clipCuesProbed && this.studio?.media?.video?.layers?.size) {
      this._clipCuesProbed = true;
      const video = this.studio.media.video;
      if (!this._prepareCanvas) this._prepareCanvas = document.createElement('canvas');
      const scratch = this._prepareCanvas;
      scratch.width = this.canvas.width || 1280;
      scratch.height = this.canvas.height || 720;
      const ctx = scratch.getContext('2d');
      video.begin();
      try {
        const scenes = this.proj?.SCENES || [];
        for (let i = 0; i < scenes.length; i++) {
          const st = this.starts?.[i] ?? 0;
          const dur = Number(scenes[i]?.dur) || 1;
          try { this.drawAt(st + Math.min(0.25, dur * 0.25), false, ctx); } catch {}
        }
      } finally { video.end(); }
    }
    const merged = new Map();
    const push = raw => {
      if (!raw || !raw.file) return;
      const timelineStart = Math.max(0, Number(raw.timelineStart) || 0);
      const key = `${timelineStart.toFixed(3)}|${raw.file}`;
      if (!merged.has(key)) merged.set(key, raw);
    };
    for (const cue of Array.from(this.studio?.audioClipCues?.values?.() || [])) push(cue);
    for (const cue of Array.isArray(this.proj?.PROJECT?.clipAudioCues) ? this.proj.PROJECT.clipAudioCues : []) push(cue);
    return Array.from(merged.values());
  }
  async _decodeVideoClipAudio(ac, cues) {
    if (!cues?.length || !this.o.assetBase) return [];
    if (!this._clipAudioRaw) this._clipAudioRaw = new Map();
    const projectMatch = /^\/projects\/([a-zA-Z0-9_-]+)$/.exec(this.o.assetBase || '');
    const project = projectMatch?.[1] || null;
    const uniqueFiles = [...new Set(cues.map(c => c.file).filter(Boolean))];
    await Promise.all(uniqueFiles.map(async file => {
      if (this._clipAudioRaw.has(file)) return;
      const encoded = String(file).split('/').map(encodeURIComponent).join('/');
      const directUrl = this.o.assetBase + '/' + encoded;
      const load = async () => {
        if (project) {
          try {
            const ar = await runtimeAuthFetch('/media-audio/' + encodeURIComponent(project) + '/' + encoded);
            if (ar.status === 204) return null;
            if (ar.ok) return await ar.arrayBuffer();
          } catch { /* fallback to direct file */ }
        }
        try {
          const dr = await runtimeAuthFetch(directUrl);
          return dr.ok ? await dr.arrayBuffer() : null;
        } catch { return null; }
      };
      this._clipAudioRaw.set(file, load());
    }));
    const decodedByFile = new Map();
    await Promise.all(uniqueFiles.map(async file => {
      const raw = await this._clipAudioRaw.get(file);
      decodedByFile.set(file, raw ? await ac.decodeAudioData(raw.slice(0)).catch(() => null) : null);
    }));
    return cues.map(c => decodedByFile.get(c.file) || null);
  }
  async _buildAudio(ac, from, base, dry = false, stem = 'mix', opts = {}) {
    const hasVo = !!(this.timeline && this.timeline.vo && this.timeline.vo.length), o = this.o;
    /* có giọng đọc: nhạc + SFX nằm dưới giọng ~6 dB (và còn bị ducking); không có giọng: để to như bản nhạc gốc */
    const plan = this.proj.PROJECT.audioPlan;
    const wantClipAudio = !dry && stem === 'mix' && opts.includeClipAudio !== false && !this.mute?.clip;
    const clipCues = wantClipAudio ? this._collectClipAudioCues() : [];
    const needSamples = !dry && !(stem === 'vo' && (plan?.events || []).every(e => e.bus === 'music' || e.bus === 'sfx'));
    const needVoDecode = !dry && (stem === 'mix' || stem === 'vo');
    const hasCustomTrack = Boolean(this.timeline?.customVoTrack?.file && this._customVoTrackRaw);
    const [samples, bufs, clipBufs, customTrackBuf] = dry
      ? [new Map(), [], [], null]
      : await Promise.all([
          needSamples ? this._decodeSamples(ac, plan) : Promise.resolve(new Map()),
          needVoDecode && !hasCustomTrack ? this._decode(ac) : Promise.resolve([]),
          clipCues.length ? this._decodeVideoClipAudio(ac, clipCues) : Promise.resolve([]),
          needVoDecode && hasCustomTrack ? ac.decodeAudioData(this._customVoTrackRaw.slice(0)).catch(() => null) : Promise.resolve(null),
        ]);
    // Ensure live AudioContext stays running after async fetches/decoding before anchoring scheduling timestamps.
    if (base > 0 && typeof ac.resume === 'function' && ac.state === 'suspended') {
      try { await ac.resume(); } catch (_) {}
    }
    // Loading/decoding can exceed the preview's scheduling lead time.
    if (base > 0) base = Math.max(base, ac.currentTime + .08);
    const mute = { ...this.mute }; if (stem !== 'mix') for (const b of ['music', 'sfx', 'vo']) mute[b] = b !== stem || !!mute[b];
    const balanced = !!plan && plan.mix?.mode !== 'legacy';
    const dbGain = db => Math.pow(10, db / 20);
    const editorAudio = this._editorAudio || { music: 1, sfx: 1, vo: 1 };
    const boosted = Object.values(editorAudio).some(gain => gain > 1);
    const K = makeK(ac, { from, base, dry, bpm: this.bpm, dur: this.dur, mute, linear: !!plan && !boosted, samples, balanced,
      previewVolume: base > 0 ? (this.volume ?? 1) : 1,
      musicGain: (o.musicGain ?? (balanced ? (plan.musicGain === 0 ? 0 : dbGain(plan.mix?.musicDb ?? -10) * (plan.musicGain ?? .3) / .3) : plan?.musicGain ?? (hasVo ? .30 : .62))) * (this._editorAudio?.music ?? 1),
      sfxGain: (balanced ? (plan.sfxGain === 0 ? 0 : dbGain(plan.mix?.sfxDb ?? 0) * (plan.sfxGain ?? .7) / .7) : plan?.sfxGain ?? 1) * (this._editorAudio?.sfx ?? 1),
      space: plan?.reverbWet ?? plan?.space, reverbTime: plan?.reverbTime ?? plan?.spaceTime ?? o.reverbTime,
      voGain: (o.voGain ?? 1) * (this._editorAudio?.vo ?? 1), duck: o.duck ?? (balanced ? dbGain(plan.mix?.musicDuckDb ?? Math.max(-6, 20 * Math.log10(plan.duck ?? .65))) : plan?.duck ?? .45),
      duckSfx: balanced ? dbGain(plan.mix?.sfxDuckDb ?? -.5) : undefined });
    K.playBase = base; K.addVoice(this.voList(), bufs, customTrackBuf);
    if (clipCues.length && clipBufs.length) K.addVideoClips(clipCues, clipBufs);
    if (needVoDecode) {
      if (hasCustomTrack) {
        if (!customTrackBuf) K.issues.push(`Custom VO (${this.timeline.customVoTrack.file}): thiếu WAV hoặc decode thất bại`);
      } else {
        this.voList().forEach((_, i) => { if (!bufs[i]) K.issues.push(`VO ${i + 1}: thiếu WAV hoặc decode thất bại`); });
      }
    }
    R.V = this.studio; R.__P = this.proj.PROJECT;
    if (plan) {
      if (base > 0 && !dry) {
        // Live preview uses a rolling 5s lookahead window so 120s videos (~1200+ events) never overload the real-time audio thread.
        const scheduledSet = new Set();
        const winEnd = Math.min(this.dur + 1, from + 5.0);
        K.plan(plan, { liveWindow: [from, winEnd], scheduledSet });
        K._livePlan = plan;
        K._scheduledSet = scheduledSet;
        K._scheduledUntil = winEnd;
      } else {
        K.plan(plan);
      }
    } else if (this.proj.score) this.proj.score(K);
    return K;
  }
  async play() {
    if (this.playing) return;
    if (this.t >= this.dur - .05) this.t = 0;
    const AC = global.AudioContext || global.webkitAudioContext;
    const seq = ++this._playSeq;
    // Create and unlock AudioContext synchronously inside user click gesture using native hardware sample rate.
    if (this.ac) { try { this.ac.close().catch(() => {}); } catch (_) {} this.ac = null; }
    let ac;
    try { ac = new AC(); } catch (_) { ac = new AC({ sampleRate: 44100 }); }
    this.ac = ac;
    this.playing = true;
    const resumeJob = ac.resume().catch(() => {});
    // Retry loading timeline & any previously missing VO files before scheduling audio.
    const voExpected = Array.isArray(this.timeline?.vo) ? this.timeline.vo.length : 0;
    const hasMissingVo = !this.timeline || (voExpected > 0 && (this.voRaw.length < voExpected || this.voRaw.some(x => !x)));
    if (this.o.timelineUrl && hasMissingVo) {
      await this._loadTimelineAndVo(!this.timeline);
      R.clock = { vo: this.timeline ? this.timeline.vo : (this.proj.VO || []), starts: this.starts };
    }
    await resumeJob;
    if (!this.playing || this.ac !== ac || this._playSeq !== seq) {
      try { ac.close().catch(() => {}); } catch (_) {}
      return;
    }
    const from = this.t;
    if (this.studio?.media?.video?.layers?.size) {
      await this.drawFrame(from, true);
      if (!this.playing || this.ac !== ac || this._playSeq !== seq) {
        try { ac.close().catch(() => {}); } catch (_) {}
        return;
      }
    }
    let base = ac.currentTime + .10;
    const audio = await this._buildAudio(ac, from, base);
    if (!this.playing || this.ac !== ac || this._playSeq !== seq) {
      try { ac.close().catch(() => {}); } catch (_) {}
      return;
    }
    if (ac.state === 'suspended') {
      try { await ac.resume(); } catch (_) {}
    }
    if (audio.issues?.length) console.warn('[Preview Audio]', audio.issues.slice(0, 5));
    this.studio?.media?.video?.setLiveMode?.(true);
    this._K = audio;
    base = audio.playBase;
    const tick = async () => {
      if (!this.playing || this.ac !== ac || this._playSeq !== seq) return;
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const T = Math.max(from, from + ac.currentTime - base);
      this.t = Math.min(T, this.dur);
      // Refill rolling lookahead audio window smoothly ahead of the playhead.
      if (audio._livePlan && this.t + 2.5 >= audio._scheduledUntil && audio._scheduledUntil < this.dur + 0.5) {
        const nextStart = Math.max(from, audio._scheduledUntil - 0.1);
        const nextEnd = Math.min(this.dur + 1, this.t + 5.5);
        audio.plan(audio._livePlan, { liveWindow: [nextStart, nextEnd], scheduledSet: audio._scheduledSet });
        audio._scheduledUntil = nextEnd;
      }
      await this.drawFrame(this.t);
      if (!this.playing || this.ac !== ac || this._playSeq !== seq) return;
      this.listeners.forEach(f => f(this.t, false));
      if (this.t >= this.dur) { this.pause(); this.listeners.forEach(f => f(this.t, true)); return; }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }
  pause() {
    this._playSeq = (this._playSeq || 0) + 1;
    this.playing = false;
    cancelAnimationFrame(this._raf);
    this.studio?.media?.video?.setLiveMode?.(false);
    this._K = null;
    if (this.ac) { this.ac.close().catch(() => {}); this.ac = null; }
  }
  async seek(T) {
    const sseq = ++this._seekSeq;
    const was = this.playing;
    if (was) this.pause();
    this.t = clamp(T, 0, this.dur);
    await this.previewAt(this.t);
    if (this._seekSeq !== sseq) return;
    this.listeners.forEach(f => f(this.t, false));
    if (was) await this.play();
  }
  /* ----- render headless ----- */
  _drawWatermark(ctx, w = this.canvas?.width || 1280, h = this.canvas?.height || 720) {
    if (!this.watermark || !ctx) return;
    ctx.save();
    const scale = Math.min(w, h) / 1080;
    const fontSize = Math.max(13, Math.round(20 * scale));
    ctx.font = `700 ${fontSize}px "Be Vietnam Pro", system-ui, sans-serif`;
    const label = 'Delyai.site';
    const textW = ctx.measureText(label).width;
    const padX = Math.round(14 * scale);
    const padY = Math.round(8 * scale);
    const dotR = Math.max(3, Math.round(4.5 * scale));
    const gap = Math.round(8 * scale);
    const boxW = padX * 2 + dotR * 2 + gap + textW;
    const boxH = fontSize + padY * 2;
    const margin = Math.round(24 * scale);
    const x = w - boxW - margin;
    const y = margin;
    const r = Math.round(boxH / 2);

    ctx.globalAlpha = 0.82;
    ctx.fillStyle = '#090b10';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, boxW, boxH, r);
    else ctx.rect(x, y, boxW, boxH);
    ctx.fill();

    ctx.strokeStyle = 'rgba(212, 255, 58, 0.45)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.stroke();

    ctx.globalAlpha = 0.96;
    ctx.fillStyle = '#d4ff3a';
    ctx.beginPath();
    ctx.arc(x + padX + dotR, y + boxH / 2, dotR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + padX + dotR * 2 + gap, y + boxH / 2 + 1);
    ctx.restore();
  }
  async sampleFrame(i, png = false, samples = 1, shutter = .5, adaptive = false) {
    if (adaptive && samples > 1) return this.sampleFrameAdaptive(i, png, samples, shutter);
    const n = Math.max(1, Math.min(8, Math.round(samples))), T = i / this.fps;
    if (n === 1) return png ? this.framePng(i) : this.frameJpeg(i, .95);
    if (!this._sample) this._sample = document.createElement('canvas');
    const acc = this._sample; acc.width = this.canvas.width; acc.height = this.canvas.height;
    const c = acc.getContext('2d');
    for (let j = 0; j < n; j++) {
      const offset = ((j + .5) / n - .5) * clamp(shutter) / this.fps;
      await this.drawFrame(T + offset, true); c.globalAlpha = 1 / (j + 1); c.drawImage(this.canvas, 0, 0);
    }
    c.globalAlpha = 1;
    if (this.watermark) this._drawWatermark(c, acc.width, acc.height);
    const encoded = acc.toDataURL(png ? 'image/png' : 'image/jpeg', .95);
    await this.drawFrame(T, true); // restore the exact frame for subsequent validation/playback
    return encoded.slice(png ? 22 : 23);
  }
  async sampleFrameAdaptive(i, png = false, maxSamples = 4, shutter = .5, motionThreshold = 0.035) {
    const n = Math.max(1, Math.min(8, Math.round(maxSamples))), T = i / this.fps;
    await this.drawFrame(T, true);
    if (n <= 1) {
      if (this.watermark) this._drawWatermark(this.canvas.getContext('2d'), this.canvas.width, this.canvas.height);
      return this.canvas.toDataURL(png ? 'image/png' : 'image/jpeg', png ? undefined : .95).slice(png ? 22 : 23);
    }
    if (!this._mbThumb) {
      this._mbThumb = document.createElement('canvas');
      this._mbThumb.width = 64;
      this._mbThumb.height = 36;
      this._mbCtx = this._mbThumb.getContext('2d', { willReadFrequently: true });
    }
    let curBytes = null, diff = 0;
    try {
      this._mbCtx.drawImage(this.canvas, 0, 0, 64, 36);
      curBytes = new Uint8Array(this._mbCtx.getImageData(0, 0, 64, 36).data);
      if (this._mbPrev && this._mbPrevIdx === i - 1 && this._mbPrev.length === curBytes.length) {
        let sum = 0;
        for (let k = 0; k < curBytes.length; k += 4) {
          sum += Math.abs(curBytes[k] - this._mbPrev[k]) + Math.abs(curBytes[k + 1] - this._mbPrev[k + 1]) + Math.abs(curBytes[k + 2] - this._mbPrev[k + 2]);
        }
        diff = sum / ((curBytes.length / 4) * 3 * 255);
      }
    } catch (_) { /* ignore motion probe failure */ }
    this._mbPrev = curBytes;
    this._mbPrevIdx = i;
    const nearCut = Array.isArray(this.starts) && this.starts.some(s => Math.abs(T - s) <= 0.18);
    if (!(diff >= motionThreshold || nearCut)) {
      if (this.watermark) this._drawWatermark(this.canvas.getContext('2d'), this.canvas.width, this.canvas.height);
      return this.canvas.toDataURL(png ? 'image/png' : 'image/jpeg', png ? undefined : .95).slice(png ? 22 : 23);
    }
    if (!this._sample) this._sample = document.createElement('canvas');
    const acc = this._sample; acc.width = this.canvas.width; acc.height = this.canvas.height;
    const c = acc.getContext('2d');
    for (let j = 0; j < n; j++) {
      const offset = ((j + .5) / n - .5) * clamp(shutter) / this.fps;
      await this.drawFrame(T + offset, true); c.globalAlpha = 1 / (j + 1); c.drawImage(this.canvas, 0, 0);
    }
    c.globalAlpha = 1;
    if (this.watermark) this._drawWatermark(c, acc.width, acc.height);
    const encoded = acc.toDataURL(png ? 'image/png' : 'image/jpeg', png ? undefined : .95);
    await this.drawFrame(T, true);
    return encoded.slice(png ? 22 : 23);
  }
  async frameJpeg(i, q = .95) {
    await this.drawFrame(i / this.fps, true);
    if (this.watermark) this._drawWatermark(this.canvas.getContext('2d'), this.canvas.width, this.canvas.height);
    return this.canvas.toDataURL('image/jpeg', q).slice(23);
  }
  async framePng(i) {
    await this.drawFrame(i / this.fps, true);
    if (this.watermark) this._drawWatermark(this.canvas.getContext('2d'), this.canvas.width, this.canvas.height);
    return this.canvas.toDataURL('image/png').slice(22);
  }
  unloadPlayer() { this._unloaded=true;this._previewTime=null;this.pause(); this.studio?.dispose(); this.listeners = []; }
  async renderAudio(stem = 'mix', opts = {}) {
    if (!['mix', 'music', 'sfx', 'vo'].includes(stem)) throw new Error('Unknown audio stem');
    const sr = 44100, ac = new OfflineAudioContext(2, Math.ceil((this.dur + 1.5) * sr), sr); const K = await this._buildAudio(ac, 0, 0, false, stem, opts); const buf = await ac.startRendering();
    const windows = [], channels = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
    let peak = 0, sum = 0, clipped = 0;
    for (let start = 0; start < buf.length; start += sr / 10) {
      let energy = 0, count = 0;
      for (let i = start; i < Math.min(buf.length, start + sr / 10); i++) for (const data of channels) {
        const x = data[i]; energy += x * x; count++; peak = Math.max(peak, Math.abs(x)); if (Math.abs(x) > 1) clipped++;
      }
      sum += energy; windows.push({ t: start / sr, rms: Math.sqrt(energy / count) });
    }
    return { wav: wavBase64(buf, !!this.proj.PROJECT.audioPlan), issues: K.issues, events: K.stats.events, cues: K.stats.cues, stem,
      metrics: { peak, rms: Math.sqrt(sum / (buf.length * channels.length)), clipped, windows, master: this.proj.PROJECT.audioPlan ? (Object.values(this._editorAudio || {}).some(gain => gain > 1) ? 'compressed after editor gain boost' : 'linear; additive pre-export stems') : 'legacy compressed solo' } };
  }
  /* ----- kiểm tra ----- */
  async validate() {
    const errors = [], warns = [], P = this.proj.PROJECT, S = this.proj.SCENES, add = (arr, m) => { if (arr.length < 30 && !arr.includes(m)) arr.push(m); };
    CLOCK_USE.n = 0; BEAT_USE.n = 0; CAM_USE.n = 0; HIT_LOG.clear(); PRIM.scenes.clear(); for (const k in PRIM.calls) delete PRIM.calls[k];
    Object.assign(BEAT_SPAN, { k0: Infinity, k1: -Infinity, b0: Infinity, b1: -Infinity });
    if (!(P.dur > 0)) add(errors, 'PROJECT.dur phải là số > 0');
    S.forEach((s, i) => { if (!(s.dur > 0)) add(errors, `SCENES[${i}].dur không hợp lệ`); if (typeof s.draw !== 'function') add(errors, `SCENES[${i}].draw phải là hàm`); });
    if (Math.abs(this.total - P.dur) > .02) add(errors, `Tổng SCENES[].dur = ${this.total.toFixed(3)}s nhưng PROJECT.dur = ${P.dur}s — phải bằng nhau`);
    const SSv = this.proj.SS; if (Array.isArray(SSv)) SSv.forEach((v, i) => { if (this.starts[i] !== undefined && Math.abs(v - this.starts[i]) > .02) add(errors, `SS[${i}]=${v} lệch với thời điểm bắt đầu thực của cảnh ${i + 1} (${this.starts[i].toFixed(3)}s) — SCENES[].dur phải khớp SS`); });
      if (!P.audioPlan && typeof this.proj.score !== 'function') add(errors, 'Thiếu hàm score(K) cho nhạc nền + SFX');
    if (errors.length) return { ok: false, errors, warns };
    /* vẽ thử với ctx có giám sát NaN/Infinity */
    const real = this._c(), seen = {}, bad = (m, extra) => { const k = m + '@' + (this._curScene || 0); seen[k] = (seen[k] || 0) + 1; if (seen[k] === 1) add(errors, `Cảnh ${this._curScene}: ${m}${extra || ''}`); };
    const CHK = new Set(['moveTo', 'lineTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'fillRect', 'strokeRect', 'clearRect', 'translate', 'scale', 'rotate', 'fillText', 'strokeText', 'quadraticCurveTo', 'bezierCurveTo', 'createRadialGradient', 'createLinearGradient', 'transform']);
    /* NaN mà không có số dòng thì model sửa "mù": thiếu một thuộc tính trong object (VD đọc o.y
       trong khi mảng khai báo chỉ có x) lặp qua vài vòng repair vẫn không tìm ra chỗ nào. */
    const where = () => { const m = /project\.js:(\d+)/.exec(mapStack(new Error().stack)); return m ? ' · project.js:' + m[1] : ''; };
    /* Đo hộp chữ THEO TỪNG KHUNG HÌNH lấy mẫu (mỗi 0.5 s) để bắt ba lỗi bố cục: chữ đè chữ,
       chữ nằm ngoài khung, và chữ của cảnh bị dải phụ đề che. Code cảnh vẽ chữ qua helper R.txt
       của chính runtime nên KHÔNG lọc theo file gọi — chỉ phân loại: phụ đề (_captions) ghi riêng
       để so với chữ cảnh, còn HUD/wipe/màn hình lỗi bỏ qua. */
    const frames = []; let collect = false, cur = null, curT = 0;
    /* Bộ đếm lời gọi vẽ chữ TRONG MỘT khung hình: máy đo điểm ảnh (đợt 5) cần vẽ lại đúng khung đó mà
       TẮT đi đúng MỘT nhãn, nên nhãn phải mang số thứ tự của nó chứ không mang nội dung — hai nhãn cùng
       chữ ("90" xuất hiện hai lần) thì so chuỗi là nhầm. skipSet = tập số thứ tự bị tắt trong lượt vẽ. */
    let textCall = 0, skipSet = null, pending = null, pathPts = [];
    const noteText = (t, a, ci, style) => {
      if (!collect || !cur) return;
      const layer = R.__layer || '';
      if (layer === 'hud' || layer === 'fx') return;
      const bag = layer === 'cap' ? cur.cap : cur.text;
      if (bag.length > 80) return;
      const st = (new Error().stack || '').split('\n');
      const str = String(a[0] == null ? '' : a[0]).trim(); if (!str) return;
      const sz = +(/(\d+(?:\.\d+)?)px/.exec(String(t.font || '')) || [0, 16])[1];
      const w = (t.measureText ? t.measureText(str).width : str.length * sz * .58);
      const al = t.textAlign || 'left', bl = t.textBaseline || 'alphabetic';
      const x0 = al === 'center' ? -w / 2 : (al === 'right' || al === 'end') ? -w : 0;
      const y0 = (bl === 'top' || bl === 'hanging') ? 0 : bl === 'middle' ? -sz / 2 : bl === 'bottom' ? -sz : -sz * .8;
      const m = t.getTransform ? t.getTransform() : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      const X = +a[1], Y = +a[2], tf = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
      const pts = [[X + x0, Y + y0], [X + x0 + w, Y + y0], [X + x0, Y + y0 + sz], [X + x0 + w, Y + y0 + sz]].map(p => tf(p[0], p[1]));
      /* frame của code cảnh hiện ra dạng <anonymous>:DÒNG (new Function) — mapStack chỉ đọc 4 dòng
         đầu nên không tới được, tự quy đổi ở đây: 3 dòng Chrome thêm cho new Function + with(__rt).
         Lấy HAI frame: code mẫu vẽ chữ qua helper dùng chung, nên frame ngoài cùng chỉ ra dòng của
         helper (sửa ở đó là đổi mọi cảnh) — frame kế là nơi CẢNH gọi, chỗ sửa thật sự. Build 150604:
         model trả "không có gì để sửa" khi warn chỉ ghi project.js:66 (dòng helper). */
      const fr = st.map(l => /<anonymous>:(\d+)/.exec(l)).filter(Boolean).slice(0, 2).map(x => 'project.js:' + Math.max(1, +x[1] - 3));
      const ga = Number(t.globalAlpha);   // KHÔNG dùng `|| 1`: alpha 0 (chữ đã mờ hẳn) sẽ bị tính là chữ đặc
      bag.push({ sc: this._curScene, t: curT, ci, alpha: Number.isFinite(ga) ? ga : 1, s: str.slice(0, 22), full: str.slice(0, 180), col: String(style || ''), at: fr.length ? fr.join(' ← gọi từ ') : 'project.js',
        x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1])) });
    };
    /* KHUNG TRỐNG (P2) — hộp có VIỀN mà ruột không có nội dung. Lớp lỗi này KHÔNG do máy nghĩ ra: critic
       thị giác (P1) gọi tên nó trên 3 build thật mà validator `lawLeft = 0` (ruột trơn, chỉ có nhãn đầu
       khung). Chỉ đo hộp vẽ bằng strokeRect: thẻ màu phẳng có chủ đích (swatch bảng màu, nền gradient)
       không bị kết tội, còn "khung MỤC TIÊU CỦA DỰ ÁN:" viền tím ruột trơn thì có. */
    const boxAt = () => {
      const fr = (new Error().stack || '').split('\n').map(l => /<anonymous>:(\d+)/.exec(l)).filter(Boolean).slice(1, 3)
        .map(x => 'project.js:' + Math.max(1, +x[1] - 3));
      return fr.length ? fr.join(' ← gọi từ ') : 'project.js';
    };
    const noteBox = (t, a, pre) => {
      if (!collect || !cur || R.__layer === 'geometry') return;
      const layer = R.__layer || '';
      if (layer === 'hud' || layer === 'fx' || layer === 'cap') return;
      const [x, y, w, h] = a.map(Number);
      if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return;
      if (Number(t.globalAlpha) < .5) return;
      const cv = real.canvas;
      const m = t.getTransform ? t.getTransform() : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      const tf = pre ? (px2, py) => [px2, py] : (px2, py) => [m.a * px2 + m.c * py + m.e, m.b * px2 + m.d * py + m.f];
      const pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(p => tf(p[0], p[1]));
      const b = { x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1])) };
      const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
      /* Chỉ đo THẺ: 4%–60% diện tích khung VÀ cạnh ngắn ≥ 10% cạnh ngắn của canvas. Điều kiện thứ hai
         cắt lớp dương giả đo trên build thật 133228: hai "khung" 872×35px mà máy báo trống trơn hoá ra
         là ĐƯỜNG KẼ/THANH TIẾN ĐỘ vẽ bằng strokeRect — kẻ dọc 35px thì ruột luôn trơn, đó là thiết kế. */
      const frac = bw * bh / (cv.width * cv.height);
      if (frac < .04 || frac > .6 || Math.min(bw, bh) < .1 * Math.min(cv.width, cv.height) || cur.rects.length > 40) return;
      b.at = boxAt(); cur.rects.push(b);
      /* P5: dem THE THU CONG — dung dinh nghia 'the' cua chinh noteBox (hop 4%-60% dien tich khung,
         canh ngan >= 10% canh ngan canvas) nen duong ke / hat trang tri khong bi tinh. Hop sinh ra tu
         khuon mau (PRIM_DEPTH > 0) bi loai: R.card ve hop cua no thi khong con la 'tu viet' nua. */
      if (!PRIM_DEPTH) cur.hand++;
    };
    const px = new Proxy(real, {
      get(t, p) { const v = t[p]; if (typeof v !== 'function') return v; return (...a) => { if (CHK.has(p)) for (const x of a) if (typeof x === 'number' && !Number.isFinite(x)) bad(`ctx.${p}() nhận giá trị ${x} (NaN/Infinity)`, ` — args: ${a.map(n => (typeof n === 'number' ? +n.toFixed(2) : typeof n)).join(', ')}${where()}`);if (p === 'fillText' || p === 'strokeText') { const ci = textCall++; if (skipSet && skipSet.has(ci)) return undefined; noteText(t, a, ci, p === 'strokeText' ? t.strokeStyle : t.fillStyle); } else if (p === 'strokeRect' && collect) noteBox(t, a); else if ((p === 'rect' || p === 'roundRect') && collect) pending = a.slice(0, 4); else if ((p === 'moveTo' || p === 'lineTo') && collect && pathPts.length < 200) pathPts.push(+a[0], +a[1]); else if (p === 'stroke') { if (collect) { if (pending) noteBox(t, pending); else if (pathPts.length >= 8) { const m2 = t.getTransform ? t.getTransform() : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; const P = []; for (let q = 0; q < pathPts.length; q += 2) P.push([m2.a * pathPts[q] + m2.c * pathPts[q + 1] + m2.e, m2.b * pathPts[q] + m2.d * pathPts[q + 1] + m2.f]); noteBox(t, [Math.min(...P.map(z => z[0])), Math.min(...P.map(z => z[1])), Math.max(...P.map(z => z[0])) - Math.min(...P.map(z => z[0])), Math.max(...P.map(z => z[1])) - Math.min(...P.map(z => z[1]))], true); } pathPts = []; } pending = null; } else if (p === 'beginPath') { pending = null; pathPts = []; } return v.apply(t, a); }; },
      set(t, p, v) { if ((typeof v === 'number' && !Number.isFinite(v)) || (p === 'font' && /NaN|Infinity/.test(v))) bad(`ctx.${p} = ${v}`, where()); t[p] = v; return true; },
    });
    this._seen = new Set();
    /* Bước lấy mẫu thưa dần cho video dài: mỗi khung validate = cả loạt draw lại (máy đo điểm ảnh
       Đợt 5 vẽ tới 5 lần/frame). 180 s mà giữ .25s là 720 khung ≈ 3.6k lần vẽ. */
    const sampleStep = (total) => (total <= 60 ? .25 : total <= 120 ? .5 : .75);
    const step = sampleStep(this.total);
    /* Chuỗi "lượng chuyển động" lấy từ chính các khung đã vẽ (ảnh 64×36, hiệu tuyệt đối trung bình) —
       dùng để ĐO xem hình có thở theo giọng không (đợt 4), không tốn thêm lần vẽ nào. */
    const motionSeries = []; let prevThumb = null;
    const thumb = document.createElement('canvas'); thumb.width = 64; thumb.height = 36;
    const tctx = thumb.getContext('2d', { willReadFrequently: true });
    const snapMotion = T => {
      try {
        tctx.drawImage(real.canvas, 0, 0, 64, 36);
        const d = tctx.getImageData(0, 0, 64, 36).data;
        if (prevThumb) { let diff = 0; for (let p = 0; p < d.length; p += 4) diff += Math.abs(d[p] - prevThumb[p]) + Math.abs(d[p + 1] - prevThumb[p + 1]) + Math.abs(d[p + 2] - prevThumb[p + 2]); motionSeries.push({ t: T, d: diff / (d.length / 4) / 3 }); }
        prevThumb = Uint8Array.prototype.slice.call(d, 0, d.length);
      } catch (_) { /* canvas có thể chưa sẵn sàng — bỏ qua phép đo, không chặn validate */ }
    };
    const clockScenes = new Set(), beatScenes = new Set(), camScenes = new Set();
    /* Ruột hộp = vùng trong, lùi vào 12% cạnh ngắn (tối thiểu 6px) để nét viền không tự tính là mực.
       "Có mực" = pixel lệch khỏi MÀU SỐ ĐÔNG của chính ruột hộp quá 24 — lấy màu nền riêng của hộp chứ
       không phải màu nền cảnh, vì thẻ trắng trên nền tối vẫn là thẻ trống nếu ruột trơn. */
    const EMPTY_INK = .02, EMPTY_DWELL = 2, empties = new Map();
    const boxProbe = f => {
      const cv = real.canvas;
      for (const b of f.rects) {
        const bw = b.x1 - b.x0, bh = b.y1 - b.y0, inset = Math.max(6, Math.round(Math.min(bw, bh) * .12));
        const x = Math.round(b.x0 + inset), y = Math.round(b.y0 + inset), w = Math.round(bw - inset * 2), h = Math.round(bh - inset * 2);
        if (w < 12 || h < 12 || x < 0 || y < 0 || x + w > cv.width || y + h > cv.height) continue;
        const hasText = f.text.some(t => t.alpha >= .5 && (t.x0 + t.x1) / 2 > b.x0 && (t.x0 + t.x1) / 2 < b.x1 && (t.y0 + t.y1) / 2 > b.y0 && (t.y0 + t.y1) / 2 < b.y1);
        let d; try { d = real.getImageData(x, y, w, h).data; } catch (_) { return; }
        const n = w * h, lum = new Float32Array(n), hist = new Uint32Array(32);
        for (let q = 0, p = 0; q < n; q++, p += 4) { const l = (d[p] + d[p + 1] + d[p + 2]) / 3; lum[q] = l; hist[Math.min(31, (l / 8) | 0)]++; }
        let bin = 0, run = 0; for (let i = 0; i < 32; i++) if (hist[i] > run) { run = hist[i]; bin = i; }
        const ref = bin * 8 + 4; let ink = 0;
        for (let q = 0; q < n; q++) if (Math.abs(lum[q] - ref) > 24) ink++;
        const frac = ink / n;
        const key = f.sc + '|' + Math.round(b.x0 / 6) + ',' + Math.round(b.y0 / 6) + ',' + Math.round(bw / 6) + 'x' + Math.round(bh / 6);
        const r = empties.get(key) || { n: 0, e: 0, b, sc: f.sc, frac: 1, text: 0 };
        r.n++; r.text += hasText ? 1 : 0; if (!hasText && frac < EMPTY_INK) r.e++;
        if (frac < r.frac) { r.frac = frac; r.t = f.t; }
        empties.set(key, r);
      }
    };
    /* HỞ NỀN (báo cáo thiết kế 182836 mục 3): dải ĐEN tuyệt đối chạy dọc mép, nối tiếp từ cạnh vào —
       nghĩa là ở đó chẳng có gì được vẽ, tức nền đã bị camera kéo lùi ra khỏi khung. Canvas phát của player
       OPAQUE (alpha:false) nên clearRect cho màu ĐEN chứ không trong suốt: đen = lỗ hổng thật.
       Bản so sánh "màu mép khác màu nền khai qua bg() ≥ 40" đã đo trên project thật 150604/172118 và DƯƠNG
       GIẢ: 18 cảnh báo mỗi project, toàn pixel gradient hợp lệ (17,28,36) hoặc nền giấy (255,243,214); chiều
       âm tính (nền vẽ TRONG cam(), pan ±14U + xoay 7°, overscan phải phủ) cũng bắn. Nên chuẩn đổi sang màu
       TUYỆT ĐỐI: mép gần đen (max kênh < 12) và dải đen đó sâu ≥ 12 px. Cảnh tự khai nền gần đen thì phép
       đo vô nghĩa → cổng im, không đoán. */
    const GAP_MIN = 12, GAP_DEPTH = 48, BLACK = 12, gaps = new Map();
    const rgb = (d, k) => [d[k * 4], d[k * 4 + 1], d[k * 4 + 2]];
    const isBlack = a => Math.max(a[0], a[1], a[2]) < BLACK;
    const edgeProbe = (sc, T, dur) => {
      /* T là giờ TUYỆT ĐỐI còn dur là độ dài CỤC BỘ của cảnh — phải hiệu mới ra vị trí trong cảnh.
         Bản so trực tiếp T với dur khiến mọi cảnh sau cảnh 1 bị nhảy (T > dur ngay từ khung đầu),
         tức cổng chỉ quét được cảnh 1 trong khi báo cáo 182836 kêu đúng ở cảnh 5–7. */
      const rel = T - this.starts[sc - 1];
      if (rel < .2 || rel > dur - .2) return;
      const ref = R.__bg; if (!ref || isBlack(ref)) return;
      const cv = real.canvas, W = cv.width, H = cv.height, D = Math.min(GAP_DEPTH, Math.floor(Math.min(W, H) / 4));
      const strips = [['TRÁI', 0, 0, D, H, 'v', 1], ['PHẢI', W - D, 0, D, H, 'v', -1], ['TRÊN', 0, 0, W, D, 'h', 1], ['DƯỚI', 0, H - D, W, D, 'h', -1]];
      for (const [side, sx, sy, sw, sh, axis, step] of strips) {
        let d; try { d = real.getImageData(sx, sy, sw, sh).data; } catch (_) { return; }
        const stride = sw, along = axis === 'h' ? sw : sh;
        const at = (i, k) => rgb(d, axis === 'h' ? k * stride + i : i * stride + k);   // i: dọc theo mép, k: sâu từ mép vào
        let best = 0, iWorst = -1;
        for (let i = 0; i < along; i += 4) {
          if (!isBlack(at(i, step > 0 ? 0 : D - 1))) continue;   // mép có màu = nền phủ tới cạnh
          let dep = 0;
          for (let k = 0; k < D; k++) {
            if (isBlack(at(i, step > 0 ? k : D - 1 - k))) dep++; else break;
          }
          if (dep > best) { best = dep; iWorst = i; }
        }
        const key = sc + '|' + side;
        if (best >= GAP_MIN && !(gaps.get(key) > best)) {
          gaps.set(key, best); gaps.set(key + '|t', +rel.toFixed(2));
          gaps.set(key + '|bg', ref.join(','));
          // màu ĐẦU TIÊN KHÔNG ĐEN tính từ mép vào = chỗ nội dung thật bắt đầu, vòng sửa biết hở tới đâu
          gaps.set(key + '|c', iWorst < 0 ? '0,0,0' : at(iWorst, step > 0 ? best : D - 1 - best).join(','));
        }
      }
    };
    const beatCov = {};   // cảnh → phần thời lượng cảnh có nguồn nhịp TỐC ĐỘ PHÁCH (R.pulse)
    for (let i = 0; i < S.length; i++) {
      const sp = BEAT_SPAN; sp.k0 = sp.b0 = Infinity; sp.k1 = sp.b1 = -Infinity;
      this._curScene = i + 1; const n = Math.max(2, Math.ceil(S[i].dur / step)), useBefore = CLOCK_USE.n, beatBefore = BEAT_USE.n, camBefore = CAM_USE.n;
      for (let k = 0; k <= n; k++) {
        const T = this.starts[i] + Math.min(S[i].dur - .01, k * step);
        collect = k % 2 === 0;   // lấy mẫu mỗi 0.5 s — đủ bắt bố cục sai mà không chậm vòng kiểm tra
        if (collect) { cur = { text: [], cap: [], rects: [], hand: 0, t: T, sc: i + 1 }; curT = T; frames.push(cur); }
        textCall = 0; pending = null; pathPts = [];   // mỗi khung hình đánh số lại lời gọi vẽ chữ (mask điểm ảnh dựa vào số này)
        try { await this.drawFrame(T, true, px); } catch (e) { add(errors, `Cảnh ${i + 1} lỗi ở t=${(T - this.starts[i]).toFixed(2)}s: ${e.message}\n${mapStack(e.stack)}`); break; }
        if (collect) { if (this._lastCaptionText) cur.capText = this._lastCaptionText; snapMotion(T); edgeProbe(i + 1, T, S[i].dur); boxProbe(cur); }
      }
      if (CLOCK_USE.n > useBefore) clockScenes.add(i + 1);
      if (BEAT_USE.n > beatBefore) beatScenes.add(i + 1);
      if (CAM_USE.n > camBefore) camScenes.add(i + 1);
      const cov = key => (sp[key + '1'] === -Infinity ? 0 : +Math.min(1, (sp[key + '1'] - sp[key + '0']) / Math.max(.001, S[i].dur)).toFixed(2));
      beatCov[i + 1] = { kick: cov('k'), bar: cov('b') };
    }
    /* Một dòng cho mỗi (cảnh, mép) — giữ số đo px và giây để vòng sửa luật biết nhìn chỗ nào.
       gaps còn mang các khóa phụ (|t, |bg, |c) cạnh khóa chính, phải lọc theo SỐ THÀNH PHẦN chứ không
       theo đuôi: bản lọc "|t" thôi emit ra ba dòng cho một chỗ hở (dòng độ sâu, dòng màu nền, dòng màu mép). */
    let nGap = 0;
    const gapKeys = [...gaps.keys()].filter(k => k.split('|').length === 2);
    for (const k of gapKeys) {
      if (nGap++ >= 3) { add(warns, `Còn ${gapKeys.length - 3} chỗ hở nền khác (gom lại, xem contact sheet)`); break; }
      const [sc, side] = k.split('|');
      add(warns, `Cảnh ${sc}: HỞ NỀN ở mép ${side} — ${gaps.get(k)} px tính từ cạnh vào KHÔNG có gì được vẽ (đen tuyệt đối; nội dung kế tiếp là rgb(${gaps.get(k + '|c')}), nền cảnh rgb(${gaps.get(k + '|bg')}), đo ở t=${gaps.get(k + '|t')}s). Nền phải phủ kín khung ở MỌI vị trí camera: gọi bg()/fillRect(0,0,W,H) NGOÀI cam(), hoặc nếu tự viết translate/scale thì bỏ, dùng cam() (nó đã tự overscan + kẹp pan).`);
    }
    /* ĐỢT 4 — "hình thở theo giọng" đo được chưa? Tương quan Pearson giữa lượng đổi khung (lấy mẫu 0,5 s)
       và envelope RMS của lời đọc đã đo trên build thật 150604 (6 cảnh, 30 s):
         baseline code không dùng R.energy  corr = -0.054
         chèn phần tử chạy theo energy(now) corr = -0.053   ← thêm thật, calls = 1704
         chèn đúng phần tử đó với biên độ CỐ ĐỊNH corr = -0.055
       Ba số gần như một: chuyển động toàn khung bị cắt cảnh và các lớp khác chi phối, nên corr KHÔNG phân
       biệt được hình theo giọng với hình đập bừa. Nó chỉ là số chẩn đoán — CẤM đặt ngưỡng cổng trên nó.
       Cổng vì vậy chỉ giữ điều kiện NHỊ PHÂN (code không gọi R.energy lần nào) + ghi calls để đối chiếu.
       PHẢI chốt số lời gọi của CODE trước khi bộ đo tự gọi R.energy: không thì chính phép đo nâng
       ENERGY_USE lên ~1.7k lượt, cổng "code không gọi R.energy" không bao giờ bắn (selftest bắt được). */
    const codeCalls = ENERGY_USE.n;
    let energyCorr = null;
    if (motionSeries.length > 10) {
      const md = motionSeries.map(p => p.d), en = motionSeries.map(p => R.energy(p.t));
      const av = a => a.reduce((x, y) => x + y, 0) / a.length;
      const am = av(md), ae = av(en); let sxy = 0, sxx = 0, syy = 0;
      for (let i = 0; i < md.length; i++) { const dx = md[i] - am, de = en[i] - ae; sxy += dx * de; sxx += dx * dx; syy += de * de; }
      if (sxx > 1e-9 && syy > 1e-9) energyCorr = +(sxy / Math.sqrt(sxx * syy)).toFixed(3);
    }
    if (!(P.motion?.version >= 2) && this.energy && codeCalls === 0 && S.length >= 3) add(warns, `Giọng đọc có envelope (energy.json, ${this.energy.v.length} điểm) nhưng code cảnh KHÔNG gọi R.energy lần nào — hình đang đập theo nhạc chứ không theo lời; cho nền hoặc nhãn chính nhún nhẹ theo R.energy(R.now) ở vài cảnh.`);
    collect = false; cur = null; R.ctx = real;
    /* Đồng hồ vần có thật mà code không dùng = video vẫn dán chữ theo cả câu, tính năng coi như chưa
       ship. Đếm THEO CẢNH chứ không theo tổng lời gọi: bản build thật đầu tiên qua cổng "≥1 lời gọi"
       bằng một cảnh gọi 2 lần cho nhãn "NGHE LẠI?" — tức là hầu như không dùng. warn (không chặn PASS). */
    const timed = ((this.timeline && this.timeline.vo) || []).filter(v => v.syl && v.syl.length).length;
    const need = Math.max(1, Math.ceil(S.length / 2));
    if (!(P.motion?.version >= 2) && timed && clockScenes.size < need) add(warns, `Đồng hồ vần có sẵn cho ${timed} câu nhưng chỉ ${clockScenes.size}/${S.length} cảnh chạm R.ns/R.st/R.sp (cần ≥ ${need}) — mỗi cảnh có on gồm nhiều nhóm chữ phải bật từng nhóm theo R.sp(i, j/n), SFX theo SS[VO[i].s] + R.sp(...) (xem runtime-api "Đồng hồ vần")`);
    /* Cổng SR1 đo ĐỘ PHỦ pulse ("≥ một nửa số cảnh chạm R.pulse") đã phản tác dụng: build thật
       20261010-134556 qua cổng bằng cách gắn pulse vào MỌI cảnh ở MỌI beat (~100% phản ứng), trong khi
       bộ luật chống beat-spam đặt trần ~30%. Nên ở đây không đo độ phủ NỮA — đo đúng cái luật CẤM:
       quá tải điểm nhấn, không khoảng thở, và camera không được dùng. beatScenes vẫn trả về để đối
       chiếu trước/sau trên build thật, nhưng không báo.
       13/10: cái cổng chết đó để lại đúng thứ nó đáng ra chặn — một video mà nội dung rung 2,13 lần mỗi
       giây. Ở dưới đo lại bằng TẦN SỐ (ai gọi R.pulse suốt cả cảnh), không phải bằng "có gọi hay không",
       nên beat-spam kiểu 134556 không lách được: chính nó mới là thứ bị báo. */
    const kickHz = 1 / R.bt();
    const loud = Object.keys(beatCov).filter(i => beatCov[i].kick >= .6).map(Number);
    /* CỐ Ý KHÔNG nằm trong QUALITY_LAW (src/agent.mjs): thêm một luật chặn ship là thêm một vòng tự sửa
       đốt token (đo 13/10: mỗi lượt viết lại kịch bản ~40–90k token), trong khi "đập bao nhiêu là đủ"
       là chuyện thị giác người xem quyết. Số đo vẫn vào meta + baseline để đối chiếu trước/sau. */
    if (loud.length) add(warns, `Nhịp đập ${kickHz.toFixed(2)} Hz: cảnh ${loud.join(', ')} gắn R.pulse (MỖI PHÁCH) suốt ${loud.map(i => Math.round(beatCov[i].kick * 100) + '%').join('/')} thời lượng — nội dung rung liên tục là thứ người xem thấy chóng mặt; đổi nhịp tim của cảnh về R.downPulse(3) (đầu Ô NHỊP = ${(kickHz / 4).toFixed(2)} Hz, thưa gấp 4 lần), chỉ giữ R.pulse cho ≤ 1/3 cảnh hoặc cho phần tử phụ biên độ nhỏ`);
    const hits = [...HIT_LOG.values()];
    const absOf = h => (this.starts[(h.scene || 1) - 1] ?? 0) + h.at;
    if (!(P.motion?.version >= 2) && camScenes.size < need) add(warns, `Camera điện ảnh có sẵn (R.cam) nhưng chỉ ${camScenes.size}/${S.length} cảnh dùng (cần ≥ ${need}): cảnh cao trào push-in, hình tĩnh Ken Burns, chữ dài pan theo hướng đọc, cảnh cao trào push-in có trọng lượng — không có chuyển động dài nào thì video trôi như slideshow`);
    /* Ngưỡng "có dùng khuôn thật không" — CHOT BANG SO DO tren 10 build that moi nhat (12/10-11/10),
       chay validate cua chinh repo bang D:/tmp/p5-hand.mjs: so THE tu viet trong MỘT khung lay mau
       = 1,1,1,2,2,2,3,3,5,10 (median 2). Ngưỡng 5 = p80: nudge bắn trên 2/10 build cu, dung hai build
       day the nhat, khong nag 8 build con lai — do la ly do chon 5 chu khong phai 2. */
    const HAND_PRIM_MIN = 5;
    /* P5: "model có dùng khuôn không" phải là SỐ ĐO, không phải đồn đoán — khuôn không ai gọi thì coi
       như chưa ship. Đếm bằng CỠ HỘP, không đếm bằng regex trên nguồn: build 205618 vẽ chín thẻ
       bằng MỘT vòng for nên nguồn chỉ hiện một chữ, còn `cur.hand` (noteBox, đã trừ PRIM_DEPTH) thấy
       đủ chín. CHẨN ĐOÁN, không chặn ship — cùng lý do với P4: một luật nag 10/10 build thì bị tắt. */
    const handMax = frames.reduce((m, f) => Math.max(m, f.hand || 0), 0);
    if (PRIM.scenes.size === 0 && handMax >= HAND_PRIM_MIN) add(warns, `Khuôn vẽ sẵn (R.card/R.stat/R.bars/R.code) KHÔNG cảnh nào dùng, trong khi code tự vẽ ${handMax} THẺ (hộp cỡ thẻ) trong MỘT khung hình — chỗ tự viết là nơi 58 build cũ sinh 55 lỗi cú pháp + 23 lần NaN; gọi R.card({x,y,w,h,p,title,body}) / R.stat({v,p,unit,label}) / R.bars({data,p}) / R.code({lines,p}) rồi đặt tiếp theo hộp mà khuôn trả về`);
    /* Ngân sách nhấn PHẢI theo giây, không theo bậc thang hai mức (≤30 / >30): build 180 s mà
       trần vẫn 6 cú level ≥3 thì cao trào bị chia đều = không còn cao trào. 30 s giữ nguyên sàn cũ. */
    const hitBudget = (total) => ({ maxL5: total <= 30 ? 1 : Math.min(4, Math.ceil(total / 75)), maxBig: total <= 30 ? 3 : Math.max(6, Math.round(total / 12)) });
    const { maxL5, maxBig } = hitBudget(this.total);
    const nL5 = hits.filter(h => h.level >= 5).length, nBig = hits.filter(h => h.level >= 3).length;
    if (nL5 > maxL5) add(warns, `Ngân sách nhấn: ${nL5} cú level 5 cho video ${this.total.toFixed(0)}s (trần ${maxL5}) — cao trào phải hiếm; hạ level hoặc bỏ, hết ngân sách thì bỏ chỗ khác`);
    else if (nBig > maxBig) add(warns, `Ngân sách nhấn: ${nBig} cú level ≥3 (trần ${maxBig} cho video ${this.total.toFixed(0)}s) — chỗ nào cũng đập thì không còn điểm nhấn nào`);
    const bigScenes = new Set(hits.filter(h => h.level >= 3).map(h => h.scene));
    if (S.length >= 3 && bigScenes.size >= S.length) add(warns, `Cả ${S.length} cảnh đều có cú đập level ≥3 — không cảnh nào để thở; chừa ≥1 cảnh chỉ có chuyển động nhẹ (luật: thưa trước cú đập, lắng sau cú đập)`);
    const flashT = hits.filter(h => h.level >= 3).map(absOf).sort((a, b) => a - b);
    for (let i = 0; i < flashT.length; i++) { let j = i; while (j < flashT.length && flashT[j] - flashT[i] <= 1) j++; if (j - i > 3) { add(warns, `An toàn nhạy sáng: ${j - i} cú đập có flash trong cùng 1 giây (từ ${flashT[i].toFixed(1)}s) — trần 3 flash/giây`); break; } }
    if (Array.isArray(P.intensity)) for (const h of hits) if (h.level >= 5 && (+P.intensity[h.scene - 1] || 0) < .8) { add(warns, `Thứ bậc: cú level 5 đặt ở cảnh ${h.scene} trong khi cảnh đó khai intensity ${P.intensity[h.scene - 1]} (<.8) — dồn cú mạnh nhất cho cảnh cao trào, hoặc hạ xuống level 3`); break; }
    /* Hai phép đo bố cục chạy được bằng chứng cứ:
       · chữ của cảnh nằm TRỌN ngoài khung = vô hình
       · chữ của cảnh bị DẢI PHỤ ĐỀ của runtime che: pill phụ đề ĐẶC và vẽ SAU nên giao nhau là che
         thật, không phải nghi vấn thẩm mỹ. Ngưỡng 25% hộp chữ nhỏ nhất / alpha ≥ .75 / ≥ 2 khung —
         50% đã bỏ sót một vụ che nhìn thấy rõ trên project thật (nhãn "PROMPT → TOKEN → KHUNG" ở
         project 60 s, project.js:152).
       KHÔNG đo "chữ đè chữ" giữa hai chữ của cảnh bằng hình học hộp: chữ vẽ bằng R.txt/measureText
       dưới transform và phủ theo thứ tự vẽ nên hộp giao ≠ mắt nhìn thấy chồng — đã thử, sinh dương
       giả trên project thật. Muốn bắt loại đó phải so ở mức điểm ảnh. */
    const CW = this.canvas.width, CH = this.canvas.height;
    /* Chữ ngoài khung. Bản CR4 chỉ bắn khi hộp RƠI TRỌN ra ngoài (x1<=2 / x0>=CW-2), lý do chính đáng:
       chữ bay vào từ mép có hộp vượt biên là animation hợp lệ (đổi chuẩn là dương giả ngay trên project
       mẫu — 'A','C','D' cảnh 1 bị báo 191px). Nhưng chuẩn đó BỎ SÓT lỗi phổ biến hơn: build thật
       20261010-203844 cảnh 7 có "CTA / 07" thò 30px qua mép trái và "MUA NGAY" cụt 25px ở mép phải,
       đứng yên nguyên cảnh, cổng im lặng, video ship với chữ bị cắt.
       Chuẩn mới = phần hộp VƯỢT TỪNG MÉP (đo riêng TRÁI/PHẢI/TRÊN/DƯỚI, không cộng hai bên — chữ rộng
       gần đầy khung thừa cả trái lẫn phải thì phải kể mép nào nhiều hơn) + ĐỨNG YÊN TẠI CHỖ: dwell chỉ
       tính khi hộp không dời quá 2px giữa các khung lấy mẫu liên tiếp. Dwell một mình KHÔNG đủ — selftest
       bắt được: các chữ cái rơi từ trên xuống của mock vượt mép TRÊN 6 khung liên tiếp mà vẫn là animation. */
    const CLIP_MIN = 8, CLIP_STILL = 2;
    const CLIP_DWELL = Math.max(1, Math.round(.75 / step));   // ngưỡng ≠ 0.75 GIÂY, quy ra khung theo bước mẫu
    const out = new Map();
    for (const f of frames) for (const b of f.text) {
      if (b.alpha < .75) continue;                       // chữ đang mờ ra/vào: chưa phải bố cục thật
      const bw = b.x1 - b.x0, bh = b.y1 - b.y0; if (bw <= 0 || bh <= 0) continue;
      const cand = [[Math.max(0, -b.x0), 'TRÁI'], [Math.max(0, b.x1 - CW), 'PHẢI'],
        [Math.max(0, -b.y0), 'TRÊN'], [Math.max(0, b.y1 - CH), 'DƯỚI']].sort((x, y) => y[0] - x[0])[0];
      const over = cand[0]; if (over < CLIP_MIN) continue;
      const k = f.sc + '|' + b.s, prev = out.get(k);
      /* liên tiếp: hộp phải NGUYÊN VỊ TRÍ so với khung ngay trước, nếu không là chữ đang chạy */
      const n = prev && Math.abs(prev.b.x0 - b.x0) <= CLIP_STILL && Math.abs(prev.b.y0 - b.y0) <= CLIP_STILL ? prev.n + 1 : 1;
      const rec = { n, over: Math.round(over), edge: cand[1], gone: over >= (cand[1] === 'TRÁI' || cand[1] === 'PHẢI' ? bw : bh) - 1, b, t: f.t, sc: f.sc, box: Math.round(cand[1] === 'TRÁI' || cand[1] === 'PHẢI' ? bw : bh) };
      if (!prev || rec.n > prev.n || (rec.n === prev.n && rec.over > prev.over)) out.set(k, rec);
      else out.set(k, { ...prev, b, t: f.t });           // giữ kỷ lục dwell nhưng theo dõi vị trí mới nhất
    }
    let nOut = 0;
    for (const [, r] of [...out].filter(([, v]) => v.n >= CLIP_DWELL).sort((a, b) => b[1].over - a[1].over)) {
      if (nOut >= 3) break; nOut++;
      const scaleNote = (r.b.x1 > CW * 1.15 || r.b.y1 > CH * 1.15)
        ? ` — chú ý toạ độ vượt quá ${CW}×${CH} thường do gõ cứng pixel 1080×1920/1920×1080: đổi mọi toạ độ/kích thước sang tỉ lệ W*… và H*…`
        : '';
      add(warns, `Cảnh ${r.sc}: chữ "${r.b.s}" ${r.gone ? 'nằm ngoài khung HOÀN TOÀN (không một pixel nào được thấy)' : 'bị CẮT CỤT một phần'} — vượt mép ${r.edge} ${r.over}px / hộp ${r.box}px nằm ngoài khung, ĐỨNG YÊN ${r.n} khung liên tiếp, rõ nhất ở t≈${r.t.toFixed(2)}s (hộp ${Math.round(r.b.x0)},${Math.round(r.b.y0)}→${Math.round(r.b.x1)},${Math.round(r.b.y1)}, khung ${CW}×${CH}) tại ${r.b.at} — thu nhỏ bằng R.fit(nhãn, cỡ, ${(r.edge === 'TRÁI' || r.edge === 'PHẢI') ? 'W*0.86' : 'H*0.86'}) hoặc dời tâm chữ vào trong, đừng cắt chữ${scaleNote}`);
    }
    /* CHỮ ĐÈ CHỮ — máy đo ĐIỂM ẢNH. Bản hình học hộp (CR4) đã thử và BỎ vì dương giả: hộp glyph ≠ vùng
       chữ thực sự tô mực, và chữ vẽ theo transform nên hai hộp cắt nhau chưa chắc mắt thấy chồng.
       Phép đo: với MỖI nhãn, vẽ lại đúng khung hình đó mà TẮT mọi nhãn khác → hiệu số với khung "không
       chữ nào" = vết mực thật của riêng nhãn đó. Hai vết giao nhau = hai chữ tranh cùng điểm ảnh.
       (Bản "chỉ tắt một nhãn rồi so với khung đầy đủ" đã thử và loại: nhãn bị che HOÀN TOÀN thì tắt nó
       ảnh không đổi gì, diff rỗng — chết ngay ở ca mà nó sinh ra để bắt.)
       Loại: (a) cùng chuỗi + cùng chỗ — fillText rồi strokeText viền chữ, hoặc bóng đổ cố ý; (b) nhãn mờ.
       Chi phí: tối đa 1 khung/cảnh (khung nhiều chữ nhất), 4 nhãn, ~5 lần vẽ thêm/cảnh.
       Code cảnh CẤM Math.random (runtime-api.md:150) nên vẽ lại cùng t cho ra đúng một ảnh — điều kiện
       để phép so này hợp lệ. */
    const MASK_DIFF = 24, MASK_MIN = 40, MASK_RATIO = .15, MASK_CAP = 4;
    /* lumOf: độ sáng 0–255 của màu CSS mà code cảnh khai. '#abc' | '#aabbcc' | 'rgb()/rgba()' — ngoài ra
       (gradient, pattern, chuỗi lạ) trả null để cổng IM LẶNG, không đoán. */
    const lumOf = c => {
      const s = String(c || '').trim().toLowerCase();
      let m = /^#([0-9a-f]{3})$/.exec(s); if (m) return (parseInt(m[1][0], 16) * 17 * .299 + parseInt(m[1][1], 16) * 17 * .587 + parseInt(m[1][2], 16) * 17 * .114);
      m = /^#([0-9a-f]{6})$/.exec(s); if (m) { const v = parseInt(m[1], 16); return ((v >> 16) & 255) * .299 + ((v >> 8) & 255) * .587 + (v & 255) * .114; }
      m = /^rgba?\(([^)]+)\)$/.exec(s); if (m) { const [r, g, b] = m[1].split(',').map(x => parseFloat(x)); return [r, g, b].every(Number.isFinite) ? r * .299 + g * .587 + b * .114 : null; }
      return null;
    };
    const CONTRAST_D = 45, CONTRAST_FRAC = .7, lowContrast = [];
    collect = false;
    let nOv = 0;
    for (let i = 0; i < S.length && nOv < 3; i++) {
      const f = frames.filter(x => x.sc === i + 1 && x.text.filter(b => b.alpha >= .75).length >= 2)
        .sort((a, b) => b.text.length - a.text.length)[0];
      if (!f) continue;
      const W = CW, H = CH, N = W * H;
      /* 4 chữ LỚN NHẤT, không phải 4 chữ đầu: vòng lặp đo tốn 1 lần vẽ/nhãn nên phải cap, mà chữ nhỏ
         thì đè nhau ít bị chú ý hơn; chọn theo diện tích hộp để nhãn to luôn được đo. */
      // A collapsed/out-of-frame box cannot contribute visible glyph pixels. Including it
      // makes unrelated canvas differences look like text overlap (e.g. a 0×0 label).
      const picked = f.text.filter(b => b.alpha >= .75 && Math.round(b.x1) > Math.round(b.x0) && Math.round(b.y1) > Math.round(b.y0)
        && b.x1 > 0 && b.y1 > 0 && b.x0 < W && b.y0 < H)
        .sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, MASK_CAP), all = new Set(f.text.map(b => b.ci));
      await this.drawFrame(f.t,true);
      const draw = skip => { skipSet = skip; textCall = 0; try { this.drawAt(f.t, true, px); } catch (_) { skipSet = null; return false; } skipSet = null; return true; };
      /* Khung nền PHẢI được vẽ lại: canvas lúc này đang giữ khung CUỐI của cảnh cuối trong vòng lấy mẫu,
         lấy nó làm base thì hiệu số = hai khung khác nhau và mọi cặp đều bị báo 100% (đo thật 203844). */
      if (!draw(all)) continue;
      let blank; try { blank = real.getImageData(0, 0, W, H).data; } catch (_) { break; }
      /* CHỮ ĐÈ ĐỒ HOẠ / CHỮ CHÌM NỀN — dùng luôn khung "tắt hết chữ" ở trên nên KHÔNG tốn lần vẽ nào
         thêm: so độ sáng màu chữ với ĐÚNG những pixel nằm dưới hộp chữ. Ngưỡng đặt cao (70% diện tích hộp
         chênh dưới 45 độ sáng) vì hộp glyph rộng hơn chữ thật — chữ có descender/vary vẫn còn 30% "thoát".
         sd (cấu trúc bên dưới) chỉ là bằng chứng in ra: đè lên biểu đồ hay chìm trên nền trơn đều vô dụng
         như nhau với người xem, nên cả hai đều bắn. */
      for (const L of f.text) {
        if (L.alpha < .75) continue;
        const tc = lumOf(L.col); if (tc === null) continue;
        const x = Math.max(0, Math.round(L.x0)), y = Math.max(0, Math.round(L.y0));
        const w = Math.min(W - x, Math.round(L.x1 - L.x0)), h = Math.min(H - y, Math.round(L.y1 - L.y0));
        if (w < 8 || h < 8 || w * h < N * .0015) continue;
        let sum = 0, sum2 = 0, low = 0, n2 = 0;
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
          const p = (yy * W + xx) * 4, lu = (blank[p] + blank[p + 1] + blank[p + 2]) / 3;
          sum += lu; sum2 += lu * lu; n2++; if (Math.abs(lu - tc) < CONTRAST_D) low++;
        }
        if (!n2) continue;
        const mean = sum / n2, sd = Math.sqrt(Math.max(0, sum2 / n2 - mean * mean));
        /* Nhãn nằm TRONG dải phụ đề của runtime là việc của cổng "bị dải phụ đề che" (đã có, và nó đưa
           ra số đo dời chỗ đúng hơn). Ở đây bỏ để không báo hai lần một chỗ — cũng là cách code mẫu
           (tự vẽ cap() chồng lên phụ đề runtime) không bị cổng này kết tội. */
        const inPill = f.cap.some(C => {
          const iw = Math.max(0, Math.min(L.x1, C.x1) - Math.max(L.x0, C.x0)), ih = Math.max(0, Math.min(L.y1, C.y1) - Math.max(L.y0, C.y0));
          return iw * ih >= .6 * (L.x1 - L.x0) * (L.y1 - L.y0);
        });
        if (inPill) continue;
        if (low / n2 >= CONTRAST_FRAC) lowContrast.push({ sc: i + 1, L, frac: low / n2, sd: Math.round(sd), tc: Math.round(tc), bg: Math.round(mean) });
      }
      const masks = [];
      for (const L of picked) {
        const only = new Set(all); only.delete(L.ci);
        if (!draw(only)) break;
        let d; try { d = real.getImageData(0, 0, W, H).data; } catch (_) { break; }
        const m = new Uint8Array(N); let n = 0;
        for (let q = 0, p = 0; p < d.length; p += 4, q++) {
          if (Math.abs(d[p] - blank[p]) > MASK_DIFF || Math.abs(d[p + 1] - blank[p + 1]) > MASK_DIFF || Math.abs(d[p + 2] - blank[p + 2]) > MASK_DIFF) { m[q] = 1; n++; }
        }
        if (n) masks.push({ L, m, n });
      }
      draw(null);   // khôi phục khung hình bình thường cho các phép đo sau
      for (let x = 0; x < masks.length && nOv < 3; x++) for (let y = x + 1; y < masks.length && nOv < 3; y++) {
        const A = masks[x], B = masks[y];
        if (A.L.s === B.L.s && Math.abs(A.L.x0 - B.L.x0) < 8 && Math.abs(A.L.y0 - B.L.y0) < 8) continue;
        let inter = 0; for (let q = 0; q < N; q++) if (A.m[q] && B.m[q]) inter++;
        const small = Math.min(A.n, B.n);
        if (inter < MASK_MIN || inter / small < MASK_RATIO) continue;
        nOv++;
        const ovFrac = inter / small;
        const severeOv = ovFrac >= 0.25 && inter >= 60;
        add(severeOv ? errors : warns, `Cảnh ${i + 1}: hai chữ ĐÈ NHAU (đo điểm ảnh) — "${A.L.s}" tại ${A.L.at} và "${B.L.s}" tại ${B.L.at} cùng tô lên ${inter} px (= ${Math.round(ovFrac * 100)}% vết mực của chữ nhỏ hơn) ở t≈${f.t.toFixed(2)}s; hộp A ${Math.round(A.L.x0)},${Math.round(A.L.y0)}→${Math.round(A.L.x1)},${Math.round(A.L.y1)} · hộp B ${Math.round(B.L.x0)},${Math.round(B.L.y0)}→${Math.round(B.L.x1)},${Math.round(B.L.y1)} — dời một trong hai chữ ra theo R.H/R.W, hoặc bỏ hẳn một nhãn (giữ nguyên lời thoại)`);
      }
    }
    let nLow = 0;
    for (const r of lowContrast.sort((a, b) => b.frac - a.frac)) {
      if (nLow >= 3) break; nLow++;
      add(warns, `Cảnh ${r.sc}: chữ "${r.L.s}" ĐÈ ĐỒ HOẠ tại ${r.L.at} — ${Math.round(r.frac * 100)}% hộp chữ chênh dưới ${CONTRAST_D} độ sáng so với đúng thứ bên dưới (chữ ${r.L.col} = ${r.tc}, nền = ${r.bg}, cấu trúc ${r.sd}); t≈${(+r.L.t).toFixed(2)}s, hộp ${Math.round(r.L.x0)},${Math.round(r.L.y0)}→${Math.round(r.L.x1)},${Math.round(r.L.y1)} — đổi màu chữ cho tương phản, thêm plate đặc dưới nhãn, hoặc dời nhãn ra khỏi đồ hoạ (giữ nguyên lời thoại). Nếu đây là phụ đề TỰ VẼ thì xoá lệnh vẽ: runtime đã vẽ phụ đề.`);
    }
    const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
    const hit = (A, B) => {
      const iw = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), ih = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
      if (iw <= 0 || ih <= 0) return 0;
      return (iw * ih) / Math.max(1, Math.min(area(A), area(B)));
    };
    const onCap = new Map();
    for (let fi = 0; fi < frames.length; fi++) {
      const f = frames[fi], nf = frames[fi + 1];
      for (const A of f.text) {
        const caps = (nf && nf.cap.length) ? nf.cap : f.cap;
        for (const C of caps) {
          const h = hit(A, C); if (h <= .15) continue;
          const k = f.sc + '|' + A.s, r = onCap.get(k) || { n: 0, max: 0, A, t: f.t };
          r.n++; if (h > r.max) { r.max = h; r.A = A; r.t = f.t; r.C = C; }
          onCap.set(k, r);
        }
      }
    }
    let nCap = 0;
    for (const [k, r] of onCap) {
      if (r.n < 2 || r.max < .25 || r.A.alpha < .75 || nCap >= 3) continue;
      nCap++;
      const C = r.C, fr = v => (v / CH).toFixed(3);
      /* Số đo theo TỈ LỆ khung, không theo pixel: validator vẽ ở 960×540 còn video 1920×1080 — pixel thì
         model nhân đôi sai và sửa hỏng (đo thật trên build 150604). Code cảnh vốn viết theo R.H nên tỉ lệ
         là đơn vị dùng được ngay. */
      add(warns, `Cảnh ${r.A.sc}: chữ "${r.A.s}" bị dải phụ đề che ${Math.round(r.max * 100)}% hộp chữ (rõ nhất ở t≈${r.t.toFixed(1)}s, ${r.n} khung) tại ${r.A.at} — phụ đề runtime vẽ đè lên. TỈ LỆ THEO CHIỀU CAO KHUNG (đơn vị của R.H, không phải pixel): nhãn đang ở y ${fr(r.A.y0)}→${fr(r.A.y1)}, pill phụ đề ${fr(C.y0)}→${fr(C.y1)} → dời nhãn để toàn bộ hộp chữ nằm TRÊN ${fr(C.y0)} (hoặc DƯỚI ${fr(C.y1)}), giữ nguyên lời thoại`);
    }
    const normSub = s => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const seenDupSub = new Set();
    for (const f of frames) {
      if (!f.cap.length && !f.capText) continue;
      const rawCaps = [];
      for (const C of f.cap) {
        const cs = String(C.full || C.s || '').trim();
        if (cs && rawCaps[rawCaps.length - 1] !== cs) rawCaps.push(cs);
      }
      const capRaw = (f.capText || rawCaps.join(' ')).trim();
      const capNorm = normSub(capRaw);
      const capWords = new Set(capNorm.split(' ').filter(w => w.length >= 2));
      if (capWords.size < 4) continue;
      for (const A of f.text) {
        if (A.alpha < .65 || A.y0 < CH * 0.60) continue;
        const aFull = String(A.full || A.s || '').trim();
        const aNorm = normSub(aFull);
        const aWords = aNorm.split(' ').filter(w => w.length >= 2);
        if (aWords.length < 4) continue;
        let matched = 0;
        for (const w of aWords) if (capWords.has(w)) matched++;
        const overlap = matched / Math.min(aWords.length, capWords.size);
        if (overlap >= 0.72 || capNorm.includes(aNorm) || aNorm.includes(capNorm)) {
          const dk = f.sc + '|' + aNorm;
          if (seenDupSub.has(dk)) continue;
          seenDupSub.add(dk);
          add(errors, `Cảnh ${f.sc}: chữ "${aFull}" LẶP LẠI NỘI DUNG PHỤ ĐỀ runtime ("${capRaw}") gần đáy khung — xóa nhãn/pill trùng phụ đề (runtime đã tự vẽ phụ đề).`);
        }
      }
    }
    /* CHỮ BỊ UI CHE (P3, 13/10) — nhãn ĐỨNG YÊN rơi vào vùng mà APP thật sự vẽ đè lên khung. Vùng đọc từ
       `PROJECT.ui` (FORMATS[k].ui, src/presets.mjs qua makeHeader), KHÔNG suy từ `safe`: `safe` là lề thiết
       kế dạy trong prompt, còn cổng chỉ được báo những vùng có nguyên nhân thật. Bản đầu đo `safe` cho mọi
       format và bắn trên CẢ 6/6 build thật cũ — 9/16 hit là chữ ở 6% trên của khung NGANG, nơi YouTube
       không vẽ gì lên. Cổng đo đúng nhưng nguyên nhân bịa thì vẫn là nhiễu, và model sửa theo lời bịa.
       Không đo phụ đề runtime (lớp 'cap' ngồi sát dải dưới là ĐÚNG thiết kế) và không đo HUD/wipe (chrome
       của runtime, code cảnh không vẽ). Tỉ lệ tính theo DIỆN TÍCH HỘP CHỮ bị vùng che, không theo vùng
       (một tiêu đề cao vượt dải 8% của YouTube chỉ mất ~15% chiều cao thì chưa phải lỗi). Ngưỡng 25% +
       đứng yên ≤2px + dwell ≥ CLIP_DWELL: chữ bay ngang vùng cấm là animation hợp lệ (bài học CẮT CỤT,
       dương giả ngay trên project mẫu khi bỏ dwell). */
    const EDGE = {
      top: { ax: 'H', box: (f, W, H) => ({ x0: 0, y0: 0, x1: W, y1: f * H }), lim: (f, W, H) => f * H, dir: 'lớn hơn' },
      bottom: { ax: 'H', box: (f, W, H) => ({ x0: 0, y0: (1 - f) * H, x1: W, y1: H }), lim: (f, W, H) => (1 - f) * H, dir: 'nhỏ hơn' },
      left: { ax: 'W', box: (f, W, H) => ({ x0: 0, y0: 0, x1: f * W, y1: H }), lim: (f, W, H) => f * W, dir: 'lớn hơn' },
      right: { ax: 'W', box: (f, W, H) => ({ x0: (1 - f) * W, y0: 0, x1: W, y1: H }), lim: (f, W, H) => (1 - f) * W, dir: 'nhỏ hơn' },
    };
    const EDGE_WORD = { top: 'TRÊN', bottom: 'DƯỚI', left: 'TRÁI', right: 'PHẢI' };
    const zones = (Array.isArray(P.ui) ? P.ui : []).filter(u => EDGE[u.edge] && +u.frac > 0).map(u => {
      const e = EDGE[u.edge], f = +u.frac;
      return { ...e.box(f, CW, CH), n: EDGE_WORD[u.edge] + ' — ' + (u.why || 'vùng UI nền tảng che'),
        ax: e.ax, edge: u.edge, dir: e.dir, lim: e.lim(f, CW, CH) };
    });
    const UI_MIN = .25;
    /* phần hộp chữ nằm TRONG vùng, chia theo diện tích CHÍNH hộp chữ (không dùng hit(): nó chia cho
       hộp nhỏ hơn, nên nhãn to vượt qua dải mỏng của YouTube bị tính 100% dù mắt chỉ thấy mất vài %) */
    const inZone = (b, Z) => {
      const iw = Math.min(b.x1, Z.x1) - Math.max(b.x0, Z.x0), ih = Math.min(b.y1, Z.y1) - Math.max(b.y0, Z.y0);
      if (iw <= 0 || ih <= 0) return 0;
      return (iw * ih) / Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0));
    };
    const ui = new Map();
    for (const f of frames) for (const b of f.text) {
      if (b.alpha < .75) continue;
      const bw = b.x1 - b.x0, bh = b.y1 - b.y0; if (bw <= 0 || bh <= 0) continue;
      for (const Z of zones) {
        const frac = inZone(b, Z); if (frac < UI_MIN) continue;
        const k = f.sc + '|' + b.s + '|' + Z.n, prev = ui.get(k);
        const still = !!prev && Math.abs(prev.b.x0 - b.x0) <= CLIP_STILL && Math.abs(prev.b.y0 - b.y0) <= CLIP_STILL;
        const n = still ? prev.n + 1 : 1;
        const rec = { n, frac: Math.max(still ? prev.frac : 0, frac), b, t: f.t, sc: f.sc, Z };
        if (!prev || rec.n > prev.n || (rec.n === prev.n && rec.frac > prev.frac)) ui.set(k, rec);
        else ui.set(k, { ...prev, b, t: f.t });   // giữ kỷ lục dwell nhưng theo dõi vị trí mới nhất
      }
    }
    let nUI = 0;
    for (const [, r] of [...ui].filter(([, v]) => v.n >= CLIP_DWELL).sort((a, b) => b[1].frac - a[1].frac)) {
      if (nUI >= 3) break; nUI++;
      const Z = r.Z, unit = Z.ax === 'H' ? CH : CW, fr = v => (v / unit).toFixed(3);
      const box = Z.ax === 'H' ? `${fr(r.b.y0)}→${fr(r.b.y1)}` : `${fr(r.b.x0)}→${fr(r.b.x1)}`;
      const cmp = Z.dir === 'nhỏ hơn' ? '<' : '>';
      const edge = `toàn bộ hộp chữ phải ${cmp === '<' ? 'kết thúc TRƯỚC' : 'bắt đầu SAU'} ${fr(Z.lim)} theo trục ${Z.ax === 'H' ? 'R.H' : 'R.W'} (${Z.ax === 'H' ? 'y' : 'x'} ${cmp} ${fr(Z.lim)})`;
      add(warns, `Cảnh ${r.sc}: CHỮ BỊ UI CHE tại ${r.b.at} — "${r.b.s}" có ${Math.round(r.frac * 100)}% hộp chữ nằm trong vùng ${Z.n} của nền tảng (PROJECT.ui), ĐỨNG YÊN ${r.n} khung liên tiếp, rõ nhất ở t≈${r.t.toFixed(2)}s (khung ${CW}×${CH}). TỈ LỆ THEO CHIỀU ${Z.ax === 'H' ? 'CAO (đơn vị R.H)' : 'NGANG (đơn vị R.W)'}: nhãn đang ở ${box}, mép vùng an toàn ${fr(Z.lim)} → ${edge}; đừng xoá chữ, dời nó vào trong vùng đọc được rồi mới tính chuyện khác`);
    }
    /* KHUNG TRỐNG: chỉ kết tội khi RUỘT hộp trơn ở MỌI khung lấy mẫu và chưa từng có chữ nào rơi vào —
       thẻ có nội dung xuất hiện muộn (chart mọc theo lời) vì thế mà an toàn. */
    let nEmpty = 0;
    for (const [, r] of [...empties].filter(([, v]) => v.n >= EMPTY_DWELL && v.e === v.n && !v.text).sort((a, b) => a[1].frac - b[1].frac)) {
      if (nEmpty >= 3) break; nEmpty++;
      const rel = r.t !== undefined ? (r.t - this.starts[r.sc - 1]).toFixed(2) : '?';
      add(warns, `Cảnh ${r.sc}: KHUNG TRỐNG tại ${r.b.at} — hộp có VIỀN ${Math.round(r.b.x1 - r.b.x0)}×${Math.round(r.b.y1 - r.b.y0)}px ở ${Math.round(r.b.x0)},${Math.round(r.b.y0)} mà ruột chỉ ${Math.round(r.frac * 1000) / 10}% pixel khác màu nền của chính nó, ${r.n} khung liên tiếp, không chữ nào rơi vào (đo ở ${rel}s của cảnh) — vẽ NỘI DUNG THẬT đúng thứ cảnh đang nói (số liệu, sơ đồ, ảnh) hoặc BỎ KHUNG; hộp trống người xem đọc là "chưa làm xong"`);
    }
    /* khung hình trống? */
    const sm = document.createElement('canvas'); sm.width = 64; sm.height = 36; const sx = sm.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < S.length; i++) {
      try { await this.drawFrame(this.starts[i] + Math.min(S[i].dur * .7, S[i].dur - .1), true); sx.drawImage(this.canvas, 0, 0, 64, 36); const d = sx.getImageData(0, 0, 64, 36).data; let m = 0, v = 0, n = d.length / 4;
        for (let p = 0; p < d.length; p += 4) m += d[p] + d[p + 1] + d[p + 2]; m /= n * 3; for (let p = 0; p < d.length; p += 4) v += Math.pow((d[p] + d[p + 1] + d[p + 2]) / 3 - m, 2); if (Math.sqrt(v / n) < 6) add(warns, `Cảnh ${i + 1}: khung hình gần như trống ở 70% thời lượng cảnh`); } catch (_) {}
    }
    /* chạy thử score(K) không phát + đo cue sheet (xem khối PRESET_BUS ở makeK) */
    let cues = [], aEvents = 0;
    try {
      const ac = new OfflineAudioContext(2, 44100, 44100), K = await this._buildAudio(ac, 0, 0, true);
      K.issues.forEach(m => add(errors, 'score: ' + m));
        if (!P.audioPlan && K.stats.events < 10) add(warns, `score(K) chỉ tạo ${K.stats.events} sự kiện âm thanh — nhạc/SFX quá ít`);
      cues = K.stats.cues || []; aEvents = K.stats.events || 0;
    }
    catch (e) { add(errors, 'score(K) lỗi: ' + e.message + '\n' + mapStack(e.stack)); }
    const BTa = 60 / (this.bpm || 120), PROM = new Set(['boom', 'punch', 'drop', 'riser', 'crash', 'clap']);
      if (cues.length) {
      /* Bundle chuyển cảnh hợp lệ đã có boom+crash cùng beat, nên ngưỡng là 3 chứ không phải 1 —
         cổng báo giả là cái giá đã trả ở CR4. */
      const perBeat = new Map();
      for (const c of cues) if (PROM.has(c.k)) { const b = Math.floor(c.t / BTa); perBeat.set(b, (perBeat.get(b) || 0) + 1); }
      let worst = 0, worstBeat = -1;
      for (const [b, n] of perBeat) if (n > worst) { worst = n; worstBeat = b; }
      if (worst > 3) add(warns, `Âm thanh: beat ${worstBeat} (t≈${(worstBeat * BTa).toFixed(1)}s) dồn ${worst} SFX nổi (boom/punch/drop/riser/crash/clap) — quá 3 là điểm nhấn tự triệt tiêu, chừa khoảng lặng`);
      const tail = this.total * .75, nTail = cues.filter(c => c.t >= tail - .01).length;
      if (!P.audioPlan) {
        if (!nTail) add(warns, `Âm thanh: ${cues.length} cue nhưng không có sự kiện nào từ ${tail.toFixed(1)}s đến hết video — kết cần một chốt (boom / stab dài / chime), đừng lặng dần`);
        if (!cues.some(c => c.b === 'sfx')) add(warns, 'Âm thanh: cả video không có cue SFX nào (whoosh/boom/pop/riser…) — chỉ có giường nhạc, ranh giới cảnh sẽ im lặng');
      }
      /* NỐI HÌNH–TIẾNG. Build thật 20261010-150604 đo ra hai điều chỉnh bắt buộc:
         1) chỉ boom/punch/drop là "cú đập"; crash/stab/glitch là lớp dệt của bundle chuyển cảnh và
            pad hòa âm — tính chúng sinh 23/29 "không thấy" toàn ảo dương (thực tế 3/3 cue đập đều có hit).
         2) cue NGAY RANH GIỚI cảnh đã có đối tác hình là cú wipe, không cần hit; bắt hit ở đó sẽ đẩy model
            thêm 5–6 cú đập → tự vỡ ngân sách nhấn ở cổng trên.boom ở t=0 vẫn tính (cảnh đầu không có wipe).
         Dung sai ±0.35 s vì vòng vẽ thử lấy mẫu 0.25 s.
         Với plan projects: impact cues là actionType:'impact' hoặc priority >= 7, không chỉ preset names. */
      const IMP = new Set(['boom', 'punch', 'drop']);
      const isImpact = c => P.audioPlan ? (c.actionType === 'impact' || (typeof c.priority === 'string' && +c.priority >= 7) || (typeof c.priority === 'number' && c.priority >= 7)) : IMP.has(c.k);
      const bnd = this.starts.slice(1);
      const impCues = cues.filter(c => isImpact(c) && !bnd.some(s => Math.abs(c.t - s) < .35));
      const miss = impCues.filter(c => !hits.some(h => Math.abs(absOf(h) - c.t) < .35));
      if (!hits.length && impCues.length >= 2) add(warns, `Cú đập chỉ nghe, không thấy: ${impCues.length} cue impact giữa cảnh mà project không khai hit nào — thêm hits:[[giây cục bộ, level 1..5]] vào R.cam để cú đập vừa nghe vừa thấy (vòng xung chấn + punch zoom + rung; cue ở ranh giới cảnh đã có wipe, bỏ qua)`);
      else if (hits.length && miss.length >= 3) add(warns, `Nối hình–tiếng: ${miss.length}/${impCues.length} cue đập giữa cảnh không có hit hình trong ±0.35s (gần nhất ${miss[0].t.toFixed(1)}s) — tiếng đập chỗ này hình đang đứng, khai thêm hits:[[t - SS[cảnh], level]]`);
      /* DIP (đợt 3): cú đập lớn mà giường nhạc vẫn đầy ở đúng lúc đó thì cả hai đều bết. Đo bằng dip cue
         trong cùng cue sheet, cửa sổ [t−.35, t−.04] — dip SAU cú đập là vô nghĩa. Chỉ bắt level ≥4:
         bundle chuyển cảnh (whoosh+boom+crash, level 1–3) là dệt nền, bắt dip mọi chỗ sẽ vỡ nhịp nhạc. */
      const bigHits = hits.filter(h => h.level >= 4);
      const noDip = bigHits.filter(h => !cues.some(c => c.k === 'dip' && absOf(h) - c.t >= .04 && absOf(h) - c.t <= .35));
      if (bigHits.length && noDip.length) add(warns, `Cú đập lớn không có dip: ${noDip.length}/${bigHits.length} cú level ≥4 (cảnh ${noDip.map(h => h.scene).slice(0, 3).join(', ')}) mà nền không nhường chỗ — gọi K.dip(t - .12) ngay trước mỗi cú trong score(K), t là giây tuyệt đối như mọi cue khác`);
      /* TIẾNG BÙM Ở MỞ MỖI CẢNH (user báo 11/10): công thức bundle cũ NHẤT boom ở mọi ranh giới, và model
         chép đúng — build thật đo 182836 = 6/6 ranh giới có boom, 172118 = 5/5, 134556 = 5/5. Một cú trầm
         rơi ngay lúc mở mọi cảnh không phải điểm nhấn mà là máy đếm nhịp. Ranh giới đã có wipe (hình) +
         whoosh/crash (tiếng), nên chỉ giữ boom ở nơi HÌNH thật đập (hits level ≥4 cùng thời điểm).
         punch được tính vì bên trong nó gọi K.boom — tai nghe ra đúng cái trầm đó. */
      const BOOMK = new Set(['boom', 'punch']);
      const bndBoom = bnd.filter(s => cues.some(c => BOOMK.has(c.k) && Math.abs(c.t - s) <= .3)
        && !hits.some(h => h.level >= 4 && Math.abs(absOf(h) - s) <= .35));
      if (bnd.length >= 3 && bndBoom.length >= Math.ceil(bnd.length / 2)) add(warns, `Tiếng bùm ở mọi mở cảnh: ${bndBoom.length}/${bnd.length} ranh giới có boom/punch (${bndBoom.map(x => x.toFixed(1)).join(', ')}s) trong khi hình không đập — bỏ boom ở các ranh giới đó, giữ whoosh+crash; chỉ để boom ở ranh giới có hits level ≥4 và chốt cuối`);
    }
    if (!this.fontOk) add(warns, `Font "${P.font}" chưa có trong assets/fonts — đang dùng font dự phòng (chạy: npm run fonts)`);
    /* canvas: khung validator THỰC SỰ vẽ (validate.mjs suy từ meta.format). Bắt buộc phải in ra vì mọi
       số đo px ở các cổng trên là đơn vị của khung này, không phải khung giao hàng 1080/1920 — và nếu
       tỉ lệ ở đây lệch với format thì bố cục bị xét duyệt nhầm khung, chính là lỗi N3 build 182836 đo ra. */
    return { ok: errors.length === 0, errors, warns, canvas: CW + 'x' + CH, scenes: S.length, dur: this.total, cues, audio: { events: aEvents, cues: cues.length, bpm: this.bpm || 120 },
      /* số đo để đối chiếu trước/sau trên build thật — không phải cổng */
      motion: { cam: camScenes.size, beat: beatScenes.size, beatHz: +kickHz.toFixed(2), beatCov, clock: clockScenes.size, prim: PRIM.scenes.size, primCalls: { ...PRIM.calls }, hand: handMax, energy: { corr: energyCorr, calls: codeCalls, samples: motionSeries.length }, hits: hits.map(h => ({ sc: h.scene, t: +absOf(h).toFixed(2), lv: h.level })) } };
  }
  /* contact sheet: mỗi cảnh một khung ở thời điểm "đẹp" (sau câu thoại cuối của cảnh)
     Ô phải mang ĐÚNG tỉ lệ khung đang vẽ: bản cũ cố định 640×360 nên video dọc bị nhét vào ô ngang —
     preview.jpg là ảnh méo, mà đó chính là thứ model và QA nhìn vào để phán bố cục. 16:9 giữ 640×360. */
  async contactSheet(cols = 2, tw = 0, th = 0, q = .88) {
    const a = this.canvas.width / this.canvas.height;
    tw = tw || (a >= 1 ? Math.round(360 * a) : 360); th = th || (a >= 1 ? 360 : Math.round(360 / a));
    const n = this.proj.SCENES.length, rows = Math.ceil(n / cols), sheet = document.createElement('canvas'); sheet.width = cols * tw; sheet.height = rows * th; const sx = sheet.getContext('2d');
    const vo = this.timeline ? this.timeline.vo : (this.proj.VO || []);
    for (let i = 0; i < n; i++) {
      const s = this.starts[i], e = s + this.proj.SCENES[i].dur; let T = s + this.proj.SCENES[i].dur * .72; const inScene = vo.filter(v => v.t >= s && v.t < e); if (inScene.length) T = Math.min(e - .15, inScene[inScene.length - 1].t + 1.1);
      await this.drawFrame(T, true); sx.drawImage(this.canvas, (i % cols) * tw, Math.floor(i / cols) * th, tw, th);
    }
    return sheet.toDataURL('image/jpeg', q).slice(23);
  }
}

global.MotionRuntime = { Player, compile, mapStack, makeK, wavBase64, captionCuesFor, R, E, seg, clamp, rnd, loadFonts };
})(typeof window !== 'undefined' ? window : globalThis);
