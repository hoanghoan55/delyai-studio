# Studio editor acceptance record

Date: 2026-11-03  
Branch: `codex/studio-editor-v1`  
Rollout: `STUDIO_EDITOR_UI=0`, `STUDIO_MANUAL_EDIT=0`, `PIPELINE_SCENE_MANIFEST_V1` unchanged.

## Completed offline checks

| Check | Result | Evidence |
|---|---|---|
| Production frontend build | Pass | `npm run build` completed; Vite reports existing non-module script and runtime asset resolution warnings. |
| Existing UI contract checks | Pass | `npm run test:ui`: all 27 checks passed, including Studio splitter wiring. |
| Responsive Studio shell | Pass, empty-state fixture | `npm run test:editor:ui`: 1440/1280/1024/768/390 viewport checks with no horizontal page overflow; pointer and arrow-key splitters; widths persist in localStorage; Chat draft survives Chat/Properties tabs. Five screenshots are in `studio-editor-evidence/`. |
| Studio/editor and renderer fixtures | Pass | `npm run test:editor`: manual edits, idempotent retry, no-op, same-process concurrent stale guard, journal recovery, audio history, protected AI proposal approval, manifest validation, and deterministic Chromium frame seek passed. Provider is stubbed. |
| Five 18-second MP4 edit/export fixtures | Pass, scoped | `npm run test:editor:mp4`: five 540-frame MP4s across landscape, portrait and square; each receives three manual field edits, undo/redo, one fake-provider proposal with an explicitly approved protected-field override, then export. Synthetic voice only; live AI/TTS calls: 0. |
| Voice gain measurement | Pass, synthetic voice only | Gain 0/0.5/1/1.5/2 measured at -70/-20.2/-14.2/-10.7/-8.2 LUFS; highest measured peak was -6.6 dBFS. The same generated tone WAV is used for each gain, so this does not establish music/SFX mix quality. |
| Existing editing/pipeline regression suites | Pass | `npm run test:edit-budget`, `npm run test:video-pipeline`, and `npm run test:scene-engines` passed (the last was run with local ffmpeg execution approved after sandbox `EPERM`). |
| JavaScript syntax | Pass | `node --check` on editor store, proposal helper, server, Agent and runtime. |
| Visual spot check | Partial | Temporary isolated server with an empty project directory. Desktop and mobile screenshots were visually inspected; no real project or provider was touched. This does not review a populated project or subjective video art direction. |

## Remaining release gates

- The MP4 fixtures establish export, duration/frame count, revisions and gain behavior only. They are simple manifest compositions at up to 1280×1280 with a generated tone as voice; they do not establish commercial aesthetic quality, full AI-generated pipeline stability, music/SFX mix quality, asset replacement quality or 1080p performance.
- Actual 200% browser zoom, property-form dirty-navigation, broader keyboard/focus audit, fault injection at every transaction step, separate two-tab HTTP integration, and save+preview p95 remain untested. One journal recovery scenario and same-process concurrency were covered by offline fixtures.
- AI proposal generation was tested with a fake provider only. No live 9router request was made; provider calls remain zero for manual edit/undo/redo.
- `scripts/selftest-scene-manifest.mjs` originally omitted required image engine/bounds. The fixture was corrected to match the current manifest contract; the test now passes.

## Release decision

Keep all rollout flags off. The feature is implemented behind flags for local evaluation and five basic MP4 fixtures pass, but the complete aesthetic, full-pipeline, responsive accessibility, crash-recovery and performance release criteria have not passed. Do not treat this record as commercial-readiness approval.
