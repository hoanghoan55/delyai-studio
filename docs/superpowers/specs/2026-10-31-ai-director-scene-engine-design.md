# Spec: AI đạo diễn, hệ thống dựng cảnh

Ngày: 2026-10-31. Nhánh: `codex/ai-director-scene-engine`.
Trạng thái: bản thiết kế để review; chưa triển khai luồng mới.

## 1. Quyết định và phạm vi

AI nhận brief, lập nội dung, chọn loại cảnh, biến thể, tư liệu và nhịp kể. Hệ thống dựng cảnh bằng renderer đã đăng ký, từ dữ liệu có cấu trúc. Video mới của khách hàng không thực thi code do model sinh và không tự chuyển sang codegen khi thiếu mẫu.

Một video có thể ghép nhiều loại cảnh trong một bộ phong cách. Mẫu video là công thức kể chuyện và cấu hình khởi đầu; không phải một đường pipeline thứ hai. Người dùng sửa chữ, hình, màu, bố cục bằng dữ liệu; AI hỗ trợ khi cần viết hoặc diễn đạt lại nội dung.

Đợt chuyển đổi gồm dữ liệu, registry cảnh, compiler, lập kế hoạch bằng AI, sửa cảnh, pipeline, API, giao diện và khả năng đọc dự án cũ. Không bao gồm thanh toán, đăng nhập nhiều tenant, marketplace, editor timeline chuyên nghiệp, tạo video bằng diffusion, upload công khai hay dịch vụ render phân tán.

Không chạy lại benchmark trả phí hoặc đặt mục tiêu tiết kiệm chưa được đo. Nghiệm thu bằng kiểm thử chức năng, kiểm tra hợp đồng, fixture và video cục bộ. Chi phí được ghi nhận trong các tác vụ người dùng thực sự khởi chạy.

### Các ràng buộc toàn dự án

- Giữ Node >=22.12, React 19, Vite 8 và store hiện có; không thêm framework UI, router hoặc state manager.
- Giữ ID project/video, liên kết `?p=`/`?c=`, thư mục nguồn và các bản xuất cũ.
- Một nguồn dữ liệu biên tập cho video mới: `video.json` trong revision đã commit. Code và storyboard/timeline là đầu ra dẫn xuất.
- Mỗi video mới pin phiên bản component, theme, runtime ABI và hash tài nguyên; không tự lấy latest khi mở hoặc xuất lại.
- Không model sinh/sửa code hình ảnh, không fallback codegen, không vòng agent tự sửa cho video `scenes-v1`.
- Hình ảnh, TTS, timeline, audio mixer, render và QA hiện có được dùng qua adapter; không viết lại engine.
- Thay đổi chữ hiển thị không tự thay lời đọc; thay lời đọc không tự thay các dữ kiện đã được người dùng khóa.
- Không gọi LLM/TTS khi tải trang, chọn cảnh, tính trạng thái, lưu form hoặc đổi màu/bố cục.
- Không sửa hoặc xóa hàng loạt dữ liệu cũ; chuyển đổi luôn tạo bản sao mới và có báo cáo mất mát.
- Không restart server nếu có job đang chạy; không commit gộp thay đổi từ các session/worktree khác.

## 2. Quan hệ với tài liệu và code hiện tại

Spec này thay thế các quyết định về pipeline khách hàng, dữ liệu cảnh và chỉnh sửa trong `2026-10-23-studio-workflow-ui-design.md` cùng kế hoạch đi kèm. Những ràng buộc về collection, URL, tính minh bạch trạng thái, bảo toàn lời đọc và quyền sở hữu nội dung vẫn áp dụng.

Khác biệt có chủ đích: spec cũ yêu cầu một video pin cả mẫu cố định; spec này pin từng component và theme, cho phép AI ghép cảnh. Catalogue mẫu tiếp tục tồn tại như catalogue công thức. Không xây thêm catalogue video độc lập cạnh catalogue hiện có.

Spec sửa cảnh/ngân sách ngày 30/10 chỉ còn áp dụng cho adapter legacy. Phần ghi nhận usage, kiểm soát ngân sách và lưu bằng chứng được dùng chung, nhưng không đưa luồng patch JavaScript hoặc cờ `SCENE_EDIT_*` sang video mới.

Hiện trạng đã đối chiếu trên nhánh làm việc:

