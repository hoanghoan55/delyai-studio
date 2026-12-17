# Spec: giảm thời gian và token của pipeline legacy, giữ chất lượng video

Ngày: 01/11/2026. Phạm vi: `D:/v3/motion-agent-creative-v3`, bản legacy đang phục vụ cổng 3134. Trạng thái: đặc tả để triển khai; tài liệu này không bật tính năng hoặc thay đổi runtime.

## 1. Bài toán và bằng chứng

Ca tham chiếu là project `20261101-055114-tao-video-30-giay-gioi-thieu-app-hoc-tie`: video 30 giây, 6 cảnh, 8 cụm lời, Three.js. Từ lựa chọn engine đến preview mất khoảng 12 phút 28 giây. Thời gian được suy từ chat, file LLM và artifact, chưa phải đồng hồ riêng cho từng request.

| Công đoạn | Khoảng thời gian quan sát |
| --- | --- |
| Narrative và storyboard | 2 phút 24 giây |
| TTS/STT và timing | 1 phút 9 giây |
| Sinh code | 3 phút |
| Validate và repair | 2 phút 36 giây |
| Review, thử sửa hình và hoàn thiện preview | 3 phút 19 giây |

Lượt code nhận 75.459 input token, trả 23.958 output token, prompt khoảng 201.551 ký tự. Lượt repair nhận 32.709 input token, trả 25.202 output token. Hai lượt dùng 157.328 token. Tổng usage sau khi hoàn tất và xuất video được ghi nhận là 264.165 token; không đồng nhất tổng này với chi phí riêng đến preview. Usage do provider báo, có thể bao gồm reasoning. Vòng review ghi `elapsedMs=180004`, `accepted=0`, timeout khi sửa hình.

Nguồn: `projects/<id>/meta.json`, `llm/1793512717137-code.json`, `llm/1793512870749-repair.json`, `review-loop.json`. Không coi một ca là thống kê p50/p95 hoặc bằng chứng mọi video đều có cùng tỷ lệ.

Các điểm đã xác nhận trong source:

- `codegenPrompt()` nhúng toàn bộ `header` cùng runtime API, dữ liệu event/shot và hướng dẫn thiết kế.
- `stageCode()` đã chia cụm, nhưng chạy tuần tự; ca 6 cảnh vẫn là một cụm.
- `stageValidate()` dựng context có toàn bộ body. Body nhỏ hơn ngưỡng 40.000 ký tự còn được trả lại toàn file.
- `stageReview()` yêu cầu sửa local nhưng gọi `editPrompt()` với header và body toàn video.
- `sceneEditContext()`, `guardVisualPatch()`, `applyPatches()` và giao dịch edit đã tồn tại; dùng lại thay vì xây luồng sửa cảnh thứ hai.
- TTS đã cache theo nội dung/giọng/cấu hình, concurrency 2. STT đã cache theo WAV/text/model/language, concurrency 3. Log lặp stage không chứng minh mọi câu đều bị gọi provider lại.
- `_llm()` hiện chỉ ghi usage và dump đầy đủ sau thành công cho phần lớn lời gọi tự động. Request timeout có thể không hiện đầy đủ trong tổng usage.

## 2. Mục tiêu, ràng buộc và phương án

Mục tiêu là giảm dữ liệu và công việc lặp trên đường tới một video đã được kiểm tra. Đo riêng thời gian tới preview, tới kết thúc review và tới MP4 có QA; không đổi tên mốc để báo nhanh hơn.

### Ràng buộc chung

1. Chỉ thay đổi repo legacy `D:/v3/motion-agent-creative-v3`; không sửa repo `D:/v3/ai-director-scene-engine`.
2. Giữ Node.js >=22.12, ESM, Acorn, Chromium, FFmpeg và React hiện có; không thêm dependency hoặc dịch vụ.
3. Giữ nguyên model/provider, engine, creative direction, số cảnh, nội dung, giọng, định dạng, fps và cấu hình render hiệu lực của người dùng.
4. Giữ các cổng kiểm tra kỹ thuật, seek determinism, bố cục/chữ, nội dung, hình ảnh, âm thanh và QA xuất; không hạ ngưỡng để đạt tốc độ.
5. Không chạy benchmark trả phí mới; dùng artifact/replay/mock có sẵn và quan sát các job người dùng chủ động tạo sau này.
6. Không sửa dữ liệu project thật khi kiểm thử; sao chép fixture vào thư mục tạm, không kèm secret hoặc media ngoài nhu cầu ca thử.
7. Không reset/clean/stage các sửa đổi có từ trước; chỉ commit file thuộc từng task và kiểm tra diff trước commit.
8. Tắt toàn bộ cờ tối ưu phải chạy được luồng legacy hiện có, không cần migrate hoặc viết lại project.

