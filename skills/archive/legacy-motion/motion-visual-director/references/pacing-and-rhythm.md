# Nhịp và độ dài cảnh

Mục lục: [Độ dài theo vai trò](#độ-dài-theo-vai-trò) · [Nhịp tổng thể](#nhịp-tổng-thể) · [Xoay nền](#xoay-nền) · [Chuyển cảnh](#chuyển-cảnh) · [Kiểm tra](#kiểm-tra)

## Độ dài theo vai trò

| Vai trò | Khoảng (s) | Ghi chú |
|---|---|---|
| hook | 2.5–4.5 | ngắn; chuyển động ngay |
| point | 3–6 | một ý |
| data | 4–7 | cần thời gian cho số đếm/cột lên |
| how/feature | 4–8 | tăng theo số item (mỗi item ~1–1.5 s) |
| proof | 3.5–6 | quote/số liệu; đủ thời gian đọc |
| story | 3.5–7 | |
| cta | 3–5 | cuối cùng, có khoảng lặng ~1 s sau câu |

Khoảng này khớp `duration` trong `layouts.json`; validator cảnh báo khi vượt. Thời gian thật = max(tối thiểu layout, lời đọc + khoảng thở), do `cue_sheet.py` tính.

## Nhịp tổng thể

- 9:16 TikTok/Reels/Shorts nhanh: cảnh 2.5–4.5 s, 8–14 cảnh cho 45 s.
- Explainer 16:9: cảnh 4–7 s.
- Xen cảnh "đặc" (nhiều chi tiết) với cảnh "thoáng" (một ý lớn: big_stat, hook, quote).
- Đừng đặt hai cảnh "đặc" liền nhau.
- Tránh cảnh dài hơn ~8 s không có biến đổi thị giác mới.

## Xoay nền

`bg_variant`: `base` (nền chính), `alt` (nền đảo hoặc bề mặt thứ hai), `accent` (nền màu nhấn). Mẫu 30 s: `base, alt, base, alt, accent, base`. Quy tắc: không 3 cảnh liền cùng variant; cảnh `cta_end` thường `base` hoặc `accent`; cảnh có ảnh thật dùng `base` (ảnh phủ kín).

## Chuyển cảnh

`transition_out`: `wipe` (mặc định, quét sọc/màu trên nhịp), `slide`, `fade`, `none`. Dùng cùng một họ chuyển cảnh trong một video; `none` khi muốn cảnh trôi liền. Chuyển cảnh chồng lấn (TransitionSeries) làm tổng thời lượng *ngắn đi* — xem `motion-scene-coder/assets/recipes/TransitionExample.tsx`.

## Kiểm tra

`validate_script.py` kiểm: layout hợp lệ, trùng layout, role hợp layout, thời lượng trong khoảng, tốc độ đọc (từ/giây trong cửa sổ lời đọc), chữ trên màn hình, số item, ba cảnh liền cùng nền, tổng so với mục tiêu, số cảnh hợp lý.
