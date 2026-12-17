# Design

<!-- impeccable:design-schema 1 -->

## World

**Delyai Studio (Dark Midnight Composition Studio).** A video build is an interactive composition on a deep midnight-slate editing desk (`#090d16`). Video content leads in the center checkerboard stage, project rolls with 16:9 thumbnails live in the left rail, multi-track timing (Scene, VO, BGM, SFX, Text & Graphics) sits below the transport bar, and the AI Assistant + Inspector live in the right dock.

Adopted on 2026-11-10 directly from the user-pinned Delyai Studio visual brief, applied as the default UI across Studio, Projects, Templates, and Saved Designs (`STUDIO_EDITOR_UI=1` by default).

## Palette and roles

| Token | Value | Role |
|---|---|---|
| `--ground` / `--studio-bg` | `#090d16` | Deep studio canvas & surround. |
| `--studio-bar` | `#0b101b` | Global top navigation bar & timeline bed. |
| `--surface` / `--studio-rail` / `--studio-dock` | `#0e1422` / `#0d1320` | Left project rail, right AI/Inspector dock. |
| `--raised` / `--studio-surface` | `#131b2e` / `#182238` | Cards, inputs, pills, dropdowns. |
| `--border` / `--studio-rule` | `#1d2942` / `#2a3a5c` | Crisp structural hairlines separating regions and controls. |
| `--text` / `--studio-text` | `#eef3ff` | Primary reading text. |
| `--muted` / `--studio-muted` | `#94a3bf` | Secondary labels and metadata. |
| `--accent` / `--studio-blue` | `#1d7dfa` | Active selection, focus, primary actions (`Xuất video`, `Xem trước`, active cards). |
| `--rebate` | `#38bdf8` | Active timecode readout and highlight indicator. |
| `--positive` | `#34d399` | Saved state, QA passed, BGM track accent. |
| `--negative` | `#f87171` | Errors and playhead needle (`#ff4d67`). |
| `--warning` | `#fbbf24` | Degraded state, SFX track accent. |

Timeline track accents:
- `Cảnh (Scene)`: cobalt blue (`#2b7fff` / `#16417c`)
- `Lồng tiếng (VO)`: violet (`#8b5cf6`)
- `Nhạc nền (BGM)`: emerald/teal (`#14b8a6`)
- `Hiệu ứng (SFX)`: amber (`#f59e0b`)
- `Chữ & Đồ họa`: indigo (`#818cf8`)

## Type

- **Primary UI & Vietnamese reading text:** `Be Vietnam Pro` (self-hosted in `assets/fonts/`, weights 400/500/600/700).
- **Measurements & timecodes:** `tabular-nums` (`.num`) on all timecodes (`mm:ss.ff` / `mm:ss.cs`), frame counts, durations, and token costs.

## Shell & Region Map

`Global topbar (Delyai Studio | Studio · Dự án · Mẫu · Thiết kế | Search Ctrl K | Dịch vụ) | Sub-toolbar (Title · Saved · Duration/Format/Quality pills · Audience switch · Xuất video)`

Three-pane studio grid (`--studio-rail-width` | `1fr` | `--studio-dock-width`, resizable via keyboard & pointer separators):
1. **Left Rail (`Dự án` | `Tài nguyên`):** Project/video cards with 16:9 `/projects/:id/preview.jpg` thumbnails (or gradient wave fallback), status filter, and honest local Studio progress & service health in the footer.
2. **Center Stage & Timeline:** Mode tabs (`Xem trước`, `Kịch bản`, `Kiểm tra`), checkerboard viewport (or Delyai Studio wave splash when idle), transport bar with play/scene-step/audio-mute/timeline-zoom controls, and 5-track timeline with SVG audio waveforms and clickable time ruler.
3. **Right Dock (`Trợ lý AI` | `Công cụ`):** AI welcome card, quick action starters, 4 visual style presets (`Hiện đại`, `Công nghệ`, `Tối giản`, `Sáng tạo`), duration pills (`15s`–`90s` + custom), collapsible content settings (TTS voice, aspect ratio, quality), live conversation thread when a video is active, and Composition Inspector (`Công cụ`).

## Two audiences, one screen

`Người vận hành | Khách duyệt` switches what is rendered (`data-aud="client"` hides rail, dock, technical drawers, and timeline, leaving only the video stage and **Duyệt video này** / **Yêu cầu sửa**). This remains a display mode rather than an authentication boundary until user auth exists on the API.

---

## Landing Page World (Dark Chromatic 5-Agent Motion Studio)

Adopted on 2026-12-04 from the user-provided `Delyai Studio.html` reference (`web-landing-html`), preserving live SaaS Hybrid Billing, real rendered `16:9` & `9:16` video showcases, and direct routes to Web Studio (`/studio`) and Windows Desktop (`/download`, `/?desktop=1` for Electron):

- **Stage Palette (`web/src/landing/landing.css`):**
  - `--ink` / `--ink2`: `#06060c` / `#0b0b15` (obsidian void ground)
  - `--panel` / `--panel2`: `#10101c` / `#171727` (pipeline card, Bento tiles, agent tabs, chat sandbox, pricing panels)
  - `--fg` / `--mute` / `--dim`: `#eeedf8` / `#9e9bb8` / `#7c7996` (high-contrast typography)
  - **5-Agent Chromatic Tokens + Kinetic Lime:**
    - `DelyDir` (`--dir`): `#8b7bff`
    - `DelyArt` (`--art`): `#ffc24b`
    - `DelyCode` (`--code`): `#3fd4ff`
    - `DelySound` (`--sound`): `#ff5c9d`
    - `DelyQA` (`--qa`): `#4ee3a1`
    - Kinetic highlight / focus / playhead (`--lime`): `#d6ff3c`
- **Display & UI Typography (`web/landing.html`):**
  - Display headlines: self-hosted variable `Unbounded` (`assets/fonts/Unbounded.ttf`, weights 200-900)
  - Body & forms: self-hosted `Be Vietnam Pro` (`assets/fonts/BeVietnamPro-*.ttf`, weights 400-700) + `tabular-nums` (`.num`) for pricing, stats, and timecodes.
- **Interactive Architecture (`web/src/landing/`):**
  - **Floating Glass Pill Navigation + Kinetic Hero (`LandingPage.jsx`, `HeroParticleCanvas.jsx`, `HeroStudioShowcase.jsx`):** Centered pill nav, 70-node pointer-repelling constellation canvas colored by the 5 agents, 3-line kinetic headline reveal, live 5-Agent progress pipeline card, and 3D scroll/pointer-tilted Studio Showcase device playing `/assets/showcase/agent-workflow-demo.mp4` with chapters and 4 floating spec chips.
  - **5-Agent Suite & Live Browser Bento (`FeatureCapabilities.jsx`, `StudioBentoShowcase.jsx`):** 5-Agent auto-cycling tab stage with custom SVG/code/audio/QA procedural scenes + 6 spotlight Bento tiles (live WebGL GLSL FBM shader, 2D motion orbit, animated SVG paths, 3D wireframe torus, 28-voice VieNeu-TTS waveform, 120s Timeline scrubber) + 18-style interactive preset explorer.
  - **Chat-to-Edit Sandbox (`ChatEditShowcase.jsx`), Showcase Theater (`MultiAspectMonitorWall.jsx`), 4-Step Flow, Hybrid Pricing (`PricingSection.jsx`), & Aurora Close (`EarlyAccessFaq.jsx`).**
