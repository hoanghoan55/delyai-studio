# Spec: ổn định repair và giới hạn chi phí pipeline video

Ngày: 01/11/2026. Phạm vi: `D:/v3/motion-agent-creative-v3`, pipeline video legacy. Trạng thái: thiết kế đã được người dùng duyệt; chờ rà soát spec trước khi viết implementation plan.

## 1. Bài toán và bằng chứng

Benchmark live năm brief 18 giây gần nhất hoàn tất 5/5 ca. Thời gian dao động từ 5,4 tới 14,6 phút; token provider đã xác nhận dao động từ 82.525 tới 281.800. Cả năm qua technical validation và motion/seek audit, nhưng vẫn `needs_review`. Benchmark chỉ đi tới review, chưa render MP4 hoặc QA file cuối.

| Brief | Repair calls | Token repair | Tổng thời gian |
| --- | ---: | ---: | ---: |
| language-app | 1 | 60.856 | 8,9 phút |
| coffee-origin | 2 | 161.653 | 14,0 phút |
| solar-home | 1 | 59.228 | 7,5 phút |
| ocean-plastic | 0 | 0 | 5,4 phút |
| small-business | 3 | 170.168 | 14,6 phút |

Thời gian codegen trong các ca này khoảng 141–183 giây. Repair là biến giải thích rõ nhất cho đuôi chậm: ca không cần repair là nhanh nhất; ca cần ba repair là chậm nhất. `timing_edit` xuất hiện theo nội dung project, nhưng ở mẫu này chỉ giải thích thêm một lượt khoảng 39 giây.

### Nguyên nhân gốc đã xác nhận trong source

1. `stageValidate()` tạo `llmOptions` cho sửa theo cảnh với `maxTokens: 4000`, `maxStreamBytes: 16000`, `retries: 0`.
2. `_llm()` hiện chỉ đưa các tuỳ chọn ấy vào `chat()` ở nhánh `userEdit` hoặc `reviewBudget`; repair kỹ thuật thông thường khởi tạo `callOptions = {}`. Các giới hạn mà caller yêu cầu vì thế bị bỏ trước network call.
3. `chat()` nhận mặc định `retries = 3` và `maxTokens` theo cấu hình router. `_askRepair()` có thể gọi lại model khi patch lệch hoặc không parse được. Một vòng kiểm định có thể chạy tới ba lần sửa. Repair global còn có thể yêu cầu model trả cả file thay vì patch.
4. Repair prompt theo cảnh vẫn có thể vượt 200 KB; prompt global gồm runtime contract và code hiện tại. Chưa có hard cap cho kích thước input của request repair. Vì usage provider đôi lúc không có, chỉ kiểm tra `meta.cost` sau request không phải là giới hạn chi phí đáng tin cậy.
5. `classifyRepairProgress()` đo lỗi đã hết/còn/mới, nhưng `stageValidate()` vẫn chủ yếu dừng theo fingerprint lặp hoặc trần số lần; nó chưa yêu cầu bằng chứng tiến bộ trước khi gửi repair tiếp theo.

Kết quả là pipeline không thi hành hợp đồng ngân sách mà caller tưởng đã đặt. Số vòng, kích thước prompt, output và retry có thể khác nhau theo brief; đây là nguyên nhân ứng dụng có thể kiểm soát. Thời gian/provider latency vẫn có thể dao động độc lập.

## 2. Mục tiêu và ràng buộc

- Mọi repair tự động phải tuân thủ giới hạn request rõ ràng trước khi gọi provider.
- Tối đa hai request repair kỹ thuật cho một lần chạy pipeline; không retry HTTP tự động cho các request repair.
- Mỗi repair chỉ yêu cầu JSON patch, tối đa 4.000 output token và 16 KB nội dung stream. Không viết lại toàn bộ project trong repair tự động.
- Không gửi prompt repair vượt hard cap byte đã cấu hình; nếu context không thể thu gọn an toàn thì dừng repair và giữ nguyên project để người dùng xử lý.
- Chỉ gửi repair thứ hai nếu lượt trước tạo candidate hợp lệ, qua validation và làm giảm tập lỗi. Không sửa tiến bộ thì dừng.
- Áp dụng đồng nhất cho sửa theo cảnh và global fallback. Global fallback chỉ được phép khi phân loại lỗi yêu cầu shared/global scope; vẫn phải dùng patch.
- Mọi lần sửa giữ nguyên source cho tới khi candidate áp được, qua parser/scope guard và full technical validation. Motion/seek audit, critic, trạng thái `needs_review` và export gate hiện tại không đổi.
- Giữ nguyên model/provider, nội dung, số cảnh, TTS, creative direction, engine, chất lượng render và cách tính thời lượng.
- Tuỳ chọn/budget cho user edit không bị ghi đè bởi policy repair tự động; budget review hiện có vẫn ưu tiên cao nhất trong review call.
- Không thêm dependency, database hoặc dịch vụ ngoài.
- Scope này ổn định đường generation/repair; không tuyên bố dự án đã sẵn sàng thương mại toàn diện về xác thực người dùng, thanh toán, multi-tenant hay SLA provider.