| Điểm hiện có | Kết luận thiết kế |
| --- | --- |
| `Agent.stageCode()` có nhánh `templateSnapshot` | Có nền compiler; thay lời gọi bằng dispatcher theo loại video, không tạo thêm nhánh template/free cho video mới |
| `src/templates/scene-kit.mjs` có sáu loại cảnh | Giữ để phát lại mẫu v1; port logic phù hợp sang component có version. Không đổi hành vi renderer đã pin |
| `src/templates/catalog.mjs`, hai họ mẫu | Catalogue được mở rộng thành recipes, có adapter dữ liệu v1; gallery dùng catalogue này |
| `storyboard.json`, `templateProps`, `sharedDesign` | Là đầu ra/đầu vào nhập legacy; không tiếp tục cho UI sửa chúng trực tiếp ở video mới |
| `Agent.generate()`, `generatePipeline()`, `chat()`, `edit()` | Có nhiều đường gọi model; chặn tại dispatcher và capability tool trước khi có tác vụ trả phí |
| `/api/chat`, `/edit`, `/rebuild`, `/resume`, render | Giữ URL public cần thiết, định tuyến theo loại video; action không hỗ trợ phải trả lỗi có mã |
| `web/visual-kit*.js`, runtime, mixer và renderer | Tái sử dụng primitive và engine; thay renderer nhận snapshot build bất biến |
| collection + shared-design | Tiếp tục quản lý series/brand; adapter sang theme pin, không thêm hệ quản lý brand thứ hai |

Nhánh hiện chứa nhiều thay đổi chưa commit có từ trước, bao gồm mã đang dùng để chạy server. Việc cùng một branch không làm các thay đổi đó được cô lập. Trước triển khai cần ghi inventory và snapshot cơ sở có thể khôi phục, sau đó stage theo từng file/hunk; không dùng `git add .`, reset, clean hoặc stash toàn bộ.

## 3. Phương án được chọn

1. Chỉ rút prompt và đổi model: ít công việc, vẫn sinh code và có chi phí sửa lỗi khó dự đoán. Không chọn làm kiến trúc đích.
2. Viết lại toàn bộ renderer/UI: dễ tách biệt ban đầu nhưng tạo thêm engine, dữ liệu và hành vi xuất. Không chọn.
3. Thêm hợp đồng cảnh có version, dùng engine hiện có qua dispatcher, thu hẹp legacy về đọc/xuất. Chọn.

```mermaid
flowchart LR
    A[Brief hoặc nội dung nhập] --> B[AI lập nội dung và chọn cảnh]
    B --> C[VideoSpec có revision]
    D[Form chỉnh sửa] --> C
    C --> E[Registry và compiler xác định]
    E --> F[Build bất biến]
    F --> G[Preview / Render / QA hiện có]
    H[Video cũ] --> I[Legacy adapter: xem và xuất]
    I --> G
```

## 4. Phiên bản dự án và cổng truy cập

`meta.engine` có hai giá trị: `scenes-v1` và `legacy-code`. Dữ liệu thiếu trường này được nhận diện là legacy bằng adapter đọc, không ghi lại hàng loạt meta. Chỉ server đặt engine; API chỉnh nội dung không được sửa engine.

Chế độ ứng dụng: `PROJECT_MODE=legacy | transition | scenes`.

- `legacy`: dùng sản phẩm hiện tại trong lúc các task nền tảng chưa tích hợp. Không tạo dữ liệu engine mới.
- `transition`: chỉ operator/CLI có tùy chọn tạo video `scenes-v1` để kiểm thử tích hợp; không phải tùy chọn trong UI khách hàng. Không có fallback giữa engine trong một video.
- `scenes`: mọi đường tạo mới của khách hàng tạo `scenes-v1`; video legacy chỉ xem, tải, xuất qua runtime tương thích và chuyển thành bản nháp mới. Các endpoint mutation legacy của khách hàng trả `LEGACY_READ_ONLY`.

Đây là một cờ chuyển đổi tạm thời có task gỡ bỏ. Đích sau cutover là `scenes` mặc định, không còn nút "tạo tự do", chọn engine kỹ thuật, sửa code hay tạo mẫu động trên UI khách hàng. Adapter đọc/xuất legacy tiếp tục tồn tại để bảo vệ dữ liệu, không là tính năng tạo nội dung cạnh tranh.

Legacy đã nhập `.js` vẫn có thể xem/xuất nếu runtime hỗ trợ. Code cũ dùng engine đã ngừng hỗ trợ phải báo `LEGACY_RUNTIME_UNSUPPORTED` và giữ đường tải file gốc; không hứa mọi file cũ đều render được.

