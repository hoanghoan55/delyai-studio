# Delyai Studio — Studio Dựng Video & Motion Graphics AI Mã Nguồn Mở

> [English](README.md) | **Tiếng Việt**

**Delyai Studio** biến mô tả văn bản, tài liệu (PDF/DOCX/MD/CSV) hoặc hình ảnh/video tư liệu thành video motion-graphics 2D/3D hoàn chỉnh kèm giọng đọc đồng bộ, nhạc nền, hiệu ứng âm thanh (SFX) và xuất file MP4 60 fps — chạy **100% cục bộ bằng chính API key LLM & TTS của bạn (BYOK)**.

> Xây dựng trên Node.js, React 19, Vite, Three.js, GSAP, D3, Canvas 2D, Lottie, Playwright và FFmpeg. Phát hành theo giấy phép [MIT](LICENSE).

---

## Tính năng nổi bật

- **Tự chọn Model & API Key (BYOK):** Tương thích mọi API chuẩn OpenAI — OpenAI, OpenRouter, Google Gemini, DeepSeek, Ollama (chạy local), hoặc 9Router — hỗ trợ cấu hình model riêng theo từng công đoạn (`LLM_CHAT_MODEL`, `LLM_CODE_MODEL`, `LLM_CRITIC_MODEL`...) để kết hợp model giá rẻ với model lập trình/vision mạnh.
- **Đa engine dựng hình thời gian thực:** Kết hợp **Canvas 2D**, **Three.js** (cảnh 3D & nhân vật dựng bằng code), **GSAP**, **SVG**, **biểu đồ D3**, **Lottie** và **shader GLSL** trong một timeline tua khung hình xác định.
- **Hệ thống âm thanh & nhịp điệu:** Hỗ trợ **VieNeu-TTS** (chạy cục bộ hoặc Modal serverless), **ElevenLabs**, tự tải file giọng đọc có sẵn (`.mp3`/`.wav`/`.m4a`) hoặc chế độ **Không thoại** thuần đồ họa — tùy chọn **Deepgram** khớp nhịp từng âm tiết, tự động tạo SFX, trộn 2 bus nhạc/SFX + ducking giọng đọc và chuẩn hóa âm lượng EBU R128 hai pass.
- **Creative Agent tự kiểm tra lỗi:** Orchestrator gọi tool tự động từ lên kịch bản, chia phân cảnh, sinh code cảnh, tự kiểm tra cắt chữ/chồng chữ/hở nền & chấm hình ảnh trước khi xuất MP4.
- **Brand Kit, Khuôn mẫu & Tư liệu dự án:** Tải lên ảnh, clip, PDF, DOCX, Markdown, CSV làm tư liệu bám sát nguồn; lưu Brand Kit (bảng màu, giọng văn, mascot) và khuôn video tái sử dụng.
- **Xuất MP4 trực tiếp (Web & Desktop):** Render video 16:9 (YouTube), 9:16 (TikTok/Reels/Shorts) hoặc 1:1 (Vuông) ngay trên trình duyệt hoặc ứng dụng Electron Desktop.
- **Giao diện song ngữ:** Mặc định **English** và có nút chuyển nhanh **EN | VI** ngay trên thanh điều hướng trên cùng.

---

## Yêu cầu hệ thống

- **Node.js** `>= 22.12`
- **FFmpeg** đã cài sẵn trong `PATH` (hoặc khai báo `FFMPEG_PATH` trong `.env`)
- **Chromium** (cài tự động qua `npx playwright-core install chromium`, hoặc trỏ `CHROME_PATH` tới Chrome/Edge có sẵn)
- **LLM API Key chuẩn OpenAI** (hoặc server model chạy cục bộ như Ollama)

---

## Bắt đầu nhanh (3 bước)

### 1. Clone & cài đặt thư viện

```bash
git clone https://github.com/hoanghoan55/delyai-studio.git
cd delyai-studio
npm ci
npx playwright-core install chromium
npm run build
```

### 2. Cấu hình API Key (qua Web UI hoặc file `.env`)

- **Cách A — Trực tiếp trên Web UI (dễ nhất):** Chạy Studio (`npm start`), bấm nút **API Key** ở thanh trên cùng, chọn nhà cung cấp (OpenRouter, OpenAI, Google Gemini, DeepSeek, Ollama hoặc Custom), dán key, bấm **Test Connection** rồi lưu. Key được lưu cục bộ vào `.env` và áp dụng ngay không cần khởi động lại.
- **Cách B — Sửa file `.env` thủ công:** Sao chép `.env.example` thành `.env` và điền thông tin nhà cung cấp LLM:

```bash
cp .env.example .env
```

Ví dụ `.env` tối thiểu (OpenRouter):

```env
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_API_KEY=sk-or-...
LLM_MODEL=google/gemini-2.5-flash
```

Một số nhà cung cấp chuẩn OpenAI phổ biến:

| Nhà cung cấp | `LLM_BASE_URL` | Gợi ý `LLM_MODEL` |
| --- | --- | --- |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `google/gemini-2.5-flash` hoặc `anthropic/claude-sonnet-4` |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4.1-mini` hoặc `gpt-4.1` |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` |
| **Ollama (Local)** | `http://127.0.0.1:11434/v1` | `qwen2.5-coder:14b` |

