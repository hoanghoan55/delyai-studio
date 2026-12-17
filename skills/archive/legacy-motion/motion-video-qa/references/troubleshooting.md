# Triệu chứng → nguyên nhân → sửa

Mục lục: [Hình](#hình) · [Chữ](#chữ) · [Âm thanh](#âm-thanh) · [Thời gian](#thời-gian) · [File/nền tảng](#filenền-tảng)

## Hình

| Triệu chứng | Nguyên nhân thường gặp | Sửa | Chủ sở hữu |
|---|---|---|---|
| Khung nháy, khác giữa các lần render | CSS animation, `Math.random`, state | bỏ; dùng frame + seed | motion-scene-coder |
| Cảnh trống nửa màn hình | layout ít item/chọn sai layout | đổi layout, thêm item, to hơn | motion-visual-director |
| Hai cảnh liền nhìn giống nhau | trùng layout/nền | `validate_script.py --fix` | motion-visual-director |
| Đoạn đứng yên > 1.5 s | nền không chuyển động | thêm chuyển động nền (sóng, trôi, nhịp thở) | motion-scene-coder |
| Hình trắng/đen ở vài khung | ảnh/font chưa tải khi chụp | `<Img>`, nạp font module scope | motion-scene-coder |
| Màu sai/nhợt trên một số trình phát | pix_fmt ≠ yuv420p hoặc thiếu thẻ màu | mã hoá yuv420p, BT.709 | motion-video-qa |

## Chữ

| Triệu chứng | Nguyên nhân | Sửa | Chủ sở hữu |
|---|---|---|---|
| Mất dấu tiếng Việt/ô vuông | font không có subset Việt; chuỗi NFD | đổi font; `loadFont` subsets; NFC | motion-scene-coder |
| Chữ tràn/cắt | chuỗi dài không co | co chữ; rút chữ | scene-coder / visual-director |
| Chữ khó đọc trên điện thoại | < 24 px hoặc tương phản thấp | tăng cỡ, đổi màu | motion-scene-coder |
| Quá nhiều chữ | vượt `max_words` | cắt, để lời đọc gánh | motion-visual-director |

## Âm thanh

| Triệu chứng | Nguyên nhân | Sửa | Chủ sở hữu |
|---|---|---|---|
| LUFS lệch / TP > −1 | chưa chuẩn hoá | `mix_master.py` | motion-audio-director |
| Giọng bị nhạc che | nhạc to, ducking yếu | hạ `--music-db`, tăng ratio | motion-audio-director |
| Phát âm sai | quy tắc đọc của TTS | trường `say`, nghe lại | motion-copywriter / audio-director |
| Tiếng "máy" | giọng offline | cloud TTS hoặc giọng thu | motion-audio-director |
| Im lặng dài | cảnh dài hơn cần | rút lead/tail, thêm lời | visual-director / audio-director |

## Thời gian

| Triệu chứng | Nguyên nhân | Sửa | Chủ sở hữu |
|---|---|---|---|
| Item bật lệch từ | mốc ước lượng | `--words` thật hoặc chỉnh `delay` | motion-audio-director |
| Video dài/ngắn hơn giọng | `durationInFrames` nhập tay | lấy `timeline.total_frames` | motion-scene-coder |
| Cảnh bị wipe che câu cuối | tail quá ngắn | tăng `--tail` | motion-audio-director |
| Tổng thời lượng lệch sau TransitionSeries | chồng lấn | cộng lại chồng lấn | motion-scene-coder |

## File/nền tảng

| Triệu chứng | Nguyên nhân | Sửa | Chủ sở hữu |
|---|---|---|---|
| Nền tảng báo sai kích thước | không đúng khổ | xuất đúng preset | motion-video-qa |
| Tải lên chậm/lỗi xử lý | moov atom ở cuối, edit list | `-movflags +faststart` | motion-video-qa |
| Bị gỡ vì bản quyền | nhạc/ảnh không giấy phép | thay tài sản có giấy phép | motion-audio-director / visual-director |