## 5. Hợp đồng dữ liệu

### VideoSpec v1

Ví dụ tối thiểu đầy đủ, trước khi có audio/build:

```json
{
  "schemaVersion": 1,
  "videoId": "video-demo",
  "revision": 1,
  "brief": {"text": "Giới thiệu đèn học", "audience": "phụ huynh", "goal": "tìm hiểu sản phẩm"},
  "settings": {"format": "youtube", "targetSeconds": 10, "language": "vi", "captions": true,
    "voice": {"provider": "default", "voiceId": "selected-voice", "speed": 1}},
  "theme": {"id": "product-editorial", "version": 1, "hash": "theme-hash"},
  "runtime": {"abi": "scene-runtime-v1", "hash": "runtime-hash"},
  "recipe": null,
  "sources": [],
  "assets": [],
  "scenes": [{
    "id": "scene-intro",
    "component": {"id": "title", "version": 1, "hash": "component-hash"},
    "variant": "center",
    "props": {"headline": "Đèn học cho góc học tập", "subhead": "Khám phá sản phẩm", "badge": ""},
    "narration": [{"id": "utterance-intro", "text": "Khám phá chiếc đèn dành cho góc học tập của bạn."}],
    "timing": {"targetSeconds": 10, "leadSeconds": 0.2, "tailSeconds": 0.3},
    "motion": {"preset": "reveal", "intensity": "normal"},
    "locks": ["props.headline"]
  }]
}
```

Hash trong ví dụ là giá trị minh họa; server luôn điền hash SHA-256 thực, không tin hash model/client. `targetSeconds` của cảnh là ý định biên tập; thời gian thực và starts chỉ tồn tại trong timeline dẫn xuất sau đo WAV. ID cảnh/lời nói ổn định qua reorder. JSON array index không được làm định danh lâu dài.

Giới hạn v1: 1–24 cảnh/video, 10–120 giây mục tiêu/video theo contract thời lượng hiện có, 0–8 utterance/cảnh, 1–500 ký tự/utterance; display text và số dòng do schema component quy định. Cảnh không lời dùng targetSeconds đã kiểm tra trong phạm vi duration component; video hoàn toàn không lời cho phép voice=null và không gọi TTS. Không hỗ trợ JS, expression, HTML hoặc SVG tùy ý trong props. Từ chối NaN/Infinity, khóa lạ, ID trùng, asset chưa đăng ký, version không có và payload quá 256 KiB ở API scene spec. Server không tự cắt chữ để vừa schema.

`assets` chứa assetId, đường dẫn local do resolver cấp, MIME, hash nội dung và metadata nguồn/quyền dùng khi có. Client/model chỉ chọn assetId; không gửi đường dẫn filesystem hoặc URL tùy ý vào renderer. Tìm nguồn/ảnh tiếp tục dùng resolver và giới hạn URL hiện có; nếu chưa có ảnh thì hiển thị thiếu dữ liệu, không âm thầm sinh ảnh trả phí.

`sources` chứa bằng chứng nội dung và mapping claim tới trường/cảnh. Không tự coi số liệu demo của recipe là sự thật. Lời đọc và props có field lock; planner không thay field đã khóa. User chủ động sửa field khóa phải xác nhận thao tác mở khóa trong cùng revision; model không được tự mở khóa.

### Registry component và theme

Mỗi component định nghĩa `{id, version, hash, formats, variants, propsSchema, limits, dependencies, motionPresets, eventDefinitions, compile}`. Hash bao gồm schema, renderer và dependency transitively; pin cả bytes/hash font, icon và tư liệu. Package đã pin được giữ trên đĩa dù ẩn khỏi catalogue; thay code phải tăng version. Không tải hoặc eval renderer từ model.

Renderer trả code thuần được đóng gói từ mã trong repo; mọi chuỗi dữ liệu được serialize an toàn. Output chuẩn vẫn là `SCENES` và `draw(t)` cho runtime hiện có. Mỗi component dùng thời gian tuyệt đối; seek A→B→A và chạy thứ tự khác phải tái hiện cùng frame trong tolerance validator hiện tại.

