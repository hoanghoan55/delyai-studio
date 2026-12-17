# Nền tảng dữ kiện (grounding)

Mục lục: [Nguyên tắc](#nguyên-tắc) · [facts.json](#factsjson) · [Từ ngữ theo mức chắc chắn](#từ-ngữ-theo-mức-chắc-chắn) · [Nhạy cảm](#nhạy-cảm) · [Hiển thị nguồn](#hiển-thị-nguồn)

## Nguyên tắc

1. **Mọi con số, xếp hạng, so sánh, "lần đầu/duy nhất/nhanh nhất", ngày tháng** phải truy được về một nguồn trong `facts.json`.
2. Nguồn gốc (tổ chức/ấn phẩm/trang chính thức) hơn bài tổng hợp lại.
3. Số liệu thay đổi theo thời gian (giá, thông số sản phẩm, quy định): ghi ngày truy cập; nghi ngờ thì kiểm tra lại trước khi dựng.
4. Không có nguồn → hoặc bỏ, hoặc nói rõ là ý kiến/trải nghiệm ("theo kinh nghiệm của mình…").
5. Không bịa lời chứng thực, tên người, đánh giá, logo khách hàng. Dữ liệu minh hoạ phải gắn nhãn "minh hoạ/giả định" (như ví dụ `lingua-demo` của code-video-studio).

## facts.json

Xem schema ở `motion-video-system/references/schemas.md`. `confidence`: `verified` (đã đối chiếu nguồn gốc), `reported` (một nguồn thứ cấp), `opinion` (ý kiến). `narration.json` chỉ gắn `claims` tới các fact `verified/reported`; fact `opinion` phải được diễn đạt như ý kiến.

## Từ ngữ theo mức chắc chắn

| Mức | Cách nói |
|---|---|
| verified | nêu thẳng, kèm nguồn trên màn hình nếu là số quan trọng |
| reported | "theo [nguồn]…", "các báo cáo cho thấy…" |
| opinion | "mình thấy…", "theo kinh nghiệm…" |
| không chắc | bỏ, hoặc "một số người cho rằng…" (chỉ khi thật sự có người nói) |

Làm tròn có trách nhiệm ("khoảng 3 triệu" nếu nguồn ghi 2,96 triệu); không làm tròn theo hướng có lợi cho thông điệp.

## Nhạy cảm

Sức khoẻ, tài chính, pháp lý, trẻ em, tuyên bố so sánh thương hiệu khác, cam kết kết quả: tránh khẳng định tuyệt đối; thêm lưu ý phù hợp; kiểm tra quy định quảng cáo hiện hành ở nơi đăng. Đây là hướng dẫn chất lượng, không phải tư vấn pháp lý.

## Hiển thị nguồn

Số quan trọng: một dòng nguồn nhỏ ở cảnh chứa nó hoặc cảnh cuối ("Nguồn: …, 2026"). Đừng nhồi nhiều nguồn lên màn hình; để trong mô tả video.
