# Từ số liệu đo sang cấu hình hệ thống

Mục lục: [Bảng ánh xạ](#bảng-ánh-xạ) · [Chọn design language](#chọn-design-language) · [Ví dụ](#ví-dụ) · [Kiểm tra sau khi áp dụng](#kiểm-tra-sau-khi-áp-dụng)

Các con số ở cột "điểm khởi đầu" là **gợi ý kinh nghiệm**, không phải chuẩn; hãy chỉnh sau khi xem bản dựng thật.

## Bảng ánh xạ

| Từ style_tokens.json | Áp dụng cho | Điểm khởi đầu |
|---|---|---|
| `palette.roles.ink` | `tokens.bg.base` (phong cách tối) hoặc màu chữ chính (phong cách sáng) | dùng nguyên hex |
| `palette.roles.paper` | `tokens.bg.alt` / màu chữ trên nền tối | dùng nguyên hex |
| `palette.roles.accents[0..2]` | `tokens.accent / accent2 / accent3` | giữ thứ tự theo độ bão hoà |
| `rhythm` (D/L) | chuỗi `bg_variant` | D → `base`, L → `alt`; ba cảnh liền cùng loại → đổi giữa thành `accent` |
| `pacing.avg_scene_s` | độ dài cảnh mục tiêu của Visual Director | giữ trong khoảng `duration` của layout |
| `pacing.cuts_per_min` | nhịp tổng | < 10 chậm; 10–20 vừa; > 20 nhanh (gợi ý) |
| `scenes[].motion_level` | `tokens.spring`, `tokens.stagger` | low: damping ~24, stiffness ~90, stagger 8; mid: ~16 / 120 / 6; high: ~10 / 200 / 4 |
| `text.avg_words_per_scene` | giới hạn chữ trên màn hình | dùng làm trần mềm, sai số ±40% (OCR nhiễu) |
| `audio.bpm` | nhạc nền, `cue_sheet --bpm --snap bar` | chỉ khi `confidence` đủ và đã kiểm tra bằng tai |
| `audio.loudness.lufs` | mục tiêu mix | luôn kẹp trong −16…−12 LUFS |
| `video.aspect`, `fps` | cấu hình composition | giữ nguyên |

## Chọn design language

So palette/nhịp/bo góc với bảng ở `motion-visual-director/references/design-languages.md`:
- nền rất tối + nhấn neon, lưới/aurora → `web3` hoặc `glass-dark`;
- nền kem + viền đen dày + bóng cứng → `neubrutalism`;
- nền trắng/xám nhạt + một màu nhấn xanh → `corporate`;
- đen + vàng + serif → `luxury`;
- đỏ/vàng + sọc → `sale`;
- màu tươi, bo tròn lớn → `playful`.
Không khớp hẳn: chọn gần nhất rồi ghi đè `bg/text/accent/radius/shadow` trong tokens.

## Ví dụ

Video mẫu đo được: 6 cảnh, trung bình 5,0 s, rhythm `DLLDLD`, ink `#14101E`, paper `#F2E8D9`, nhấn `#F27A52 #7C5FFB #36DBAD`, motion mid/high, BPM ≈ 129.
→ `bg_variant`: `base, alt, accent(đổi vì LL), base, alt, base`; độ dài cảnh ~5 s; tokens: ink/paper/nhấn như đo, `spring` mid; nhạc ~128 bpm, `--snap bar`; design language gần nhất: `glass-dark` với palette ghi đè (nền ấm thay vì xanh đen).

## Kiểm tra sau khi áp dụng

1. Dựng bản đầu (một chủ đề khác với video mẫu).
2. Chạy lại `analyze_reference.py` trên bản của bạn; so `pacing`, `rhythm`, `palette`, `motion_level`.
3. Đặt hai contact sheet cạnh nhau và chỉnh chỗ lệch nhất (thường là mật độ chữ và độ dài cảnh).