Không hardcode "OPEN SOURCE", "THE PROBLEM" hoặc CTA mặc định không đúng brief. Các nhãn phải là dữ liệu/locale. Component không vẽ phụ đề riêng; chỉ runtime caption sở hữu vùng phụ đề. Font có cỡ tối thiểu, giới hạn dòng, wrap và fallback bố cục xác định; hết không gian trả `CONTENT_OVERFLOW`, không co chữ vô hạn hoặc xóa nội dung.

### Bộ cảnh v1

| Component | Nội dung | Giới hạn ban đầu |
| --- | --- | --- |
| title | headline, subhead, badge | headline 90 ký tự/3 dòng; subhead 160/3 dòng |
| product | headline, assetId, benefits | tối đa 3 lợi ích, 90 ký tự/mục |
| problem-solution | hai ý đối chiếu | 120 ký tự/ý, nhãn 40 ký tự |
| comparison | labels, criteria rows | 2 cột/2 khối dọc, tối đa 4 hàng, 80 ký tự/ô |
| statistic | value, unit, label, sourceId | value 16, unit 16, label 120; kiểm tra đơn vị và nguồn |
| steps | headline, items | 2–4 bước, 90 ký tự/bước |
| media-caption | assetId, headline, caption | headline 90, caption 160; crop theo metadata |
| closing | headline, cta, brand asset | headline 90, cta 100; không tự thêm CTA |

Giữ ba format hiện có: youtube 16:9, tiktok 9:16 và square 1:1; recipe/component chỉ hiện format đã được kiểm thử. Mỗi loại có tối thiểu hai biến thể bố cục phù hợp; thay theme/motion không tạo thêm component ID. Giới hạn ký tự là hàng rào schema, còn phép đo font thực quyết định vừa khung. Safe zone dùng `src/presets.mjs` qua cùng một hàm cho compiler, preview và kiểm tra; phụ đề phải có vùng riêng.

## 6. Pipeline mới và các điểm tích hợp

`VideoService` là dispatcher duy nhất cho HTTP, CLI và tool. Nó xác định engine từ dữ liệu trên đĩa; không dựa vào payload UI. `SceneProjectService` xử lý video mới; `LegacyProjectAdapter` giữ các thao tác được phép của video cũ. Adapter có thể gọi Agent hiện tại, nhưng không thêm nhánh `if scenes` rải trong từng hàm Agent.

Pipeline xác định: `content_draft → needs_assets/needs_review → ready_for_voice → voice_ready → compiled → validated → rendered`. Tác vụ đang chạy, lỗi và trạng thái biên tập là các trường riêng, không coi trạng thái cũ là bằng chứng artifact còn hợp lệ.

- Planner nhận brief, nguồn, schema rút gọn của các component liên quan và manifest theme; không nhận code renderer, toàn bộ API runtime hoặc chat vô hạn.
- Planner trả JSON SceneSpec, không có tool loop. Một lần sinh và tối đa một lần sửa JSON có ngân sách riêng; sau đó dừng ở `needs_review` với lỗi field cụ thể. Nhập đầy đủ dữ liệu bằng form không gọi planner.
- Xác nhận content revision trước TTS; đo WAV rồi áp dụng timing contract hiện có. Vượt thời lượng trả lựa chọn rút lời/đổi mục tiêu/tốc độ trong giới hạn hiện có; không kéo video hoặc cắt lời tự động.
- TTS, caption cue và mixer dùng utterance IDs; audio event của component được compiler khai báo và gắn cùng clock timeline. Không gọi LLM lập SFX/score trong pipeline mới.
- Compiler nhận dữ liệu hợp lệ + timeline đã đo + registry pin. Lỗi compiler/renderer trả rõ scene/field, không gọi model sửa code.
- `validateProject`, renderBlock, renderProject và QA tiếp tục làm hàng rào cuối qua adapter. Review ảnh chỉ là bổ sung có trạng thái rõ; chưa review không được hiển thị như đã đạt mỹ thuật.

### Build bất biến

`projects/<id>/scene-state/revisions/<revision>/video.json` là revision bất biến. `scene-state/current.json` trỏ revision hiện hành. Update ghi thư mục revision mới trước, kiểm tra đầy đủ, rename pointer cuối; crash trước pointer không làm xuất hiện revision nửa chừng. Tác vụ ghi lỗi phải báo lỗi, không trả thành công. Recovery phân loại revision mồ côi, không tự xóa.

