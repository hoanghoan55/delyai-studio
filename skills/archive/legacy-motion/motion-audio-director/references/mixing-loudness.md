# Trộn và độ ồn

Mục lục: [Mục tiêu](#mục-tiêu) · [Chuỗi xử lý của mix_master](#chuỗi-xử-lý-của-mix_master) · [Kiểm tra](#kiểm-tra) · [Điều chỉnh](#điều-chỉnh) · [Sự cố](#sự-cố)

## Mục tiêu

| Chỉ số | Mục tiêu | Ghi chú |
|---|---|---|
| Độ ồn tích hợp | khoảng −14 LUFS | các nền tảng chuẩn hoá quanh mức này; nguồn công khai không thống nhất tuyệt đối → coi −16…−12 là chấp nhận được |
| True peak | ≤ −1,0 dBTP (script dùng −1,5) | chừa dư địa cho bước nén lại của nền tảng |
| LRA | 4–8 LU cho video ngắn | quá lớn: câu nhỏ bị chìm |
| Tần số lấy mẫu | 48 kHz | YouTube khuyến nghị 48 kHz cho tệp tải lên |
| Codec | AAC-LC | |

## Chuỗi xử lý của mix_master

1. Mỗi file giọng: resample 44.1 kHz stereo, trễ theo `abs_start_s`, +4 dB.
2. SFX: mỗi cue một nhánh, trễ theo `t`, gain theo `gain_db`; gộp lại.
3. (Tuỳ chọn) nhạc: loop, hạ `--music-db`, sidechain theo giọng.
4. Cộng giọng + SFX + nhạc.
5. **loudnorm 2 lượt**: lượt 1 đo (`measured_*`), lượt 2 chuẩn hoá tuyến tính tới `I=-14`, `TP=-1.5`, `LRA=11`.
6. Resample 48 kHz, fade out 0.4 s cuối, mã hoá AAC 192 kbps; nếu có `--video` thì copy luồng hình (không mã hoá lại).

## Kiểm tra

```bash
ffmpeg -nostats -i master.mp4 -af ebur128=peak=true -f null - 2>&1 | grep -E "I:|LRA:|Peak:"
python3 motion-video-qa/scripts/qa_video.py master.mp4 --preset tiktok
```
Kết quả đo trong bộ skill: giọng + SFX → −12,06 LUFS, TP +0,41 trước chuẩn hoá → −14,0 LUFS, TP −1,5 sau; có nhạc + video → −13,9 LUFS.

## Điều chỉnh

| Muốn | Chỉnh |
|---|---|
| Giọng nổi hơn | `--voice-gain-db 6`, hạ `--music-db` |
| Nhạc đầy hơn | `--music-db -17`, hạ `ratio` sidechain (8 → 5) trong `mix_master.py` |
| Ồn hơn/nhỏ hơn | `--lufs -12` / `-16` (cân nhắc nền tảng đích) |
| Ít SFX | xoá/sửa phần tử trong mảng `cues` của `timeline.json` (mix_master đọc file này; `cues.csv` chỉ là bản để đọc) |

## Sự cố

| Triệu chứng | Nguyên nhân | Sửa |
|---|---|---|
| Vỡ/méo sau khi tải lên | true peak > −1 | chạy lại `mix_master` (TP −1.5); không tăng gain sau đó |
| Giọng bị nhạc nuốt | ducking yếu / nhạc to | hạ `--music-db`, tăng ratio |
| Nhạc "bơm" khó chịu | release quá ngắn | tăng `release` (300 → 500 ms) |
| Tiếng nhỏ trên điện thoại | mean quá thấp | `--lufs -13` hoặc tăng gain giọng |
| Lệch tiếng/hình | dùng độ dài ước lượng; sai fps | dùng `durations.json` thật; kiểm tra `timeline.fps` |
| `thiếu SFX <name>.wav` | cue dùng SFX không có | chạy `make_sfx.py` hoặc đổi tên cue |
