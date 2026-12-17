# Renderer (backend)

Mục lục: [So sánh](#so-sánh) · [Remotion](#remotion) · [HyperFrames](#hyperframes) · [code-video-studio](#code-video-studio) · [Ánh xạ layout](#ánh-xạ-layout) · [Quy tắc tái lập](#quy-tắc-tái-lập-mọi-backend)

## So sánh

| | Remotion | HyperFrames | code-video-studio |
|---|---|---|---|
| Cảnh viết bằng | React/TSX (kể cả AI sinh code) | HTML + GSAP timeline | spec JSON → thư viện cảnh canvas |
| Cần trình duyệt headless | có | có | không (node-canvas) |
| Âm thanh | `<Audio>` + file | theo cấu trúc dự án | tổng hợp WebAudio + TTS offline, tự mix |
| Hợp với | SaaS/render server, hệ agent sinh cảnh | pipeline HTML hiện có | mp4 nhanh 15–60 s, offline |
| Kiểm chứng trong bộ skill này | type-check TS với Remotion 4.0.533; smoke test SSR 450 lần render; **chưa render hình thật** | chưa kiểm chứng | render đủ 1080p + QA |

## Remotion

- Mọi hoạt ảnh suy ra từ `useCurrentFrame()`; không CSS transition/animation, không `Math.random`/`Date.now`, không timer. `motion-scene-coder/scripts/lint_scene.py` kiểm tra các mẫu này.
- Gói đã dùng trong các recipe: `remotion`, `@remotion/google-fonts` (subset `vietnamese`), `@remotion/captions`, `@remotion/transitions`. Giữ **cùng một phiên bản** cho mọi gói `@remotion/*`.
- **Giấy phép**: Remotion in ra thông báo rằng một số công ty phải có giấy phép để dùng (xem remotion.dev/license). Nếu sản phẩm thương mại/SaaS, đọc điều khoản hiện hành và xác định mình có thuộc diện phải mua giấy phép không trước khi triển khai (bộ skill này không đưa ra kết luận pháp lý).
- Không thể render thật khi sandbox không tải được Chrome headless; khi đó chỉ type-check + smoke SSR, còn xem hình phải chạy trên máy có trình duyệt (`npx remotion still` / `render`).

## HyperFrames

Quy ước do chủ dự án cung cấp (hãy đối chiếu với phiên bản đang cài trước khi dựa vào):
- Sub-composition khai báo bằng `data-composition-src` (không dùng `class="clip"`).
- Timeline GSAP phải tạo ở trạng thái paused và đăng ký vào `window.__timelines[compositionId]`.
- Bắt buộc có thời lượng hữu hạn (ví dụ `tl.set({}, {}, DURATION)`); lặp vô hạn làm hỏng render.
- Cài cục bộ trong sandbox hạn chế: `npm install hyperframes --ignore-scripts` (tránh tải binary).
GSAP chỉ hợp lệ ở đây; lint của Remotion sẽ báo lỗi nếu GSAP xuất hiện trong cảnh Remotion.

## code-video-studio

Skill độc lập (đã cài kèm). Đọc `spec.json` gồm lời đọc + danh sách cảnh (hero, chat, cards, rings, tiles, stat, steps, finale), tự sinh giọng, dàn thời gian theo giọng, nhạc/SFX trên lưới nhịp, xuất mp4 1080p. Chỉ khổ 16:9.

## Ánh xạ layout

| layout (visual-director) | recipe Remotion (scene-coder) | loại cảnh code-video-studio |
|---|---|---|
| hook_title, hook_question | `KineticTitle` | `hero` |
| big_stat, stat_row | `CounterStat` | `stat` |
| bar_chart | `BarChart` | — |
| before_after | `SplitCompare` | — |
| steps_checklist, timeline_roadmap | `Timeline` | `steps` |
| feature_cards | `GlassCard` | `cards` |
| icon_grid | `GlassCard` (lưới) | `tiles` |
| quote_card | `GlassCard` (quote) | — |
| code_card | `CodeCard` | `cards` (art `code`, hạn chế) |
| chat_demo | `ChatDemo` | `chat` |
| image_spotlight | `ImageSpotlight` | — |
| cta_end | `CtaEnd` | `finale` |

Repo có layout riêng (ví dụ 19 layout của một hệ thống đang chạy): đổi `id` trong `layouts.json` và `LAYOUTS` trong `layouts.tsx` cho khớp; giữ nguyên các trường `roles`, `items`, `duration`, `alternatives` vì validator và cue_sheet dựa vào đó.

## Quy tắc tái lập (mọi backend)

1. Cùng input → cùng khung hình. Ngẫu nhiên phải có seed.
2. Thời lượng mọi thứ suy ra từ dữ liệu (độ dài giọng), không nhập tay.
3. Font nạp trước khi vẽ và có bộ ký tự tiếng Việt.
4. Không phụ thuộc mạng lúc render (ảnh/âm thanh đã tải về `public/`).
