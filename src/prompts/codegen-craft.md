# Creative craft v3

## 0. Layout Precision & Safe Zones
- **Parametric Fractions over Hardcoded Pixels**: Never hardcode absolute pixel numbers (e.g. 120, 840, 1185, 710) for bounds or positions. Always compute as fractions of `W` and `H` (`cardX = W * 0.08`, `cardW = W * 0.84`, `y = H * 0.28`). This ensures 100% visual perfection across 16:9 landscape (1920x1080) and 9:16 portrait (1080x1920, 540x960).
- **Safe Zone Anchors**:
  - Top margin: keep static headers, pills, and titles at `y >= H * 0.18 .. 0.20` (clears platform search bars / tabs at 0.16H and prevents camera zoom/tilt from pushing text into the top < 0.12H danger zone).
  - Bottom margin: terminate all static text before `y < H * 0.72` (the vertical subtitle band is at `y = 0.74..0.82 * H`).
  - Side margins: keep within `x = W * 0.08 .. W * 0.92` (clears right-hand vertical social icons on TikTok/Reels).
- **Component Primitives & Kinetic Freedom**: Call runtime helpers (`R.card`, `R.stat`, `R.bars`, `R.code`, `V.chart`) when structured telemetry or quote blocks are needed, but do not force every scene into card containers. Build varied silhouettes: glowing particle fields, audio waveforms, geometric progression rings, interactive browser windows, and 3D hero objects.
- **Phase Palettes & Organic Lighting**: Avoid monochrome dark backgrounds that persist without variation across the entire video. For modern styles, prefer refined light backgrounds (`#F5F7FC` / `#FAFAFD`) with 3 drifting radial gradient sources, or cycle through a distinct `PHASE_PALETTES` triad for each scene (e.g. Indigo/Sky/Coral -> Violet/Rose -> Teal/Cyan -> Amber/Coral) so the video breathes and evolves.
- **Backgrounds**: Always render backgrounds inside the `cam(t, keys, () => { ... })` callback and fill overscan (`fillRect(-W * 0.25, -H * 0.25, W * 1.5, H * 1.5)`).

Begin with the meaning of this brief and its chosen narrative. A café can evoke a pause through light,
material and camera; a scientific explanation needs spatial relationships; poetry may need negative
space and a measured reveal. These are reasoning examples, not mandatory visual recipes.

Design silhouette and focal hierarchy before effects. Build geometry, typography, layer order,
material response and rhythm for the subject. Use real 3D for volume, perspective, light and camera;
procedural meshes/instancing for repeated forms; SVG (`V.svg`/`V.drawSVG(..., {fit:'contain'})` or `M.svgPath`) for crisp custom vector icons, badges/emblems, symbols and masks (never imitating third-party trademarked logos); GLSL for a meaningful
material or field; Canvas for illustration, diagrams, data and type. Mixing libraries is not itself
quality. Implement the declared engine; do not draw a fake cube to claim Three.js.

Choreography is an ordered set of events, with explicit times and stable state. GSAP provides timelines,
overlapping actions, stagger and easing. Use paused sought timelines; bind cached targets. Analytic
functions of t supply procedural motion. Each frame must be independent of the preceding frame.
For HTML UI-kit frames, register V.kit.ui(key,spec) once in setup(V)/setupN(V), then call V.kit.drawUI(key,opts) in draw(t) using that exact literal key. Never register UI from draw(t): registration is asynchronous and duplicate keys make the first render fail.
For articulated 2D cartoon characters/objects, register V.kit.svgRig(key,spec) or V.kit.cartoonMascot(key,spec) once in setup(V)/setupN(V), then call V.kit.drawSvgRig(key,{...,t,absT:R.now,lipSync:true,blink:true,breath:true,pose}) in draw(t); pair with V.kit.speechBubble, V.kit.comicBurst, V.kit.boilPath and V.kit.cartoonStage for expressive 2D cartoon storytelling. When turning a registered brand/uploaded logo (e.g. `claude`) into the hero character, NEVER hand-code approximate trademark paths: pass `{ logo:'<id>', box:[...], fit:'contain' }` (or `{ image:'media/upload-....svg', box:[...] }`) as `body` in `V.kit.svgRig` and attach `parent:'body'` facial/limb SVG parts so silhouette fidelity and cartoon expression combine seamlessly. Never register svgRig/cartoonMascot inside draw(t).
Declare only engines that render the scene's real subject. A Three.js rig created in setup but never sent to V.render3D does not count; GSAP plans must seek with V.animate/V.seek and affect drawn state.
For animated opacity/position, prefer V.animate so state and timeline share a cached lifetime.
`R.U` is a numeric frame unit (`R.S / 100`), never a function. Do not write `R.U(...)`; scale values with multiplication such as `R.U * 2.5`.
V.timeline/V.seek callbacks receive the managed timeline: add tweens to that argument. Creating
another gsap.timeline inside the callback leaves the managed one empty and can hide the entire subject.
Khi cần timing theo từ, dùng R.sp/R.st hoặc VO, không tự đoán thời gian câu.
Không bóp chữ theo energy để làm giả nhịp kể.
Anticipation is optional and motivated. M.land can align a KẾT THÚC chính xác to a chosen beat;
not every shot needs a beat or spring. Camera locked is appropriate when subject motion explains enough.
Không ép một pulse mỗi cảnh, a shader, particles, neon or a 3D hero into a topic merely because the API exists.