## 3. Hợp đồng gọi model

`_llm(id, label, messages, ..., options)` chuyển tiếp một allowlist tường minh các tuỳ chọn request tới `chat()`: `maxTokens`, `maxStreamBytes`, `retries`, `reasoningEffort`, `temperature` và signal/timeout nếu caller hỗ trợ. Cấu hình user-edit tiếp tục giới hạn output theo edit budget; review budget đang chạy có quyền ghi đè retry/token limit thấp hơn. Không lan truyền property tuỳ ý vào client.

Repair policy tự động là giá trị mặc định riêng cho label `repair`, có thể được caller siết thêm nhưng không nới vượt trần:

```js
{
  maxTokens: 4000,
  maxStreamBytes: 16000,
  retries: 0,
}
```

Một request repair phải kết thúc khi chạm output cap, timeout, network error hoặc provider trả lỗi. Nó không tự gọi lại qua `chat()`; mọi call đều được đếm vào giới hạn repair của pipeline. Call bị chặn không được tính là candidate và không được ghi lên project.

## 4. Repair state machine

```mermaid
stateDiagram-v2
  [*] --> Validate
  Validate --> Pass: technical + motion PASS
  Validate --> Classify: còn lỗi
  Classify --> Stop: lỗi không an toàn để tự sửa / quá input cap
  Classify --> Patch: scope local hoặc global được xác nhận
  Patch --> Stop: call/output cap, patch lỗi, stale source hoặc no-op
  Patch --> Validate: candidate áp được và giữ scope
  Validate --> Stop: không giảm lỗi
  Validate --> Classify: có giảm lỗi và còn budget
  Validate --> Pass: hết lỗi
  Pass --> [*]
  Stop --> [*]
```

Quy tắc:

1. Tối đa hai request sửa trong một lần chạy technical validation. Provider retry bị tắt cho các request này.
2. Lỗi được chuẩn hoá thành fingerprint trước/sau; loại bỏ thông báo trùng nhưng giữ đủ nội dung cần gửi validator.
3. Candidate chỉ được ghi tạm sau khi áp patch, parse được, giữ `SCENES`, qua `assertRepairScope()` khi local, và không thay đổi source kể từ lúc dựng prompt.
4. Chạy lại full technical validation sau mỗi candidate. Nếu lỗi không giảm (`resolved === 0`) hoặc candidate tạo lỗi mới mà không giải quyết lỗi cũ, rollback/dừng; không mua thêm lượt sửa cho cùng trạng thái.
5. Chỉ lần sửa tiếp theo khi lỗi còn lại có fingerprint khác và lần trước đã giải quyết ít nhất một lỗi. Phạm vi được phân loại lại từ tập lỗi còn lại.
6. Lỗi global không định vị được không tự động nới thành full-file output. Gửi một patch global có giới hạn input/output; nếu không dựng được request dưới input cap thì dừng an toàn.
7. Chạm bất kỳ trần nào thì lưu kết quả kiểm định, trạng thái còn lỗi và lý do dừng. Không chuyển lỗi thành PASS, không tự đổi export gate. Project trước repair hoặc candidate đã accepted phải còn đọc/render được.

Mốc giới hạn để triển khai:

- `maxRepairCallsPerRun = 2`.
- `maxRepairOutputTokensPerCall = 4000`.
- `maxRepairStreamBytesPerCall = 16000`.
- `maxRepairPromptBytes = 262144` UTF-8 bytes tính trên payload messages trước network.
- `repairRetries = 0`.

Các giá trị là trần, không phải quota phải tiêu hết. Project prompt vượt 256 KB không bị cắt tuỳ tiện: repair dừng với lý do `prompt_budget` và giữ code. Mọi điều chỉnh về sau cần benchmark và audit ngân sách mới.

## 5. Telemetry, lỗi và trải nghiệm

Mỗi request repair ghi record privacy-safe có `runId`, số thứ tự thật, local/global scope, scene indexes, source hash, issue fingerprint trước/sau, prompt bytes, configured output cap, usage/provenance, elapsed time, trạng thái và stop reason. Không ghi prompt, response, brief, key hoặc nội dung scene vào telemetry record. LLM debug dump hiện hành tiếp tục tuân thủ quyền truy cập và không được thêm vào pipeline metrics.

