# Hướng dẫn đọc số liệu

Mục lục: [Cảnh](#cảnh) · [Palette](#palette) · [Chuyển động](#chuyển-động) · [Chữ (OCR)](#chữ-ocr) · [Âm thanh](#âm-thanh) · [Khi kết quả lạ](#khi-kết-quả-lạ)

## Cảnh

- Thuật toán: lấy mẫu 10 khung/giây, thu nhỏ 96×54, tính **màu trung bình của viền khung**; một cảnh là đoạn màu viền ổn định ≥ 0.6 s; các đoạn chuyển tiếp ngắn (wipe/mờ dần) bị bỏ và ranh giới đặt ở giữa khoảng chuyển tiếp. Bền hơn `select=gt(scene,x)` của ffmpeg với wipe/mờ dần (đã đo: `select` bỏ sót ranh giới 9,4 s của video thử; thuật toán viền khớp đủ 5/5).
- `--tol` (mặc định 40, khoảng cách Euclid RGB): hạ nếu bỏ sót cảnh có màu nền gần nhau; tăng nếu nền có chuyển động lớn làm chia nhỏ.
- Hạn chế: hai cảnh liền cùng màu nền và chuyển bằng cắt thẳng sẽ bị gộp; nền ảnh/video thật biến thiên mạnh có thể bị chia thừa.
- `pacing.cuts_per_min` = (số cảnh − 1) / phút. Nhãn gợi ý (thang kinh nghiệm, không phải chuẩn): < 10 chậm, 10–20 vừa, > 20 nhanh.

## Palette

K-means (k=8, có seed) trên điểm ảnh của toàn video, gộp màu cách nhau < 28. `roles`: **ink** = màu tối nhất có tỉ lệ đáng kể, **paper** = sáng nhất đáng kể, **accents** = tối đa 3 màu bão hoà cao nhất còn lại. Đây là *gợi ý* để người duyệt; chữ/viền mảnh chiếm ít điểm ảnh nên màu của chúng có thể không xuất hiện — nhìn khung hình để bổ sung. `share` là tỉ lệ điểm ảnh.

## Chuyển động

`motion` = chênh lệch tuyệt đối trung bình giữa các khung xám liên tiếp (thang 0–255) mỗi cảnh; `motion_level` low/mid/high là **tương đối** (tam phân vị trong chính video đó), không so được giữa các video. Cảnh `low` kéo dài > 1.5 s là cảnh thiếu chuyển động nền.

## Chữ (OCR)

Chạy tesseract (`--psm 11`) trên khung 85% mỗi cảnh. Ngôn ngữ mặc định `vie+eng` nếu có dữ liệu tiếng Việt. Chữ cách điệu/đậm/nghiêng thường sai dấu. Dùng cho: *số từ trung bình mỗi cảnh* (mật độ chữ), không dùng làm nội dung. Muốn chính xác hơn: trích khung full-res (`frames_at.sh`) và đọc bằng mắt.

## Âm thanh

- LUFS/LRA/true peak: `ebur128` (đo độc lập, đáng tin).
- BPM: tự tương quan của đường bao onset; trả về `bpm` đã đưa về dải 90–180 và `confidence` (đỉnh tự tương quan / năng lượng). Đã đo: video 128 bpm → 129 (tin cậy 0,33). Nhạc không có nhịp rõ → kết quả vô nghĩa; kiểm tra bằng tai/đếm tay.

## Khi kết quả lạ

| Hiện tượng | Thử |
|---|---|
| Quá nhiều cảnh | tăng `--tol` (50–60); nền có hạt/video thật |
| Quá ít cảnh | giảm `--tol` (25–30) |
| Palette toàn xám | video có nhiều ảnh thật; xem `all[]` và nhìn khung |
| OCR rỗng | cài `tesseract-ocr-vie`; chữ quá nhỏ/nghệ thuật |
| Không có BPM | video không có audio hoặc < 4 s |
