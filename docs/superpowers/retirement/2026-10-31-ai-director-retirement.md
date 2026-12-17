# Danh mục chuyển đổi và loại bỏ tính năng cũ

Ngày: 2026-10-31. Branch: `codex/ai-director-scene-engine`.
Spec: `../specs/2026-10-31-ai-director-scene-engine-design.md`.
Plan: `../plans/2026-10-31-ai-director-scene-engine.md`.

Implementation và kiểm chứng được ghi ở [bàn giao](2026-10-31-ai-director-implementation.md), baseline tại [baseline](2026-10-31-ai-director-baseline.md). Các hàng dưới đã được phân loại trong working tree; không xóa module còn dependency compatibility. Không tạo commit gộp các thay đổi có sẵn từ lượt trước.

Trạng thái toàn cục: pipeline khách hàng mới dùng SceneSpec/command/compiler; codegen/patch/orchestrator-loop và các cờ edit cũ là **legacy-only**. Runtime/validator/render/mixer/QA/collections và budget ledger là **keep**. Hai mặt edit khác nhau được dispatch theo engine trước side effect; không tồn tại code edit cho scenes-v1. `src/validate.mjs` còn import helper phân tích tĩnh từ codegen; đó không phải lời gọi model/code generation.

Bằng chứng caller sau chuyển đổi: CodeGraph `VideoService stageCode _askRepair buildTools` và `rg` cho write_code/revise_project/SCENE_EDIT_*; các caller còn lại nằm Agent/orchestrator/test legacy. `buildTools` trả sceneTools riêng; gọi stageCode/generate/chat trực tiếp trên scenes-v1 bị guard. HTTP readonly legacy được kiểm tra trước mutation, CLI giữ lease của kho. Không xóa hoặc hoàn nguyên archive skills từ baseline.


