# Bàn giao cho Claude: đưa Agent Motion Agent vào quy trình Remotion

Ngày: 2026-11-03. Nguồn tham chiếu: `D:\v3\motion-agent-creative-v3`. Dự án đích: `E:\codexhyper`.

Người dùng muốn Claude hiểu cách Agent tạo video của dự án nguồn để áp dụng vào dự án Remotion đang làm. Tài liệu này giải thích kiến trúc và điểm tích hợp; chưa thay đổi source của codexhyper. Source codexhyper đang được sửa song song, nên đối chiếu lại các vị trí trước khi sửa.

## 1. Điều cốt lõi

Agent quyết định nội dung và điều phối công việc; renderer vẽ những gì tài liệu video mô tả tại từng frame. Remotion thay phần renderer của kiến trúc nguồn, không thay trách nhiệm của Agent.

Ở dự án nguồn, một lời gọi model không tạo ra cả MP4. Model điều phối gọi các tool; một tool có thể chạy nhiều bước backend. Các bước tạo kịch bản, TTS, timing, đồ họa, kiểm tra và xuất MP4 có đầu ra lưu riêng. Điều này cho phép tiếp tục từ bước còn thiếu, giữ giọng đọc đã tạo và sửa một cảnh mà không làm lại toàn bộ.

Ở codexhyper, `VideoProjectSchema` là tài liệu đầu vào cho Remotion. Agent phải tạo/cập nhật tài liệu này và các tài nguyên của nó. Player và bản xuất dùng cùng một snapshot tài liệu. Việc chỉnh text hay màu trong editor cũng cập nhật cùng tài liệu đó.

```mermaid
flowchart TD
  U[Brief hoặc yêu cầu sửa] --> J[Backend: tạo job và lưu trạng thái]
  J --> N[Viết narrative và storyboard có ID]
  N --> V[TTS từng utterance: lưu audio, đo thời lượng thật]
  V --> T[Timeline chuẩn theo frame và event]
  T --> L[Đạo diễn cảnh: layout, asset, motion, layer]
  L --> C[Validate và compile thành VideoProjectSchema]
  C --> P[Remotion Player: preview snapshot đã lưu]
  C --> Q[Kiểm tra frame, chữ, asset và âm thanh]
  Q -->|Đạt| R[Remotion renderMedia với cùng snapshot]
  Q -->|Cần sửa| L
  R --> E[Kiểm tra MP4, lưu output và revision]
```

Vòng sửa phải có giới hạn và đo tiến bộ; mũi tên quay lại không có nghĩa chạy vô hạn hay sinh lại giọng cho mọi lỗi hình.

## 2. Luồng chính xác ở dự án nguồn

Đọc các file dưới đây theo thứ tự, chỉ tập trung các symbol được chỉ ra:

1. `D:\v3\motion-agent-creative-v3\src\server.mjs`: nhánh `POST /api/chat`. Không có video ID thì tạo video và gọi `agent.chat(..., {initialGeneration:true})`; có ID thì tiếp tục hội thoại của video đó.
2. `src/agent.mjs`: `Agent.chat()` gọi `runChatTurn()`. Nó xử lý trạng thái hỏi người dùng, lỗi provider và trường hợp output rỗng. Fallback sang pipeline chỉ dành cho lượt tạo đầu chưa thực hiện công việc và chưa có artifact; lỗi mạng không phải tín hiệu để bắt đầu một pipeline khác.
3. `src/orchestrator.mjs`: `runChatTurn()`, `runAgentLoop()` và `turn()`. Đây là lớp LLM điều phối tool, không phải renderer.
4. `src/ai-tools.mjs`: `buildTools()`, `RUN`, `PRE`. `build_video` gọi `generatePipeline()`; các tool `make_voice`, `write_code`, `check_project`, `render_video` gọi method tương ứng trên Agent. Có điều kiện tiên, giới hạn gọi tool và trạng thái chờ.
5. `src/agent.mjs`: `generatePipeline()`. Chuỗi chính: `stageStoryboard → stageVoice → stageAnalyze → stageTimeline → applySpeechTempo → stageCode → stageValidate → stageReview`. Một số bước có review timing/audio bên trong. Pipeline này tạo bản project đã kiểm tra; xuất MP4 là thao tác riêng qua `Agent.render()` / tool `render_video`.
6. `src/render.mjs`: `renderProject()`. Renderer nguồn mở Chromium, vẽ frame, trộn audio offline rồi mã hóa MP4. Với codexhyper, trách nhiệm xuất này do Remotion đảm nhiệm.

