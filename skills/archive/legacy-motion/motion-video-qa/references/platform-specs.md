# Thông số nền tảng

Mục lục: [Cách đọc bảng này](#cách-đọc-bảng-này) · [Bảng so sánh](#bảng-so-sánh) · [Chi tiết và nguồn](#chi-tiết-và-nguồn) · [Vùng an toàn](#vùng-an-toàn) · [Cài đặt xuất đề xuất](#cài-đặt-xuất-đề-xuất) · [Cần kiểm tra lại](#cần-kiểm-tra-lại)

## Cách đọc bảng này

Tra ngày **2026-10-09**. Thông số nền tảng thay đổi và nguồn không chính thức hay mâu thuẫn; cột "độ tin cậy": **chính thức** (trang hỗ trợ của nền tảng), **thứ cấp** (blog/hướng dẫn bên thứ ba), **mâu thuẫn** (các nguồn khác nhau). Trước khi đăng thật: mở lại trang chính thức.

## Bảng so sánh

| | TikTok | Instagram Reels | YouTube Shorts | YouTube (16:9) |
|---|---|---|---|---|
| Khổ khuyến nghị | 9:16, 1080×1920 (thứ cấp) | 9:16, 1080×1920 (thứ cấp) | 9:16 dọc (thứ cấp) | 16:9, 1920×1080 |
| Định dạng | .mp4/.mov, H.264 | .mp4/.mov, H.264/AAC (thứ cấp) | .mp4, H.264/AAC | MP4, H.264, AAC-LC (chính thức) |
| Độ dài tối đa | **mâu thuẫn** (xem dưới) | **mâu thuẫn** (xem dưới) | nhiều nguồn thứ cấp: 3 phút | — |
| Độ dài nên nhắm (video motion) | 15–60 s | 15–60 s | 15–60 s | theo nội dung |

## Chi tiết và nguồn

**TikTok — quảng cáo (trang chính thức Ads Manager "video ads specifications")**: video quảng cáo in-feed: tỉ lệ 9:16, 1:1 hoặc 16:9; độ phân giải tối thiểu 540×960 (hoặc 640×640, 960×540); định dạng .mp4, .mov, .mpeg, .3gp, .avi; **5–60 giây**; dung lượng ≤ 500 MB; **bắt buộc có audio**. Hướng dẫn thứ cấp khuyến nghị 1080×1920 và H.264. Đây là thông số **quảng cáo**; đăng bài hữu cơ có giới hạn riêng (độ dài tối đa thay đổi theo thời điểm/tài khoản và các nguồn bên thứ ba không thống nhất → kiểm tra trong ứng dụng).

**YouTube (trang hỗ trợ chính thức "Recommended upload encoding settings")**: container MP4 (không edit list; moov atom ở đầu tệp), audio AAC-LC (hoặc Opus), **lấy mẫu 48 kHz**, video H.264, quét liên tục (progressive), GOP bằng nửa tốc độ khung, khung hình giữ như lúc quay/dựng (24/25/30/48/50/60), 4:2:0, BT.709 cho SDR; không giới hạn bitrate nhưng có khuyến nghị theo độ phân giải.

**YouTube Shorts**: các nguồn thứ cấp nhất quán rằng độ dài tối đa là 3 phút (tăng từ 60 s) — chưa đối chiếu với trang chính thức trong lần tra này.

**Instagram Reels**: độ dài tối đa **mâu thuẫn** giữa các nguồn (90 giây / 3 phút / dài hơn tuỳ thời điểm). Đừng dựa vào mức tối đa; nhắm 15–60 s và kiểm tra trong ứng dụng.

**Độ ồn**: nhiều nguồn thứ cấp nêu mục tiêu ~ −14 LUFS tích hợp, true peak ≤ −1 dBTP; không có số chính thức thống nhất cho TikTok/Reels. Dùng −14 LUFS / −1,5 dBTP làm mặc định an toàn (đã dùng trong `mix_master.py`).

## Vùng an toàn

Giao diện nền tảng che mép trên/dưới và cạnh phải (nút, mô tả, tên tài khoản). Nguồn bên thứ ba cho các khoảng chừa khác nhau (dưới ~250–440 px, trên ~130–250 px, phải ~100–120 px trên canvas 1080×1920) và chỉ có **hình minh hoạ** vùng an toàn, không có số chính thức thống nhất. Giá trị bảo thủ dùng trong recipe: **trên 10% (≈ 192 px), dưới 23% (≈ 442 px), hai bên 6% (≈ 65 px)**; phụ đề karaoke ~64% chiều cao. Luôn đối chiếu overlay vùng an toàn của nền tảng khi dựng bản cuối.

## Cài đặt xuất đề xuất

```bash
# từ master đã mix (nếu cần mã hoá lại): H.264 + AAC, 30 fps, yuv420p, faststart, 48 kHz
ffmpeg -i in.mp4 -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -ar 48000 -movflags +faststart out.mp4
```
`+faststart` (moov atom ở đầu) khớp khuyến nghị YouTube và giúp phát sớm. Không mã hoá lại hình nếu không cần (mux với `-c:v copy`).

## Cần kiểm tra lại

- Độ dài tối đa của TikTok/Reels/Shorts theo loại tài khoản và cách đăng.
- Vùng an toàn chính thức (overlay) của từng nền tảng.
- Mục tiêu độ ồn nếu nền tảng công bố.
- Bitrate khuyến nghị theo độ phân giải (YouTube liệt kê trên trang chính thức).