### Phương án được chọn

| Phương án | Lợi ích | Rủi ro/quyết định |
| --- | --- | --- |
| Thu gọn context và dùng patch đúng phạm vi | Đánh trực tiếp vào prompt lớn và output sửa; tận dụng code hiện có | Chọn cho đợt này; phải chứng minh đủ phụ thuộc và giữ các kiểm tra |
| Sinh nhiều cụm cảnh song song | Có thể giảm wall time của video dài | Hoãn: helper chung, thứ tự ghép và tải provider cần hợp đồng riêng |
| Thay pipeline bằng engine dựng cảnh mới | Có thể giảm sinh code mạnh | Ngoài phạm vi; hướng này đã ở repo AI Director riêng |

Không đổi model rẻ hơn, giảm reasoning của lần sáng tạo đầu, thay cảnh bằng template hoặc giảm chất lượng render trong đợt này. Không đưa review xuống nền trong đợt này: thứ tự và ngữ nghĩa hoàn tất vẫn như cũ.

## 3. Kiến trúc và luồng dữ liệu

```mermaid
flowchart LR
  A[Narrative và storyboard] --> B[TTS/STT với cache hiện có]
  B --> C[Timeline và timing review]
  C --> D[Chiếu dữ liệu sang context gọn]
  D --> E[Sinh code với model hiện tại]
  E --> F[Validate toàn video]
  F -->|lỗi định vị được| G[Patch nhóm cảnh liên quan]
  G --> F
  F -->|đạt| H[Review hình và âm thanh]
  H -->|cần sửa hình| I[Patch cảnh với giao dịch]
  I --> F
  H --> J[Trạng thái sản xuất và export hiện có]
```

`header.js`, `timeline.json`, `storyboard.json` và `audio-plan.json` vẫn là nguồn runtime. Context gọn là một projection chỉ dùng gửi model, không trở thành nguồn dữ liệu sản xuất thứ hai. Bật tối ưu không thay bytes artifact runtime có sẵn.

### Thành phần

| File | Trách nhiệm |
| --- | --- |
| `src/prompt-context.mjs` mới | Projection xác định, hợp đồng header, kiểm tra đủ thông tin; không I/O/mạng |
| `src/pipeline-metrics.mjs` mới | Ghi span/request JSONL, phân biệt usage thật và ước tính; không chứa prompt/secret |
| `src/repair-context.mjs` mới | Định vị lỗi, gom phạm vi, dựng yêu cầu patch và kiểm tra phạm vi; không tự gọi model |
| `src/speech-reuse.mjs` mới | Manifest WAV đã xử lý và mapping câu; dùng raw cache hiện có, không thêm kho audio thứ hai |
| `src/prompts.mjs` | Chọn context legacy/compact, giữ hướng dẫn thiết kế và runtime contract |
| `src/scene-edit.mjs` | Mở rộng trích phụ thuộc AST cho cảnh, dùng chung cho user edit và auto repair |
| `src/agent.mjs` | Điều phối, ngân sách, giao dịch, gọi model, fallback và invalidation |
| `src/tts.mjs`, `src/deepgram.mjs` | Giữ API hiện tại, bổ sung reuse/telemetry vào tùy chọn khi cần |
| `src/config.mjs`, `.env.example` | Cờ độc lập, mặc định legacy cho rollout đầu |

Không thêm endpoint, schema scenes-v1, workspace hoặc hệ thống job mới. Không refactor toàn bộ `Agent`.

## 4. Hợp đồng context gọn — C1

Giao diện công khai của module mới:

```js
buildVideoContext({ sb, tl, format, sceneIndexes })
// -> { version: 1, global, sceneDurations, scenes, events, shots, audioBindings }
buildHeaderContract({ header })
// -> { available: true, bindings } | { available: false, reason }
assertContextCoverage({ sb, tl, sceneIndexes, context })
// -> void; throw nếu projection mất dữ kiện cần thiết
```

