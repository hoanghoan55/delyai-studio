---
name: motion-video-system
description: Master playbook for building motion-graphics video systems end to end - orchestrates the whole pipeline from a brief or topic to a finished video (fact grounding, narration, scene script, audio and timing, scene code, render, QA), defines the JSON hand-off schemas between stages, and routes to the specialist skills (motion-copywriter, motion-visual-director, motion-scene-coder, motion-audio-director, motion-video-qa, motion-reference-analyzer, code-video-studio). Use whenever the user wants to design, build, extend, debug or prompt an AI or automated video-generation pipeline, or to produce an explainer/promo/TikTok/Reels/Shorts motion-graphics video end to end with Remotion, HyperFrames or canvas - including "làm video tự động", "hệ thống tạo video", "kịch bản cảnh JSON", "scene studio", "video explainer", "video TikTok". Start here whenever it is unclear which video skill applies.
---

# Motion Video System (bộ skill chung)

Bộ skill này mô tả **một hệ thống sản xuất video motion graphics** theo từng vai trò, độc lập với renderer (Remotion là mặc định cho ứng dụng; HyperFrames và canvas/WebAudio là lựa chọn khác). Mỗi vai trò có một skill riêng và một **hợp đồng đầu vào/đầu ra bằng JSON** để các bước nối được với nhau, dù người thực hiện là bạn, một LLM agent hay một người.

## Bộ skill

| Skill | Vai trò | Vào → Ra |
|---|---|---|
| `motion-reference-analyzer` | Bóc tách video mẫu thành số liệu + design tokens | video mẫu → `style_tokens.json` + `style_brief.md` |
| `motion-copywriter` | Viết lời đọc có cấu trúc, có nguồn | brief + facts → `narration.json` |
| `motion-visual-director` | Chọn layout, nhịp, ngôn ngữ thiết kế | narration → `script.json` (cảnh) |
| `motion-audio-director` | Giọng đọc, thời gian, SFX, nhạc, mix | script → `timeline.json`, `captions.json`, `master` |
| `motion-scene-coder` | Viết/ghép code cảnh (Remotion TSX) + lint | script + timeline → code cảnh |
| `motion-video-qa` | Kiểm tra kỹ thuật, phê bình, giao hàng | video → `qa_report.json` + bản giao |
| `code-video-studio` | Engine canvas + WebAudio offline xuất mp4 nhanh | `spec.json` → mp4 |

## Đường ống

1. **Brief & nền tảng** — mục tiêu, khán giả, độ dài, khổ (9:16/16:9), ngôn ngữ, phong cách. Có video mẫu thì chạy `motion-reference-analyzer` trước.
2. **Nghiên cứu/ground truth** — gom dữ kiện có nguồn vào `facts.json` (không bịa số liệu).
3. **Copywriter** → `narration.json`. Cổng: `motion-copywriter/scripts/narration_check.py`.
4. **Visual Director** → `script.json`. Cổng: `motion-visual-director/scripts/validate_script.py`.
5. **Audio Director** → giọng từng cảnh + `durations.json` → `cue_sheet.py` → `timeline.json` (**giọng quyết định thời lượng cảnh**) → SFX/nhạc → `mix_master.py`.
6. **Scene Coder** → lặp PLAN → BUILD → LINT → CRITIC → FIX (tối đa 3 vòng). Cổng: `motion-scene-coder/scripts/run_checks.sh`.
7. **Render** (Remotion/HyperFrames/canvas).
8. **QA & giao hàng** → `motion-video-qa/scripts/qa_video.py`, contact sheet, nghe thử, đóng gói.

Thứ tự này là xương sống: **lời → bố cục → tiếng/thời gian → code → render**. Đừng code cảnh trước khi có `timeline.json`, vì thời lượng thật nằm ở độ dài giọng đọc.

## Cách chạy một việc