Cấu hình nguồn đã đọc trong phiên này: mode `agent`, model global/chat/code `41/deepseek-v4.1-flash`, context mode `legacy`, scene manifest mặc định tắt. Không coi tên model hay các giá trị này là yêu cầu bắt buộc của dự án đích.

Nguồn hiện còn cổng `askTechnique()` trong `src/ai-tools.mjs`: lần đầu dựng có thể yêu cầu người dùng chọn engine. Đây là hành vi hiện có, không phải điều kiện cần của kiến trúc. Người dùng mong muốn AI tự tạo video; ở dự án đích nên để hệ thống chọn capability phù hợp từ brief và chỉ hỏi về ý nghĩa nội dung khi thật sự thiếu.

## 3. Bảng ánh xạ sang codexhyper

| Bước nguồn | Trách nhiệm | Đầu ra cho Remotion |
|---|---|---|
| Narrative / storyboard | Viết nội dung, chia cảnh, ràng buộc dữ kiện và hình | Cảnh có ID ổn định, utterance IDs, ý đồ hình và motion |
| `make_voice` | Tạo TTS theo utterance, cache theo nội dung/voice | Asset audio có đường dẫn local và thời lượng đo được |
| `stageAnalyze` | Căn lời / timestamp, có đánh dấu độ tin cậy | Cues theo thời gian, không tự gắn nhãn alignment thật khi chỉ nội suy |
| `build_timeline` | Xác định scene start/duration, event và audio clock | Toàn bộ start/duration được chuyển sang frame bằng FPS của project |
| `write_code` | Nguồn sinh JS vẽ cảnh | Dự án đích lập layer/motion theo schema; renderer component đã có thực thi chúng |
| `check_project` / review | Kiểm tra kỹ thuật và hình ảnh, sửa có giới hạn | Report gắn scene/layer ID, bản tốt cuối được giữ lại |
| `render_video` | Xuất và kiểm tra artifact | `renderMedia()` dùng snapshot revision đã validate |
| `revise_project` | Sửa có phạm vi và bảo vệ bản sửa tay | Commands theo sceneId/layerId/field + expectedRevision |

Không đưa `project.js`, runtime `R.*`, `SCENES` hay GSAP contract của renderer nguồn vào Remotion rồi mong chúng chạy nguyên trạng. Chúng thuộc một runtime khác. Phần đáng tái sử dụng là cách chia công việc, đo timing, cache, kiểm tra, budget và lưu artifact.

## 4. Phân biệt production state và render document

`VideoProjectSchema` hiện có trong `src/types/schema.ts` là render document gồm `meta`, `scenes`, `audio`. Nó chưa thay thế toàn bộ dữ liệu production cần cho một Agent.

Backend cần lưu thêm ít nhất:

- Brief, narrative và storyboard hiện hành.
- Utterances có ID, text nói, voice/provider, audio asset và thời lượng đo được.
- Scene plan, kết quả chọn asset, timeline và event clock.
- Revision tài liệu, validation report và render job/output của revision đó.
- Trạng thái job, bước đang chạy, lỗi, usage đã được provider báo và yêu cầu sửa còn chờ.

