# Baseline chuyển AI Director

Branch: `codex/ai-director-scene-engine`. HEAD trước implementation: `7a2ed755b9fff1335f8866dfe3991f06630c6faa`.

Workspace đã có nhiều thay đổi từ các lượt trước: Agent/server/UI, budget/vision/transaction modules, test và archive skills. Không dùng stash/reset/clean; không stage chung chúng. Implementation hiện để trong working tree của nhánh riêng, chưa tạo commit gộp với công việc có sẵn.

Đã lưu trước khi sửa source:

- `.cache/ai-director-baseline/tracked.patch`: patch binary của toàn bộ tracked diff có sẵn. SHA-256: `1f0069aceb450e38c7731756b05ca5ed977087afc59926796366adaa2b688ac7`.
- `.cache/ai-director-baseline/files/`: 185 bản sao source/docs liên quan.
- `.cache/ai-director-baseline/inventory.json`: hash từng bản sao và HEAD gốc. Không lưu `.env` hoặc khóa dịch vụ.

Các worktree khác không được sửa. Server hiện hành được giữ trong lúc phát triển; kiểm thử dùng thư mục tạm, cổng ngẫu nhiên, mock LLM/TTS và FFmpeg/Chrome cục bộ. Trước restart phải kiểm tra từng project đang chạy qua API, không suy từ PID hoặc `meta.status` đơn lẻ.

Các owner sau chuyển đổi:

| Hành động | Owner mới | Tương thích cũ |
| --- | --- | --- |
| Tạo draft | `VideoService.create`, qua `Agent.create` dispatcher | `_createLegacy` chỉ khi operator đặt legacy |
| Lập nội dung/đề xuất | `scenes/planner.mjs` + request receipt + budget ledger | Agent/orchestrator bị chặn cho scenes |
| Sửa/lưu/undo | VideoService + `scenes/commands.mjs` + SceneStore | JS patch chỉ ở legacy mode |
| Build/resume/rebuild | `scenes/build.mjs`, compiler/runtime đã pin | Không fallback codegen |
| Export | VideoService, renderGate + renderer/QA dùng chung | LegacyProjectAdapter/Agent.render |
| HTTP/CLI/tools | Scene routes/CLI/tools, capability từ filesystem | Legacy chỉ đọc/xuất/convert sau cutover |

HTTP business response `needs_budget_choice` giữ **200**; revision/lock conflict **409**, schema lỗi **422**, job dài được nhận **202**. Source role không lấy từ client/model.