| Module / symbol / điểm vào | Caller hoặc bề mặt hiện tại đã quan sát | Xử lý đích | Task | Bằng chứng bắt buộc trước khi đóng |
| --- | --- | --- | --- | --- |
| `src/agent.mjs`: create / generatePipeline / generate | server, collection, ai-tools, CLI | legacy-only; VideoService sở hữu routing mới | 2,7,10 | create ở mọi entrypoint trả scenes-v1 khi cutover, no-codegen spy |
| Agent.stageCode / _askRepair / _writeProject | pipeline, repair/edit, tool write_code | legacy-only, không import từ scene service | 2,4,7,10 | dependency graph và test gọi trực tiếp action bị chặn |
| Agent.stageValidate repairs / stageReview | generate/review loop | giữ validator; scene-v1 gọi repairs=0 qua adapter | 4,7 | lỗi renderer không gọi model sửa code |
| Agent.edit automatic / userEdit | revise_project và HTTP edit | JS patch legacy-only; scene-v1 dùng commands/proposals | 6,7,10 | narration không đổi khi set_props, stale revision409 |
| `src/scene-edit.mjs`, `src/patch.mjs`, `src/edit-transaction.mjs` | Agent và script legacy | legacy-only; không dùng làm dữ liệu scene-v1 | 6,10 | scene dependency graph không đi vào patch pipeline |
| `src/codegen.mjs`, phần CODEGEN_SYSTEM/code prompts | stageCode, _askRepair | loại khỏi prompt/tool khách hàng mới | 5,7,10 | planner payload không chứa code/runtime manual |
| `src/ai-tools.mjs`: write_code / revise_project | buildTools/orchestrator | không xuất hiện với scenes-v1 và vẫn chặn nếu gọi trực tiếp | 7,10 | capability test HTTP/CLI/tool cùng dispatcher |
| ai-tools build_video / engineQuestion / engine input | chat intake, khởi động pipeline | bỏ hỏi engine ở khách hàng; build_video dispatch scene service | 7,8,10 | form/chat tạo cùng loại project, không dropdown engine |
| `src/orchestrator.mjs` | Agent.chat | scene-v1 chỉ công cụ nội dung/proposal/build hợp quyền; không loop repair | 5,7,10 | mock malformed JSON có số lượt hữu hạn, không fallback code |
| `src/templates/catalog.mjs` | gallery, server, project-collections, Agent | một catalogue recipe; adapter ID v1 | 3,7,8 | không gallery/API template thứ hai; published≠resolvable pinned |
| `src/templates/repo-intro.mjs`, comparison.mjs | catalogue | recipe mới pin scene refs; package v1 giữ để replay | 3,7,9 | demo claims không tự vào video người dùng |
| `src/templates/scene-kit.mjs`: compileTemplateScenes | Agent.stageCode, selftest | frozen v1 compatibility; registry mới sở hữu component version mới | 3,9 | legacy template fixture giữ hành vi, không thay renderer đã pin |
| `src/project-collections.mjs` | server, React project workspace | giữ series và ID; createVideo dispatch theo mode | 2,7,9 | nguồn legacy nguyên hash; video mới có spec/ref pin |
| `src/shared-design.mjs`, src/design.mjs | collections, storyboard/header | adapter theme snapshot; không thêm brand store thứ hai | 3,7,9 | không ghi cấu hình video ngược cfg/collection đã pin |
| `storyboard.json`, timeline.json, root body.js/header.js/project.js | Agent, runtime, server GET/full, preview | legacy source; scene-v1 chỉ derived build artifacts | 1,4,7,8 | UI sửa VideoSpec, build immutable, file root không override spec |
| `src/timeline.mjs`, TTS/audio modules | stageVoice/Timeline/AudioPlan, render | reuse đo WAV/cue/mixer; scene events từ component | 4,6 | props edit giữ WAV; một utterance đổi chỉ gọi lại phần đó |
| stageAudioPlan LLM / stageAudioReview | Agent pipeline | LLM composition legacy-only; measurement/mixer dùng lại | 4,5 | video mới không gọi model lên kế hoạch SFX/score |
| `src/browser.mjs`, src/http.mjs, src/render.mjs, src/validate.mjs | preview, CLI, server, tests | giữ engine, nhận buildId qua adapter kiểm tra đường dẫn | 4,7 | snapshot đúng revision, path traversal bị từ chối, legacy smoke render |
| `web/runtime.js`, web/visual-kit*.js, web/studio*.js | render.html / browser | giữ primitives còn dùng; pin runtime/dependency cho replay | 3,4,10 | dependency audit trước xóa bất kỳ engine/lib nào |
| `src/production.mjs`, Agent.resumeFrom/reconcileInterrupted | UI status, restart, resume | một report projection; scene-v1 dependency graph riêng trong adapter | 2,4,7 | stale export không hiện current, unknown review không thành pass |
| `/api/chat`, `/edit`, `/rebuild`, `/resume`, `/render` | UI và HTTP clients | dispatch server theo engine; không tin client engine | 7,10 | gọi route cũ không bypass codegen/read-only guard |
| `bin/motion-agent.mjs` make/check/render/serve | CLI | cùng VideoService; operator transition tách customer mode | 2,7,10 | CLI không tạo free-form khi scenes default |
| `SCENE_EDIT_SCOPED_ENABLED`, SCENE_EDIT_VISION_REVIEW | config, API config, App/Chat | legacy-only; gỡ khỏi customer config/UI sau cutover | 7,8,10 | không còn điều khiển scene-v1 bằng hai cờ cũ |
| `src/edit-budget.mjs`, llm.mjs accounting | Agent/HTTP, tests | reuse budget ledger, dùng owner rõ; không viết bộ đếm song song | 5,6,7 | overrun/unknown/rollback vẫn giữ phí; idempotent job không charge lặp |
| `src/edit-vision.mjs`, edit-evidence.mjs | Agent, benchmark | reuse capture/review policy; evidence pin revision/build | 4,5 | bằng chứng còn sau rollback; unknown không thành accepted |
| `web/src/TemplateGallery.jsx`, TemplateIntake.jsx | App | gallery recipe và intake duy nhất | 8,10 | không free/template wizard song song |
| `web/src/ProjectVideoIntake.jsx`, ProjectWorkspace.jsx | collection/new video UI | dùng chung create payload/spec service | 7,8 | cùng defaults/validation với gallery và chat |
| `web/src/Chat.jsx`, Panel.jsx, ProjectOverview.jsx | App / workspace | dữ liệu cảnh là editor chính; chat proposal phụ; legacy read-only controls | 8,10 | bỏ sinh code/retry repair/engine menu với scene-v1 |
| `web/src/state.mjs`, api.mjs | toàn UI | một state projection và API client; thêm revision/capabilities | 7,8 | reload/2 tab đúng revision, không state store thứ hai |
| skills codegen và skills/archive | prompt loading, nội bộ | loại khỏi scene-v1 prompts; giữ nội bộ/legacy khi còn caller | 5,10 | manifest prompt load thực, không xóa thay đổi session khác |
| scripts/selftest-edit-* và test template/runtime cũ | package.json/test scripts | nhóm legacy-compat và regression dùng chung | 9,10 | không xóa test để né failure, không chạy paid bench |
| PROJECT_MODE transition | config và operator entrypoint mới | temporary rollout; scenes default sau nghiệm thu | 2,10 | một customer pipeline, rollback app đọc được hai engine |