`sceneIndexes` luôn 0-based; hàm code `sN/setupN` và nhãn UI luôn 1-based. ID event/utterance/asset giữ nguyên chuỗi gốc. `sceneDurations` chứa toàn bộ thứ tự cảnh và duration chính xác để cụm đầu vẫn tạo đủ `SCENES`.

Allowlist dữ liệu:

- `global`: title, ngôn ngữ, format/safe zones/UI zones, font, palette, thesis/arc, motif, creative direction, visual direction, shared design, production kit và helper signatures cần duy trì xuyên cảnh.
- `scenes`: index/id, name, start/dur, beat, visual intent, engine/render plan, shot representation/treatment, transition, camera, intensity, nội dung chữ/claim, narration và nguồn dữ kiện của cảnh được giao.
- `events`: id, chủ sở hữu cảnh, thời điểm global/local, liên kết utterance/shot, hành động và tham số cần cho chuyển động. `shots`: id, cảnh, start/dur, visual intent, representation và asset đã xác minh.
- `audioBindings`: id/group id, event id và mốc cần để sync hình/SFX. Không gửi toàn bộ nốt nhạc, envelope sample, WAV bytes hoặc telemetry RMS cho model viết hình.
- Nội dung chuẩn và fact source là dữ liệu bắt buộc; không bỏ nguồn chỉ để đạt giới hạn ký tự. Giữ context toàn cục đủ để các cụm tạo cùng một phim.

`buildHeaderContract()` parse AST header thật, chỉ liệt kê binding/key thực sự tồn tại, kiểu/đơn vị và ví dụ truy cập ngắn. Không đoán có `PROJECT.palette` hoặc trường runtime khác. Không chép nguyên giá trị JSON lớn trong header. Có binding không nhận diện an toàn được thì trả `available:false`; không dùng regex để giả parse JavaScript.

`codegenPrompt()` nhận thêm `contextMode='legacy'`. API hiện có và đầu ra legacy giữ nguyên khi không truyền tùy chọn. Với `compact-v1`, dùng projection và header contract; không nhúng `header` nguyên văn. Giữ `CODEGEN_SYSTEM`, `runtimeApi()`, craft, typography, style và quy tắc engine có liên quan như hiện tại. Đợt này không cắt tài liệu API theo tên engine để tránh mất năng lực sáng tạo ngoài kế hoạch.

Không `.slice()` tùy tiện JSON, source, tài liệu bắt buộc hoặc chuỗi tiếng Việt để giảm token. Coverage thất bại trước gọi mạng: dùng prompt legacy một lần cho cùng generation attempt và ghi lý do. Đây là lựa chọn context, không phát sinh thêm một request model.

## 5. Phụ thuộc và patch theo phạm vi — C2

Giữ schema patch hiện có:

```json
{"patches":[{"find":"đoạn nguồn khớp duy nhất","replace":"đoạn thay thế"}]}
```

`sceneEditContext()` được mở rộng bằng AST để lấy closure bắc cầu của các hàm/hằng mà `sN/setupN` thực sự dùng. Bỏ qua tên trong comment và chuỗi; xử lý shadowing và recursion bằng visited set. Giữ giá trị object/array cần cho layout; không cắt vì declaration dài hơn một ngưỡng cố định rồi coi là đầy đủ. Nếu dynamic lookup, cú pháp không hỗ trợ hoặc phụ thuộc chưa chứng minh được thì trả null kèm lý do ở API bổ sung, giữ wrapper hiện có tương thích.

API mới ở `scene-edit.mjs`:

```js
sceneDependencyContext({ body, sceneIndexes })
// -> { ok:true, sourceHash, allowedFunctions, readOnlySource, editableSource }
//  | { ok:false, reason }
```

Helper, constants và setup chung là read-only. Không được thêm một hàm/hằng toàn cục từ patch cảnh. `SCENES`, `PROJECT`, `SS`, `VO`, score/audio, duration và các cảnh khác bất biến. Patch được áp lên bản body đầy đủ và parse lại trước khi ghi; kiểm tra AST/phạm vi sau patch, không chỉ kiểm tra vị trí `find` trước patch.

Lỗi technical được gom thành một batch cho các cảnh bị ảnh hưởng trong một vòng repair. Không mặc định tạo một request cho từng lỗi. Bốn lỗi ở bốn cảnh có thể cùng một request nhưng chỉ có source/phụ thuộc tương ứng.

