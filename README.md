# Delyai Studio — Open-Source AI Video & Motion Graphics Studio

> **English** | [Tiếng Việt](README.vi.md)

**Delyai Studio** turns a text prompt, document, or set of media assets into a fully animated 2D/3D motion-graphics video with synchronized voiceover, background music, sound effects, and 60 fps MP4 export — running **100% locally with your own LLM & TTS API keys (BYOK)**.

> Built with Node.js, React 19, Vite, Three.js, GSAP, D3, Canvas 2D, Lottie, Playwright, and FFmpeg. Licensed under [MIT](LICENSE).

---

## Highlights

- **Bring Your Own Model (BYOK):** Works with any OpenAI-compatible API — OpenAI, OpenRouter, Google Gemini, DeepSeek, Ollama (local models), or 9Router — including optional per-stage model overrides (`LLM_CHAT_MODEL`, `LLM_CODE_MODEL`, `LLM_CRITIC_MODEL`, etc.) so you can pair affordable fast models with stronger codegen/vision models.
- **Multi-Engine Visual Runtime:** Combines **Canvas 2D**, **Three.js** (3D scenes & procedural rigs), **GSAP**, **SVG**, **D3 charts**, **Lottie**, and **GLSL shaders** inside a deterministic, seek-safe timeline runtime.
- **Audio & Rhythm Engine:** Supports **VieNeu-TTS** (local or Modal serverless), **ElevenLabs**, custom uploaded voiceovers (`.mp3`/`.wav`/`.m4a`), or **No-Voice** pure motion graphics — with optional **Deepgram** word/syllable alignment, procedural SFX, two-bus audio mixing + voiceover ducking, and two-pass EBU R128 loudness normalization.
- **Self-Checking Creative Agent:** Tool-calling orchestrator that drafts narrative scripts, storyboards, scene code, runs automated layout/text-clipping/overlap validation & visual critic checks, and patches issues automatically before rendering.
- **Brand Kits, Templates & Media Assets:** Upload images, video clips, PDFs, DOCX, Markdown, or CSV files as grounded source material; save reusable Brand Kits and video style templates.
- **Direct MP4 Export (Web & Desktop):** Render crisp 16:9 (YouTube), 9:16 (TikTok/Reels/Shorts), or 1:1 (Square) MP4 videos directly from the browser UI or the optional Electron Desktop app.
- **Bilingual Studio UI:** Defaults to **English** with an instant **EN | VI** toggle in the top navigation bar.

---

## Prerequisites

- **Node.js** `>= 22.12`
- **FFmpeg** installed and available on your `PATH` (or set `FFMPEG_PATH` in `.env`)
- **Chromium** (installed automatically via `npx playwright-core install chromium`, or point `CHROME_PATH` to an existing Chrome/Edge binary)
- An **OpenAI-compatible LLM API key** (or a local model server such as Ollama)

---

## Quickstart (3 Steps)

### 1. Clone & install dependencies

```bash
git clone https://github.com/hoanghoan55/delyai-studio.git
cd delyai-studio
npm ci
npx playwright-core install chromium
npm run build
```

### 2. Configure your API Key (Web UI or `.env`)

- **Option A — In the Web UI (easiest):** Start the Studio (`npm start`), click the **API Key** button in the top bar, choose a provider preset (OpenRouter, OpenAI, Google Gemini, DeepSeek, Ollama, or Custom), paste your key, click **Test Connection**, and save. Keys are stored locally in `.env` and take effect immediately without restarting.
- **Option B — Manual `.env`:** Copy `.env.example` to `.env` and add your LLM provider credentials:

```bash
cp .env.example .env
```

Minimal `.env` example (OpenRouter):

```env
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=sk-or-...
LLM_MODEL=google/gemini-2.5-flash
```

Other supported OpenAI-compatible examples:

| Provider | `LLM_BASE_URL` | Example `LLM_MODEL` |
| --- | --- | --- |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `google/gemini-2.5-flash` or `anthropic/claude-sonnet-4` |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4.1-mini` or `gpt-4.1` |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` |
| **Ollama (Local)** | `http://127.0.0.1:11434/v1` | `qwen2.5-coder:14b` |