> Hệ thống cũng tự nhận các biến tương thích cũ `OPENAI_BASE_URL` / `OPENAI_API_KEY` và `NINEROUTER_URL` / `NINEROUTER_KEY`.

### 3. Kiểm tra môi trường & mở Studio

```bash
npm run doctor
npm start
```

Mở trình duyệt tại **http://127.0.0.1:3134**.

Muốn xem thử Studio ngay mà chưa cần nhập API key? Cài bộ dự án demo offline trước:

```bash
npm run demo:studio
npm start
```

---

## Nhà cung cấp tùy chọn

- **Giọng đọc (TTS):**
  - **Không thoại (No Voice):** Chọn *No Voice / Không thoại* trên Studio — chạy ngay không cần cấu hình TTS.
  - **Tự tải file VO:** Upload file `.wav`/`.mp3`/`.m4a` của bạn trực tiếp trong khung chọn giọng.
  - **VieNeu-TTS (Tiếng Việt):** Chạy local bằng `npm run tts:vieneu` hoặc deploy lên Modal (`tools/modal_vieneu_tts.py`) rồi điền `TTS_VIENEU_URL`.
  - **ElevenLabs (Tiếng Việt & Tiếng Anh):** Điền `TTS_ELEVEN_KEY` trong `.env` hoặc trong modal **API Key** (mặc định `eleven_v4`).
- **Đồng bộ từng từ (Deepgram STT):** Điền `DEEPGRAM_KEY` để chữ và hiệu ứng bắt đúng từng âm tiết. Nếu để trống, pipeline tự dùng nội suy thời gian mượt mà.
- **Tìm tư liệu web (Exa):** Điền `EXA_API_KEY` và đặt `RESEARCH_EXA_ENABLED=1` để AI tự tra cứu nguồn web khi lên kịch bản.

---

## Sử dụng qua CLI

```bash
# Kiểm tra Node, FFmpeg, Chromium và kết nối API
npm run doctor

# Khởi động web Studio cục bộ
npm start

# Tạo video nhanh bằng dòng lệnh
node bin/motion-agent.mjs make "Giải thích cách vector database hoạt động trong 30 giây" --format youtube

# Chế độ dev (Vite HMR cổng :5173 proxy API về server Node)
npm run dev

# Mở bản Electron Desktop (mặc định chạy local)
npm run desktop:electron
```

---

## Kiến trúc tổng quan

```text
├── bin/                # Điểm vào CLI (motion-agent)
├── src/                # Backend server, Creative Agent orchestrator, pipeline, TTS/STT, kiểm chuẩn, render FFmpeg
│   ├── prompts/        # Prompt hệ thống, quy tắc dựng hình và tài liệu Studio runtime API
│   └── ...
├── web/                # Giao diện React 19 + Vite & runtime phát lại Canvas/Three.js/GSAP
│   ├── src/            # Components UI, state store, trình xuất MP4, inspector
│   ├── runtime.js      # Runtime phát video, camera, phụ đề, ducking âm thanh và hiệu ứng
│   └── studio.js       # Bộ công cụ cảnh Three.js / GSAP / SVG / D3
├── desktop/            # Vỏ Electron Desktop tùy chọn (mặc định chế độ local self-hosted)
├── assets/             # Font UI đi kèm, thư viện nhạc nền BGM, SFX preset và model 3D
├── scripts/            # Bộ kiểm thử tự động (selftest), bundler runtime và quét secret
└── docs/               # Tài liệu kỹ thuật, prompt mẫu và ghi chú kiến trúc
```

Tài liệu bổ sung:
- [Tổng quan kiến trúc (v3)](docs/CREATIVE-STUDIO-V3.md)
- [Prompt mẫu (Prompt Recipes)](docs/PROMPT-RECIPES.md)
- [Studio Runtime API](src/prompts/studio-api.md)

---

## Phát triển & Kiểm thử

```bash
# Build thư viện runtime cục bộ và giao diện React
npm run build

# Chạy các bài kiểm thử cốt lõi
npm run test:ui
npm run test:style-guides
npm run test:theme-audio
npm run test:templates

# Quét kiểm tra tránh lọt API key/secret trước khi commit
node scripts/secret-scan.mjs
```

---

## Đóng góp & Bảo mật

- Xem [CONTRIBUTING.md](CONTRIBUTING.md) trước khi gửi Pull Request.
- Khi phát hiện lỗ hổng bảo mật, vui lòng xem [SECURITY.md](SECURITY.md).

---

## Ủng hộ dự án

Nếu **Delyai Studio** hữu ích với bạn, bạn có thể tặng dự án 1 ⭐ trên GitHub hoặc mời mình ly cà phê qua mã QR bên dưới (hỗ trợ ZaloPay và hơn 50 ứng dụng ngân hàng tại Việt Nam):

<p align="center">
  <img src="docs/donate-qr.jpg" alt="QR ủng hộ - NONG HOANG HOAN (VietQR / ZaloPay)" width="260" />
</p>

---

## Giấy phép (License)

Dự án phát hành theo **Giấy phép MIT** — xem chi tiết tại [LICENSE](LICENSE).

> Lưu ý: Các font trong `assets/fonts/` tuân theo giấy phép mã nguồn mở riêng của từng bộ font (như SIL Open Font License 1.1); xem chi tiết tại `assets/fonts/fonts.json`.