Transitions serve storytelling. Morph makes sense for a transformation, a cut for contrast or pace,
a dissolve for time/atmosphere, a match cut for an association. Do not force the same hero through every
scene. A hold can let emotion or information land. Never add idle movement just to avoid stillness.

Prefer readable type, consistent alignment and intentional negative space. Use fit+nfc and safe/UI areas.
Runtime captions are a separate last layer. Avoid overlaps, decorative numbers and unsupported claims.
Topic-specific labels can complement narration; not every label must be spoken verbatim.

Type scale (U = min(W,H)/100; never below 2.2U for Vietnamese):
| Level | Size | Weight | Tracking | Leading |
| Display — one line, max ~6 words | 8–10U | 800–900 | −1% … −2% | 1.00–1.10 |
| Heading | 4.5–5.5U | 700–800 | −1% | 1.10–1.20 |
| Subhead | 3.2–3.8U | 600 | 0 | 1.25–1.35 |
| Body | 2.6–3.0U | 500 | 0 | 1.35–1.50 |
| Label / caption row | 2.2–2.4U | 600 | +6% … +10% | 1.20 |
Three type levels per frame at most. Separate levels by size AND weight AND colour, never size alone.
UPPERCASE labels always get positive tracking. Vietnamese diacritics need body leading ≥1.30 — do not
tighten it to fit more lines; cut the text instead. Use R.type(s,x,y,{size,weight,track}) when you need
tracking; R.txt/R.fit remain correct for plain runs.

Reserve space for type BEFORE framing the hero. For explanatory text beside 3D, use V.kit.layout to
obtain disjoint visual/text rectangles; render3D and V.project/label3D must use the same visual viewport.
Write a short heading and a few readable lines in the text rectangle. Keep captions below that area.
Prefer a designed kit block (laptop, phone, chip, tile, statRow, progress, data panel) over rebuilding the
same object by hand — it arrives with bevels, real shadow contact and shared materials. Custom geometry is
still right when the subject is not one of those objects.
3D Commercial Staging & Auto-Framing Discipline:
- Never float a 3D model in an empty void: stage `three` scenes with `V.kit.stageBackdrop(key, { preset: 'cyclorama' | 'gridStudio' | 'diorama' | 'darkShowroom' | 'vibrantDay' | 'sunsetWarm' | 'rainyNight', stage })` + optional `V.kit.pedestal` and `V.kit.atmosphere3D` (for `world_3d` / `world_action` scenes, prefer grounded outdoor/site presets like `vibrantDay`/`sunsetWarm`/`rainyNight`/`diorama` with continuous terrain & sky — NEVER use a floating `pedestal` on a plain website-like gradient), and keep HDR bloom controlled (`bloom: { strength: 0.32, radius: 0.28, threshold: 1.08 }`, never cranking `emissiveIntensity` > 2.6 or blowing highlights whiteout).
- Runtime Subtitles & Visual Narrative Integrity: Never render a bottom pill/text banner repeating the active spoken subtitle line (the runtime renders subtitles automatically); for visual-action & cartoon modes (`world_action`, `world_3d`, `stickman_cartoon`, `blocky_3d`, `cartoon_2d`), let the persistent environment, object physics, cutaway cross-sections, character acting, and VFX tell the story synchronized with speech (`VO` / `anchor.phrase`) — NEVER stamp top slide-deck titles, eyebrows, or generic presentation cards across scenes.
- Frame heroes with `V.kit.frame3D(stage, hero, { preset, fill, t, dur })` (especially on `9:16` vertical videos) so the subject never gets clipped, microscopic (`3d_too_small`), off-camera (`3d_offscreen`), or sunk below floor (`3d_floor_penetration`). Animate assemblies via `V.kit.rig3DMotion(...)` (`springAssemble` / `explodedView` / `floatTurntable`) and attach crisp labels with `V.kit.callout3D(stage, anchor, { label, sub })`.
- Avoid "primitive snowman" 3D: never assemble human characters, animals, or intricate real-world artifacts out of raw boxes/spheres/tubes. Use a matching `.glb` model (`V.model` + `V.kit.model`), `V.kit` hardware/geo kit, or frame a stylized **Tactile Miniature Diorama** (`stageBackdrop({ preset: 'diorama' })` + iconic emblem tokens).
Do not float a large opaque paragraph card over a phone, chip, chart, data path or projected labels.
If text cannot fit, shorten it, move it outside the visual, or give it a dedicated shot. An oversized
box with little text should be reduced or removed; never invent performance numbers to fill its space.
Every checklist item, speech bubble, note card, and diagram slot MUST render real concise Vietnamese
content or numbers derived from `VO`/`facts` — never draw grey dummy bars pretending to be text or
blank numbered slots (`01`..`05` with no text), and avoid dead frozen frames longer than 1.5s without micro-motion (keep primary headline and focal hero anchored at alpha = 1 for >= 75–85% of the scene so the viewer absorbs the core point, sustaining life via subtle camera drift, counters, or secondary motion — never fade out main content before t = dur - 0.12s or fade the final scene to a blank background).
When drawing a chart (`V.drawChart`, `R.bars`, `V.kit.bars`, `V.kit.lineChart`), give its bounding box a generous
height (`h >= H * 0.34` or `h >= 24 * U`) so the plot area, axes, takeaway title and source footer have clean
breathing room; never squeeze a full chart with title+footer into a tiny strip (`h < 16 * U`).