Build nằm ở `projects/<id>/builds/<buildId>/`: `project.js`, `body.js`, `header.js`, `storyboard.json`, `timeline.json`, manifest và tham chiếu asset/audio local. `buildId` là fingerprint của nội dung spec biên tập, timeline đo, assets/fonts/component/runtime; không hash chính nó, revision counter, timestamp hoặc job metadata. Manifest ghi originRevision để truy nguồn; pointer hiện hành bind `{revision,contentHash,buildId}` nên undo về cùng nội dung có thể reuse build mà không sửa manifest bất biến. Build hoàn tất mới được publish pointer. Không ghi đè build đã publish.

Mở preview hoặc render chỉ dùng build đã pin. Adapter bổ sung `buildId` vào browser/render/validate, rồi server resolve thư mục dưới project; không cho client truyền đường dẫn. File root `project.js` cũ không được dùng như nguồn của video mới. Preview đang mở có thể xem revision cũ trong khi revision mới được dựng; UI hiện nhãn revision. Export chỉ hiện là hiện hành khi revision/build/QA cùng fingerprint.

Server dùng một mutation/job lock per video cho service và tất cả endpoint/tool; kiểm tra `expectedRevision` dưới lock. Preview đọc build bất biến không cần chặn. Export đang chạy giữ build của nó, không trở thành export của revision mới nếu nội dung đã thay. Giai đoạn đầu một server process sở hữu kho dữ liệu, process thứ hai phải bị chặn bằng lock kho; không tuyên bố hỗ trợ nhiều worker cùng ghi.

## 7. Sửa cảnh, undo và tính lại phần bị ảnh hưởng

Không nhận JSON Patch tùy ý hoặc find/replace. `SceneCommand` là union whitelist: `set_props`, `set_variant`, `set_motion`, `set_narration`, `replace_asset`, `insert_scene`, `remove_scene`, `reorder_scenes`, `set_theme`, `set_settings`, `set_locks`. Command cho một cảnh bắt buộc sceneId; expectedRevision bắt buộc ở cấp request, còn theme/settings/reorder áp dụng toàn video. Command-level schema chỉ cho phép field đúng loại component. `set_locks` chỉ được gọi từ thao tác trực tiếp của người dùng, không được có trong proposal/model tools; quyền nguồn gọi do server gắn, không nhận từ client/model. Mỗi request 1–16 command, validate toàn bộ rồi commit một revision hoặc không đổi gì.

Sửa bằng chat tạo proposal chứa command, mục tiêu và mô tả thay đổi. Proposal dựa revision cụ thể, được kiểm tra locks trước khi hiện. Không tự áp dụng proposal đã lỗi thời; user xem diff và bấm áp dụng. Đổi chữ bằng form hoặc đổi bố cục không cần model. Reorder không đổi ID. Undo chọn revision trước bằng cách tạo revision mới mang nội dung cũ, không giảm revision counter.

Contract command (unknown keys luôn bị từ chối):

| type | Payload ngoài type | Quy tắc |
| --- | --- | --- |
| set_props | sceneId, values object | merge field đã khai báo schema; null chỉ xóa optional field nếu schema cho phép |
| set_variant | sceneId, variant string | variant thuộc version component đã pin |
| set_motion | sceneId, preset string, intensity enum low/normal/high | preset/intensity thuộc capability component |
| set_narration | sceneId, utterances array `{id,text}` | thay nguyên danh sách, tối đa 8, giữ ID của câu không đổi; [] là cảnh không lời |
| replace_asset | sceneId, field string, assetId string | field khai báo asset trong schema, asset local đã resolve |
| insert_scene | beforeSceneId string hoặc null, scene object | null thêm cuối; scene có ID duy nhất, refs do server resolve; không vượt 24 |
| remove_scene | sceneId | còn ít nhất một cảnh; dependency/source bindings được kiểm tra lại |
| reorder_scenes | sceneIds array | permutation đúng toàn bộ ID hiện hành, không mất/trùng/thêm |
| set_theme | themeId string, version integer | resolve hash server, kiểm tra component compatibility |
| set_settings | values object | chỉ format, targetSeconds, language, captions, voice; không credentials, paths hoặc engine |
| set_locks | sceneId, fields string array | thay danh sách lock theo field path hợp lệ, chỉ nguồn user trực tiếp |

`VideoSpec.revision` do store tăng và videoId do server cấp. Model/client không được tự đặt chúng trong lệnh. Hết khóa nhờ một command set_locks không cho model tự gửi lệnh sửa sau đó trong cùng proposal. Thao tác người dùng mở khóa và sửa có thể là một batch đã được xác nhận; server validate lần lượt trên candidate clone rồi commit toàn bộ.

