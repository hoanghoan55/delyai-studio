# Lint, Critic và bảng lỗi

Mục lục: [Ba lớp kiểm tra](#ba-lớp-kiểm-tra) · [Rubric CRITIC cho code cảnh](#rubric-critic-cho-code-cảnh) · [Bảng lỗi](#bảng-lỗi--nguyên-nhân--cách-sửa) · [Vòng FIX](#vòng-fix)

## Ba lớp kiểm tra

1. `tsc --noEmit` — kiểu, props sai, import sai.
2. `lint_scene.py` — mẫu không tái lập, chữ nhỏ, font viết cứng, màu hex viết cứng, `<img>`/`<video>` thô, backdropFilter quá nhiều.
3. `smoke_test.tsx` — render SSR đa layout × đa design language × nhiều khung; bắt lỗi ném ra. (Không thay thế việc nhìn hình.)

Chạy cả ba: `bash scripts/run_checks.sh src ./src/recipes/Video`.

## Rubric CRITIC cho code cảnh

Sau khi có still thật (đầu/giữa/cuối mỗi cảnh), kiểm: (1) chữ tràn/cắt, (2) tương phản đạt, (3) cảnh không trống/không chật, (4) một điểm nhấn thị giác, (5) item xuất hiện đúng thời điểm lời đọc, (6) nhất quán tokens (màu/font/bo góc), (7) vùng an toàn, (8) chữ tiếng Việt đủ dấu. Điểm chi tiết dùng `motion-video-qa/references/critic-rubric.md`.

## Bảng lỗi → nguyên nhân → cách sửa

| Triệu chứng | Nguyên nhân thường gặp | Sửa |
|---|---|---|
| Khung nháy/khác nhau giữa hai lần render | CSS animation/transition, `Math.random`, `Date.now`, state | bỏ; dùng `interpolate`/`spring`/`random('seed')` |
| Chữ Việt mất dấu / ô vuông | font thiếu subset `vietnamese` hoặc NFD | đổi font; `loadFont` subsets; `normalize('NFC')` |
| Chữ bị cắt đỉnh | `line-height` quá nhỏ, `overflow: hidden` | tăng `line-height`; bỏ cắt |
| Chữ tràn khung | chuỗi dài không co | co chữ theo độ dài / cắt ở Visual Director |
| Item hiện sớm/trễ so với tiếng | dùng độ dài ước lượng, không dùng `reveals` | dùng `timeline.reveal_s`; kiểm tra `durations.json` |
| Hình trắng/đen ở vài khung | ảnh/font chưa tải khi chụp | `<Img>`; nạp font module scope; `delayRender` cho tải tuỳ biến |
| Render rất chậm | nhiều blur/backdropFilter, DOM lớn | giảm kính/blur; đơn giản hoá |
| Video dài/ngắn hơn giọng | `durationInFrames` nhập tay | lấy từ `timeline.total_frames` qua `calculateMetadata` |
| Lệch mốc sau khi dùng TransitionSeries | chồng lấn làm ngắn tổng | cộng lại chồng lấn; dời mốc âm thanh |
| `Video` ném "layout chưa có" | layout mới chưa vào `LAYOUTS` | đăng ký; thêm vào smoke test |

## Vòng FIX

Mỗi vòng: (a) liệt kê lỗi LINT/CRITIC còn lại, (b) sửa tối thiểu, (c) chạy lại cổng. Ghi lại: lỗi gì, sửa gì. Sau vòng 3 vẫn lỗi: thay bằng recipe thuần và nêu rõ với người dùng thay vì tiếp tục vá. Không "tối ưu" thêm những chỗ đã đạt.
