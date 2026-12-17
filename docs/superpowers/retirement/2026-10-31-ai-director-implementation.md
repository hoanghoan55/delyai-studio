# Bàn giao implementation AI Director / Scene Engine

Ngày: 2026-10-31. Nhánh `codex/ai-director-scene-engine`.

## Thay đổi đã có

- Mặc định `PROJECT_MODE=scenes`. HTTP chat/create/collections và CLI tạo draft `scenes-v1`; mở trang/tạo draft/lưu form không gọi model hoặc TTS.
- VideoSpec v1, field locks, 1–16 command nguyên tử, CAS, lịch sử revision có hash, undo tạo revision mới. Revision mồ côi không được đọc như revision đã commit và không tự bị xóa.
- Tám component, hai variant, ba format; schema giới hạn nội dung và renderer đo font thực. Renderer chỉ nhận dữ liệu whitelist. Lỗi overflow chặn build, không sửa code bằng AI.
- Compiler, font, component schema, theme, bundle browser và ABI được chụp thành package có hash. Ledger chặn tái sử dụng component/theme version cho nội dung khác. Catalogue theo video giải quyết đúng package cũ.
- Build bất biến, fingerprint nội dung + timeline/audio + runtime. Preview/export dùng cùng build; sửa nội dung làm export cũ hiện stale. RenderGate, validator seek/order, FFmpeg và QA hiện có được tái sử dụng.
- TTS cache theo utterance chính xác/provider/model/namespace/voice/language/speed. WAV được xử lý và đo thật. Props/variant/order/theme không tạo lại giọng; TTS không tự retry khi kết quả có thể đã tính phí.
- Planner chỉ trả command JSON, tối đa một lượt sửa JSON. Ước tính trước, giữ reservation, ghi usage/unknown vào ledger cũ. Receipt UUID chống gọi lại; không tự retry request chưa rõ kết quả. Đề xuất có before/after và baseRevision; cần người dùng áp dụng.
- Workspace biên tập chính bằng form, preview, nguồn, ảnh local, lời đọc, khóa trường, undo, chi phí và xuất riêng. Giữ gallery, collections và URL. Legacy có màn chỉ đọc/xuất/tải/kiểm tra chuyển đổi; chuyển đổi cần duyệt báo cáo mất mát và tạo ID mới.

## Phân chia module thực tế

Facade dùng `src/video-service.mjs` và `src/legacy-project-adapter.mjs`; trách nhiệm scene tách vào `src/scenes/{schema,commands,store,registry,compiler,build,planner,migrate,http,cli,tools}.mjs`. Tám renderer dùng chung helper đo chữ trong `src/scenes/draw.js`; không tạo tám bản helper font/layout trùng nhau. Giao diện nằm ở `SceneWorkspace.jsx`, `SceneFields.jsx` và stylesheet riêng, dùng store React hiện tại. Đây là cách tổ chức file thay cho các tên file dự kiến trong plan; không thêm state/router/render/budget framework.

## Kiểm chứng

Lệnh chuẩn trên máy Windows này:

```powershell
$env:CHROME_PATH='C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run build
npm run test:scene-engine
npm run test:edit-budget
npm run test:legacy-compat
```

`test:scene-engine` bao gồm contract/store, planner/service, CLI/capabilities, HTTP thật, catalog trong Chromium, UI ba viewport và export FFmpeg thật. Các lượt chạy hoàn tất đã xác nhận:

- Hai lượt lưu cùng base không cùng thành công; form hai tab không ghi đè; proposal lỗi thời không apply.
- Replay idempotency không tăng provider calls; unknown usage vẫn bị tính dự toán và không mở lượt sửa tiếp.
- 8 component × 2 variant × 3 format chạy validator thật với font Be Vietnam Pro đã nạp; nội dung tràn báo tên cảnh/trường và không publish build.
- Xuất fixture 1920×1080, 30 fps, 10 giây, 300 frame, H.264/yuv420p/AAC, FFprobe xác nhận đủ frame; QA không có error. Fixture có cảnh tĩnh và đoạn không lời có chủ ý; không gắn nhãn đã đạt thẩm mỹ toàn diện.
- Hai lần TTS giả lập cho hai nội dung câu khác nhau; props edit/reorder/undo giữ WAV/cache đúng key.
- Legacy fixture vẫn xuất 640×360/60 frame, không sửa code nguồn.

Artifacts cục bộ (không chứa project khách hàng): `.cache/ai-director-ui/workspace-{1440,768,390}.png`, `.cache/ai-director-smoke/{scene-fixture.mp4,legacy-fixture.mp4,scene-contact-sheet.jpg,report.json}`. TTS fixture là âm tổng hợp, không dùng để chấm chất lượng giọng nói. Không chạy benchmark/LLM/TTS trả phí.