Một job chạy phía server. Frontend gửi brief hoặc command, hiển thị tiến độ và lấy snapshot đã lưu. TTS đang chạy không được phụ thuộc vào việc người dùng giữ tab mở. Refresh phải đọc được video đang làm và tiến tục quan sát cùng job.

Các trạng thái nên phân biệt: `planning`, `synthesizing`, `compiling`, `validating`, `ready_for_preview`, `rendering`, `rendered`, `awaiting_user`, `failed`. `ready_for_preview` chưa chứng minh đã có MP4. Chỉ `rendered` khi file output được kiểm tra.

## 5. Hợp đồng thời gian cần thống nhất

- FPS lấy từ `project.meta.fps`. Một giây là `fps` frame; không mặc định chia/multiply 30 trong renderer dùng cho cả 30/60 FPS.
- `scene.durationInFrames`: độ dài scene. Scene start là tổng duration các scene trước.
- `layer.fromFrame`: offset tương đối trong scene. `layer.durationInFrames`: cửa sổ hiện layer trong scene. Nếu schema khai hai field này thì composition phải thực sự áp dụng chúng.
- `audio.fromFrame`: frame tuyệt đối từ đầu video. Cues phải ghi rõ đang dùng giây tuyệt đối hay tương đối; chuyển đổi đúng một lần khi compile.
- `useCurrentFrame()` bên trong `Sequence` trả frame cục bộ. Tính chuyển động bằng frame/fps tương ứng; frame bất kỳ phải dựng được mà không cần chạy tất cả frame trước.
- Xác định ý nghĩa duy nhất cho `x/y/width/height`. Source codexhyper hiện áp dụng phần trăm. Đừng để prompt truyền pixel trong khi renderer tự nối `%`.
- Tổng duration scene và `meta.totalDurationInFrames` phải nhất quán. Nếu narration dài hơn cảnh thì biên tập nội dung hoặc cập nhật timeline trước export; không cắt MP4 ở một hằng số 450 frame.

Ví dụ timing: ở 30 FPS, WAV đo được 4,2s tương ứng 126 frame. Nếu cảnh cần 6 frame dẫn và 9 frame đuôi thì cảnh là 141 frame. Utterance bắt đầu tại `sceneStartFrame + 6`. Đổi text hiển thị không làm thay đổi WAV nếu narration/voice giữ nguyên.

## 6. Điểm nối cụ thể trong codexhyper hiện tại

Đã đọc lại source mới trong phiên này, bao gồm `custom-3d`, `custom-canvas` và karaoke vừa xuất hiện. Những nhận xét cũ rằng dự án chỉ có Coffee/DNA không còn mô tả hết code mới.

- `server/index.js`, `/api/agent/chat`: hiện gọi model rồi parse JSON; prompt hiện vẫn ép đúng 3 cảnh / 15 giây. Đây nên là cửa vào production job theo brief, hoặc giữ endpoint này làm wrapper tương thích cho worker mới.
- `src/App.tsx`, `handleAiPromptSubmit`: hiện frontend gắn output model vào project và khởi động TTS riêng. Chuyển phần sản xuất phụ thuộc nhau sang worker backend để render không chạy trước khi TTS/timeline sẵn sàng.
- `src/types/schema.ts`: giữ đây là hợp đồng render, bổ sung runtime validation tương ứng; TypeScript không validate JSON mà model trả về.
- `src/remotion/MasterComposition.tsx`: renderer dùng chung cho preview/export. Kiểm tra scene duration, thứ tự layer, timing layer và audio cues ở đây.
- `src/remotion/Root.tsx`: có thể đăng ký một composition tổng quát nhận `{project}`. Metadata dựa vào project hiện hành bằng `calculateMetadata`; các project Coffee/DNA tiếp tục là template/default props nếu cần.
- `server/index.js`, `/api/render`: hiện còn `Math.min(..., 450)`. Bỏ việc cắt cứng này và thay bằng giới hạn sản phẩm được validate rõ ràng. Render phải pin cùng revision/hash mà preview/validation dùng.
- `server/index.js`, `/api/tts/generate`: hiện đã có Deepgram cues, nhưng duration trả về vẫn lấy từ ước lượng số từ. Đo file audio thật; cues không tự thay thế duration file.
- `CustomCanvas.tsx` / `Custom3DCanvas.tsx`: đang chạy script bằng `new Function`. Đây là nhánh codegen tùy biến đã có, khác với pipeline dữ liệu thuần. Nếu tiếp tục dùng, cần contract runtime, báo lỗi có scene/layer/frame và môi trường thực thi cô lập; đừng nuốt exception rồi coi video đạt.