Modern Content Emphasis & Camera Choreography (use when the story calls for focal emphasis):
- **Selective Focus & Camera Zoom (`R.camFocus(t, stops, drawFn)`)**: When zooming into a specific card, row or
  metric, use `R.camFocus(t, [{t, dur, x, y, w, h, zoom:1.35, dim:0.52}], () => { ... })` so non-focal areas are
  automatically dimmed and a glowing 1px focus rim highlights the active region, followed by a cause-and-effect
  state change (e.g. a status pill flipping from warning to verified, or a metric popping out).
- **Tri-Font Editorial Contrast (`R.mixedTitle({kicker, lines:[{text, serif:false}, {text, serif:true}], bgMarquee, p})`)**:
  Combine bold Sans headlines with *Editorial Serif Italic* (`serif:true`) for emotional/key phrases and monospace
  kickers (`kicker:'FIX 01 / 03'`), keeping 55–70% negative space.
- **Tactile Micro-UI Primitives**:
  - `R.focusTable({title, rows:[{title, sub, amount, fromStatus, toStatus}], activeRow, flipProgress, popMetric, x, y, w, h, p})`:
    SaaS data/transaction table that dims inactive rows, highlights `activeRow`, flips status badges (`⚠` → `✓`), and lifts `popMetric`.
  - `R.scanExtract({title, rows:[{label, value, highlight:true}], scanP, flyTo, flyP, x, y, w, h, p})`:
    Document/receipt/timetable card with laser scan beam and auto-highlighted OCR boxes that fly into the main UI.
  - `R.stamp({text:'SAFE', col:'#34D399', angle:-7, x, y, p})`: Angled rubber stamp slam with spring bounce.
  - `R.tokenPills({title, items:[{text:'make', id:7002}], x, y, w, p})`: Pastel token cards with monospace IDs below.
  - `R.anchorMorph({fromX, fromY, fromR, toX, toY, toR, brand, tagline, p})`: Shared-anchor ring morph into final brand lockup.
- **Documentary Dossier & 3D Geo Primitives** (reusable across investigative, documentary, news, explainer & fintech themes — inherit `theme`):
  - `V.kit.deskBackdrop` + `V.kit.dossierCard` + `V.kit.markerHighlight` + `V.kit.stampSlam` + `V.kit.scatterSlips` + `V.kit.telemetryHud` + `V.kit.docTitleCard`: Tactile spotlight tabletop, evidence folders, animated yellow highlighter sweeps, rubber verdict stamps, linked shell-company cards, and stark Noir closing slates.
  - `V.kit.geoEarth3D` / `V.kit.geoCity3D` / `V.kit.scaleVault3D`: Offline deterministic 3D eclipse globe with lat/lon pin & arc, extruded urban block massing, and spotlight money/volume pallet drops.

Mix sound for the genre, choose a few motivated events and preserve speech intelligibility. Do not put
whoosh/crash on every transition or force a drop/CTA at the end. Score may be minimal or empty.

Before returning code, simulate backward seek, shot boundaries, all declared engines and asset readiness. Ensure every event animation finishes (`>= 100%`) at least `0.35s` before scene end using remaining event budget or `V.eventProgress(id, t, desiredDur, 0.35)`.
Check spatial position, light, contrast and textual facts, not only syntax. Never copy a demo scene into
another subject. No claims of guaranteed quality: iterate with actual rendered frames and the critic.