> Legacy variable names `OPENAI_BASE_URL` / `OPENAI_API_KEY` and `NINEROUTER_URL` / `NINEROUTER_KEY` are also recognized automatically.

### 3. Verify & start the Studio

```bash
npm run doctor
npm start
```

Open **http://127.0.0.1:3134** in your browser.

Want to explore the Studio right away without configuring any API key? Install the offline demo projects first:

```bash
npm run demo:studio
npm start
```

---

## Optional Providers

- **Voiceover (TTS):**
  - **No-Voice Mode:** Select *Không thoại / No Voice* in the Studio UI — works with zero TTS setup.
  - **Custom VO Upload:** Upload your own `.wav`/`.mp3`/`.m4a` narration directly in the Studio.
  - **VieNeu-TTS (Vietnamese):** Run locally via `npm run tts:vieneu` or deploy to Modal (`tools/modal_vieneu_tts.py`) and set `TTS_VIENEU_URL`.
  - **ElevenLabs (VI & EN):** Set `TTS_ELEVEN_KEY` in `.env` (defaults to `eleven_v4`).
- **Word-Level Timing (Deepgram STT):** Set `DEEPGRAM_KEY` in `.env` for syllable-accurate captions and beat-locked animations. Without it, the runtime falls back seamlessly to interpolated speech timing.
- **Web Research (Exa):** Set `EXA_API_KEY` and `RESEARCH_EXA_ENABLED=1` to let the agent fetch live web references during brief intake.

---

## CLI Usage

```bash
# Check environment, FFmpeg, Chromium, and API connectivity
npm run doctor

# Start the local web Studio server
npm start

# Generate a video from the command line
node bin/motion-agent.mjs make "Explain how vector databases work in 30 seconds" --format youtube

# Development mode (Vite HMR on :5173 proxying API requests to the Node server)
npm run dev

# Launch the Electron Desktop wrapper (local mode by default)
npm run desktop:electron
```

---

## Architecture Overview

```text
├── bin/                # CLI entry point (motion-agent)
├── src/                # Backend server, Creative Agent orchestrator, pipeline, TTS/STT, validation, FFmpeg renderer
│   ├── prompts/        # System prompts, visual craft rules, and Studio runtime API docs
│   └── ...
├── web/                # React 19 + Vite frontend Studio & deterministic Canvas/Three.js/GSAP playback runtime
│   ├── src/            # Studio UI components, state store, export controller, inspector
│   ├── runtime.js      # Core playback, camera, caption, audio-ducking, and effect runtime
│   └── studio.js       # High-level Three.js / GSAP / SVG / D3 scene toolkit
├── desktop/            # Optional Electron desktop shell (defaults to local self-hosted mode)
├── assets/             # Bundled UI fonts, built-in BGM tracks, SFX presets, and 3D models
├── scripts/            # Automated selftests, runtime bundler, and secret scanner
└── docs/               # Technical specs, prompt recipes, and architecture notes
```

Additional documentation:
- [Architecture Overview (v3)](docs/CREATIVE-STUDIO-V3.md)
- [Prompt Recipes](docs/PROMPT-RECIPES.md)
- [Studio Runtime API](src/prompts/studio-api.md)

---

## Development & Testing

```bash
# Build local runtime libraries and React frontend bundle
npm run build

# Run core UI & pipeline selftests
npm run test:ui
npm run test:style-guides
npm run test:theme-audio
npm run test:templates

# Scan tracked files for accidentally committed secrets
node scripts/secret-scan.mjs
```

---

## Contributing & Security

- Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
- To report a security issue, see [SECURITY.md](SECURITY.md).

---

## Support the Project

If **Delyai Studio** is useful to you, consider giving it a ⭐ on GitHub or buying me a coffee via VietQR (supports ZaloPay and 50+ Vietnamese banking apps):

<p align="center">
  <img src="docs/donate-qr.jpg" alt="Donate QR - NONG HOANG HOAN (VietQR / ZaloPay)" width="260" />
</p>

---

## License

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.

> Note: Fonts located under `assets/fonts/` carry their own open-source licenses (such as SIL Open Font License 1.1); see `assets/fonts/fonts.json` for per-family attribution.
