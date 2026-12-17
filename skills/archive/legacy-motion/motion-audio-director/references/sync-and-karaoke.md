# Đồng bộ và phụ đề karaoke

Mục lục: [Mô hình thời gian](#mô-hình-thời-gian) · [Làm tròn theo nhịp](#làm-tròn-theo-nhịp) · [Mốc từ](#mốc-từ) · [Định dạng Caption](#định-dạng-caption) · [Dùng với Remotion](#dùng-với-remotion) · [Sai số](#sai-số)

## Mô hình thời gian

Với mỗi cảnh: `lead` (mặc định 0.55 s) → giọng (độ dài thật) → `tail` (0.3 s). Thời lượng cảnh `D = max(tối thiểu layout, lead + giọng + tail)` làm tròn lên khung hình. Thời điểm tuyệt đối của giọng: `narration.abs_start_s = start_s của cảnh + lead`. Tổng `total_frames = Σ duration_frames` → đặt thẳng vào `durationInFrames` của composition (`calculateMetadata`).

## Làm tròn theo nhịp

`--bpm 120 --snap bar` làm mỗi cảnh dài một số nguyên bar (120 bpm → 2.0 s/bar) để chuyển cảnh rơi đúng nhịp mạnh của nhạc; `--snap beat` mịn hơn. Đổi lại video dài hơn một chút. Nhạc nền không có nhịp rõ → bỏ `--snap`.

## Mốc từ

- Có mốc thật từ TTS: `--words words.json` (xem `tts-providers.md`).
- Không có: `reveal_s` chia đều trong khoảng giọng; `karaoke_timing.py` ước lượng theo số ký tự mỗi từ + khoảng nghỉ ở dấu câu (`, ; :` ngắn; `. ! ?` dài).
- Ước lượng chưa được đối chiếu với mốc thật trong bộ skill này (Piper không trả mốc); coi sai số nhiều trăm ms là bình thường và nghe/xem lại.

## Định dạng Caption

Mảng đúng kiểu `Caption` của `@remotion/captions`:
```json
{"text": " chào,", "startMs": 831, "endMs": 1183, "timestampMs": 1007, "confidence": null, "pageBreakAfter": true}
```
- Từ đầu câu không có khoảng trắng đầu; các từ sau **có** (`" chào"`). `createTikTokStyleCaptions` dựa vào khoảng trắng đầu để biết ranh giới từ và ngắt trang (đã đọc mã nguồn để xác nhận).
- `pageBreakAfter: true` ở từ cuối mỗi cảnh → ngắt trang caption theo cảnh.
- `startMs/endMs` tính từ **khung 0 của video** (đã cộng `start_s` cảnh + lead).

## Dùng với Remotion

```tsx
<KaraokeCaptions captions={captions} tokens={tokens} combineMs={1100} />   // recipe trong motion-scene-coder
```
`combineMs` = gộp các từ trong khoảng này thành một trang (nhỏ hơn → ít từ mỗi trang). `offsetMs` dùng khi caption tính từ mốc khác khung 0. Xuất SRT để đăng kèm video: `motion-video-qa/scripts/captions_to_srt.py captions.json out.srt`.

## Sai số

Nguồn lệch thường gặp: (1) mốc từ ước lượng; (2) cắt lặng đầu/cuối làm đổi `lead` thực; (3) làm tròn khung hình (±1/fps); (4) trễ khởi động của `<Audio>` ở vài trình phát. Kiểm tra: xuất video, mở ở một khung đầu câu và so với `timeline.json`.
