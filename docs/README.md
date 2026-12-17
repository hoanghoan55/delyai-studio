# Tài liệu

Quy tắc: **mã nguồn và `README.md` là sự thật hiện hành**; thư mục này chỉ chứa *lý do* và *số đo* đằng sau
từng đợt. Không file nào ở đây còn là đặc tả phải theo từng chữ — khi nó trái với code, code đúng.

## Còn hiệu lực (đang chạy)

- `superpowers/plans/2026-10-12-nang-cap-tong-the-audit-va-thu-tu.md` — kế hoạch tổng thể P0→P6 mà harness
  đang triển khai theo thứ tự ưu tiên. Mỗi P đã xong có bullet số đo trong `README.md` (mục "Nội dung & nhịp").
- `2026-10-13-ke-hoach-thuong-mai-hoa.md` — tài liệu đang soạn ở một nhánh việc khác, không thuộc chuỗi
  spec/plan kỹ thuật này.
- `mockups/` — hai bộ UI kit (React components + UI kit) kèm zip, tư liệu tham khảo cho `web/src/`.

## Đã lưu (`archive/`)

`specs/` 9 file, `plans/` 8 file — mỗi file ghi **một đợt đã đóng**: thiết kế, số đo trước/sau, và những
kết luận đã bị đợt sau thay. Đây là chỗ tra "vì sao cổng này tồn tại / ngưỡng này lấy từ đâu", không phải
chỗ tra API hiện hành (API hiện hành: `src/prompts/runtime-api.md`, do selftest khoá).

| File | Ghi lại |
|---|---|
| `archive/specs/2026-10-09-agent-loop-orchestrator-design.md` | Vòng agent + tool calling tự điều hướng (trước khi sang AI SDK) |
| `archive/specs/2026-10-09-chat-agent-ui-design.md` | UI chat bản vanilla `web/index.html` (đã bị UI React thay) |
| `archive/specs/2026-10-10-ai-sdk-orchestrator-design.md` | Lớp `ai` v7: provider, map tool, `streamText` — `src/ai.mjs` / `src/ai-tools.mjs` / `src/orchestrator.mjs` vẫn dẫn chiếu §3.x |
| `archive/specs/2026-10-10-intake-two-phase-design.md` | Intake hai pha + luật "ba mảnh ghép" + tool `build_video` |
| `archive/specs/2026-10-10-content-round-design.md` | CR1–CR4: hết khoảng chết, schema truyện, cổng chữ đè chữ |
| `archive/specs/2026-10-10-syllable-clock-design.md` | `analyze_voice`: đồng hồ từng vần, hai rào cản WAV/VAD, 97/101 vần khớp |
| `archive/specs/2026-10-10-audio-visual-rounds-design.md` | Đợt AT/SR: hai bus SFX–nhạc, cue sheet, `style_id`, §4b đợt 2 (palette + yuv420p) |
| `archive/specs/2026-10-10-impact-weight-camera-design.md` | Đợt 1.5: Intent Gate, BẢNG ĐỘNG CƠ camera, ngân sách nhấn, cổng bỏ beat-spam |
| `archive/specs/2026-10-10-ui-redesign-react-vite-design.md` | UI React 19 + Vite ba vùng (§13 là bảng màu) |
| `archive/plans/2026-10-09-agent-loop-orchestrator.md` | Kế hoạch bọc các pha thành tool cho một orchestrator tự chạy |
| `archive/plans/2026-10-09-*-round.md` | Ba đợt polish/quality/video-quality, mỗi task một checkbox |
| `archive/plans/2026-10-10-ai-sdk-orchestrator-migration.md` | Kế hoạch di chuyển sang AI SDK (M1–M4) |
| `archive/plans/2026-10-11-agent-ui-react-redesign.md` | Kế hoạch dựng UI React |
| `archive/plans/2026-10-11-video-3-minute-plan.md` | Plan "video tối đa 3 phút": `durationPlan`/`driftGate`, codegen theo cụm, thang ngân sách nhấn |
| `archive/plans/2026-10-11-3-minute-build-log.md` | **Số đo thật** một build 180 s: 121.9 s = −32 %, repair đốt token gấp ~8 lần codegen, validator vẽ sai tỉ lệ khung → ba lỗi Task 6 sửa |

## Thêm tài liệu mới

- Plan cho một đợt đang chạy → `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`.
- Đợt đóng lại → `git mv` file sang `docs/archive/{plans,specs}/`, rồi sửa mọi đường dẫn trỏ tới nó
  (`grep -rn "docs/superpowers" README.md src scripts`).
- Hành vi hiện hành của người dùng → viết vào `README.md`, không tạo file mới.
