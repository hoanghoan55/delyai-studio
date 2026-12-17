# Thiết kế SFX và chuyển động cùng mốc sự kiện

**Trạng thái:** bản thiết kế để người dùng duyệt  
**Ngày:** 2026-10-19

## Mục tiêu

Mỗi hành động hình ảnh quan trọng trong video có một SFX dễ nghe, có âm sắc phù hợp với hành động; chuyển động tương ứng bắt đầu đúng tại cùng mốc sự kiện. Các hiệu ứng vẫn giữ lời đọc làm trọng tâm và bản mix không bị clipping.

## Bằng chứng và vấn đề hiện tại

- `timeline.events` đã có ID, thời điểm tuyệt đối, cảnh và mô tả hành động. Audio plan cũng neo cue vào `eventId`, tạo `groupId` và thời điểm `t`.
- Trên video DeepSeek 15 giây, audio plan chỉ tạo 2 cue group cho 4 sự kiện hình ảnh. Kết quả là 4 tone ngắn, gain khoảng 0.099–0.132; stem SFX đo được `-34.3 LUFS`, peak `-25.3 dBFS`.
- Audio review hiện đo `sfxMarginDb` trên cả đoạn lời đọc dài. Chỉ số này không đo riêng cửa sổ quanh cue nên chưa mô tả đúng độ rõ của transient.
- `recommendAudioMix` chỉ giảm SFX khi SFX quá lớn; khi SFX quá nhỏ, nó không tăng mức. Đây là lý do tự cân mix không sửa được cue đang chìm.
- Codegen được nhắc dùng `PROJECT.audioPlan.events` để khớp chuyển động với SFX, nhưng validator không bắt buộc code hình tham chiếu cùng event ID. Một số chuyển động hiện chỉ trùng thời điểm do offset viết tay.
- Một video khác trong project chưa có MP4 hoặc audio stems, nên phải hoàn tất render mới đánh giá được tiếng phát ra.

## Thiết kế

### 1. Timeline event là nguồn thời gian duy nhất

Mọi SFX và hoạt ảnh cho một hành động dùng chung `timeline.events[].id` và `timeline.events[].t`. Audio plan tiếp tục phát cue qua `eventId`; không tạo đồng hồ riêng trong code hình.

Thêm helper xác định thời gian đã trôi qua kể từ event trong cảnh, theo hợp đồng thuần của `draw(t)`, ví dụ `V.eventElapsed(eventId, localT)`. Trước mốc sự kiện, helper trả thời gian 0; sau mốc đó trả thời gian local đã trôi qua. Helper ghi nhận event ID được đọc trong frame để validator kiểm tra runtime. Code cảnh dùng kết quả này làm thời gian cho `V.animate` hoặc đầu vào chuyển động thuần theo `t`, nên hiệu ứng có trạng thái ban đầu rõ ràng và seek được theo thứ tự bất kỳ.

Mỗi action event trong storyboard cần có một cặp `SFX cue ↔ animation binding` trỏ cùng event ID. Có thể để một event im lặng nếu audio plan ghi rõ chủ đích đó; trường hợp này phải tường minh, không phải do agent bỏ sót cue.

### 2. SFX có âm sắc theo hành động

Giữ engine tổng hợp và thư viện WAV local, không gọi dịch vụ tạo âm thanh. Mỗi `actionType` có công thức âm thanh riêng: ví dụ reveal dùng transient sáng và đuôi ngắn; impact dùng lớp low hit cùng noise transient; typing/counter dùng chuỗi nhịp nhỏ; transition dùng whoosh/glide. Ưu tiên WAV local đúng nghĩa khi thư viện có mẫu phù hợp; nếu không, tạo lớp tone/noise với envelope, filter và pitch riêng cho hành động.

Mỗi event được thiết kế một cue group có thể gồm nhiều lớp nhưng phải nghe thành một hành động gọn. Giới hạn số lớp để tránh âm thanh rối; không nhân cue theo từng câu thoại hoặc mọi thay đổi nhỏ trên màn hình.

### 3. Cân mức theo cửa sổ cue

Đo SFX trong cửa sổ `[cue.t, cue.t + cue.dur]`, hoặc toàn bộ span của cue group, thay vì lấy RMS cả câu VO. Nếu cue đè lên lời đọc, tính chênh lệch SFX/VO ở chính cửa sổ cue; nếu không đè lời, so với BGM và sàn âm thanh. Mục tiêu cho cue bình thường là SFX nghe rõ nhưng thấp hơn VO khoảng 8–14 dB; cue impact có thể tiến gần hơn nếu limiter giữ đỉnh an toàn.

