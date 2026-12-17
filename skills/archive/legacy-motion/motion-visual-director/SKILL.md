---
name: motion-visual-director
description: Turn narration into a scene-by-scene visual script (script.json) for motion-graphics videos - choose a layout per scene from a catalog, avoid repeated layouts, rotate background variants, set durations and on-screen text, pick a design language (neubrutalism, glass-dark, web3, luxury, playful, corporate, sale), and validate the result with a script. Use when the user wants a storyboard, scene plan, "dựng cảnh", "chọn layout", "kịch bản cảnh JSON", "visual director", or when a pipeline needs to map narration to layouts; also use to review, repair or rebalance an existing scene script (repeated layouts, too much text, wrong pacing). Output feeds motion-audio-director and motion-scene-coder.
---

# Motion Visual Director

Biến `narration.json` thành `script.json`: mỗi đoạn lời → một cảnh có **layout**, **thời lượng**, **chữ trên màn hình**, **item**, **nền** và **chuyển cảnh**. Đây là bước quyết định video có nhịp thị giác hay không.

**Vào**: `narration.json`, `brief.json`, (tuỳ chọn) `style_tokens.json`. **Ra**: `script.json` (schema ở `motion-video-system/references/schemas.md`). **Danh mục layout**: `assets/layouts.json` (đọc bảng người đọc ở `references/layout-catalog.md`). **Cổng**: `scripts/validate_script.py`.

## Quy trình (5 bước)

1. **Tìm thông điệp lõi & chia đoạn.** Mỗi cảnh chỉ mang một ý. Đoạn lời chứa hai ý khác loại → tách hai cảnh.
2. **Ánh xạ ngữ nghĩa → layout** bằng bảng quyết định bên dưới. Ghi lý do ngắn cho mỗi lựa chọn (để người dùng duyệt).
3. **Khử trùng layout & xoay nền.** Không hai cảnh liền kề cùng layout; không ba cảnh liền cùng `bg_variant`. Dùng `alternatives` của layout để thay.
4. **Đặt thời lượng & chữ trên màn hình.** `duration_s` ≈ lời đọc + ~0.9 s thở, kẹp vào khoảng của layout; chữ ≤ giới hạn (`references/on-screen-text.md`). Thời lượng cuối cùng do Audio Director tính lại theo độ dài giọng thật — con số ở đây là **ước lượng để kiểm tra**.
5. **Chọn ngôn ngữ thiết kế** (`references/design-languages.md`) và ghi vào `meta.design_language`.

Rồi chạy: `python3 scripts/validate_script.py script.json` (thêm `--fix fixed.json` để tự đổi layout trùng, kẹp thời lượng, đảo nền). Lỗi còn lại là việc cần quyết định của bạn (item sai số lượng, role không hợp layout).

## Bảng quyết định: dấu hiệu trong lời → layout

| Dấu hiệu trong đoạn lời | Layout |
|---|---|
| cảnh đầu, câu hỏi/nỗi đau | `hook_question` |
| cảnh đầu, tên/tuyên bố | `hook_title` |
| một con số/phần trăm là trọng tâm | `big_stat` |
| hai–ba con số cạnh nhau | `stat_row` |
| so sánh giá trị giữa các mục | `bar_chart` |
| "trước/sau", "thay vì", "từ … thành" | `before_after` |
| "bước một/hai/ba", "đầu tiên, sau đó" | `steps_checklist` |
| mốc thời gian, lộ trình, giai đoạn | `timeline_roadmap` |
| 2–4 lợi ích/tính năng có giải thích | `feature_cards` |
| 3–6 danh từ ngắn (nền tảng, danh mục) | `icon_grid` |
| lời nhận xét/trích dẫn | `quote_card` |
| lệnh, đoạn code, prompt | `code_card` |
| hội thoại, hỏi–đáp | `chat_demo` |
| cần ảnh thật (sản phẩm, địa điểm, người) | `image_spotlight` |
| cảnh cuối, kêu gọi hành động | `cta_end` |

Không khớp mục nào → nghĩ lại ý của đoạn trước khi nghĩ tới layout mới; thường là đoạn đang chứa hai ý.

## Nhịp thị giác (tóm tắt; chi tiết `references/pacing-and-rhythm.md`)

- Độ dài cảnh trung bình 4–6 s (explainer) hoặc 2.5–4.5 s (TikTok nhanh); không cảnh nào dưới tối thiểu của layout.
- Xoay `bg_variant`: `base → alt → accent → base…`; cảnh dày chi tiết dùng nền sáng/alt, cảnh cảm xúc/số liệu dùng nền tối/base.
- Cảnh cuối là `cta_end`; cảnh đầu có chuyển động ngay từ khung đầu.
- Ít nhất ba loại layout khác nhau trong video 30 s.

## Khi người dùng có video mẫu

Dùng `style_tokens.json` từ `motion-reference-analyzer`: `pacing.avg_scene_s` → độ dài cảnh, `rhythm` → chuỗi `bg_variant` (D→base, L→alt), `text.avg_words_per_scene` → ngưỡng chữ, `palette` → tokens, `audio.bpm` → nhạc. Bắt chước **phong cách và nhịp**, không sao chép nội dung/tài sản của video mẫu.

## Adapter cho hệ thống có layout riêng

Nếu repo của người dùng có bộ layout riêng (tên khác, số lượng khác): copy `assets/layouts.json`, đổi `id`, `recipe`, giữ nguyên `roles`, `items`, `duration`, `max_words`, `alternatives` (validator dựa vào đó). Chạy `validate_script.py --layouts <file của bạn>`. Nếu một layout của repo không có `alternatives`, thêm tay 2–3 layout cùng ngữ nghĩa, nếu không `--fix` không đổi được khi trùng.

## Chất lượng

- Mỗi cảnh trả lời được "người xem nhìn vào đâu đầu tiên?" — một điểm nhấn.
- Chữ trên màn hình *bổ sung* lời đọc, không chép lại.
- Số item khớp layout (xem `items` trong catalog); danh sách >4 mục → tách cảnh.
- `image_spotlight` là cảnh duy nhất dùng ảnh/video thật; các cảnh khác vẽ bằng code.
- Ghi chú những chỗ bạn *không chắc* (ví dụ: không rõ có ảnh thật không) thay vì giả định.
