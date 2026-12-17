# Một project, nhiều video

1. Chọn **Project mới**, đặt tên series hoặc nhóm nội dung.
2. Nhập brief và tạo video đầu. Mặc định video mới trong project là 90 giây; chip thời lượng và thời lượng nêu trong brief vẫn có hiệu lực.
3. Khi có kịch bản và đã hài lòng với thiết kế, chọn **Lưu làm thiết kế chung**. Hệ thống lưu phiên bản v1. Không thể chốt thiết kế khi video nguồn còn đang chạy.
4. Chọn **Video mới** trong project. Chọn v1/v2… hoặc **Thiết kế mới** trước khi gửi nội dung. Phiên bản đã chọn được cố định cho video đó.
5. Mỗi video giữ hội thoại, lời kể, research, giọng đọc, timeline, chi phí, lịch sử chỉnh sửa, preview và MP4 riêng. Chọn video ở danh sách bên trái để mở lại. Refresh giữ đúng video hoặc project đang soạn.

## Dùng mẫu video

Trang **Khám phá mẫu** hiện có mẫu **Giới thiệu repo / phần mềm**. Mở mẫu, điền yêu cầu cùng URL hoặc mô tả nguồn, rồi chọn project mới/có sẵn. Hệ thống tạo bản nháp và ghim `templateId@version`; agent chỉ chạy khi gửi yêu cầu đầu tiên trong chat. URL nguồn, nhóm người xem, điểm nhấn và CTA đi vào brief của video đó.

Mẫu này dùng bộ dựng cảnh Canvas 2D đã định nghĩa cho `hook`, `problem`, `proof`, `use`, `close`. Các scene function được biên dịch từ storyboard và timeline mới; hình và câu chữ không lấy từ video cũ. Màu/font/định hướng thị giác của mẫu được pin vào video, nhưng project chưa đổi thiết kế chung. Muốn làm video khác bằng mẫu, chọn **Chọn mẫu** trong project; muốn video mới tiếp tục theo thiết kế chung, chọn **Video mới**.

Chat luôn tác động video đang mở. Khi chọn một cảnh trong tab Kịch bản, ô chat báo số cảnh đang nhắm tới; yêu cầu gửi kèm dấu băm storyboard và server từ chối nếu kịch bản đã đổi. Bỏ chọn cảnh để gửi yêu cầu áp dụng toàn video.

MVP hiện chỉ công bố mẫu repo/phần mềm. Preview trong gallery là hình xem trước chuyển động nhẹ để thể hiện hướng mỹ thuật; không phải MP4 đầu ra của một brief mẫu. Cần xem bản dựng thật sau khi agent hoàn tất để đánh giá chất lượng cụ thể.

Các video cũ tự hiện như project có một video, giữ nguyên thư mục và URL. Có thể đổi tên project cũ, chốt thiết kế và thêm các video mới. Xóa một video không xóa bộ thiết kế đã lưu hoặc các video khác.

## Thiết kế dùng chung

Một phiên bản lưu màu, font, hướng mỹ thuật, style guides, vật liệu, quy tắc camera/chuyển động, phụ đề, lớp hoàn thiện và giọng đọc/nền tảng/ngôn ngữ mặc định. Lời kể, dữ kiện, ảnh research và vật thể mang nội dung của tập trước không được chép sang.

Video thuộc project dùng cùng bộ thành phần dựng hình bằng mã `DK.panel`, `DK.heading`, `DK.badge`, `DK.stat`, lấy màu/font từ phiên bản đã chọn. Các thành phần này nằm trong header do hệ thống quản lý, không được model viết lại theo từng cảnh. Hình minh họa đặc thù vẫn được tạo theo brief mới; hệ thống không sao chép nguyên mã của video trước và chưa trích xuất mọi mô hình 3D tùy biến thành thành phần dùng chung.

Lưu v2 không cập nhật video đang dùng v1. Chọn phiên bản cho video mới; muốn thay hướng thiết kế, tạo một video với **Thiết kế mới**, rồi lưu thành phiên bản tiếp theo. Nguồn thiết kế là các trường thiết kế trong storyboard, không phải phép suy ngược toàn bộ hình ảnh từ MP4.

Chưa thuộc giai đoạn này: chia bài dài thành nhiều phần, sắp thứ tự ghép, nhạc xuyên suốt bản ghép, upload tài nguyên/brandkit và phân quyền nhiều tài khoản khi deploy.

## Lưu trữ và API

- Video giữ tại `projects/<videoId>/` như trước.
- Project và các phiên bản bất biến nằm tại `projects/.collections/<projectId>/`.
- `GET/POST /api/collections`: danh sách/tạo project.
- `GET/POST /api/collections/:id`: chi tiết/đổi tên.
- `POST /api/collections/:id/designs` với `{sourceVideoId}`: chốt phiên bản mới.
- `POST /api/collections/:id/videos` với `{brief,duration,designVersion}`: tạo video nháp, không gọi model.
- `POST /api/chat` không có `id`, có `collectionId` và `designVersion`: tạo video mới và bắt đầu hội thoại. `designVersion:null` chọn thiết kế mới; bỏ trường này sẽ kế thừa phiên bản mới nhất.

Kiểm thử: `npm run build`, `npm run test:collections`, `node scripts/selftest-project-selection.mjs`, `npm test`. Kiểm thử collection dùng thư mục tạm, model mock và Chromium thật; không gọi model/TTS tốn phí.
