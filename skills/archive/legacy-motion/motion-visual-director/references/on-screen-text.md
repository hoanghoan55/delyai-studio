# Chữ trên màn hình

Mục lục: [Giới hạn](#giới-hạn) · [Phân cấp](#phân-cấp) · [Thời gian đọc](#thời-gian-đọc) · [Số và định dạng](#số-và-định-dạng) · [Khổ dọc](#khổ-dọc)

## Giới hạn

| Thành phần | Tối đa |
|---|---|
| headline (hook/cta) | 8 từ |
| nhãn item | 3 từ (icon_grid: 2) |
| mô tả item | 8 từ |
| tiêu đề cảnh (pill/title) | 4 từ |
| tổng chữ cả cảnh | `max_words` trong layouts.json |

Chữ trên màn hình **bổ sung** lời đọc: từ khoá, con số, nhãn. Không chép nguyên câu lời đọc (đã có phụ đề/karaoke nếu cần).

## Phân cấp

1. Một thứ lớn nhất cảnh (headline/con số).
2. Nhãn/tiêu đề phụ.
3. Mô tả mờ hơn.
Mỗi cảnh nhấn **1–2 từ khoá** bằng màu accent; đừng nhấn cả câu.

## Thời gian đọc

Người xem cần khoảng `từ ÷ 3 + 0.7` giây để đọc một dòng chữ (xấp xỉ). Cảnh có 12 từ chữ ⇒ ≥ ~4.7 s nếu người xem phải đọc hết; vì vậy giữ chữ ít và để lời đọc gánh nội dung.

## Số và định dạng

Số tiếng Việt: dấu chấm ngăn nghìn, dấu phẩy thập phân (`1.234,5`) — recipe dùng `toLocaleString('vi-VN')`. Phần trăm sát số (`85%`). Đơn vị ngắn gọn. Số lớn viết gọn (`10M+` hoặc "10 triệu") và đọc đầy đủ trong `say`.

## Khổ dọc

Chừa vùng trên/dưới cho UI nền tảng (xem `motion-video-qa/references/platform-specs.md`); đặt nội dung chính trong khoảng giữa; phụ đề/karaoke khoảng 60–68% chiều cao.