## Điều kiện đóng một hàng

Ghi thêm commit thực hiện, kết quả tìm caller sau thay đổi và test đã chạy. Với mục legacy-only, nêu adapter được phép gọi; với mục remove, chứng minh không có caller production. Mục blocked phải ghi hành vi còn thiếu và không cho phép cutover nếu có bypass sinh code/mất dữ liệu.

## Những thứ không coi là dư để xóa

Runtime/engine cần cho video cũ; assets/fonts/component versions đã pin; dữ liệu/WAV/MP4 người dùng; QA audio/timing/determinism; kiểm thử bảo toàn phiên bản; nguồn và bằng chứng quyền nội dung. Đây là dependency compatibility hoặc chất lượng, không phải một luồng tạo video khách hàng thứ hai.

## Kết quả audit implementation 31/10

`codegraph explore "VideoService LegacyProjectAdapter buildTools turn stageCode _askRepair"` lưu tại `.cache/ai-director-dependency-audit.txt`; tìm route/tool/flag còn lại lưu tại `.cache/ai-director-legacy-entrypoints.txt`. Các caller codegen còn nằm trong Agent/ai-tools/orchestrator legacy, không bị xóa vì compatibility còn dùng. Guard trực tiếp trên các stage, `_llm`, edit/chat/generate; `buildTools` trả riêng sceneTools; `turn` chặn vào legacy. HTTP scene router chạy trước route cũ, lựa chọn engine từ file phía server. CLI scene dispatcher chạy trước legacy handler. App chọn workspace theo engine/capabilities và không render Chat/Panel cũ cho scene hoặc legacy read-only khi cutover. Config API chỉ phát cờ scoped edit khi operator chạy legacy.

Catalogue template hiện có là catalogue recipe duy nhất; ref version đã pin vẫn resolve khi không published, nhưng không tạo mới từ recipe đã ẩn. State React, collections, budget ledger, TTS client, validator, render/QA vẫn dùng hệ hiện có. Không thêm pipeline patch code khách hàng thứ hai. Tất cả bài test legacy giữ trong `test:legacy-compat`; `npm test`, edit-budget và build đã đạt. Chưa có commit implementation riêng do baseline chưa commit; chi tiết và mapping nghiệm thu trong [bàn giao implementation](2026-10-31-ai-director-implementation.md).
