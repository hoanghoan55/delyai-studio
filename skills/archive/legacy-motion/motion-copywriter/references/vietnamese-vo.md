# Lời đọc tiếng Việt cho TTS

Mục lục: [Vì sao cần `say`](#vì-sao-cần-say) · [Số và đơn vị](#số-và-đơn-vị) · [Viết tắt và tên riêng](#viết-tắt-và-tên-riêng) · [Nhịp và dấu câu](#nhịp-và-dấu-câu) · [Xưng hô và giọng](#xưng-hô-và-giọng) · [Quy trình nghe thử](#quy-trình-nghe-thử) · [Chuẩn hoá](#chuẩn-hoá)

## Vì sao cần `say`

Chữ hiển thị (`text`) nên gọn: "10 phút", "85%". Lời đọc (`say`) phải là chữ thuần: "mười phút", "tám mươi lăm phần trăm". Không có bảo đảm rằng một TTS bất kỳ tự chuẩn hoá số/ký hiệu đúng, nên **luôn viết ra chữ** trong `say` cho mọi con số, đơn vị, ký hiệu.

## Số và đơn vị

| Viết | Đọc (`say`) |
|---|---|
| 10 phút | mười phút |
| 85% | tám mươi lăm phần trăm |
| 1.500.000 đồng | một triệu năm trăm nghìn đồng |
| 3,5 km | ba phẩy năm ki-lô-mét |
| 25/12 | hai mươi lăm tháng mười hai (hoặc "ngày hai mươi lăm tháng mười hai") |
| 9h30 | chín giờ ba mươi |
| 2026 | năm hai nghìn không trăm hai mươi sáu (tuỳ ngữ cảnh: "hai không hai sáu") |
| 1/3 | một phần ba |
| x2 | gấp đôi |

Quy ước chữ số: "linh/lẻ" tuỳ vùng ("một trăm lẻ năm" / "một trăm linh năm"); chọn một và giữ nhất quán; "hai mươi mốt", "hai mươi tư/bốn" tuỳ giọng — nghe thử.

## Viết tắt và tên riêng

- Viết tắt địa danh/cơ quan: đọc đầy đủ ("TP.HCM" → "Thành phố Hồ Chí Minh").
- Từ viết hoa liền (API, AI, SaaS, CTA): có TTS đọc từng chữ cái, có TTS đọc như từ; nghe thử rồi quyết. Muốn đọc từng chữ cái, viết cách đọc trong `say` ("ây pi ai"); muốn đọc như từ, viết theo chính tả Việt gần nhất.
- Tên thương hiệu/tiếng nước ngoài: mô hình tiếng Việt đọc theo quy tắc chính tả Việt, thường sai. Thử các biến thể trong `say`; **chữ hiển thị vẫn là tên đúng**. Không tự khẳng định đã đọc đúng khi chưa có người nghe.
- Emoji, ký hiệu, URL: bỏ khỏi lời đọc; URL để ở chữ hiển thị.

## Nhịp và dấu câu

- Dấu phẩy = nghỉ ngắn; dấu chấm = nghỉ dài hơn. Dùng để tạo nhịp "một, hai, ba".
- Câu ≤ 15–18 từ; tránh nhiều mệnh đề lồng.
- Tránh chuỗi từ khó phát âm liên tiếp và lặp âm cuối–đầu.
- Dấu hỏi/than ảnh hưởng ngữ điệu: dùng có chủ đích.

## Xưng hô và giọng

- Thân mật: "bạn/mình"; chuyên nghiệp: "quý khách/chúng tôi"; chọn một cho cả video.
- Tránh phương ngữ nặng nếu khán giả toàn quốc; từ ngữ nói tự nhiên, không văn viết.

## Quy trình nghe thử

1. Sinh bản TTS (tốc độ 0.9–1.0).
2. Người dùng nghe: đánh dấu câu nào sai ở từ nào.
3. Sửa bằng `say` (một–hai biến thể mỗi lần), sinh lại **chỉ** câu đó.
4. Khoá bản đã duyệt (đừng sinh lại toàn bộ — độ dài mỗi lần sinh có thể lệch vài chục ms).

## Chuẩn hoá

Mọi chuỗi tiếng Việt về **NFC** (dấu dựng sẵn) trước khi đưa vào TTS, JSON và code cảnh; dấu tổ hợp (NFD) làm hỏng ghép chữ và kiểm tra glyph.
