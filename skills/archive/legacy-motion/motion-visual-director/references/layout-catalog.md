# Danh mục layout

Nguồn sự thật là `assets/layouts.json`; bảng này sinh từ đó. Mục lục: [Bảng tổng hợp](#bảng-tổng-hợp) · [Trường dữ liệu theo layout](#trường-dữ-liệu-theo-layout) · [Phản mẫu](#phản-mẫu)

## Bảng tổng hợp

| id | vai trò hợp | items | tối đa từ | thời lượng (s) | nền gợi ý | thay thế |
|---|---|---|---|---|---|---|
| `hook_title` | hook | — | 8 | 2.5–5 | base | `hook_question`, `big_stat` |
| `hook_question` | hook | — | 10 | 2.5–5 | base | `hook_title`, `big_stat` |
| `big_stat` | point, proof, data | 1 | 8 | 3–6 | base | `stat_row`, `bar_chart` |
| `stat_row` | point, proof, data | 2–3 | 14 | 3.5–7 | base | `big_stat`, `bar_chart`, `icon_grid` |
| `bar_chart` | data, proof | 3–6 | 18 | 4–8 | alt | `stat_row`, `big_stat` |
| `before_after` | point, proof | 2 | 16 | 4–7 | alt | `feature_cards`, `chat_demo` |
| `steps_checklist` | how, point | 3–5 | 22 | 4–8 | alt | `timeline_roadmap`, `feature_cards` |
| `timeline_roadmap` | how, story | 3–5 | 22 | 4–8 | alt | `steps_checklist`, `feature_cards` |
| `feature_cards` | point, feature | 2–4 | 20 | 4–7 | alt | `icon_grid`, `steps_checklist` |
| `icon_grid` | point, feature | 3–6 | 18 | 3.5–7 | accent | `feature_cards`, `stat_row` |
| `quote_card` | proof, story | — | 28 | 3.5–7 | base | `feature_cards`, `big_stat` |
| `code_card` | how, feature | — | 30 | 4–8 | base | `chat_demo`, `steps_checklist` |
| `chat_demo` | feature, how, proof | 2–4 | 30 | 4.5–8 | accent | `code_card`, `quote_card` |
| `image_spotlight` | proof, feature, story | — | 14 | 3.5–7 | base | `feature_cards`, `quote_card` |
| `cta_end` | cta | — | 10 | 3–6 | base | `hook_title` |

## Trường dữ liệu theo layout

| id | dùng khi | dữ liệu (`on_screen`/`items`/…) | recipe | loại cảnh code-video-studio |
|---|---|---|---|---|
| `hook_title` | mở đầu bằng tên/tuyên bố ngắn, chữ lớn kinetic | headline, sub? | `KineticTitle` | `hero` |
| `hook_question` | mở đầu bằng câu hỏi đánh trúng nỗi đau/tò mò | headline (câu hỏi), sub? | `KineticTitle` | `hero` |
| `big_stat` | MỘT con số gây sốc/ấn tượng | items[0]={value,prefix?,suffix?,label} | `CounterStat` | `stat` |
| `stat_row` | 2–3 con số đặt cạnh nhau | items[]={value,prefix?,suffix?,label} | `CounterStat` | `stat` |
| `bar_chart` | so sánh định lượng giữa 3–6 mục | items[]={label,value}, unit? | `BarChart` | — |
| `before_after` | tương phản trước/sau, sai/đúng | items[0]=trước {label,text}, items[1]=sau {label,text} | `SplitCompare` | — |
| `steps_checklist` | các bước làm / danh sách việc cần làm | items[]={title,desc?} | `Timeline` | `steps` |
| `timeline_roadmap` | lộ trình/mốc thời gian | items[]={title,desc?,time?} | `Timeline` | `steps` |
| `feature_cards` | 2–4 tính năng/lợi ích có mô tả ngắn | items[]={title,desc?,icon?} | `GlassCard` | `cards` |
| `icon_grid` | lưới biểu tượng + nhãn ngắn (danh mục, nền tảng) | items[]={title,icon?} | `GlassCard` | `tiles` |
| `quote_card` | trích dẫn/đánh giá khách hàng | quote, author? | `GlassCard` | — |
| `code_card` | đoạn code/lệnh/prompt gõ dần | lines[] (≤8 dòng), language?, title? | `CodeCard` | `cards` |
| `chat_demo` | minh hoạ hội thoại hỏi-đáp | items[]={from:"user"|"ai",text} | `ChatDemo` | `chat` |
| `image_spotlight` | ảnh/video thật làm nhân vật chính (chỉ cảnh này dùng ảnh thật) | image (đường dẫn thật), caption, callouts?[] | `ImageSpotlight` | — |
| `cta_end` | kêu gọi hành động, chốt video | headline, button, url? | `CtaEnd` | `finale` |

`items` của `chat_demo`: `{from:"user"|"ai", text}`; của `before_after`: phần tử 0 = trước, 1 = sau; của `code_card`: dùng `lines[]` ở cấp cảnh, không phải `items`.

## Phản mẫu

- `big_stat` với con số không có nguồn hoặc không có ý nghĩa so sánh ("10 phút" so với gì?). Thêm nhãn đủ để hiểu.
- `bar_chart` với giá trị chênh nhau quá nhỏ hoặc 2 cột: dùng `big_stat`/`before_after`.
- `icon_grid` cho câu dài cần giải thích: dùng `feature_cards`.
- `quote_card` dài hơn ~28 từ: cắt hoặc chuyển thành lời đọc.
- `image_spotlight` khi không có ảnh hợp lệ (bản quyền, rõ nguồn): đổi layout, đừng dùng ảnh tạm.
- `hook_title` dài hơn 8 từ: thành `hook_question` hoặc rút gọn.
- Dùng cùng một layout cho mọi mục của danh sách thay vì để một cảnh chứa danh sách (xem `icon_grid`/`feature_cards`) hoặc xen layout khác nhau.
