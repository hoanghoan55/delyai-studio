# Catalog recipe

Mục lục: [Ánh xạ layout → recipe](#ánh-xạ-layout--recipe) · [Props từng recipe](#props-từng-recipe) · [Giới hạn đã biết](#giới-hạn-đã-biết) · [Thêm layout mới](#thêm-layout-mới)

## Ánh xạ layout → recipe

Xem `layouts.tsx` (`LAYOUTS`) và bảng ở `motion-video-system/references/backends.md`. Mỗi layout nhận `{scene, tokens, durationInFrames, reveals}`; `reveals[i]` = khung (từ đầu cảnh) item i xuất hiện, suy ra từ `timeline.json`.

## Props từng recipe

| Recipe | Props chính | Ghi chú |
|---|---|---|
| `SceneShell` | `tokens, variant, durationInFrames, children, padded` | nền theo `variant`, `tokens.background` (flat/aurora/grid/stripes), mờ vào/ra 6 khung, vùng an toàn (9:16: trên 10%/dưới 23%) |
| `KineticTitle` | `text, sub?, tokens, variant?, delay?, size?, highlight?[]` | từng ký tự vào bằng lò xo; `highlight` tô accent theo từ |
| `GlassCard` | `title, desc?, icon?, index?, delay?, width?, quote?` | khung theo tokens (kính/neubrutal/…); `quote` cho trích dẫn |
| `CounterStat` | `value, prefix?, suffix?, label?, decimals?, delay?, size?, locale?, color?` | đếm 42 khung; định dạng `vi-VN` mặc định |
| `BarChart` | `items[{label,value}], unit?, delay?, locale?` | cột ngang; cột lớn nhất dùng accent |
| `Timeline` | `items[{title,desc?,time?}], orientation: 'row'|'column', delay?, stepFrames?` | đường nối vẽ dần; `stepFrames` neo vào nhịp reveal |
| `CodeCard` | `lines[], title?, delay?, charsPerFrame?, fontSize?` | gõ dần; `# `/`// ` là chú thích; `$ ` là prompt; không tô cú pháp |
| `SplitCompare` | `before{label,text}, after{label,text}, delay?, revealFrames?` | đường chia quét để lộ "sau"; cao cố định 760 px |
| `ChatDemo` | `items[{from,text}], delay?, gapFrames?, charsPerFrame?` | tin AI gõ dần |
| `ImageSpotlight` | `src, caption?, durationInFrames, delay?` | Ken Burns; `src` từ `staticFile()` |
| `CtaEnd` | `headline, button?, url?, delay?` | nút nhịp thở |
| `KaraokeCaptions` | `captions: Caption[], combineMs?, offsetMs?, fontSize?, y?` | tô sáng từ đang đọc; `y` là tỉ lệ chiều cao |
| `Video` | `script, timeline, captions?, musicSrc?, musicBase?` | ghép tất cả |

Tokens: `withFonts(lang)` trả `Tokens` đã gắn font; `TOKENS[lang]` chưa gắn font (dùng cho test).

## Giới hạn đã biết

- Kích thước cố định (chữ 28–48 px, `SplitCompare` 760 px) hợp 1080×1920; 16:9 chạy được nhưng cần xem và chỉnh.
- `BarChart` chỉ ngang; `Timeline` row nên ≤ 4 mục.
- `CodeCard` không tô màu cú pháp.
- `KineticTitle` tách ký tự bằng `Array.from` (an toàn cho dấu dựng sẵn NFC; chuỗi NFD sẽ bị tách rời dấu).
- Layout `image_spotlight` cần ảnh thật hợp lệ ở `public/`.
- `Video.tsx` ném lỗi khi `layout` chưa có trong `LAYOUTS` (cố ý: fail to rõ ràng).

## Thêm layout mới

1. Viết component trong `src/recipes/` nhận `tokens`, props rõ ràng, hoạt ảnh từ frame.
2. Thêm vào `layouts.tsx` (`LAYOUTS['id_moi'] = ...`).
3. Thêm mục vào `motion-visual-director/assets/layouts.json` (`roles`, `items`, `max_words`, `duration`, `alternatives`, `recipe`) và sinh lại `motion-visual-director/references/layout-catalog.md` từ `layouts.json`.
4. Thêm quy tắc cue vào `motion-audio-director/scripts/cue_sheet.py` nếu layout cần SFX riêng (nếu không, chỉ có SFX vào/ra cảnh).
5. Thêm một cảnh mẫu vào `scripts/smoke_test.tsx` rồi chạy `run_checks.sh`.
