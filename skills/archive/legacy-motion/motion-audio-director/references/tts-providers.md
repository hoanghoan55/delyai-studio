# Chọn và nối TTS

Mục lục: [Tiêu chí chọn](#tiêu-chí-chọn) · [Đã kiểm thử trong bộ skill](#đã-kiểm-thử-trong-bộ-skill) · [Hợp đồng adapter](#hợp-đồng-adapter) · [TTS đám mây](#tts-đám-mây) · [Giọng thu âm](#giọng-thu-âm) · [Đo tốc độ đọc](#đo-tốc-độ-đọc)

## Tiêu chí chọn

| Tiêu chí | Câu hỏi |
|---|---|
| Ngôn ngữ/giọng | có giọng tiếng Việt đủ tự nhiên không? nhiều giọng nam/nữ? |
| Mốc từ (timestamps) | trả về mốc thời gian từng từ/ký tự không? (quyết định độ chính xác karaoke) |
| SSML/điều khiển | điều chỉnh tốc độ, ngắt, nhấn, đọc số/viết tắt? |
| Giấy phép thương mại | cho phép dùng giọng cho video thương mại/quảng cáo? có điều khoản về giọng nhân bản? |
| Chi phí & giới hạn | giá theo ký tự/giây, giới hạn tốc độ gọi |
| Độ ổn định | cùng input có cùng output? (để cache) |
| Chạy offline | cần chạy không mạng/không gửi dữ liệu ra ngoài không? |

Các nhà cung cấp thay đổi giọng, giá và điều khoản theo thời gian: **kiểm tra tài liệu hiện hành** của nhà cung cấp trước khi chọn; bộ skill này không khẳng định đặc tính cụ thể của họ.

## Đã kiểm thử trong bộ skill

**Piper (VITS) qua sherpa-onnx, offline** — `scripts/tts_scenes.py`:
- `vi` → `vits-piper-vi_VN-vais1000-medium`: rõ chữ, hơi "máy"; **≈ 4,5 từ/giây** ở speed 0,9 (đo trên 74 từ/16,4 s).
- `en` → `vits-piper-en_US-lessac-medium`: **≈ 2,9 từ/giây** ở speed 1,0 (48 từ/16,7 s).
- Không có mốc từ; độ dài mỗi lần sinh dao động vài chục ms (cache theo nội dung khắc phục).
- Model tải một lần (~65 MB) từ bản phát hành `tts-models` của sherpa-onnx.

## Hợp đồng adapter

Provider nào cũng phải cho ra, cho mỗi cảnh:
1. `vo/<scene_id>.wav` — mono hoặc stereo, bất kỳ sample rate (mix sẽ resample), **đã cắt khoảng lặng đầu/cuối** (≤ 0.05 s);
2. độ dài file thật → `durations.json` (`{"s1": 3.42}`);
3. (tuỳ chọn) mốc từ: `words.json` = `{"s1": [{"word": "Xin", "start": 0.02, "end": 0.31}, …]}` (giây, tính từ đầu file giọng) → `cue_sheet.py --words` và `karaoke_timing.py --words`.

Trong `tts_scenes.py`, thêm provider = viết hàm `synth(text) -> (samples float32 mono, sample_rate)` rồi gọi `trim_and_save(samples, sr, path)`; giữ nguyên cơ chế cache theo `(text, speed, voice, model)`.

## TTS đám mây

Quy trình chung: gọi API theo từng cảnh (không cả kịch bản một lần, để cache và sửa từng câu), lưu mp3/wav, chuyển sang wav (`ffmpeg -i in.mp3 vo/s1.wav`), cắt lặng, đo độ dài. Nếu API trả mốc từ, chuyển về định dạng `words.json` ở trên. Đặt khoá API ngoài repo (biến môi trường), không ghi vào artifact. Với ElevenLabs/Google Cloud/FPT.AI hoặc nhà cung cấp khác: đối chiếu tài liệu hiện hành về tên giọng tiếng Việt, định dạng mốc thời gian và điều khoản dùng thương mại.

## Giọng thu âm

`--provider files`: đặt `vo/<id>.wav` rồi chạy; script chỉ đo độ dài. Cắt lặng đầu/cuối (độ dài file là độ dài dùng để dàn cảnh); thu cùng mic/phòng cho mọi câu; chuẩn hoá đỉnh quanh −3 dBFS.

## Đo tốc độ đọc

Mỗi giọng/tốc độ khác nhau. Đo: `số từ ÷ độ dài file` trên 6–10 câu đại diện; truyền kết quả vào `narration_check.py --wps`. Con số này quyết định ngân sách từ của Copywriter.