Kết quả cuối 31/10: `npm test` (scene + toàn bộ legacy-compat), `npm run test:scene-engine` sau sửa cuối, `npm run test:edit-budget` và `npm run build` đều exit 0. Bổ sung kiểm tra contract/build sau đó cũng exit 0: crash giữa ghi revision và publish pointer, restart/không đọc revision mồ côi, hủy trước publish build, lời đọc quá dài chặn trước TTS, WAV đo quá dài dừng trước câu TTS tiếp theo. Không giả định kiểm thử fault injection này mô phỏng mọi kiểu mất điện/filesystem.

Log: `.cache/ai-director-final-tests.log`, `.cache/ai-director-scene-final.log`, `.cache/ai-director-budget-final.log`, `.cache/ai-director-build-final.log`. Chromium renderer dùng Canvas software để tránh chuyển đường raster CPU/GPU giữa các lần seek; kiểm thử showcase legacy đã tái hiện lỗi sai một mức màu ở đường lưới biểu đồ và đã chạy đạt sau chỉnh này.

## Đối chiếu nghiệm thu mục 10 của spec

| Mục | Bằng chứng |
|---|---|
| 1. Chỉnh dữ liệu, build/export không codegen | `selftest-scene-{service,http,ui,cutover}.mjs`; UI chặn request ngoài, MP4 thật với mock TTS |
| 2. JSON/schema/locks, proposal không tự áp dụng | `selftest-scene-{contract,service,http}.mjs`; unknown usage, một lượt sửa JSON, không mở khóa bằng model |
| 3. Component/format/font/seek/overflow | `selftest-scene-build.mjs`; 48 tổ hợp, validator Chromium, lỗi `intro.props.headline` không publish |
| 4. Cache TTS và timing đo | `selftest-scene-{build,cutover}.mjs`; props/reorder/undo không thêm TTS, thay câu thêm đúng một lần; quá dài dừng trước câu kế tiếp |
| 5. CAS/restart/hủy | `selftest-scene-{contract,ui,build}.mjs`; hai tab, orphan/incomplete, crash trước pointer, lease, hủy trước build pointer |
| 6. Legacy/pin/conversion | `selftest-scene-{service,capabilities,cutover}.mjs` + legacy-compat; source không đổi, ID chuyển đổi mới, confirmation hash, xuất legacy thật |
| 7. Chặn codegen mọi entrypoint | `selftest-scene-{service,capabilities,http}.mjs`; CLI child process, direct method/tool/HTTP guards |
| 8. Export/review có build/revision | `selftest-scene-cutover.mjs`; stale bị chặn, dependency tamper bị chặn; thẩm mỹ thiếu bằng chứng vẫn unreviewed |
| 9. Cutover/retirement | manifest retirement, audit import/route, `npm test` và edit-budget đạt; customer config không xuất cờ sửa code cũ |

Không đồng nhất nghiệm thu kỹ thuật với chấm mỹ thuật bằng brief thật. Đã xem contact sheet và screenshot giao diện desktop/mobile; chưa chạy đánh giá giọng nói hoặc chấm thẩm mỹ diện rộng bằng provider thật.

## Chạy và rollback

`npm start` dùng mode scenes mặc định; mở cổng theo `.env`. Không sửa hàng loạt meta hoặc project cũ. Chỉ dùng `PROJECT_MODE=legacy` cho operator/rollback để quay về giao diện cũ; dispatcher vẫn đọc được dữ liệu scene đã tạo. Không hạ về binary cũ không hiểu `scenes-v1`. Chỉ một process giữ kho; CLI mutation bị chặn khi server khác đang giữ cùng data directory.

Server thử đã mở tại `http://localhost:3134`, mode `scenes`, PID 32788. Cổng cũ không còn lắng nghe trước lúc mở nên không ngắt job đang chạy. Smoke GET/config và trang chính không gọi provider, không lỗi JavaScript hoặc tràn ngang ở desktop. Source chưa tạo commit riêng: worktree có nhiều sửa đổi từ trước; baseline và nhánh được giữ nguyên, không stage lẫn các phần đó.

## Giới hạn có chủ đích

V1 render lại MP4 toàn video, chưa ghép MP4 theo cảnh. Không nhận code khách hàng tùy ý, không nhiều process cùng ghi, chưa có billing/multi-tenant. Asset upload chỉ ảnh PNG/JPEG/WebP tối đa 1 MiB; nguồn và sự phù hợp hình/nội dung cần người dùng duyệt. Trạng thái mỹ thuật vẫn `unreviewed` khi chưa được đánh giá, không biến kiểm tra hình học thành chấm thẩm mỹ. Không tuyên bố mức tiết kiệm token hoặc tốc độ phần trăm khi không chạy benchmark mới.
