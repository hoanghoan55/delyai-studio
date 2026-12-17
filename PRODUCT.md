# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Người vận hành (chính):** chủ studio. Việc của họ: đưa một brief hoặc URL, **theo dõi agent dựng video**, sửa theo ý, rồi xuất MP4. Việc làm nhiều nhất khi mở app là *theo dõi tiến trình build* — một lượt đầy đủ mất hàng chục phút nên họ rời máy rồi quay lại; màn hình phải trả lời được "đang tới đâu, còn gì chặn, tới lượt tôi chưa". Họ đọc được ngôn ngữ kỹ thuật (model, token, timeline) nhưng không muốn phải đọc nó để làm việc.

**Người duyệt (thứ hai):** khách hàng hoặc người trong team chỉ xem video và bấm đồng ý / yêu cầu sửa. Họ không vận hành pipeline và không nên thấy bất kỳ thứ gì bên trong.

**Hình thái:** đây là **một ứng dụng web SaaS** — nhiều người dùng, truy cập qua web, khách vào bằng tài khoản của họ. Đây là định vị chủ ý, không phải mô tả hiện trạng (hiện tại server bind `127.0.0.1` và chưa có xác thực nào).

## Product Purpose

Biến một chủ đề, bài viết, hoặc URL repo/thành phẩm thành video motion-graphics 16:9 hoặc 9:16 (15–90 giây) có lời đọc, nhạc, và hiệu ứng — xuất ra MP4 1080p thật. Thành công = một video đúng nội dung, đúng thời lượng đặt hàng, xem được, mà người làm không phải viết tay từng cảnh; và người duyệt nói được "đồng ý" hay "sửa chỗ nào" ngay trên chính video đó.

## Positioning

Hình ảnh trong video **được viết bằng code rồi render**, không phải dựng tay và không phải ảnh AI sinh ra: mỗi cảnh là một component, nhạc và hiệu ứng tổng hợp trên lưới beat, lời đọc TTS offline, và biên độ thời gian của từng cảnh đo từ tệp WAV thật thay vì ước lượng. Nội dung lời kể bám vào tư liệu lấy từ chính nguồn được đưa vào. Hệ quả mà sản phẩm lân cận không sao chép được: sửa một câu chữ là sửa được cả video, và mọi con số trên màn hình đều là số đo.

## Operating Context

- Server chạy local tại `127.0.0.1:3134` (`npm start`), frontend React ở `web/src`, build ra `web/dist`. **Đây là hình thái hiện tại, còn định vị sản phẩm là SaaS nhiều người dùng qua web** — khoảng cách giữa hai thứ đó (tài khoản, phiên, giới hạn theo người dùng) là việc chưa làm, không phải việc đã xong.
- Model LLM đi qua một gateway OpenAI-compatible (9router) với nhiều vai: điều phối/hội thoại, kịch bản, code, lời kể, âm thanh, và một model nhìn ảnh để chấm khung hình.
- Giọng đọc có nhiều nhà cung cấp: một server TTS local, plus các provider từ xa; đồng hồ từng vần lấy từ nhận dạng giọng đọc khi có khoá.
- Mỗi video là một thư mục artefact trong `projects/` (`meta.json`, `storyboard.json`, `timeline.json`, `llm/`, ảnh chấm điểm, `out.mp4`) — thứ này là sự thật của sản phẩm, không phải cache.
- Nhịp làm việc thật: brief → agent hỏi lại vài câu → kịch bản → giọng đọc → code hình → kiểm tra/tự sửa → xuất MP4. Một lượt đầy đủ tính bằng phần tư giờ, nên người dùng rời máy và quay lại.

## Capabilities and Constraints

