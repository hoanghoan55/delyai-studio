# Scene engines: approved implementation scope

User approval: implement HTML/CSS → footage → representation selection → Lottie/D3, in that order.
This extends the Motion Agent application. Existing user projects, voices and music remain unchanged.

## Architecture

All layers composite onto the existing Canvas2D export surface. Studio owns their resources and setup
jobs. Every animation samples project time; no new independent playback clock is introduced.
Implement inline in this session, preserving existing uncommitted work.

### 1. HTML/CSS

`V.html(key,{html,css,width,height})` prepares a self-contained HTML layout rendered by Chromium through
an SVG foreignObject image. `V.drawHTML(key,{x,y,w,h,alpha,rotation})` composites it in normal draw order.
Grid/flex, wrapping, tables, gradients and local project images are supported. Embed the selected local
font into the snapshot. This is a cached static layout; animate its transform/opacity using t/GSAP or
prepare multiple states, rather than rebuilding markup every frame. Sanitize HTML, CSS and local paths;
reject scripts, event handlers, external resources, CSS animation and transitions. Setup errors are visible.

### 2. Footage

`V.video(key,relativePath)` loads muted local media metadata. `V.drawVideo(key,{t,in,rate,loop,fit,x,y,w,h,
alpha,positionX,positionY})` requests a source timestamp and composites a prepared frame. Fit supports
cover/contain/stretch. Native source audio remains muted; existing audio planning owns the soundtrack.
Use bounded decoded-canvas caches and paused video seeking, awaiting seek completion and decoded data.
`Player.drawFrame` prepares all requested footage timestamps then draws the final frame. Preview, seeks,
temporal samples, validator, contact sheets and MP4 exports must use it. Legacy synchronous `drawAt`
continues working for non-footage scenes and already prepared footage; missing preparation is an error.
Dispose cancels media loads and releases decoders, cached frames and animation resources.

### 3. Representation selector

Normalize new engine names `html`, `video`, `lottie`, `d3`. Select per shot/scene, with an explicit reason.
Prefer HTML for UI/code/text, D3 for data, footage for real-world scenes with a compatible local asset,
Lottie when a matching local animation exists. Preserve explicit existing Three/SVG/shader choices.
No fabricated media paths. Assets come from an optional project `visual-assets.json` inventory, verified
against actual contained files. Missing media produces a useful Canvas/SVG/HTML fallback decision and
an acquisition note, not a new blocking model loop. Carry decisions and inventory into codegen/header.

### 4. Lottie/D3

Bundle pinned local lottie-web, d3-shape and d3-scale dependencies; no CDN. `V.lottie(key,dataOrLocalPath)`
prepares a canvas animation; `V.drawLottie(key,{t,loop,...viewport})` uses goToAndStop on absolute time.
Initial scope is self-contained vector animations; external assets/expressions are rejected.
`V.chart(key,spec)` + `V.drawChart(key,{progress,...viewport})` provide bars, line, area and donut charts,
using D3 scales/shapes with Canvas text. Values must be finite; no autonomous D3 transitions.

## Acceptance

Real Chromium pixel tests for HTML layout/font/image loading, footage source times/crop/loop/backward
seek and asset errors, Lottie seek determinism and D3 data geometry. Selector tests cover each branch,
explicit choices and missing assets. Encode and decode an integrated MP4, checking late-frame pixels.
Verify portrait, temporal sampling, disposal and legacy Studio tests. Provide a local silent demo with
synthetic footage and authored vector animation; no paid model/TTS calls are required.

## Verification record (2026-10-16)

`node scripts/selftest-scene-engines.mjs` passes 12 checks covering the selector branches, HTML grid
pixels and markup rejection, footage source time/trim/loop/rate/contain/backward seek with a four-frame
cache bound, deterministic Lottie seeking, chart geometry and rejection cases, plus a real validator
engine measurement and an encoded-then-decoded MP4 whose late Lottie frame still shows the animated
rectangle.

The silent `scene-engines-showcase` demo was installed and rendered at 640×360/30 fps as an 8-second,
240-frame MP4. Four decoded frames were inspected in `.cache/scene-engines-review/sheet.png`: HTML
layout, local footage, a signed D3 bar chart, and a late Lottie frame all appear. After confirming no
running project jobs, the server on port 3134 was restarted; its project, MP4, VP9 footage proxy and
runtime bundle endpoints all returned HTTP 200.

Regression suites re-run after the async `drawFrame` change all pass unchanged: `selftest-studio.mjs`
(14), `selftest-phase-a.mjs` (11), `selftest-phase-b.mjs` (16), `selftest-visual-kit.mjs` (10),
`selftest-render-encoding.mjs` (3), `selftest-ui.mjs` (14), `selftest-design.mjs` (9). `vite build`
produces `web/dist` for the updated `Panel.jsx`.

Material limitations to keep in mind:

- This Chromium build has no H.264 decoder, so footage sources are transcoded once to a cached VP9
  WebM proxy under `<cacheDir>/browser-video/<sha256>.webm`; the final MP4 export still uses H.264.
- Footage scenes must be drawn through `await player.drawFrame(t)`; the synchronous `drawAt` only
  works for already-prepared footage and non-footage scenes.
- Lottie accepts only self-contained vector animations. Inline animations validate synchronously at
  `V.lottie`, while path-based ones surface fetch/parse errors at draw time. Keyframes need Bodymovin
  easing handles (`i`/`o`); malformed frame render errors now surface at draw time instead of silently
  freezing on the first frame.
- `gsap` ships no license file inside its package, so `assets/vendor/` holds licenses for three,
  lottie-web, d3-shape and d3-scale only.