```js
classifyRepair({ errors, body, sb, tl })
// -> { kind:'scene', sceneIndexes, reasons }
//  | { kind:'global', reasons }
//  | { kind:'unsupported', reasons }
buildRepairRequest({ body, header, sb, tl, format, issues, scope })
// -> { mode:'scene-v1'|'global', sourceHash, messages, allowedFunctions }
assertRepairScope({ before, after, allowedFunctions })
// -> void; throw khi đổi ngoài phạm vi hoặc tạo global mới
```

Chỉ map lỗi có scene index/function name đáng tin. Lỗi syntax chưa parse được, shared helper hoặc lỗi không định vị được chuyển `global`, không đoán thành cảnh 1. Global context vẫn có thể chứa body đầy đủ; dùng header contract nếu xác định được, giữ bảo vệ runtime hiện có.

Trước ghi, so `sourceHash` với body hiện tại và kiểm tra version. Sai hash/version là `stale_source`: bỏ candidate, không ghi hoặc tự gọi lại trên một bản đã đổi. Không đổi request sửa của người dùng thành quyền sửa helper toàn cục.

### Phạm vi sửa kỹ thuật

- Technical repair giữ nguyên văn bản hiển thị và lời, asset, engine, timeline và âm thanh. Kiểm tra string literal không đủ chứng minh ngữ nghĩa; vẫn giữ render/visual checks.
- Một request patch có `maxTokens=4000`, `maxStreamBytes=16000`, `retries=0`; không thay giới hạn output của lượt sáng tạo code đầu tiên.
- Không nhận full-file response trong đường scene patch, kể cả body nhỏ hơn 40.000 ký tự. JSON lỗi/patch lệch/không đổi code giữ bản cũ.
- Một corrective request được phép trong giới hạn attempts hiện có; dựng lại từ source gốc và lỗi định dạng ngắn, không nối lịch sử code sai ngày càng dài.
- Có thể mở rộng sang global tối đa một lần trong cùng chuỗi repair khi có bằng chứng phụ thuộc chung. Lần mở rộng dùng lượt và ngân sách còn lại, không reset counters.
- Giữ `MAX_REPAIRS=3` và tối đa hai lần trả lời mỗi vòng như hiện tại; mọi corrective/fallback đều được tính. Hết lượt/ngân sách thì báo vấn đề còn lại, không tự bỏ kiểm tra để xuất.

## 6. Sửa hình tự động và ngân sách — C3

`stageReview()` dùng `reviewOwner()` để giữ đúng chủ sở hữu lỗi. Lỗi claim/lời/timing không sửa bằng cách thay hình để né; giữ trạng thái editorial cần xử lý. Chỉ nhóm lỗi visual mới được gửi context cảnh tương ứng, với source/hash/guard ở C2. Không gọi `Agent.edit(owner:'userEdit')` để tính phí vào ledger người dùng.

Giữ vòng review tối đa hai vòng, 180.000ms, 50.000 token như hiện tại và nằm dưới ngân sách auto repair hiện có. Deadline bắt đầu ở đầu vòng review, bao gồm critic, corrective và fallback. Không khởi động lại đồng hồ khi đổi context. Abort/deadline truyền xuống từng request; hết thời gian không tự gia hạn.

Trước request patch tự động:

1. Dùng `estimateEdit()` hiện có để dự trù bảo thủ; giữ nhãn estimate, không gọi đó là token thật.
2. Kiểm tra cả remaining auto-repair và remaining review allowance/deadline.
3. Ghi một reservation `meta.autoRepairInFlight` có request id, estimate, sourceHash, owner, startedAt. Mỗi project chỉ một mutation đang chạy; dùng guard `_editing`/job hiện có và recheck hash trước ghi.
4. Thành công/failure có usage: ghi usage thực trả về vào `cost`, giải phóng reservation. Failure thiếu usage: giữ charge ước tính riêng trong `meta.autoRepairUncertainTokens`; không cộng số ước tính vào `cost.into/out` như usage thật. Remaining tự động phải trừ cả khoản chưa xác minh này.
5. Khởi động lại gặp reservation chưa hoàn tất: chuyển khoản reserved thành uncertain đúng một lần, giữ artifact trước request và báo `usage_unknown`; không tự lặp lời gọi trả phí. Thiếu usage luôn là số chưa biết, không phải 0.

Nếu dự trù không vừa: giữ preview/version hiện có và trạng thái `needs_review`, ghi lý do budget. Không chi vào `editBudget.spentTokens` của user hoặc tự tăng budget.

