# Contributing to Delyai Studio

Thank you for your interest in contributing to **Delyai Studio**!

## Development Setup

1. Ensure you have **Node.js >= 22.12** and **FFmpeg** installed.
2. Fork and clone the repository:
   ```bash
   npm ci
   npx playwright-core install chromium
   npm run build
   ```
3. Copy `.env.example` to `.env` and add your local LLM API credentials (never commit `.env`).
4. Start the local server with `npm start` (or run `npm run dev` alongside `npm start` for frontend hot reload).

## Coding Guidelines

- **Keep it self-hosted & BYOK:** Do not hardcode personal domains, API keys, cloud accounts, or proprietary billing gates.
- **No external CDN runtime dependencies:** Visual runtime libraries (Three.js, GSAP, Lottie, D3) are bundled locally via `npm run build:runtime` so rendered videos work offline and deterministically.
- **UI design tokens:** In `web/src/styles.css`, use the defined CSS custom properties (`--fs-*`, `--r-*`, color tokens) rather than raw pixel font sizes or arbitrary border radii — `npm run test:ui` enforces these tokens.
- **Run checks before opening a PR:**
  ```bash
  npm run build
  node scripts/secret-scan.mjs
  npm run test:ui
  npm run test:templates
  npm run test:style-guides
  npm run test:theme-audio
  ```

## Pull Requests

- Create a feature branch from `main` (e.g. `feat/my-improvement` or `fix/scene-timing`).
- Keep PRs focused and include a short description of what changed and how you verified it.
- Do not include generated `projects/`, `.cache/`, `.env`, or local log files in commits.