Với plan do agent sinh và chưa người dùng chỉnh, tự tăng SFX khi cửa sổ cue thấp hơn dải mục tiêu; chỉ rerender audio stems và đo lại. Không sửa mix người dùng đã chỉnh tay. Giữ giới hạn `mix.sfxDb <= 0 dB`, limiter/true-peak hiện có và ưu tiên lời đọc. Nếu không thể đạt mục tiêu mà không vượt đỉnh, báo rõ cue nào bị giới hạn.

### 4. Kiểm tra đồng bộ và khả năng nghe

Validator bổ sung kiểm tra tĩnh rằng event có SFX phải được tham chiếu trong animation binding của đúng cảnh; runtime instrumentation xác nhận `V.eventElapsed(eventId, localT)` thật sự được gọi khi vẽ cảnh. Runtime test seek ba trạng thái trước event, tại event và sau event để xác nhận hình có trạng thái ban đầu rồi bắt đầu hành động tại mốc cue, không phụ thuộc thứ tự render. Kiểm tra này không đòi mỗi cảnh phải dùng GSAP; mọi engine phải nhận cùng event clock.

Audio review ghi thêm margin theo cue window, mức SFX bus tổng hợp, clip count và peak. Báo lỗi khi một event yêu cầu SFX nhưng không có cue, binding hình thiếu, cue ngoài thời lượng, hoặc SFX vẫn dưới dải mục tiêu sau cân tự động. Báo cáo nói rõ đây là phép đo năng lượng; nghe thật vẫn cần thiết để đánh giá sắc thái âm thanh.

## Phạm vi sửa dự kiến

- `src/audio-plan.mjs`, `src/audio-arrangement.mjs` hoặc helper action recipe: âm sắc và lớp âm theo `actionType`.
- `src/audio-review.mjs`, `src/agent.mjs`, `src/render.mjs`: đo cue window và tự cân SFX cho plan chưa sửa tay.
- `web/studio.js`, `src/prompts.mjs`, `src/validate.mjs`, `src/motion-audit.mjs`: helper event elapsed, hướng dẫn codegen và kiểm tra binding.
- `scripts/selftest-theme-audio.mjs`, `scripts/selftest-phase-c.mjs` và test motion phù hợp: xác nhận cân âm, đồng bộ và render seek-safe.

Không sửa riêng các project DeepSeek/Claude mẫu làm thay đổi hành vi chung; các project đó chỉ dùng làm fixture để so sánh trước/sau.

## Tiêu chí hoàn thành

1. Mỗi visual action event có đúng một binding hình và ít nhất một cue group SFX, hoặc có khai báo im lặng rõ ràng.
2. Với SFX gắn với VO, audio review đo margin trong chính cửa sổ cue; plan mới tự cân để đạt mục tiêu 8–14 dB dưới VO khi có headroom.
3. Animation đạt trạng thái ban đầu trước event và bắt đầu đúng event time ở frame tương ứng; render seek ngẫu nhiên vẫn tái lập cùng hình.
4. SFX nghe khác nhau theo action type, không còn toàn chuỗi sine tone giống nhau; BGM/VO không bị che và true peak không vượt giới hạn hiện hành.
5. Render một project 15–30 giây sinh audio stems và MP4; đo lại cue margins, kiểm tra frame ở các event, rồi nghe các cue tiêu biểu.

## Rủi ro và giới hạn

- RMS của cue rất ngắn thay đổi mạnh theo cửa sổ đo. Cần cố định cách làm tròn cửa sổ, thêm khoảng attack/release nhỏ, và giữ giá trị thô để audit.
- SFX có thể nghe gắt nếu chỉ tăng gain. Vì vậy cân âm dựa trên event window, dùng thiết kế âm sắc riêng và giữ limiter/true peak.
- Mã hình do model sinh có thể viết animation không gắn với cue. Kiểm tra tĩnh nên dựa trên binding có cấu trúc và event ID, không dựa vào việc thấy một chữ `V.animate` bất kỳ.
- Không phải mọi hành động cần tiếng lớn. `silenceIntent` phải giữ được khoảng lặng có chủ đích.