Critic trong vòng review cũng phải có reservation đối với allowance review. Critic không dùng allowance repair nếu policy hiện tại không tính nó là repair. Dùng cùng `autoRepairInFlight` với trường owner phân biệt `technical_repair`, `visual_patch`, `review_critic`; khoản chưa xác minh lưu riêng theo owner trong record của `autoRepairUncertainTokens`, không dùng một tổng trừ nhầm nhiều ngân sách. Remaining review trừ khoản chưa xác minh của visual patch và critic; remaining auto repair trừ technical repair và visual patch. Critic thiếu usage hoặc lỗi thì dừng vòng review ở trạng thái chưa đủ bằng chứng, không mở request sửa tiếp. Việc hòa giải usage chưa biết chỉ nhận số liệu provider hoặc thao tác quản trị rõ ràng, không tự xóa khoản dự trù ở run tiếp theo.

Candidate sửa hình chạy trong giao dịch edit hiện có, chụp trước/sau, full validate không repair lồng nhau, so layout và chạy critic theo chính sách review hiện có. Chỉ commit nếu technical/seek đạt, không thêm lỗi high và `reviewScore` cải thiện. Candidate bị bác/timeout phải phục hồi code, preview, metadata validation/critique, trạng thái render/QA và artifact review; bảo toàn counters chi phí và audit thất bại. Khi rollback phục hồi version cũ, lịch sử candidate thất bại phải được đánh dấu rejected hoặc chuyển sang audit, không còn trông như bản đã chấp nhận.

Giữ trạng thái `reviewed_with_issues`, `needs_review`, `unreviewed` trung thực. Không tự gắn PASS mỹ thuật từ PASS kỹ thuật. Không thay `renderBlock`, cơ chế force hay chính sách export trong đợt tối ưu.

## 7. Tái sử dụng giọng/timing — C4

Ưu tiên sau C1–C3. Dùng raw TTS cache và STT cache đang có. Bổ sung manifest nội bộ `speech-reuse.json` version 1 để tránh ghi và xử lý lại WAV đã chuẩn hóa khi input thật không đổi.

```js
speechReuseKey({ rawKey, text, voiceIdentity, tempo, processingVersion })
// -> sha256; voiceIdentity gồm endpoint, voiceId, model, language, speed
canReuseSpeech({ record, expectedKey, wavBytes })
// -> boolean; kiểm tra key, hash, WAV PCM đọc được và duration hợp lệ
```

`rawKey` lấy từ một hàm dùng chung với `synthesize()`; không tự tính một bản gần giống trong module mới. Trích `ttsCacheKey(cfg, voiceId, text)` từ logic hiện tại và giữ nguyên key utterance-v2 để cache cũ tiếp tục hit. STT key vẫn phụ thuộc bytes WAV cuối cùng, text, model và language. Provider credential không được đưa vào manifest; đổi tài khoản cùng endpoint/voice được xử lý bằng namespace cấu hình không chứa secret nếu provider yêu cầu.

| Thay đổi | TTS/STT | Timeline/code/evidence |
| --- | --- | --- |
| Chỉ hình/bố cục/chuyển động | Không gọi/ghi lại WAV/STT | Giữ lời/timing/audio; invalidate kiểm tra hình liên quan và export của bản code mới |
| Text hoặc voice/model/speed/language | Làm lại câu có input đổi | Tính lại timeline toàn cục và invalidate mọi evidence phụ thuộc |
| Tempo/processing version | Tái xử lý raw WAV, STT theo WAV mới | Tính lại timeline và evidence phụ thuộc |
| Thứ tự câu/cảnh, event/hold | Reuse theo nội dung nếu đủ hash; remap đúng vo-XX | Tính lại timeline/event/code khi thay đổi đầu vào tương ứng |
| Thiếu/hỏng cache/manifest | Cache miss, chạy luồng hiện có | Không báo đã reuse hoặc giữ timing cũ |

Giữ đường dẫn vo-XX của pipeline; manifest map nội dung sang index đích, không dùng index làm danh tính nội dung. Giữ concurrency TTS=2 và STT=3; không tăng đồng loạt. Không rút thời lượng, đổi tốc độ hoặc tự sửa lời chỉ để đạt thời gian xử lý.

## 8. Telemetry và ranh giới quan sát — C5

