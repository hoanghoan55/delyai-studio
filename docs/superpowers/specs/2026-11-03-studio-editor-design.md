# Studio Editor: bố cục ba vùng và chỉnh sửa bằng tay

Ngày: 2026-11-03. Trạng thái: spec đã triển khai một phần; chưa đạt nghiệm thu phát hành. Xem [implementation status](../studio-editor-implementation-status.md) và [acceptance record](../../validation/studio-editor-acceptance.md).
Nhánh: `codex/studio-editor-v1`. Checkpoint trước thay đổi: `88fdc27` trên `codex/checkpoint-before-studio-editor`.

## 1. Mục tiêu và giới hạn

Khách đưa brief để AI tự tạo video, theo dõi tiến độ, xem kết quả và sửa nội dung ngay trong cùng một không gian. Giao diện lấy mô hình làm việc của trình dựng video: trái là dự án/mẫu, giữa là video/dải cảnh, phải là Chat/Thuộc tính. Đây là thiết kế giao diện và hợp đồng biên tập cho bộ dựng hiện tại; không đổi renderer sang Remotion.

Ba đợt bàn giao độc lập:

1. **A — Studio shell:** bố cục ba vùng cho cả video cũ và mới, giữ luồng tạo tự động hiện tại.
2. **B — Manual editor:** sửa dữ liệu cảnh đã được renderer hỗ trợ: chữ, màu, font, ảnh và âm lượng; có lưu, hoàn tác, làm lại và AI tôn trọng bản sửa tay.
3. **C — Direct manipulation:** chọn đối tượng trên preview, kéo vị trí/kích thước và chỉnh thời điểm xuất hiện theo khả năng của renderer. Đợt C là mở rộng sau khi B đạt tiêu chí, không nằm trong điều kiện phát hành A/B.

Ngoài phạm vi: trình dựng phi tuyến tổng quát, nhập PSD/Figma, timeline keyframe tự do, biên tập mesh/camera 3D, đổi mọi video code tự do thành đối tượng chỉnh được, tài khoản/thanh toán, public deployment. Chất lượng UI không thay thế yêu cầu xác thực và phân quyền trước khi mở API cho khách.

## 2. Hiện trạng đã đối chiếu

- `web/src/App.jsx` ghép `Sidebar`, `TemplateGallery`, `Panel`, `Chat`, `ProjectWorkspace`. Có hai trải nghiệm tách biệt discovery/workspace và nhiều lớp CSS ghi đè.
- `src/agent.mjs` là pipeline đang dùng; nhánh manifest được bật bằng `PIPELINE_SCENE_MANIFEST_V1`, mặc định false trong `src/config.mjs`.
- `src/scene-manifest.mjs` có scene/element ID, bounds chuẩn hóa, sự kiện và motion. `src/scene-compiler.mjs` mới compile text và rect/circle canvas2d với fade/rise/drift. Enum validator rộng hơn compiler, nên enum không phải bằng chứng cho khả năng chỉnh sửa thực tế.
- `src/scenes/*`, `src/video-service.mjs`, `SceneWorkspace.jsx` có một kiến trúc `scenes-v1` khác: component registry, revision, commands, locks, proposal và export. Frontend `App.jsx` hiện không mount workspace này; không tự bật lại quá trình chuyển hướng AI đạo diễn trước đây.
- `src/edit-transaction.mjs` bảo vệ patch code cũ, nhưng không phải lịch sử chỉnh sửa tài liệu cảnh. `SceneStore` giữ revision bất biến nhưng gắn với schema `scenes-v1`.

**Quyết định:** một cổng editor thống nhất, adapter theo định dạng đang tồn tại. Ưu tiên adapter manifest cho manual editor trong pipeline hiện tại. Giữ code tự do qua adapter legacy; chỉ nối `scenes-v1` khi thực sự có project định dạng đó, không biến nó thành định dạng mặc định và không tạo một UI sản phẩm thứ hai.

## 3. UX và điều hướng

### 3.1 Bố cục desktop

