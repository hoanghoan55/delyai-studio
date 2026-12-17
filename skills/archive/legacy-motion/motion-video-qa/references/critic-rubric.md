# Rubric phê bình (10 tiêu chí)

Mục lục: [Cách chấm](#cách-chấm) · [Tiêu chí](#tiêu-chí) · [Ngưỡng](#ngưỡng) · [Định dạng lỗi](#định-dạng-lỗi)

## Cách chấm

Mỗi tiêu chí 0 / 1 / 2: **0** = hỏng, **1** = dùng được nhưng yếu, **2** = đạt. Chấm dựa trên bằng chứng (khung hình, số đo, timeline), không dựa trên cảm tưởng chung. Tiêu chí nào cần nghe/xem thật mà chưa có → ghi "chưa kiểm chứng" thay vì cho điểm.

## Tiêu chí

| # | Tiêu chí | 2 điểm khi | Chủ sở hữu khi lỗi |
|---|---|---|---|
| 1 | Hook | 3 giây đầu có chuyển động + hứa điều cụ thể; chữ ≤ 8 từ | copywriter, visual-director |
| 2 | Rõ ràng thông điệp | mỗi cảnh một ý; có thể tóm tắt video bằng một câu | copywriter |
| 3 | Thứ bậc thị giác | mỗi cảnh có một điểm nhìn đầu tiên rõ | visual-director |
| 4 | Đọc được | chữ ≥ 24 px (1080), tương phản đủ, không tràn/cắt, đủ dấu tiếng Việt | scene-coder |
| 5 | Chuyển động | có trọng lượng (lò xo/easing), không khung "chết", không giật | scene-coder |
| 6 | Nhịp & đa dạng | ≥ 3 loại layout, nền xen kẽ, không cảnh > ~8 s đứng yên | visual-director |
| 7 | Âm thanh | giọng nổi hơn nhạc, SFX có lý do, LUFS/TP đạt | audio-director |
| 8 | Đồng bộ | item/phụ đề xuất hiện đúng lúc được nói (±~0.3 s) | audio-director, scene-coder |
| 9 | Nhất quán phong cách | một design language, màu/font/bo góc đồng nhất; đúng video mẫu nếu có | visual-director, scene-coder |
| 10 | CTA & giao hàng | một hành động rõ; đúng thông số nền tảng; nguồn/giấy phép đủ | copywriter, qa |

## Ngưỡng

- **Đạt**: tổng ≥ 16/20, không tiêu chí nào 0, tiêu chí 1/4/7/8 phải ≥ 1.
- **Sửa rồi chấm lại**: tổng 12–15 hoặc có tiêu chí 0.
- **Làm lại phần liên quan**: tổng < 12.

## Định dạng lỗi

```json
{ "critic": { "scores": {"hook": 2, "clarity": 2, "hierarchy": 1, "legibility": 1, "motion": 2, "rhythm": 1, "audio": null, "sync": null, "consistency": 2, "cta": 2},
  "unverified": ["audio", "sync"],
  "issues": [ {"severity": "high|medium|low", "scene": "s3", "time_s": 14.2, "what": "nhãn 'Ứng dụng ghi chú' tràn thẻ",
               "owner_skill": "motion-scene-coder", "fix": "co chữ theo độ dài hoặc rút nhãn còn 2 từ"} ] } }
```
`severity high` = chặn đăng. Mỗi issue nêu *cảnh/thời điểm* cụ thể để người sửa tìm được ngay.