Ghi `pipeline-metrics.jsonl` tại từng project; ghi dòng JSON hoàn chỉnh, tuần tự theo project. Nếu chỉ có start mà chưa có end khi restart, hiển thị interrupted, không tự kết luận duration hoặc token=0. Tổng hợp file không được tự gọi provider. Telemetry lỗi I/O không làm thay đổi kết quả dựng; ghi cảnh báo và không giả số đo.

```js
startSpan({ dir, runId, phase, attempt, model, contextMode, promptBytes, sceneIndexes })
// -> { spanId, finish({ status, usage, errorCode, cached, requestId }) }
```

Mỗi span có timestamp UTC, elapsedMs bằng đồng hồ monotonic, phase, attempt, trạng thái, context/schema version, prompt bytes, số cảnh, model id thật, timeout/abort reason và usage provenance `provider|unknown`. Output/reasoning tokens chỉ ghi nếu provider có báo. Không log API key, auth header, prompt, ảnh base64, giọng tham chiếu hoặc WAV. Dump LLM hiện tại giữ tương thích, không tăng nội dung nhạy cảm trong telemetry mới.

Phân biệt: thời gian phase, thời gian request, số request thật, thời gian chờ người dùng, cache hit/miss, thời gian render/QA. Nested spans không cộng chồng thành wall time. Timeout request phải có dòng end và usage unknown nếu không có bằng chứng. Việc giảm chất lượng không được che bằng tổng token thiếu các request lỗi.

## 9. Cấu hình và tương thích — C6

| Cờ | Giá trị | Mặc định rollout đầu |
| --- | --- | --- |
| `PIPELINE_CONTEXT_MODE` | `legacy`, `compact-v1` | `legacy` |
| `PIPELINE_SCOPED_REPAIR` | boolean | `false` |
| `PIPELINE_REVIEW_CONTEXT_MODE` | `legacy`, `scene-v1` | `legacy` |
| `PIPELINE_SPEECH_REUSE` | boolean | `false` |

Parse bool rõ ràng (`true/1`, `false/0`), giá trị mode sai phải báo lỗi cấu hình; không âm thầm bật. Chụp effective config theo runId để job đang chạy không đổi đường giữa chừng. Telemetry chạy cả khi cờ tắt để quan sát đường legacy.

Project cũ không cần migrate. Template compile và imported standalone giữ luồng riêng; chỉ dùng projection/scene patch khi có đủ contract. Standalone/global lỗi không được giả thành project có header. Fallback ghi rõ nguyên nhân và giữ budget hiện có. Config/model/TTS hiện tại và server cổng 3134 không bị đổi bởi việc cài bản cập nhật.

Tài liệu kế hoạch sửa scene ngày 30/10 vẫn có hiệu lực cho user edit. Tối ưu này mở rộng phần tự động và initial codegen; không thay ledger hoặc UI lựa chọn ngân sách của user.

## 10. Kiểm thử và tiêu chí nghiệm thu — C7

### Bắt buộc để merge từng task

- Cờ tắt: prompt legacy, khả năng resume, user edit budget và template/standalone không đổi hành vi.
- Projection: 100% dữ kiện bắt buộc trong fixture được giữ; không đổi artifact runtime hoặc thứ tự/duration; không có full header/envelope/note arrays trong prompt compact. Cảnh có asset/claim phải giữ đường dẫn/nguồn đúng.
- Parser: helper gọi helper, recursive/cyclic helper, constants lồng nhau, shadowing, unicode, regex/string/comment, dynamic lookup và AST không parse được đều có kết quả đúng hoặc fallback rõ ràng.
- Patch: ngoài phạm vi, thêm global, stale hash, no-op, JSON lỗi, trả full file và thay text/timing đều bị bác; body trước và sau request bị bác trùng hash.
- Budget: success, timeout có/không usage, provider vượt output cap, deadline, restart và fallback đều tính đúng, không trừ ledger user.
- Giao dịch: lỗi technical/visual/critic hoặc crash sau ghi candidate khôi phục last accepted version, preview và report; cost/audit vẫn ghi chi phí đã mất.
- Reuse: câu không đổi không phát request TTS/STT mới, giữ bytes WAV; đổi một câu chỉ làm miss nội dung đổi; đổi voice/tempo làm invalidate đúng; không reuse cache hỏng.
- Render và QA chạy cùng thông số hiệu lực của fixture; không thêm frame đen, mất glyph tiếng Việt, caption lệch hoặc sai nhịp hình/âm.

### Corpus và chất lượng hình ảnh