```text
Tên dự án / Tên video        Trạng thái lưu       Hoàn tác · Làm lại · Xuất video
┌──────────────────┬──────────────────────────────────┬────────────────────┐
│ Dự án | Mẫu      │       Canvas preview caro        │ Agent | Composition │
│ Tìm kiếm         │                                  │                    │
│ Danh sách        │       Playback / timecode        │ Hội thoại hoặc     │
│ Tạo video        ├──────────────────────────────────┤ trường chỉnh cảnh  │
│                  │ Scene / Voice / Audio / Layers   │                    │
└──────────────────┴──────────────────────────────────┴────────────────────┘
```

- Từ 1280px: mặc định trái 240px, phải 360px, giữa nhận diện tích còn lại. Trái 200–320px, phải 320–480px; giữa tối thiểu 480px. Khi không đủ tổng chiều rộng thì chuyển layout, không ép chữ/preview.
- 900–1279px: trái là drawer; giữa + phải, phải 320px. Dưới 900px: tab Dự án / Video / Chat; Thuộc tính nằm trong Video và mở sau khi chọn cảnh. Kiểm tra thêm 200% zoom.
- Separator kéo được bằng chuột, có `role=separator`, hướng, giá trị và phím mũi tên. Lưu kích thước theo trình duyệt, clamp khi resize, có khôi phục mặc định. Không lưu nội dung video trong localStorage.
- Khung preview giữ đúng aspect ratio, nền tối trung tính; thanh cảnh cuộn độc lập. Nhãn UI tiếng Việt, font Be Vietnam Pro, giữ màu nhấn hạn chế. Gỡ các override cũ của vùng đã thay bằng component/CSS mới; cập nhật DESIGN.md theo kết quả.
- Cột trái có hai tab Dự án và Mẫu; tìm kiếm đúng tab. Tạo video mở draft ở giữa/phải, không dẫn sang một trải nghiệm nhập brief riêng. Chọn mẫu chỉ là lựa chọn tùy ý, AI vẫn tạo tự động từ brief.
- Cột phải mặc định Agent. Hai tab hiển thị theo tham chiếu là Agent và Composition, gắn với Chat và Thuộc tính hiện có; đổi tab không làm mất nháp chat hay nháp form. Không chuyển tab đang gõ tự động.
- Ngôn ngữ hình ảnh của shell Studio theo editor tham chiếu: than `#141416`, panel phụ `#1b1b1e`, đường chia `#35353a`, chữ `#e8e8eb`, xanh `#1684f8` cho tab đang chọn, focus và hành động chính. Đây là tokens chỉ áp dụng khi `.app-studio-editor` bật; legacy shell giữ DESIGN.md hiện hành.
- Timeline có time ruler và các lane Scenes Sequence, Giọng đọc, Audio & BGM, Active Scene Layers. Mỗi clip và layer lấy từ timeline/manifest đã lưu; lane rỗng nói rõ không có dữ liệu. Playhead theo time hiện tại; click scene tiếp tục seek như trước. Kéo thả và đổi timing không được bật.

### 3.2 Các trạng thái bắt buộc

- Chưa có project: brief/composer là hành động chính; preview giải thích ngắn sẽ xuất hiện sau khi dựng.
- Chờ câu trả lời: câu hỏi + hành động tiếp tục rõ; preview thu gọn, không hiển thị thuật ngữ code.
- Đang tạo: giai đoạn và tiến độ có thật; không bịa ETA; dừng được, tải lại không mất job.
- Có video: playback, dải cảnh, chọn cảnh và xuất video dễ tìm. Thông số kỹ thuật gập mặc định.
- Dữ liệu không hỗ trợ chỉnh: vẫn xem/xuất theo cơ chế cũ, Thuộc tính giải thích phạm vi; không hiển thị nút sửa giả.
- Lỗi mạng/lưu/xung đột/compile: giữ nháp, thông báo hành động phục hồi; không thay bản xem được cuối cùng bằng màn trắng.
- Không có sự kiện hoàn thành thực sự thì không hiển thị “Hoàn tất” khi hệ thống đang chờ người dùng.
- Tiêu đề hiển thị `meta.title`, rồi brief rút gọn, rồi “Video chưa đặt tên”; ID thư mục chỉ trong chi tiết kỹ thuật.

