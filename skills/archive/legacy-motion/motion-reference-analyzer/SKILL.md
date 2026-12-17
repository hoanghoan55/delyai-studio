---
name: motion-reference-analyzer
description: Reverse-engineer a reference video into measurable style tokens and a qualitative style brief - scene boundaries (robust to wipes), dark/light rhythm, color palette roles, per-scene motion level, OCR text density (Vietnamese supported), BPM estimate and loudness, representative keyframes - then map the result to design tokens, pacing and audio settings for the rest of the pipeline. Use when the user uploads or links a reference/sample video and wants "làm giống video này", "phân tích phong cách video mẫu", style cloning, extracting colors/pacing/fonts/transitions from a video, or wants an AI video system to match a reference style. Analyzes style only; never copies content, music or assets.
---

# Motion Reference Analyzer

Biến một video mẫu thành **số liệu đo được + bản mô tả phong cách** để Visual Director/Scene Coder làm video *cùng phong cách* (không cùng nội dung).

**Vào**: file video mẫu (và, nếu có, mã nguồn dự án để ánh xạ vào tokens hiện có). **Ra**: `style_tokens.json`, `report.md`, `frames/`, `contact_sheet.png`, và `style_brief.md` (bạn điền phần định tính).

## Quy trình

1. **Đo**:
   ```bash
   python3 scripts/analyze_reference.py reference.mp4 --out ref_analysis [--ocr-lang vie+eng] [--tol 40]
   ```
   Cần ffmpeg, python3 + numpy + Pillow; OCR cần `tesseract` (+ `tesseract-ocr-vie` cho tiếng Việt). Nếu số cảnh sai: hạ `--tol` (bỏ sót cảnh) hoặc tăng (bị chia nhỏ).
2. **Nhìn** `contact_sheet.png` và từng `frames/scene_XX.png`. Số liệu chỉ nói *bao nhiêu*; bố cục, font, kiểu hiệu ứng phải nhìn.
3. **Điền `style_brief.md`** theo `references/style-brief-template.md` (loại font, ngữ pháp bố cục, kiểu phụ đề, chuyển cảnh, ngôn ngữ chuyển động, nền, hình ảnh, giọng/nhạc).
4. **Ánh xạ** sang tokens/pacing/âm thanh (`references/token-mapping.md`) và bàn giao: `style_tokens.json` + `style_brief.md` → `motion-visual-director` (chọn design language, nhịp, `bg_variant`), `motion-scene-coder` (tokens), `motion-audio-director` (BPM, độ ồn).
5. Xem xét lại sau khi có bản dựng đầu: đặt hai contact sheet cạnh nhau (mẫu và bản của bạn) rồi sửa chỗ lệch nhất.

## Những gì đo được và độ tin cậy

Đã kiểm chứng trên video 30 s do chính bộ skill dựng (biết đáp án đúng):

| Đại lượng | Kết quả đo | Đáp án thật |
|---|---|---|
| Ranh giới cảnh (có wipe) | 3,8 / 9,4 / 15,0 / 20,65 / 26,3 s | 3,75 / 9,375 / 15,0 / 20,625 / 26,25 s |
| Palette ink/paper | `#14101E` / `#F2E8D9` | `#14101F` / `#F4EBDD` |
| 3 màu nhấn | `#F27A52`, `#7C5FFB`, `#36DBAD` | `#FF7F57`, `#7A5CFF`, `#37E0B0` |
| BPM | ≈ 129 (tin cậy thấp–vừa) | 128 |
| LUFS / true peak | −13,3 LUFS / −0,8 dBFS | −13,3 / −0,8 (đo độc lập bằng ebur128) |

Giới hạn: palette lệch vài đơn vị do nén/khử răng cưa; **OCR trên chữ cách điệu hay sai** (ví dụ "Giới thiệu Claude" ra "Gidi thiéu Claude") — chỉ dùng OCR để ước lượng *mật độ chữ*, không chép làm nội dung; BPM ước lượng bằng tự tương quan, cần nghe/đếm kiểm tra; `tone` sáng/tối dùng ngưỡng độ sáng 0,4 nên nền trung tính (ví dụ tím giữa) có thể xếp vào "sáng". Video có chuyển cảnh không đổi màu nền (cắt giữa hai cảnh cùng nền) sẽ bị gộp thành một cảnh.

**Không đo được**: tên font, kiểu easing/hiệu ứng cụ thể, bố cục chi tiết, nội dung lời đọc, giọng người đọc. Phải nhìn/nghe.

## Đạo đức và phạm vi

Phân tích để học **phong cách** (nhịp, màu, bố cục, chuyển động). Không sao chép: văn bản/lời đọc, nhạc, logo, hình ảnh, nhân vật, hay bố cục đặc trưng nhận dạng thương hiệu của người khác. Nếu người dùng muốn làm giống một thương hiệu cụ thể để đánh lừa người xem, từ chối phần đó và đề xuất phong cách *lấy cảm hứng*.

## Tài liệu

- `references/measurement-guide.md` — ý nghĩa từng số liệu, ngưỡng, giới hạn
- `references/style-brief-template.md` — mẫu bản mô tả định tính
- `references/token-mapping.md` — số liệu → tokens/pacing/âm thanh
- `scripts/frames_at.sh` — trích khung full-res tại thời điểm tuỳ ý
