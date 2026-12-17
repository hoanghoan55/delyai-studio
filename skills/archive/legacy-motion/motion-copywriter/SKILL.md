---
name: motion-copywriter
description: Write narration for motion-graphics videos - hook, beats, CTA - as structured segments (narration.json) sized to a word budget, grounded in sourced facts, with Vietnamese voiceover rules (numbers, acronyms, brand names, pronouns). Use when the user wants a video script, voiceover text, hook, CTA, "viết lời đọc", "kịch bản video", "lời dẫn", "script TikTok/Reels/Shorts", or when a video pipeline needs the copywriter step; also use to shorten, tighten or fix timing of an existing script. Output feeds motion-visual-director.
---

# Motion Copywriter

Viết **lời đọc có cấu trúc** cho video motion graphics: mỗi đoạn là một cảnh, đủ ngắn để hình kịp chạy, có nguồn cho mọi tuyên bố, và đọc lên trôi chảy bằng TTS tiếng Việt. Lời đọc là xương sống: thời lượng, nhịp, bố cục đều suy ra từ nó.

**Vào**: `brief.json` (+ `facts.json`, + `style_tokens.json` nếu làm theo video mẫu). **Ra**: `narration.json` (schema: `motion-video-system/references/schemas.md`). **Cổng**: `scripts/narration_check.py`.

## Quy trình

1. **Chốt thông điệp lõi** bằng một câu: "Sau video này người xem sẽ ___". Không viết được → brief chưa đủ, hỏi lại đúng một câu.
2. **Chọn cung bậc** (`references/arcs.md`): giới thiệu sản phẩm, listicle, hướng dẫn, giáo dục/tò mò, trước–sau, giải mã lầm tưởng, khuyến mãi, câu chuyện. Cung bậc quyết định chuỗi vai trò (`hook → point → how → proof → cta`).
3. **Lập ngân sách từ** (bảng dưới) trước khi viết.
4. **Viết hook** (`references/hooks.md`): ≤ ~14 từ, trả công trong 3 giây đầu.
5. **Viết từng đoạn**: một ý/đoạn, 8–20 từ, câu ≤ 15–18 từ, ngắt bằng dấu phẩy ở chỗ cần nghỉ. Liệt kê "A, B, và C" là kiểu rất hợp để hình bật theo từng mục.
6. **Gắn nguồn** (`references/grounding.md`): mọi số/tuyên bố kiểm chứng được → `claims:["f1"]`; ý kiến thì nói là ý kiến.
7. **Chuẩn bị cho TTS** (`references/vietnamese-vo.md`): thêm `say` cho số, đơn vị, viết tắt, tên riêng dễ đọc sai; chữ hiển thị giữ gọn.
8. **Chạy cổng**: `python3 scripts/narration_check.py narration.json --facts facts.json` và sửa tới khi sạch.

## Ngân sách từ

Công thức: `số từ ≈ thời_lượng_video × tỉ_lệ_lời × từ_mỗi_giây`.

| Phong cách | tỉ lệ lời (phần video có tiếng nói) | ví dụ video 30 s (TTS vi ~4.5 từ/s) |
|---|---|---|
| Explainer thoáng, có hình "thở" | 0.55–0.65 | 75–88 từ |
| TikTok/Reels nhanh | 0.75–0.85 | 100–115 từ |

`từ_mỗi_giây` phụ thuộc giọng/TTS/tốc độ: số đo thật của bộ skill này là **Piper tiếng Việt ≈ 4.5 từ/s** (speed 0.9) và **Piper tiếng Anh ≈ 2.9 từ/s** (speed 1.0). Dùng TTS khác (hoặc người thu âm) → **đo lại** bằng độ dài file thật rồi truyền `--wps`. Đừng đoán.

Số cảnh hợp lý: một cảnh dài 2.5–8 s ⇒ video 30 s thường 5–7 cảnh, 45 s: 7–9, 60 s: 9–12. Mỗi cảnh còn có thời lượng tối thiểu cho animation (xem `layouts.json`), nên video thật thường dài hơn ước lượng lời đọc.

## Định dạng đầu ra

```json
{ "meta": {"language": "vi", "target_duration_s": 35},
  "segments": [
    {"id": "s1", "role": "hook", "text": "Cuối tuần nào bạn cũng thấy mình chưa làm được gì?"},
    {"id": "s2", "role": "point", "text": "Chỉ cần 10 phút vào mỗi Chủ nhật.", "say": "Chỉ cần mười phút vào mỗi Chủ nhật.", "claims": ["f1"]} ] }
```
Ví dụ đầy đủ: `assets/sample-narration.json` (+ `assets/sample-facts.json`).

## Chất lượng

- Mỗi câu đọc to lên **một hơi** được; có dấu phẩy chỗ cần nghỉ.
- Từ ngữ nói, không từ ngữ văn viết ("rằng", "tuy nhiên" liên tục). Xưng hô nhất quán (bạn/mình hoặc quý khách) cả video.
- Không mở đầu bằng lời chào dài nếu không phải video giới thiệu thương hiệu; vào thẳng điều người xem quan tâm.
- CTA cụ thể một hành động ("Thử ngay Chủ nhật này"), không "hãy theo dõi, thích, chia sẻ, bình luận" gộp.
- Tên riêng/thuật ngữ lạ: nhờ người dùng nghe thử bản TTS (bạn không tự nghe được).
- Tránh khẳng định tuyệt đối khi không có nguồn; tránh tạo "khan hiếm/khẩn cấp" giả.

## Khi sửa kịch bản có sẵn

Người dùng dán kịch bản dài: tách thành đoạn một-ý, bỏ lặp, giữ giọng của họ, đưa về ngân sách từ, giữ nguyên số liệu của họ (đánh dấu cái nào chưa có nguồn thay vì tự đổi). Nêu rõ chỗ đã cắt để họ duyệt.