Renderer components là nơi triển khai các capability. Agent chỉ được chọn capability thực sự có: text/media/SVG, các component 3D, motion và custom code đã được hỗ trợ/kiểm tra. Giá trị enum trong schema không đủ chứng minh renderer làm được mọi giá trị.

## 7. Token và tốc độ: tái sử dụng đúng phần

Một lần tạo video không cần model viết lại cả frontend, Root hay MasterComposition. Bundle renderer có thể tái sử dụng theo phiên bản code/dependency; project mới đi qua inputProps. Bundle cache phải hết hiệu lực khi renderer source đổi.

Nên có một lượt tạo narrative/storyboard và một lượt lập dữ liệu cảnh khi cần. Sửa text/color dùng commands local. Sửa một cảnh gửi đúng cảnh, các ràng buộc toàn video cần thiết và revision; không gửi cả chat dài + toàn project source. Chỉ tổng hợp lại utterance khi text nói hoặc cấu hình voice đổi. Render lại snapshot đã có không cần gọi LLM/TTS.

Lỗi model/provider phải trả trạng thái lỗi hoặc kết quả degraded có nguồn gốc rõ. Hiện server có nhánh procedural fallback; nếu giữ để demo thì đánh dấu đó là template/procedural output, không trình bày như model đã hoàn tất yêu cầu.

## 8. Thứ tự Claude nên triển khai

1. Chốt hợp đồng production state, render document, revision và thời gian. Ghi nhận các file đang sửa trước khi thay đổi vì thư mục đích hiện chưa có Git repository.
2. Làm worker backend có lưu trạng thái và adapter model/TTS; frontend quan sát job. Bảo toàn project hiện có bằng migration/version nếu đổi schema.
3. Chuyển storyboard + WAV đo thật thành timeline và `VideoProjectSchema` đã validate. Preview dùng chính snapshot đó.
4. Nối composition tổng quát với metadata động và render cùng snapshot. Loại bỏ cắt 450 frame và gate theo ước lượng số từ.
5. Thêm kiểm tra frame và audio trước/sau export, revision conflict, command edits và repair có giới hạn. Xác nhận 15s/30s, 30/60 FPS, ngang/dọc/vuông, narration dài, refresh giữa job và sửa layer trong scene.

Không cần chạy benchmark 10 brief chỉ để chứng minh kiến trúc này. Bắt đầu bằng fixture local có timeline biết trước; chỉ smoke provider sau khi chuỗi lưu trạng thái → preview → render đã khớp và có quyền sử dụng API.

## 9. Tài liệu Remotion chính thức để đối chiếu

- Metadata theo props: https://www.remotion.dev/docs/calculate-metadata
- Render server: https://www.remotion.dev/docs/renderer/render-media
- 3D tích hợp với Remotion: https://www.remotion.dev/docs/three-canvas
- Skill đã dùng khi rà: `C:\Users\ADMIN\.agents\skills\remotion-best-practices\SKILL.md`.

Kết quả cần đạt: user nhập brief → backend tự sản xuất và lưu video → Player và timeline đọc cùng document → chỉnh tay được → MP4 xuất đúng revision, thời lượng và lời đọc. Remotion chịu trách nhiệm dựng frame; Agent chịu trách nhiệm nội dung, kế hoạch, điều phối, kiểm tra và các quyết định sửa.
