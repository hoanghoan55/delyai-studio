# Mẫu style brief (phần định tính)

Sao chép vào `style_brief.md`, điền bằng cách **nhìn contact sheet và các khung full-res** (`frames_at.sh` để lấy thêm khung). Mỗi mục ghi quan sát + bằng chứng (thời điểm/khung).

```markdown
# Style brief: <tên video mẫu>
Nguồn số liệu: ref_analysis/style_tokens.json

## 1. Tổng quan
- Khổ/độ dài/nhịp: <từ style_tokens>
- Thể loại: explainer | quảng cáo | tin tức | giáo dục | …
- Cảm giác một câu: <ví dụ "tối giản, nền tối, chữ lớn, chuyển động mượt">

## 2. Màu
- Nền chính / nền phụ: <hex>
- Nhấn: <hex> dùng cho: <từ khoá | nút | số liệu>
- Quy tắc dùng màu: <ví dụ "mỗi cảnh một màu nhấn">

## 3. Chữ
- Loại font (nhìn): geometric sans | humanist sans | serif | mono | bo tròn | display
- Độ đậm tiêu đề / thân: <…>
- Ứng viên có tiếng Việt: <chọn từ danh sách đã kiểm chứng; không đoán tên font gốc>
- Viết hoa? khoảng cách chữ? nhấn từ khoá thế nào?
- Mật độ chữ: <số từ/cảnh từ OCR ± 40%>

## 4. Bố cục
- Ngữ pháp: căn giữa xếp chồng | lưới thẻ | chia đôi màn hình | lệch trái
- Lề/vùng an toàn, vị trí logo/watermark
- Layout gần nhất trong catalog: hook_title | big_stat | feature_cards | …

## 5. Chuyển động
- Vào cảnh: lò xo nảy | mờ dần | trượt | đánh máy
- Easing cảm nhận: mượt | dứt khoát | nảy
- Nền chuyển động: phẳng | aurora | lưới | hạt | sọc
- Chuyển cảnh: wipe | slide | zoom | cắt thẳng | mờ

## 6. Phụ đề
- Có/không; vị trí (% chiều cao); karaoke (tô từ đang đọc?) màu tô; viền/bóng; số từ mỗi trang

## 7. Hình ảnh
- Vector/icon | ảnh thật | 3D | minh hoạ; phong cách icon (đường viền | đặc | gradient)

## 8. Âm thanh
- Giọng: nam/nữ, tông, tốc độ (từ/giây ước lượng), người thật hay TTS
- Nhạc: thể loại, BPM (từ số đo), có SFX không, mật độ SFX
- Độ ồn: <LUFS>

## 9. Điều KHÔNG sao chép
- <logo, lời thoại, nhạc, nhân vật, bố cục nhận diện thương hiệu>

## 10. Quyết định áp dụng
- design_language gần nhất: <…>; tokens cần chỉnh: <…>; layout ưu tiên: <…>
```
