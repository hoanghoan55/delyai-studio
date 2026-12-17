# Spec: ổn định pipeline video đầy đủ từ brief tới MP4

Ngày: 02/11/2026. Phạm vi: pipeline legacy trong `D:/v3/motion-agent-creative-v3`. Trạng thái: kế hoạch được người dùng yêu cầu sau benchmark 10 brief; chưa triển khai.

## 1. Bằng chứng và vấn đề cần giải quyết

Benchmark provider mới chạy tuần tự 10 brief TikTok mục tiêu 30 giây. Cả 10 pipeline đều trả trạng thái, nhưng chỉ 3/10 qua kiểm tra kỹ thuật; 4/10 dừng ở đầu vào/nội dung và 3/10 dừng ở validator. Ba project đã qua kỹ thuật đều bị cổng review hình ảnh chặn xuất. Pipeline chuẩn vì vậy tạo 0/10 MP4.

Tổng thời gian pipeline là 1.289 giây (trung bình 129 giây/brief), với 932.975 input token và 256.218 output token, tổng 1.189.193 token. Trên các bản sao đã qua kiểm tra kỹ thuật, renderer xuất được 3 MP4 chẩn đoán 1080×1920/30fps, H.264/AAC, đủ 900–1.035 frame và không có lỗi Chromium/FFmpeg. Những bản này không qua cổng xuất sản phẩm; chúng chỉ chứng minh renderer hoạt động khi được gọi trực tiếp. Một khung hình có phụ đề bị cắt giữa câu.

Các nguyên nhân quan sát được:

- 4 brief dừng trước bước render: 1 lời đọc ngắn hơn sàn, 1 chỉnh timing không sửa đúng đoạn, và 2 claim “provided fact” thiếu nguồn trích dẫn.
- 3 brief dừng ở validator: khai engine không khớp renderer thật, GSAP khai báo nhưng không seek được, SVG tham chiếu ID asset không đăng ký và các sự kiện SFX/animation không cùng event clock.
- 3 brief qua kỹ thuật nhưng nhận lỗi mỹ thuật như hình không diễn đạt đúng lời, bố cục/chữ khó đọc và âm lượng SFX thấp. Repair thử trên brief 1 dùng 4.416 input token + 589 output token; re-critic dùng 6.762 input + 873 output token, nhưng không chứng minh cải thiện nên rollback. Cổng chặn hiện tại biến lỗi review thành trạng thái không có MP4.
- Thay đổi review hiện tại đã rút context sửa về một cảnh và đặt trần prompt 120.000 byte. Đây là biện pháp giảm chi phí, chưa phải cách đảm bảo patch cải thiện hình.

Artifact tham chiếu: `bench/provider-10-full-2026-11-02T04-52-25-306Z/report.json`, `render-diagnostics.json` và `review-continuation.json`.

## 2. Mục tiêu

1. Mọi job kết thúc ở trạng thái có ý nghĩa và có đường tiếp tục; không để chờ người dùng khi lỗi có thể được sửa an toàn từ dữ liệu đã có.
2. AI vẫn tự chọn cách kể, bố cục, chuyển động và cách thể hiện cảnh; không thêm bước bắt người dùng chọn engine.
3. Sinh cảnh bằng manifest có schema và compiler xác định, thay vì yêu cầu model viết lại toàn bộ source runtime cho mỗi video.
4. Bắt lỗi khai engine, seek, asset và event-clock trước render; giữ source tốt gần nhất khi patch thất bại.
5. Technical PASS luôn có thể tạo MP4 nháp để người dùng xem. Cổng MP4 cuối chỉ chặn lỗi nghiêm trọng, không chặn do cảnh báo review mức vừa hoặc critic không sẵn sàng.
6. Giữ nguyên chất lượng hình/âm thanh, nguồn dữ kiện, độ phân giải, fps và engine renderer được hệ thống chọn.
7. Giảm ít nhất 50% tổng token trên cùng 10 brief; hoàn tất benchmark MP4 có thể lặp lại và đối chiếu với mốc hiện tại.

## 3. Phương án thiết kế

### Luồng nội dung có thể tiếp tục

Chuẩn hóa brief, narrative, nguồn claim, speech budget, storyboard và timeline thành các artifact riêng có hash/version. Với claim chưa có nguồn, chỉ cho phép bỏ claim hoặc diễn đạt lại thành mục tiêu/ý kiến không khẳng định sự kiện; không tìm cách đổi nhãn để lách provenance và không tự bịa nguồn. Với lời thiếu sàn, thực hiện tối đa một chỉnh sửa văn bản có giới hạn; nếu vẫn thiếu thì lưu bản và lý do, không gọi TTS. Khi người dùng bổ sung nguồn hoặc chỉ thị mới, chỉ chạy lại pha bị ảnh hưởng; không lặp các pha đã hoàn thành hoặc tạo lại TTS không đổi.

### Manifest cảnh và compiler xác định

Thêm manifest phiên bản hóa được sinh từ storyboard V4 chuẩn hóa. Mỗi cảnh có `sceneId`, thời lượng/timing, ý nghĩa, nội dung chữ, assets theo ID đã đăng ký, biểu diễn được AI chọn, cấu trúc lớp, chuyển động, camera và event bindings. Schema xác thực loại engine/capability, asset ID, key duy nhất, thời gian trong phạm vi cảnh, trường chữ và event ID trước khi codegen/render.