Dùng artifact hiện có: ca Three.js 30s ở mục 1, ca Canvas/D3 dài, fixture UI/SVG/media, template, standalone và các ca lỗi ở selftest edit hiện có. Chỉ lấy artifact đủ metadata; fixture không đủ thì ghi unsupported rõ ràng. Không copy toàn bộ kho project hoặc `.env` vào repo.

Chạy Chromium/FFmpeg thật với model/TTS giả hoặc response replay. Giữ nguyên đầu ra code/audio replay để kiểm tra wiring, runtime, transaction và render không bị đổi. Chụp cùng thời điểm đầu/giữa/cuối cảnh, biên shot/event, và seek A→B→A. Cảnh không sửa phải giữ nguyên source; pixel so sánh trong cùng browser/cấu hình, dùng ngưỡng validator hiện có. Cảnh sửa được phép đổi pixel, nhưng phải không có lỗi mới về chữ, safe zone, layout hoặc nội dung ngoài yêu cầu.

Review thủ công ít nhất một ca cho mỗi nhóm đã bật: chữ tiếng Việt, chart/nhãn số, UI/asset, Three.js motion. So với brief, nguồn và bản accepted; kiểm tra khả năng đọc, khoảng thở, bố cục, độ phù hợp hình, chuyển động, phụ đề và nghe audio. Replay không chứng minh chất lượng sáng tạo của model với prompt mới. Chưa có bằng chứng ở job tự nhiên thì chưa tuyên bố chất lượng sinh mới tương đương hoặc bật mặc định toàn bộ.

### Mục tiêu hiệu quả, không phải số đã đạt

- Ca tham chiếu: prompt code compact giảm ít nhất 50% bytes so với prompt đã lưu, đồng thời đạt coverage; đây là mục tiêu local có thể kiểm tra không gọi model.
- Patch local: mục tiêu giảm ít nhất 70% kích thước output so với full-file repair đã lưu; không cắt response để giả đạt mục tiêu.
- Mục tiêu quan sát khi có job người dùng cùng nhóm độ dài/model/engine: giảm ít nhất 30% thời gian tới kết thúc review. Chưa đủ mẫu thì báo số từng job, không báo p95 hoặc phần trăm tổng quát.
- Request count, token thật, timeout và fallback phải được báo cùng tốc độ; không đổi thêm nhiều request lấy thời gian thấp mà giấu chi phí.
- Đạt tốc độ mà không đủ coverage/chất lượng thì không promote cờ. Không cần chạy thêm 10–15 lượt trả phí để hoàn tất implementation.

## 11. Rollout, hoàn tác và định nghĩa hoàn thành — C8

1. Instrumentation trước, cờ tối ưu tắt. Kiểm tra nguồn cũ vẫn chạy và bộ test liên quan đạt.
2. Compact context chạy offline và tạo shadow prompt local cho các job bình thường; chỉ một prompt được gửi provider. Shadow không phát request, không ghi đè artifact.
3. Cho phép chạy compact trong một job người dùng chủ động tạo bằng cấu hình phát triển; giữ các kiểm tra và review như legacy. Job không đạt hoặc cần thiếu context giữ cờ thử nghiệm.
4. Bật scoped technical repair, rồi scoped visual review, mỗi bước có bằng chứng test riêng và số liệu timeout/rollback.
5. Bật speech reuse cuối cùng khi chứng minh cache/invalidation; không đòi mở lại provider để kiểm thử hit/miss.
6. Chỉ chuyển mặc định cờ đã có bằng chứng đầy đủ. Các cờ khác giữ tắt. Không tự bật trên server đang chạy hoặc restart job người dùng để thử.

Hoàn tác bằng tắt cờ ở run kế tiếp; job đang chạy giữ snapshot cấu hình hoặc được người dùng dừng. Candidate chưa commit được phục hồi bằng giao dịch. Không xóa artifact/migrate project hoặc tự restore source toàn repo. Cờ tắt không xóa telemetry hoặc charge chưa xác minh.

Hoàn thành implementation khi C1–C8 có kiểm thử và tài liệu, các job legacy còn đọc/render được, không chạm repo AI Director, báo cáo ghi rõ cờ đã/ chưa được promote và bằng chứng kèm theo. Hoàn thành tối ưu mặc định là mốc riêng, phụ thuộc chất lượng trên job sinh mới. Không đồng nhất mock/replay PASS với chứng nhận thẩm mỹ của mọi video mới.