| Thay đổi | Tính lại | Giữ lại |
| --- | --- | --- |
| props chữ hiển thị/variant/motion | compile và QA cảnh bị đổi; build mới; export mới khi yêu cầu | WAV/lời đọc các cảnh |
| narration/voice/speed | TTS utterance bị đổi, duration và starts phía sau, cue/audio mix và build | WAV utterance không đổi |
| asset/crop | component và QA liên quan, build | lời đọc |
| reorder/duration | timeline starts, transition, mix, build | WAV cùng key |
| theme/font/format | toàn bộ layout/build và QA | WAV nếu cấu hình giọng không đổi |
| source claim | kiểm tra field liên quan; content đổi mới invalidates dữ liệu tương ứng | artifact không phụ thuộc |

Cache TTS key bao gồm nội dung nguyên văn, provider, model/version giọng nếu có, voiceId, language, speed, tham số và hash bytes đầu ra. Provider thiếu version phải dùng namespace cấu hình; đổi namespace làm cache miss. Cache không chia dữ liệu riêng giữa các project một cách ngầm định. Render v1 cache artifact build hoàn chỉnh; **chưa cắt/ghép MP4 từng cảnh** vì nhạc/crossfade/caption có phụ thuộc xuyên cảnh. Chỉ scene compilation, capture và WAV được tái sử dụng khi đúng fingerprint. Tuyên bố "render lại một cảnh" chỉ được đưa lên UI khi có implementation ghép cảnh được kiểm thử ở giai đoạn riêng.

Ngân sách tái sử dụng ledger hiện có, phân chủ sở hữu userEdit/automatic, ước tính trước và giữ yêu cầu khi thiếu. Không dùng token cho thao tác xác định. Tác vụ planner, sửa JSON, critic và tư liệu đều có trần riêng và usage riêng; thiếu usage được ghi unknown/ước tính, không tính là 0. Provider vượt trần thì không gọi thêm tác vụ AI trong cùng job. Chi phí thực đã phát sinh vẫn được ghi khi proposal hoặc build thất bại.

## 8. API, tool và giao diện

API giữ collection/project IDs. `GET /api/projects/:id` thêm `engine`, `capabilities`, `videoSpec`, `revision`, `build`, `job`, `issues`; legacy trả `videoSpec:null` và capability đọc/xuất/chuyển đổi. API config chỉ nói mode/capabilities, không phát tán API key.

Các POST có thể gọi dịch vụ trả phí nhận `idempotencyKey` (UUID) do client giữ cho một lần người dùng bấm; server bind vào video, action, revision và hash payload. Cùng key/cùng payload trả job/result cũ, cùng key/khác payload trả 409. Job lưu trạng thái và usage trước khi trả response; restart sau lời gọi có usage chưa xác định phải chờ người dùng quyết định, không tự gọi lại. Mutation xác định dùng expectedRevision: submit lặp không tạo thêm revision từ cùng base. Không suy consent trả phí từ việc người dùng đang mở trang hoặc từ lời model.

| Route | Contract video mới |
| --- | --- |
| `POST /api/collections/:id/videos` | Tạo draft `scenes-v1`, recipe tùy chọn; version do server resolve và pin |
| `GET /api/scenes/catalog` | Schema, variants và limit xuất bản; không trả renderer source |
| `POST /api/projects/:id/plan` | expectedRevision, brief; job lập proposal nội dung, không tự TTS/render |
| `POST /api/projects/:id/scene-commands` | expectedRevision, commands; commit nguyên tử hoặc 409/422 |
| `POST /api/projects/:id/edit/preflight` | estimate cho proposal theo sceneId/revision; không chuẩn bị prompt code |
| `POST /api/projects/:id/edit` | tạo proposal từ chỉ dẫn tự nhiên, không áp code |
| `POST /api/projects/:id/proposals/:proposalId/apply` | expectedRevision; server validate lại trước commit |
| `POST /api/projects/:id/build` | expectedRevision; chạy bước xác định/TTS cần thiết và compile, có consent chi phí |
| `POST /api/projects/:id/render` | buildId hiện hành + quality; service resolve snapshot |
| `POST /api/projects/:id/resume` | tiếp tục job từ artifact dependency hợp lệ, không suy từ code root |
| `POST /api/projects/:id/undo` | expectedRevision, targetRevision; tạo revision mới |
| `POST /api/projects/:id/convert` | chỉ legacy; tạo video mới, trả conversion report; nguồn bất biến |

