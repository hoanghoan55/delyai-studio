---
name: motion-scene-coder
description: Write, assemble and check the code for motion-graphics scenes in Remotion (React/TSX) - a tested recipe library (kinetic title, glass card, counter, bar chart, timeline, code card, before/after, chat, image spotlight, CTA, karaoke captions, transitions), 7 design-language tokens with Vietnamese-capable fonts, determinism rules, a static linter and a no-browser smoke test, plus the bounded PLAN-BUILD-LINT-CRITIC-FIX loop for AI-written scenes. Use when the user wants scene components, "code cảnh Remotion", "scene tsx", AI-generated scene code, fixing flicker or non-deterministic renders, adding a new layout or animation, karaoke captions, or reviewing scene code; also relevant for HyperFrames/canvas scenes where the determinism and design rules apply.
---

# Motion Scene Coder

Biến `script.json` + `timeline.json` thành **code cảnh chạy được và tái lập được**. Ưu tiên ghép **recipe đã kiểm tra** (`assets/recipes/`) trước khi viết code mới; code tuỳ biến chỉ khi recipe không diễn đạt được ý.

**Vào**: `script.json`, `timeline.json`, `captions.json`, tokens/design language. **Ra**: thư mục `src/` (composition + layouts). **Cổng**: `scripts/run_checks.sh`.

## Những gì đã được kiểm tra (nói đúng mức)

- Toàn bộ `assets/recipes/*.tsx` **qua type-check strict** với `remotion` 4.0.533 (+ `@remotion/google-fonts`, `captions`, `transitions`, `player`, React 19).
- **Smoke test runtime không cần trình duyệt**: render SSR qua `<Player>` trong jsdom cho 15 layout × 7 design language × 4 khung hình (+ 16:9) — 450 lần, không lỗi ném ra.
- `lint_scene.py` chạy sạch trên các recipe; bắt đúng các mẫu xấu trên file thử.
- **Chưa kiểm tra**: hình ảnh *trông ra sao* khi render thật (sandbox không tải được Chrome headless). Chữ có tràn/đẹp không, chuyển động có mượt/hợp gu không → phải render still/preview thật (`npx remotion still …` hoặc Studio) trước khi cam kết. Recipe viết cho canvas 1080×1920; 16:9 chạy được nhưng chưa xem trực quan.

## Quy trình (PLAN → BUILD → LINT → CRITIC → FIX)

1. **PLAN** — cho từng cảnh chọn recipe + props từ `script.json` (bảng ánh xạ ở `references/recipes.md`); ghi rõ chỗ cần code tuỳ biến và vì sao recipe không đủ. Chưa viết code.
2. **BUILD** — thêm vào `layouts.tsx` (map `id layout → component`), ghép recipe; tuân quy tắc `references/remotion-rules.md`; dùng `tokens` thay màu/font viết cứng.
3. **LINT** — `bash scripts/run_checks.sh src ./src/Video` (tsc + lint + smoke). Có LỖI → FIX, chưa sang CRITIC.
4. **CRITIC** — render still ở khung đầu/giữa/cuối từng cảnh, chấm theo `motion-video-qa/references/critic-rubric.md`; liệt kê lỗi cụ thể (chữ tràn, tương phản, trống, lệch tiếng).
5. **FIX** — sửa **đúng** các lỗi đã nêu, ghi lại thay đổi. **Tối đa 3 vòng**; hết vòng vẫn lỗi → thay cảnh bằng recipe thuần và báo người dùng, đừng tiếp tục vá.

## Bắt đầu nhanh trong một repo Remotion

```bash
npm i remotion @remotion/google-fonts @remotion/captions @remotion/transitions   # cùng một phiên bản cho mọi gói @remotion/*
cp -r <skill>/assets/recipes src/recipes && cp <skill>/assets/tsconfig.recipes.json tsconfig.json   # nếu repo chưa có tsconfig
# đặt script.json, timeline.json vào src/recipes/data/ (hoặc truyền qua inputProps); đặt vo/ và sfx/ vào public/
npx remotion studio src/index.ts      # xem thật (cần trình duyệt)
bash <skill>/scripts/run_checks.sh src/recipes ./src/recipes/Video
```
`Root.tsx` mẫu đọc `fps`/`durationInFrames` từ `timeline.json` (qua `calculateMetadata`) nên video luôn khít giọng đọc.

## Cấu trúc recipe

`tokens.ts` (7 design language, nạp font Việt) · `anim.ts` (lò xo, tiến độ, ducking, màu chữ) · `SceneShell.tsx` (nền, vùng an toàn, mờ vào/ra, aurora/grid/stripes) · các recipe: `KineticTitle`, `GlassCard`, `CounterStat`, `BarChart`, `Timeline`, `CodeCard`, `SplitCompare`, `ChatDemo`, `ImageSpotlight`, `CtaEnd`, `KaraokeCaptions`, `TransitionExample` · `layouts.tsx` (15 layout → component) · `Video.tsx` (ghép cảnh, giọng, SFX, nhạc hạ khi có tiếng, phụ đề) · `Root.tsx`.

## Viết cảnh tuỳ biến

Chỉ khi cần: copy một recipe gần nhất, đổi tối thiểu; mọi hoạt ảnh suy ra từ `useCurrentFrame()`; nhận `tokens`; xử lý văn bản dài (co chữ/wrap); thêm vào `LAYOUTS`; thêm layout vào `layouts.json` của `motion-visual-director` nếu muốn Visual Director chọn được. Chi tiết, kể cả cách đăng ký `cue_sheet`: `references/recipes.md`.

## Quy tắc không thương lượng (rút gọn; đầy đủ ở `references/remotion-rules.md`)

1. Hoạt ảnh chỉ từ `useCurrentFrame()` (`interpolate`/`spring`); **không** CSS transition/animation, `@keyframes`, timer, `Math.random`, `Date.now`.
2. Ngẫu nhiên có seed: `random('seed')` của remotion.
3. Font nạp bằng `loadFont` với subset `vietnamese`; chuỗi NFC; `line-height` ≥ 1.15 cho tiếng Việt.
4. Ảnh `<Img>`, video `<OffthreadVideo>`; tài nguyên trong `public/` + `staticFile()`; không phụ thuộc mạng lúc render.
5. Cỡ chữ ≥ 24 px trên canvas 1080; nội dung chính trong vùng an toàn.
6. Mỗi vật xuất hiện có mốc `delay` rõ ràng (từ `reveals` của timeline); không tự đoán thời gian.
7. Giấy phép Remotion: kiểm tra điều khoản hiện hành cho dự án thương mại (xem `motion-video-system/references/backends.md`).

## Khi cảnh lỗi

Tra `references/lint-and-critic.md` (bảng lỗi → nguyên nhân → cách sửa). Các lỗi hay gặp: nháy/khác nhau giữa các lần render (CSS animation hoặc random), chữ Việt thiếu dấu (font sai subset), âm thanh lệch (dùng độ dài ước lượng), render chậm (nhiều `backdropFilter`/blur lớn).
