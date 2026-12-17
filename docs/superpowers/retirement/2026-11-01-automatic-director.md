# AI tự tạo video từ brief

Ngày 01/11/2026, theo yêu cầu giữ AI là người tự đạo diễn. Thay đổi này điều chỉnh luồng tạo của bản v1 ngày 31/10: trình sửa cảnh là tùy chọn sau khi tạo, không phải bước bắt buộc trước khi có video.

## Hành vi

- Màn Studio mặc định mở ô nhập brief. Một lần bấm Tạo video chạy planner → áp dụng command hợp lệ → TTS/build → render/QA → link tải MP4. Tạo từ collection hoặc recipe chạy cùng chuỗi.
- AI tự chọn loại cảnh, variant, theme và motion trong catalog; không yêu cầu người dùng chọn các mục này. Thiết lập đầu vào về format, ngôn ngữ, giọng và thời lượng được giữ nguyên.
- Giọng đọc lấy từ thiết kế/giọng mặc định đã cấu hình. Thiếu cấu hình thì báo lỗi trước model/TTS. Không tự tải ảnh hoặc bịa dữ kiện để lấp cảnh.
- Sửa tương thích cấu hình giọng theo tên: nếu chưa có voice ID, đọc danh sách giọng của đúng provider và khớp chính xác tên đã cấu hình (ví dụ Hải Đăng). Không lấy giọng đầu tiên hoặc tự tạo giọng. Voice ID bên ngoài có thể chứa Unicode/khoảng trắng; vẫn chặn ký tự điều khiển. Compiler đã pin trước sửa được adapter chuyển riêng trường kiểm tra ID sang hash, không thay runtime archive, ID dùng cho TTS hoặc key WAV thực.
- Kết quả mặc định là preview/video, tiến trình và download. Nút Chỉnh sửa cảnh mở công cụ biên tập cũ, gồm sửa form, undo/locks và AI proposal có diff.

## Tái sử dụng hệ hiện có

`src/scenes/automatic.mjs` nối các bước của VideoService trong cùng SceneStore lock. Planner/budget/receipt, command validator, compiler/build/cache, renderer và QA dùng lại. `_buildCurrent`/`_renderCurrent` là phần thực thi dùng chung cho bước riêng và chuỗi tự động, không có renderer/TTS pipeline thứ hai.

UI gửi `autoGenerate:true,consentTts:true` khi tạo qua chat/collection/recipe. API tạo draft không có `autoGenerate:true` và CLI make vẫn là tiện ích không tính phí. Tạo dự án trực tiếp qua `/api/projects` cũng hỗ trợ cặp cờ này. `/api/projects/:id/automatic` nhận `expectedRevision`, `idempotencyKey` UUID, `consentTts:true`, tùy chọn `resume:true`, `quality:draft|smooth|studio`. `narration:false` cho phép client yêu cầu video không lời.

## Giới hạn và lỗi

Planner chỉ có tối đa hai request kể cả sửa JSON. Không tự retry TTS chưa rõ kết quả, không sửa code để chữa build lỗi. Toàn chuỗi dùng một receipt idempotency; replay kết quả hoàn tất không phát sinh provider call. Budget thiếu, JSON lỗi, overflow, quá thời lượng hoặc QA lỗi làm dừng chuỗi và hiện lỗi.

Metadata `automatic` lưu phase/state/plannedRevision. Hủy kiểm tra tại ranh giới bước và sau provider response; request đã chạy vẫn được ghi usage. Restart đổi running thành interrupted, giữ revision/build/cache và không tự gọi provider. Tiếp tục bản đã lập chỉ hợp lệ khi revision hiện tại khớp plannedRevision; sửa dữ liệu sau lỗi phải tạo yêu cầu mới. Tác vụ không tự đăng/publish video ra ngoài.

Không tự tìm/generate ảnh, chưa có vòng đánh giá mỹ thuật bằng brief thật hoặc model vision trong chuỗi này. QA kỹ thuật không đồng nghĩa đã duyệt thẩm mỹ/nội dung. MP4 vẫn render toàn video ở v1.

## Kiểm chứng

`scripts/selftest-scene-automatic.mjs` chạy mock HTTP AI/TTS, Chromium và FFmpeg thật: từ một create request đến MP4 1920×1080, UI mặc định kết quả, replay không thêm call, JSON sai dừng sau một correction, ngân sách 0 không gọi provider, resume không lập lại nội dung, cancel không publish và restart không tự chạy lại. Provider thật không được gọi. Test form cũ đã chuyển sang mở Chỉnh sửa cảnh trước; không bỏ regression.

Artifacts: `.cache/automatic-director/{automatic-fixture.mp4,result-desktop.png,result-mobile.png,report.json}`. Âm tổng hợp chỉ để kiểm tra đường dữ liệu, không dùng chấm giọng đọc. Log: `.cache/automatic-tests.log`, `.cache/automatic-regression.log`, `.cache/automatic-build.log`.

Kết quả: `npm test` (scene gồm automatic + toàn bộ legacy-compat) và `npm run build` đều exit 0. UI đã kiểm tra desktop 1440px/mobile 390px, không lỗi JavaScript hoặc tràn ngang. Fixture đầu ra 1080p qua QA kỹ thuật; không gọi provider thật trong test.

## Bản thử đang mở

**Cập nhật theo yêu cầu dùng cổng 3134:** bản mới hiện chạy tại `http://localhost:3134`, PID 47456, dùng kho `projects` gốc với đủ 68 video. Đã kiểm tra không có job trước khi dừng phiên cũ, xác nhận ô brief/nút Tạo video và không lỗi JavaScript sau khởi động. Phiên thử 3135 đã dừng; thư mục dữ liệu thử được giữ lại. Thông tin dưới đây là lịch sử lần mở đầu, không phải địa chỉ hiện hành.

`http://localhost:3135` chạy server mới, PID 46920, mode scenes, kho thử riêng `.cache/automatic-live-projects`. Dữ liệu thử nằm trong `.cache`, cần giữ lại thư mục nếu muốn tiếp tục dùng các video thử đó. GET giọng đọc local trả HTTP 200. Smoke trang chính thấy ngay ô brief và nút Tạo video, không khởi chạy model/TTS.

Server cũ trên 3134/PID 32788 vẫn giữ kho `projects`. Đã kiểm tra không có job chạy nhưng cơ chế phê duyệt tự động chặn lệnh dừng server, nên chưa nạp backend mới vào phiên đó. Bản thử dùng kho khác để không tranh lock hoặc ghi cùng dữ liệu; dùng cổng 3135 khi thử tính năng mới. Source và build mới đã sẵn sàng cho lần khởi động lại server chính bởi operator.