Lỗi JSON thống nhất `{code,message,fieldErrors?,currentRevision?}`. 400 syntax/request shape, 404 missing resource/version, 409 stale/locked/unsupported action, 422 content/schema/overflow. Preflight và kết quả nghiệp vụ `needs_budget_choice` trả HTTP 200 như route hiện có; job thực sự bắt đầu trả 202. Không thêm HTTP 402 hoặc đổi status hiện có chỉ để đồng nhất hình thức.

`/rebuild`, `/chat`, CLI make/check/render và tool cũ phải dispatch trước thao tác. Video mới không nhận `write_code`, `revise_project`, engine selection hay automatic repair; gọi trực tiếp phải trả `ENGINE_ACTION_UNSUPPORTED` trước LLM. Tool mới được giới hạn ở read_scene, propose_scene_edit, apply_scene_commands theo quyền, build_video, render_video và hỏi biên tập. Model không được tự render/sinh giọng nếu chưa có revision/consent phù hợp.

UI có một workspace: thư viện recipe → brief/nội dung → storyboard gồm thumbnail và form từng cảnh → preview → xuất. Chat là trợ lý nội dung phụ trợ, không điều phối ngầm một pipeline thứ hai. Nút "Lưu", "Tạo lời đọc/xem trước", "Xuất video" tách tác vụ và thể hiện invalidation. Không hiện `code`, `engine`, token nội bộ trong luồng chỉnh chữ; dự toán trả phí được diễn đạt bằng credit/chi phí nếu sản phẩm có cấu hình, nếu chưa có giữ token ước tính rõ ràng, không bịa đơn giá.

Gallery `TemplateGallery` và intake tiếp tục được dùng với recipe schema; ProjectOverview hiển thị issues và revision; Panel chỉ hiển thị điều khiển phù hợp engine. Video cũ có thông báo giới hạn và nút chuyển thành draft mới. Dùng capabilities do server trả, không suy từ sự tồn tại `project.js` hoặc từ cờ UI.

## 9. Chuyển đổi và loại bỏ trùng lặp

Conversion legacy hỗ trợ có cấu trúc khi có `templateSnapshot`, `templateType`, `templateProps` tương thích. Ánh xạ rõ sáu type cũ sang component mới, giữ văn bản/lời đọc/nguồn và thiết lập được hỗ trợ; không thực thi body.js để suy dữ liệu. Hàm vẽ tùy ý không được tuyên bố chuyển chính xác: tạo báo cáo trường đã nhập/thiếu/không hỗ trợ, cho dùng video cũ như tư liệu chỉ khi người dùng chủ động chọn và resolver xác nhận. Không dùng AI để đoán code trong conversion v1.

### Bảng xử lý tính năng

| Tính năng/module | Đích | Điều kiện gỡ/thay |
| --- | --- | --- |
| Tạo free-form và hỏi engine ở intake | Gỡ khỏi khách hàng | Task cutover chặn tất cả đường tạo trước khi gỡ UI |
| Catalogue template và recipe mới | Một catalogue công thức | Giữ ID v1 qua adapter; không dựng gallery thứ hai |
| compiler `scene-kit` v1 | Read-only compatibility | Registry mới sở hữu renderer scene-v1; không xóa package đang được video pin |
| `stageCode`, code chunks, `_askRepair`, vòng review-loop code | Legacy/internal trong chuyển đổi | Sau cutover không import/call từ scene service hoặc scene tools; gỡ menu/route khách hàng tương ứng |
| `scene-edit`, patch.mjs, edit transaction JS | Chỉ legacy | Video mới dùng commands/revisions; không tạo hai đường edit cho cùng engine |
| `SCENE_EDIT_SCOPED_ENABLED`, `SCENE_EDIT_VISION_REVIEW` | Legacy-only tạm thời | Gỡ khỏi API config/UI khách hàng khi scene engine cutover; giữ đọc config cũ trong adapter nếu còn cần |
| `sharedDesign`, brand/theme mới | Một nguồn snapshot brand | Adapter vào ThemeRef; không ghi ngược toàn cục và không thêm brand store cạnh collection |
| Kiểm tra ảnh và edit-evidence | Dùng chung qua policy mới | Tách capture/review khỏi prompt patch; evidence pin revision/build, không tuyên bố PASS khi chưa review |
| metrics, status, resume theo file code | Adapter vào dependency graph mới | Một production report cho UI; không hai bảng trạng thái cạnh nhau |
| engine/libs 3D, SVG, HTML, D3 | Giữ primitive mà component/legacy dùng | Chỉ xóa module khi import audit và render fixture chứng minh không còn phụ thuộc |
| skills/prompts codegen/archive | Internal/legacy | Loại khỏi manifest/tool prompts scene-v1; không xóa tài liệu đang tham chiếu của session khác |
| script test/benchmark cũ | Nhóm legacy rõ ràng | Không chạy paid benchmark; không xóa test bảo toàn dữ liệu/xuất cũ |