## 4. Hợp đồng dữ liệu và capability

Tạo `src/editor/` gồm gateway, adapter, command validation và revision store. Dữ liệu gốc tiếp tục thuộc adapter, không tạo một schema scene độc lập thứ ba. Snapshot API có dạng:

```json
{
  "videoId":"v123", "adapter":"manifest-v1", "revision":1,
  "documentHash":"sha256", "selectionModel":"scene-elements",
  "capabilities":{"text":true,"color":true,"font":true,"image":false,"audioGain":false,"transform":false,"timing":false},
  "scenes":[{"id":"scene-1","start":0,"duration":4,"elements":[{"id":"title","type":"text","editableFields":["text","color","font","size"],"values":{"text":"Tiêu đề","color":"#ffffff","font":"Be Vietnam Pro","size":0.05}}]}],
  "preview":{"revision":1,"status":"current","url":"/projects/v123/preview.jpg"},
  "export":{"revision":1,"status":"current","url":"/projects/v123/out.mp4"}
}
```

- Capability tính từ renderer/compiler đã kiểm thử, định dạng project, quyền sửa và field của đối tượng. Không chỉ từ enum hay cờ frontend. `image`/`audioGain` chỉ true sau task renderer tương ứng.
- Legacy không có manifest: `selectionModel=scene-only`, mọi capability sửa tay false. Không parse AST/regex để đoán chữ/vị trí. Không chuyển đổi tự động.
- Manifest: validate và compile được toàn bộ manifest rồi mới cấp quyền sửa. ID giữ ổn định khi sửa và AI tái tạo; không dùng sceneIndex làm định danh lưu trữ.
- `scenes-v1` nếu tồn tại: adapter đọc `SceneStore`, chuyển yêu cầu thành commands sẵn có; không chạy thêm revision store hoặc chép schema song song cho cùng project.
- Thông tin editability là một phần của response API project/editor. Nâng cấp schema có version và kiểm tra rõ; unknown version là readonly.

## 5. Sửa tay và vòng đời bản lưu

### 5.1 Phạm vi B

| Thao tác | Tác động | Chi phí provider |
|---|---|---|
| Sửa chữ hiển thị/phụ đề tách biệt | Text field đúng ID, kiểm tra tràn/khả năng đọc | Không gọi LLM/TTS |
| Font, màu, cỡ chữ | Font trong danh sách local; giới hạn theo safe bounds | Không gọi LLM/TTS |
| Thay ảnh | Asset local có hash, đúng slot mà compiler hỗ trợ | Không gọi LLM/TTS |
| Âm lượng nhạc/lời | Gain bus có thật trong mixer, preview và render cùng cấu hình | Không gọi LLM/TTS; có thể cần trộn/render lại |
| Đổi lời đọc | Nháp lời đọc, báo cần tạo giọng và căn lại timing | TTS/ASR có thể tính phí, hành động xác nhận riêng |

Chỉnh chữ trên hình không mặc định đổi narration. Nếu phụ đề lấy từ alignment lời đọc, trường đó readonly trong B và chỉ mở quy trình sửa lời đọc; không sửa transcript mà giữ timing cũ. Thay ảnh không đồng nghĩa sinh ảnh mới. File ảnh do server kiểm MIME thực, kích thước, decode, hash, đường dẫn nằm trong project; không cho URL/path tùy ý hay code executable.

### 5.2 Commands và API mới

Namespace `/api/projects/:id/editor` qua gateway trong `src/server.mjs`:

- GET trả snapshot/capabilities/history head.
- POST `/commands`: `{expectedRevision, mutationId, commands:[{type:"set_element",sceneId,elementId,values:{text:"..."}}]}`. Các type B: `set_element`, `replace_image`, `set_audio_gain`. Whitelist field theo capability và loại element, tối đa 32 commands/256 KiB.
- POST `/history`: `{expectedRevision,mutationId,direction:"undo"|"redo"}`. Undo/redo chỉ revision đã có, không gọi provider.
- GET `/history` trả danh sách revision, tác giả user/AI, thời gian, nhãn; không trả nguồn code hoặc credential.
- POST `/ai-proposals/:proposalId/apply`: `{expectedRevision,mutationId,overrideManualFields:[]}`; áp dụng qua cùng gateway.
- `mutationId` là UUID, retry cùng ID/payload trả kết quả trước, khác payload trả 409. Mutation ID không thay revision guard.
- 409 `STALE_REVISION`, 409 `VIDEO_BUSY`, 422 `UNSUPPORTED_FIELD`, 422 `INVALID_EDIT`, 422 `PREVIEW_INVALID`, 413 payload quá lớn. Response lỗi có field path và message tiếng Việt, nháp giữ tại client.