Model vẫn quyết định art direction và nội dung cảnh nhưng trả manifest cảnh thay vì full project source. Compiler deterministic trong pipeline legacy tạo `project.js`/render plan từ manifest và runtime hiện có. Animation, GSAP seek, SVG layer và SFX cùng đọc một đồng hồ cảnh/event. Nếu manifest không hợp lệ, hệ thống trả lỗi có `sceneId`, `field`, `code` và hướng sửa; fallback chỉ dùng template đã đăng ký, không đổi âm thầm engine hoặc nội dung.

### Ba trạng thái đầu ra và cổng theo severity

- `technical_blocked`: project không parse/render/seek được hoặc audio/timing không hợp lệ; không tạo MP4.
- `draft_ready`: technical PASS; tạo MP4 nháp để người dùng xem dù vision critic lỗi, lỗi mức vừa hoặc còn lỗi mỹ thuật chưa sửa. Kèm danh sách cảnh báo và gắn trạng thái nháp.
- `final_ready`: không còn lỗi mức critical/high chưa xử lý, frame QA đạt, audio QA đạt và thời lượng hợp lệ. Medium/info hiển thị như cảnh báo, không làm job mắc kẹt.

Lượt repair tự động tối đa 2 lần trong một lần review, chỉ sửa một cảnh/lượt, yêu cầu JSON patch/scene manifest patch theo đúng scope, và chỉ giữ patch nếu validator đạt cùng review chỉ ra tiến bộ theo issue fingerprint hoặc tiêu chí cụ thể. Không tiến bộ thì rollback, giữ draft MP4 và cho phép tiếp tục thủ công.

### Tối ưu chi phí và thời gian

Chỉ đưa model vào quyết định cần sáng tạo. Dùng cache artifact theo hash cho narrative, manifest, TTS, timeline và frame critique. Không gọi lại pha không bị ảnh hưởng khi tiếp tục job. Lưu usage provider và thời lượng riêng theo phase/call; usage thiếu ghi là `unknown`, không được xem như 0. Prompt budget được kiểm tra trước network. Renderer hiện đã chứng minh hoạt động; chỉ tối ưu renderer nếu profiling mới xác nhận nó là nút thắt.

## 4. Tương thích và phạm vi

- Chỉ đổi pipeline legacy và project V4 mới. Project đã lưu tiếp tục đọc bằng adapter hiện có; không tự migrate hoặc ghi lại code của project cũ.
- Không sửa repo `D:/v3/ai-director-scene-engine`, không đổi flow dự án Scene Engine độc lập trong `src/scenes/*`, không gộp hai schema.
- Không thay provider/model hoặc cấu hình bí mật; fallback key chỉ được dùng bởi logic quota hiện có khi provider báo hết quota/credit rõ ràng.
- Không bỏ kỹ thuật validator, seek check, nguồn dữ kiện, audio QA hoặc cổng final. Tạo thêm đường MP4 nháp tách biệt với final.
- Không giảm resolution, fps, CRF/chất lượng âm thanh để đạt mốc tốc độ.
- Không thêm dependency, database hay dịch vụ bên ngoài.

## 5. Chỉ số nghiệm thu

Trên đúng bộ 10 brief, chạy tuần tự với cùng provider/model, cấu hình và định dạng; lưu mọi request, usage, phase time, prompt bytes, artifact hash, MP4 và kết quả kiểm tra:

- 10/10 job kết thúc ở trạng thái rõ ràng, không treo hoặc đòi xác nhận lại cho cùng một sửa chữa đã lưu.
- 10/10 project đạt technical/seek validation; nếu provider/model làm phát sinh lỗi mới thì job dừng có chẩn đoán, không báo PASS giả.
- 10/10 project technical PASS tạo được MP4 nháp H.264/AAC đúng 1080×1920/30fps với đủ frame; mỗi export được FFprobe xác nhận.
- Final không có lỗi critical/high về chữ bị cắt/không đọc được, bố cục lệch vùng an toàn, visual không khớp nội dung, event/audio sai nhịp hoặc âm thanh không nghe rõ. Medium được hiển thị, không khóa draft.
- Tổng token giảm tối thiểu 50% so với mốc 1.189.193 trên cùng 10 brief. Input/output/unknown được báo riêng.
- Thời gian end-to-end có MP4 được báo theo từng case, median, p95; mục tiêu p95 dưới 4 phút/brief cho 30 giây video trên cùng máy. Đây là ngưỡng benchmark, không phải SLA provider.
- `node scripts/selftest-fast-review.mjs`, `node scripts/selftest-scene-dependencies.mjs`, `node scripts/selftest-provider-regressions.mjs`, `node scripts/selftest-llm-quota-fallback.mjs`, các kiểm thử mới, `npm run build` và FFprobe/QA MP4 đều đạt.

## 6. Kế hoạch triển khai

Thực hiện theo các task trong `docs/superpowers/plans/2026-11-02-full-pipeline-stability.md`: (1) hợp đồng trạng thái/resume và provenance; (2) schema manifest cảnh; (3) compiler deterministic cùng validator engine/seek/event; (4) repair và quality gate phân tầng draft/final; (5) UI kết quả/tiếp tục; (6) benchmark 10 MP4 và QA thẩm mỹ. Mỗi task giữ tương thích project cũ và có test offline trước live run.