Không xóa hàng loạt chỉ vì tên có "legacy". Manifest ban đầu `docs/superpowers/retirement/2026-10-31-ai-director-retirement.md` đính kèm thiết kế này; khi triển khai phải cập nhật từng symbol/path, caller còn lại, test bảo vệ và commit thay thế. Một mục chỉ được đánh dấu removed khi tìm import/route/tool không còn hoặc chỉ tồn tại trong compatibility đã ghi rõ.

## 10. Nghiệm thu, rollback và rủi ro

Yêu cầu nghiệm thu không phải lời hứa đạt ngay sau khi viết tài liệu:

1. Tạo video mới bằng form đầy đủ, preview, sửa chữ, đổi ảnh, đổi bố cục, undo và xuất không gọi visual codegen; mock chặn LLM phải chứng minh điều này.
2. Planner và edit proposal chỉ phát JSON hợp schema, không nhận code; field khóa giữ nguyên; schema lỗi không làm phát sinh TTS/render.
3. Component v1 chạy ở cả ba format và các biên nội dung; không chồng caption/giá/đơn vị, không mất chữ, seek đúng; overflow báo lỗi có field.
4. Fake TTS chứng minh đổi props không gọi lại TTS, đổi một utterance chỉ gọi phần đó và thay starts về sau; đổi theme không đổi WAV.
5. Revision stale, hai tab, hủy job, crash ở mỗi ranh giới ghi và restart không làm mất revision đã commit hoặc publish bản nửa chừng.
6. Video cũ và template v1 giữ ID, code/asset/WAV nguồn, xem/tải được; fixture được hỗ trợ xuất qua runtime pin. Conversion tạo ID mới và báo cáo cụ thể.
7. HTTP, CLI và tool đều chặn đường `write_code/revise_project` cho scene engine. Ẩn nút UI không đủ nghiệm thu.
8. Artifact cũ không được gắn nhãn hiện hành sau sửa; export/QA khớp build/revision; review ảnh không đủ bằng chứng giữ `needs_review`.
9. Import/route audit và manifest loại bỏ không còn duplicate customer pipeline; test hiện có liên quan phải chạy đạt. Không yêu cầu chạy lại benchmark trả phí.

Rollback triển khai: trước cutover có thể trở về commit ứng dụng trước, nhưng phải giữ khả năng đọc scene-v1 hoặc chặn mở bằng thông báo đúng engine; không đưa video mới cho legacy xử lý. Trước release phải có gói rollback chứa dispatcher đọc cả hai engine. Sau cutover không tự bật lại mutation legacy, không xóa revision/build/component đã pin. Hạ version ứng dụng không là thao tác hạ schema dữ liệu.

Các giới hạn còn lại: thư viện nhỏ có thể làm video giống nhau; cần biến thể được thiết kế thật. Mẫu kỹ thuật hợp lệ không bảo đảm mỹ thuật tốt. Critic đã có false positive và provider có thể không tuân thủ output cap; scene service phải ghi unknown/overrun và dừng gọi tiếp. Snapshot font/runtime giúp tái hiện nhưng vẫn phải ghi môi trường render; không hứa pixel-identical trên mọi GPU/OS. Nhánh chuyển đổi không tự giải quyết thanh toán, quyền tư liệu hoặc scale nhiều tenant.

## 11. Ranh giới hoàn thành

Chuyển đổi hoàn tất khi scene-v1 là đường tạo/sửa khách hàng duy nhất, legacy chỉ còn compatibility đã giới hạn, dữ liệu và bản xuất cũ được bảo toàn, và mọi mục nghiệm thu có bằng chứng kiểm thử. Chưa thể bảo đảm không có xung đột chỉ bằng tài liệu; kế hoạch đi kèm buộc kiểm tra từng entrypoint và dependency trước cutover.
