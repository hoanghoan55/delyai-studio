# Reusable visual kit

Approved direction: begin with 12 reusable building blocks, prioritizing lighting/contact shadows and detailed technology objects, then charts and interface elements. Components supply craft, not a fixed video composition.

- Five Three.js builders: studio lighting/camera, shadow receiving ground, phone, chip/GPU board, server cluster.
- Seven Canvas drawing helpers: bars, line chart, flow diagram, application window, terminal, interaction panel, connector/data packet.
- Expose the additive `V.kit` API in both preview and export. Theme defaults come from PROJECT.palette; options override them. No new dependencies or paid model/TTS calls.
- Geometry/materials are cached by stable keys. Animation derives from the video clock. Backward seeking must reproduce identical frames. Disposal includes shadow render targets.
- Shadows are real directional light shadow maps. Kit rendering explicitly controls shadows/tone mapping and restores compatibility defaults on legacy V.render3D calls.
- Text uses R.txt/R.fit so layout diagnostics continue to work. Charts use supplied data only, preserve signs, and never invent numeric claims.
- The agent selects helpers when suitable for the brief and can build custom geometry or layouts. No new style gates, quotas, or retry loops.
- Verify actual Chromium pixels, repeatability, resource stability, theme/aspect variation and existing Studio behavior. Keep a local showcase for review.