- Tìm thư mục của từng skill con trong danh sách skill khả dụng; script nằm ở `<skill>/scripts/`, tài sản ở `<skill>/assets/`.
- Đọc SKILL.md của skill con **đúng lúc bước đó bắt đầu** (không đọc hết từ đầu).
- Giữ mọi artifact trong một thư mục dự án: `brief.json`, `facts.json`, `narration.json`, `script.json`, `vo/`, `timeline.json`, `captions.json`, `src/` (code cảnh), `out/`. Schema ở `references/schemas.md`.
- Mỗi cổng chất lượng phải PASS (hoặc cảnh báo đã được cân nhắc) trước khi sang bước sau.

## Chọn renderer

| Tình huống | Chọn |
|---|---|
| Ứng dụng/SaaS, cảnh do code (cả AI sinh code), render server/serverless, React sẵn có | **Remotion** (`motion-scene-coder`) |
| Pipeline dựa HTML + GSAP, caption karaoke 3 luồng | **HyperFrames** (quy ước ở `references/backends.md`) |
| Cần mp4 nhanh, chạy offline, không trình duyệt, 15–60 s, kèm nhạc/SFX/TTS tổng hợp | **code-video-studio** |

Chi tiết, bảng ánh xạ layout ↔ recipe ↔ loại cảnh của code-video-studio, và lưu ý giấy phép: `references/backends.md`.

## Định tuyến theo yêu cầu

| Người dùng nói | Đi tới |
|---|---|
| "Làm video từ chủ đề/link/kịch bản" | chạy cả đường ống từ bước 1 |
| "Làm giống video này" | `motion-reference-analyzer` → `motion-visual-director` |
| "Viết lời/hook/CTA" | `motion-copywriter` |
| "Cảnh này nhìn chán/lộn xộn/chữ quá nhiều" | `motion-visual-director` (bố cục) rồi `motion-scene-coder` (code) |
| "Giọng lệch hình / phụ đề lệch / nhạc át tiếng" | `motion-audio-director` |
| "Code cảnh bị lỗi/nháy/khác giữa các lần render" | `motion-scene-coder` (lint + quy tắc tái lập) |
| "Sẵn sàng đăng chưa / xuất cho TikTok" | `motion-video-qa` |
| "Dựng nhanh mp4 có tiếng, không cài gì nặng" | `code-video-studio` |
| "Thiết kế hệ thống agent tạo video" | `references/roles-and-prompts.md` |

## Trung thực về những gì kiểm tra được

- Kiểm tra được bằng máy: kiểu TypeScript, lint tái lập, lỗi runtime khi render SSR (không cần trình duyệt), thông số file (kích thước, codec, độ dài, LUFS, true peak, khung đen), nhịp đổi cảnh, trùng layout, tốc độ đọc.
- **Không kiểm tra được nếu không có người hoặc trình duyệt**: hình ảnh *trông ra sao* khi render thật, phát âm TTS, cảm nhận nhạc/nhịp, độ "đã". Luôn nói rõ phần nào đã đo, phần nào cần người xem/nghe, và đề nghị render still/preview thật trước khi hứa.
- Số liệu nền tảng (độ dài tối đa, vùng an toàn, mục tiêu độ ồn) thay đổi và nguồn công khai không thống nhất: tra tài liệu chính thức khi sắp đăng (xem `motion-video-qa/references/platform-specs.md`).

## Lỗi thường gặp của cả hệ thống

- Viết kịch bản dài rồi *ép* hình vào → hình dày chữ, nhịp dồn. Viết lời theo ngân sách từ (xem copywriter).
- Hai cảnh liền kề cùng layout/cùng nền → nhàm. Visual Director phải khử trùng lặp.
- Để LLM tự do viết CSS animation/`Math.random` trong cảnh → render mỗi lần một khác. Bắt buộc qua lint.
- Đo độ dài bằng ước lượng thay vì độ dài file giọng thật → lệch tiếng. Luôn dùng `durations.json`.
- Số liệu/tuyên bố không nguồn trong lời đọc. Mọi con số phải trỏ về `facts.json`.
