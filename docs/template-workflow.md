# Thư viện mẫu video

## Dùng một mẫu

1. Mở **Khám phá mẫu** và chọn **Giới thiệu repo / phần mềm** hoặc **So sánh hai lựa chọn**.
2. Bấm **Dùng mẫu này**, nhập yêu cầu video và các trường riêng của mẫu. Mẫu giới thiệu repo cần URL hoặc mô tả sản phẩm; mẫu so sánh cần hai lựa chọn và tiêu chí. Có thể chọn project có sẵn hoặc tạo project mới.
3. Giữ mặc định 90 giây hoặc chọn 30, 45, 60 giây. Bản nháp được tạo trước; chi phí model/TTS phát sinh khi yêu cầu đầu tiên được gửi.
4. Chat theo video đang mở. Chọn một cảnh trong tab **Kịch bản** nếu muốn yêu cầu chỉ áp dụng vào cảnh đó. Server yêu cầu chọn lại khi storyboard thay đổi.
5. Xem trước, duyệt kịch bản và xuất video như luồng hiện tại.

## Project và phiên bản

Mẫu và thiết kế chung của project được lưu riêng. Mỗi video ghi lại mẫu cùng phiên bản lúc tạo. Nút **Lưu làm thiết kế chung** vẫn tạo phiên bản thiết kế cho những video tiếp theo; thao tác chọn mẫu không tự thay đổi thiết kế project. Các video cũ tiếp tục mở bằng URL `?p=<videoId>`.

## Catalog đầu tiên

- `repo-intro@1`: giới thiệu repo hoặc phần mềm cho lập trình viên/đội sản phẩm.
- Nhận URL hoặc mô tả, nhóm người xem, điểm cần nhấn và CTA.
- Dựng qua năm loại cảnh Canvas 2D: mở đầu, vấn đề, bằng chứng, cách dùng, kết.
- `comparison@1`: so sánh hai sản phẩm, công nghệ hoặc phương án theo tiêu chí người dùng cung cấp.
- Nhận tên hai lựa chọn và tiêu chí bắt buộc; nguồn, người xem, ưu tiên và CTA là tùy chọn. Không tự chọn người thắng hoặc bịa số liệu.
- Dựng bảng hai cột trên video ngang, xếp hai lựa chọn dọc trên video đứng, rồi nêu bằng chứng và kết luận theo bối cảnh; scene renderer chạy bằng Canvas 2D.
- Thẻ có clip preview WebM ngắn để chạy khi rê chuột và artwork SVG cục bộ làm poster. Clip chỉ minh họa ngôn ngữ hình ảnh của mẫu; video đầu ra được dựng riêng theo dữ kiện, lời đọc và timeline của từng brief.

Template API hiện tại: `GET /api/templates` và `GET /api/templates/:id`. Tạo video theo mẫu nằm trên `POST /api/collections/:id/videos` với `templateRef: {id, version}` và `templateInputs`.