UI/API tiếp tục nhận technical PASS/FAIL và `needs_review` như hiện tại. Khi repair bị chặn, log giải thích giới hạn cụ thể (không tiến bộ, quá prompt cap, output cap, timeout hoặc lỗi patch) và cách tiếp tục an toàn; không đưa thông tin chi phí nội bộ không cần thiết vào user-facing copy. Unknown provider usage được gắn nhãn unknown; budget không được coi unknown là zero để cấp thêm request vượt hard call limit.

## 6. File map

| File | Trách nhiệm |
| --- | --- |
| `src/agent.mjs` | Truyền policy qua `_llm`; áp state machine, trần call/prompt và rollback; thêm telemetry repair privacy-safe. |
| `src/llm.mjs` | Nhận output cap, retry count và timeout options theo request; trả lỗi có usage khi stream dừng. |
| `src/repair-context.mjs` | Giữ việc phân loại residual issue/local-global; hỗ trợ tính prompt bytes/fingerprint trước network nếu cần. |
| `scripts/selftest-llm-request-options.mjs` | Chứng minh request JSON thực sự chứa max tokens, retries không được mở ngoài policy và stream cap dừng output. |
| `scripts/selftest-bounded-pipeline-repair.mjs` | Replay repair zero/one/two, no progress, progress, local/global scope, prompt over cap, invalid patch, timeout, unknown usage, rollback. |
| `scripts/selftest-repair-progress.mjs` | Bổ sung assertion cho tiếp tục/dừng theo progress. |
| `package.json` | Thêm các kiểm tra mới vào `test:pipeline-latency` nếu cần. |

Không thêm endpoint/job queue, database, concurrency service, payment/auth, model fallback hoặc song song hoá codegen trong scope này.

## 7. Acceptance và kiểm thử

### Điều kiện bắt buộc

- `maxTokens`, `maxStreamBytes`, `retries` mà caller truyền thật sự đi vào request của `chat()`; regression test đọc payload mạng giả.
- User edit budget và review budget không bị nới hoặc mất khi merge option.
- Repair toàn cục và scoped đều bị giới hạn; không có nhánh tự động nào vẫn yêu cầu full-file rewrite.
- Tối đa hai repair HTTP request cho một lần `stageValidate()`; zero HTTP retry trong repair; tối đa một request tiếp theo chỉ sau validation chứng minh đã giảm lỗi.
- No-op, malformed patch, stale source, over-cap prompt/output, timeout, usage unknown không làm thay đổi project hoặc tạo PASS giả.
- Validation kỹ thuật, motion/seek audit, critic, preview và export gate giữ đúng kết quả/policy trước change.
- Log/metrics không lưu prompt/response hay credentials; mọi request có outcome, attempt, elapsed và usage provenance.
- Các selftest chạy offline; không gọi 9router/TTS và không sửa fixture benchmark đã có.

### Kiểm tra mục tiêu bằng replay

Replay các trạng thái đã quan sát: repair count 0, 1, 2 và 3; mỗi request có prompt 86–207 KB, output/token usage cao/thấp, unknown usage và lỗi không tiến bộ. Kỳ vọng mọi request nhận đúng cap; sau thay đổi không thể xuất hiện vòng sửa thứ ba. Replay không được dùng để tuyên bố latency live.

Sau khi test offline đạt, chạy lại cùng 5 brief 18 giây qua 9router để đo mean/median/p90 quan sát được, provider calls, known/unknown usage, số repair, prompt bytes, time-to-technical-pass, time-to-critic và motion/seek status. Năm mẫu chưa đủ để gọi p95 SLA. Phải tách latency provider khỏi thời gian local validation. Không render MP4 thì không tuyên bố quality của file cuối.

## 8. Rollout và ngoài phạm vi

- Cấu hình repair mới chỉ thay hành vi repair tự động; không đổi model hay creative generation. Tất cả thay đổi phải có test và telemetry trước live benchmark.
- Giữ benchmark outputs immutable; ghi kết quả lượt mới vào thư mục riêng và không nhét secret vào report.
- Nếu live output quality/technical PASS giảm, giữ failed project nguyên trạng, rollback đúng candidate hoặc revert riêng implementation diff; không reset toàn repo.
- Không quảng bá SLA latency, chi phí chính xác hoặc “commercial ready” toàn sản phẩm chỉ từ 5 brief. Đây là ổn định repair trong một pipeline legacy; auth, billing, multi-tenant, queue durability, capacity planning và support policy cần đánh giá riêng.