Form dùng nháp, preview tạm trong client, nút Lưu rõ ràng. Rời cảnh/project có nháp thì chọn Lưu/Bỏ/Ở lại; đổi Chat/Thuộc tính không bỏ nháp. Nháp không được giả là bản đã lưu. Ctrl/Cmd+S lưu; undo trong textarea thuộc input, undo editor chỉ khi không đang gõ. Trong thời gian build/edit/export cùng project, server serialize mutation hoặc trả VIDEO_BUSY; frontend không ghi file trực tiếp.

### 5.3 Publish atomically

Manifest adapter lưu tại `editor-state/revisions/<n>/document.json` (manifest đầy đủ + audio settings + asset refs), `current.json` là pointer/hash. `scene-manifest.json` là bản materialize cho pipeline, `project.js`/`body.js` là artefact derive. Sau khi editor bootstrap thành công, pointer là nguồn sự thật của nhánh manifest editable; codegen phải đọc revision hiện tại, không ghi đè từ cache AI.

Luồng: lock project → kiểm revision/idempotency → validate candidate → compile vào thư mục staging → kiểm render cục bộ scene bị ảnh hưởng → ghi revision + hash + derived files → publish pointer cuối cùng → emit sự kiện. Lỗi trước publish giữ pointer cũ; crash sau publish khôi phục materialized files từ revision đã công bố trước khi phục vụ preview/render. Dùng filesystem atomic rename, revision bất biến và journal; kiểm thử fault injection cho từng bước. Không tái sử dụng tên `.edit-transaction` của code patch cho transaction dữ liệu.

Undo tạo revision mới chứa nội dung cũ và cập nhật con trỏ history; redo dùng stack riêng, sửa mới làm rỗng redo stack. Lịch sử chỉ chứa revision đã publish; restart giữ undo/redo. Với `scenes-v1`, dùng lịch sử adapter của chính store đó và bổ sung metadata stack cần thiết thay vì nhân đôi.

## 6. Preview, âm thanh và xuất

- Snapshot ghi revision/hash của preview và export riêng. Sửa tay làm export cũ thành stale; vẫn tải được với nhãn “Bản xuất trước”. Xuất mới chỉ dùng revision/hash đã kiểm tra và người dùng yêu cầu.
- Preview hiện revision đã lưu; nếu đang xem bản trước thì nhãn stale luôn nhìn thấy. Không bắt gọi model để xem thay đổi text/màu.
- Cache key gồm document hash, asset hashes, runtime/compiler version, font và audio settings. Không chỉ dùng mtime.
- Reuse WAV khi narration/voice không đổi; đổi text hiển thị không sinh TTS. Gain áp sau tổng hợp vào đúng bus voice/music/sfx, không nhân hai lần ở preview/export.
- Cảnh không hỗ trợ manual vẫn chạy renderer cũ. Không hạ toàn bộ video về text/shape để đạt editability; không tự chuyển tất cả project sang cờ manifest.

## 7. AI cùng chỉnh với người dùng

