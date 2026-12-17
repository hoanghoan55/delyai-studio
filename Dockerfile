# Motion Agent Creative v3 — Production Dockerfile (Railway / VPS Ready)
FROM node:22-bookworm-slim

# Install FFmpeg, Python3 (for QA script), and Chromium system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libxcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies & Playwright Chromium
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json* ./
RUN (npm ci --include=dev || npm install --include=dev) && npx playwright-core install chromium

# Copy source code, fetch/verify fonts (fail build if core fonts missing), build production bundle, and prepare runtime dirs
COPY . .
RUN npm run fonts
RUN npm run build && mkdir -p /app/projects /app/.cache

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3134

EXPOSE 3134

CMD ["node", "bin/motion-agent.mjs", "serve"]