- Định dạng: YouTube 16:9, TikTok 9:16, vuông 1:1; thời lượng 15–90 giây.
- Cổng thời lượng: phía THIẾU lời là lỗi chặn, phía THỪA cho phép người dùng bấm chấp nhận. Đây là quyết định đã chốt, không mở lại.
- Ngân sách token có trần cho vòng tự sửa; vượt trần là agent dừng và báo, không đốt tiếp.
- **Ràng buộc chữ tiếng Việt:** UI dùng Be Vietnam Pro với bốn file weight được commit trong repo vì family này không có bản biến trên Google Fonts; thiếu file là toàn bộ UI rơi về Segoe UI và dấu tiếng Việt hiển thị xấu. Đổi mặt chữ = phải tải và commit bộ font mới, không chỉ đổi CSS.
- **Ràng buộc bảo mật (lỗ thật, chặn đường lên SaaS):** toàn bộ API không có lớp xác thực nào. `/api/chat` gọi model bằng tiền của chủ, `/api/projects/:id` METHOD DELETE xoá thật thư mục video, `/api/projects/:id/render` đốt tài nguyên — cả ba đều mở cho bất kỳ ai tới được cổng. Nghĩa là hôm nay **chưa thể đưa cho khách hàng một đường vào thật**; mọi thiết kế có vai "khách" đều phải kèm lớp danh tính, không được chỉ là ẩn nút trên UI.
- Một request có đường dẫn dạng `//...` làm sập cả process server (parse URL nằm ngoài khối bắt lỗi).
- undecided: khách hàng sẽ truy cập bằng gì (đường link riêng, tài khoản, hay chỉ nhận file video); quyết định này thuộc về người dùng, chưa chốt.

## Brand Commitments

- Tên **Motion Agent**; nhãn UI bằng tiếng Việt.
- Hướng thị giác "true-black-flat" (nền đen tuyệt đối, accent lime chỉ cho số và trạng thái, nút chính là pill trắng đảo màu, thang chữ 5 bậc) đã được chốt ngày 19/10 và có cổng test khoá lại. **Người dùng đã quyết thay thế nó bằng một thế giới thị giác mới** trong lượt thiết kế lại này; hướng cũ trở thành bằng chứng về cái đã thử, không còn là ràng buộc.
- Nhãn giao diện không dùng em dash và emoji (có cổng kiểm tra).

## Evidence on Hand

- 69 project thật trong `projects/`, mỗi cái có artefact đo được: `meta.json` (chi phí token, model theo từng pha, drift thời lượng), `timing-review.json`, ảnh khung hình do model chấm.
- `docs/` chứa các báo cáo từng đợt (âm thanh, timing, visual quality, UI refresh 19/10) và `docs/VALIDATION-UI.json` là baseline ảnh 4 màn × 3 bề rộng.
- `bench/` chứa kết quả chạy đo so sánh model.
- **Không có:** khách hàng danh nghĩa, logo đối tác, testimonial, số liệu thị trường, giá, hay tài liệu pháp lý. Những thứ này cấm bịa.

## Product Principles

1. Video là sản phẩm, giao diện chỉ là đường dẫn tới nó — mọi quyết định bố cục phải trả lại không gian cho khung hình.
2. Số đo thắng lời quảng bá: hiển thị con số thật (giây đo được, token đã đốt, lỗi còn lại) thay vì trạng thái cảm tính.
3. Chi tiết kỹ thuật có chỗ của nó nhưng không bao giờ đứng cùng tầng với quyết định của người dùng.
4. Người làm và người duyệt là hai việc khác nhau; một màn hình không được buộc họ đọc chung.
5. Mỗi lượt chạy tốn tiền và tốn phút, nên giao diện phải nói rõ điều gì sắp tốn kém trước khi bấm.

## Accessibility & Inclusion

- Tiếng Việt có dấu là ngôn ngữ chính của giao diện: cỡ chữ nhỏ nhất phải đủ để dấu không bị cắt (hệ hiện tại đặt sàn 12px vì lý do này).
- Điều khiển bàn phím phải nhìn thấy được khi focus; tab panel có vai trò ARIA và điều hướng bằng phím mũi tên; hộp thoại khoá focus và đóng bằng Esc.
- Tôn trọng `prefers-reduced-motion`.
- Tương phản trên nền tối phải đủ mức WCAG AA cho chữ phụ — đây là lý do hai xám kề nhau từng được cách 32 bậc.