- Yêu cầu AI luôn mang baseRevision + sceneId/elementId và snapshot hiện tại, gồm thay đổi tay đã lưu.
- Fields do user sửa được đánh dấu protected theo path. AI tạo proposal có diff; thay đổi protected field phải được người dùng duyệt cụ thể. Không có cờ override toàn bộ ngầm định.
- Proposal khác revision hiện tại bị từ chối; không apply patch cũ rồi tự đoán merge. UI giữ yêu cầu để tính lại từ bản mới, hiển thị chi phí trước lượt gọi mới.
- Với manifest editable, nhánh sửa code tự do không được bypass gateway. AI gửi commands đã validate; trường chưa hỗ trợ báo giới hạn. Legacy giữ luồng patch/rollback và ngân sách cũ.
- Hết token vẫn sửa tay, lưu, undo, preview local và render được; chi phí render/TTS được phân biệt với token AI.
- Chọn kỹ thuật renderer không thành câu hỏi bắt buộc cho khách phổ thông. Việc bỏ cổng hỏi engine cần một tùy chọn automatic có test riêng và mặc định rollout tách khỏi thay đổi shell; không thay lời hiển thị để giả rằng đã tự chọn.

## 8. Rollout và tương thích

- Hai feature flag đề xuất: `STUDIO_EDITOR_UI` và `STUDIO_MANUAL_EDIT`, đều mặc định false. Server trả flag/capability đã resolve; UI không tự suy đoán.
- A chạy được với UI flag on/manual off; B chỉ mở cho project adapter đã xác minh. Không đổi `PIPELINE_SCENE_MANIFEST_V1` trên các project đang chạy.
- A không mount đồng thời SceneWorkspace và workspace mới. Dự án/mẫu dùng chung collection/template API; catalog component nội bộ không được hiện thành thư viện mẫu trùng lặp.
- Giữ URL `?p=`, `?c=`, liên kết xuất, SSE, budget và render gates. Hỗ trợ theme tối user đã chọn; chỉ cập nhật DESIGN.md sau khi kiểm tra bản dựng.
- Rollback UI bằng flag; rollback chức năng manual bằng readonly adapter. Revision đã lưu vẫn được render qua artifact đã pin; không xóa editor-state. Hạ về binary checkpoint với project mới đã sửa cần dùng bản xuất trước hoặc binary hỗ trợ editor để render, không hứa checkpoint cũ đọc mọi schema mới.

## 9. Tiêu chí nghiệm thu

1. A: 1440/1280/1024/768/390px, zoom 200%, keyboard và resize hoạt động; không cuộn ngang toàn trang; nháp chat/form không mất khi đổi tab.
2. A: refresh project đang chạy khôi phục đúng project/job; chờ trả lời không hiện hoàn tất; tên không lộ ID thư mục khi có brief.
3. B: sửa text/màu/font/ảnh/gain trên fixture được hỗ trợ, lưu và restart vẫn đúng; provider call count bằng 0 cho sửa tay/undo/redo.
4. B: text vượt bounds hoặc thiếu glyph, asset ngoài project, JSON field lạ, revision cũ bị từ chối và giữ bản trước.
5. B: preview và MP4 cùng revision; capture cùng timestamp không mất đối tượng, sai font, clip chữ; gain đo được đúng và voice không bị nhân đôi.
6. B: fault injection không làm mất pointer/content đã lưu; hai tab không ghi đè; AI không phá field protected.
7. A/B: legacy HTML/3D/custom-code fixture vẫn xem, sửa AI và export qua cơ chế cũ, không bị ép convert.
8. Phát hành B sau 5 video đầy đủ (ngang/dọc/vuông, chữ tiếng Việt, ảnh và âm thanh), mỗi video ít nhất 3 sửa tay + undo/redo + một proposal AI; mọi MP4 đủ frame, không regression nghiêm trọng. Smoke có provider chỉ chạy khi triển khai, không chạy trong bước viết tài liệu.

## 10. Mốc hoàn tác và dữ liệu local

Checkpoint `88fdc27` là snapshot code trước nâng cấp, không phải chứng nhận mọi nhánh backend đã production-ready. Build và 26 kiểm tra UI đã đạt khi dọn workspace. Code mới chỉ phát triển trên `codex/studio-editor-v1`.

File tạm/kết quả benchmark được chuyển vào `.workspace-backups/2026-11-03-before-studio-editor/artifacts`; manifest SHA-256 và script phục hồi nằm cùng thư mục cha. 65 đường dẫn, 7.201 file, 6.538,4 MiB được chuyển và kiểm tra hash. Dữ liệu này local, không nằm trong Git; không coi checkpoint Git là bản sao của `.env` hay `projects/`.
