---
name: motion-audio-director
description: Handle everything audible and time-related in motion-graphics videos - per-scene text-to-speech (Vietnamese and English offline, adapter contract for cloud TTS), audio-driven scene timing (timeline.json), SFX cue sheets and a generated SFX library, karaoke caption timing in the Remotion Caption format, background music and ducking, and a loudness-normalized master (-14 LUFS, true peak -1.5). Use when the user needs voiceover, TTS, "giọng đọc", "đồng bộ giọng với hình", subtitles/karaoke captions, SFX or music, mixing or loudness, or when audio and picture are out of sync; also use when a pipeline needs the audio step between motion-visual-director and motion-scene-coder.
---

# Motion Audio Director

Âm thanh dẫn dắt thời gian. Quy tắc nền tảng: **sinh giọng trước, đo độ dài file thật, rồi mới quyết định thời lượng cảnh, mốc xuất hiện, SFX và phụ đề.** Không bao giờ ước lượng độ dài giọng rồi hy vọng khớp.

**Vào**: `script.json` (+ `narration.json` để lấy `say`). **Ra**: `vo/<id>.wav`, `durations.json`, `timeline.json` (nguồn sự thật của cue), `cues.csv` (bản xem), `captions.json`, `sfx/*.wav`, master `.mp4/.m4a`.

## Quy trình

```bash
A=<thư mục skill này>/scripts
python3 $A/tts_scenes.py script.json --narration narration.json --out vo          # 1. giọng từng cảnh + durations.json
python3 $A/cue_sheet.py script.json --durations durations.json --fps 30 \
        [--bpm 120 --snap bar] --out timeline.json --csv cues.csv                 # 2. thời lượng cảnh theo giọng + cue SFX
python3 $A/karaoke_timing.py --script script.json --durations durations.json \
        --timeline timeline.json --out captions.json                              # 3. phụ đề karaoke (ước lượng nếu TTS không có mốc từ)
python3 $A/make_sfx.py sfx                                                         # 4. thư viện SFX (hoặc dùng thư viện có giấy phép của bạn, giữ tên file)
python3 $A/mix_master.py timeline.json --sfx-dir sfx [--music bed.mp3 --music-db -20] \
        [--video silent.mp4] --out master.mp4                                      # 5. mix + ducking + chuẩn hoá -14 LUFS / TP -1.5
python3 <motion-video-qa>/scripts/qa_video.py master.mp4 --preset tiktok           # 6. đo lại
```

Đã kiểm thử đầu-cuối trên kịch bản mẫu: giọng Piper vi → timeline → SFX → mix: trước chuẩn hoá −12,1 LUFS và đỉnh +0,4 dBTP (méo) → sau mix_master **−14,0 LUFS, true peak −1,5 dBFS**; có nhạc nền + video: −13,9 LUFS.

## Các nguyên tắc

1. **Giọng quyết định thời lượng.** `cue_sheet.py`: `D = max(tối thiểu layout, lead + giọng + tail)`, làm tròn lên khung hình (hoặc bar/beat khi muốn cảnh rơi đúng nhịp nhạc). Cảnh vượt tối đa của layout → cảnh báo: tách cảnh hoặc rút lời (đừng kéo dãn hình).
2. **Item bật theo lời.** `reveal_s` suy từ mốc từ thật nếu có (`--words`), nếu không thì chia đều theo độ dài giọng; ước lượng ± vài trăm ms — đủ cho animation vào 0.4–0.5 s, không đủ cho "đúng từng từ".
3. **Thứ bậc âm lượng**: giọng > SFX > nhạc. Nhạc bị hạ (sidechain) khi có giọng; SFX −9…−16 dB so với đỉnh.
4. **SFX có lý do**: mỗi cue gắn với một sự kiện hình ảnh (`why`). Không dải SFX liên tục (mệt tai); thưa dần ở cảnh nhiều lời.
5. **Chuẩn hoá cuối cùng** bằng loudnorm 2 lượt, không bằng "kéo fader bằng tai".
6. **Giấy phép**: nhạc và SFX phải dùng được thương mại; SFX do `make_sfx.py` tổng hợp (không bản quyền) nhưng đơn giản — thay bằng thư viện có giấy phép nếu cần chất lượng cao.

## Không làm được / cần người

- Bạn không nghe được: nói đã đo gì (LUFS, đỉnh, độ dài, khớp timeline) và nhờ người nghe thử phát âm, nhịp và cảm giác nhạc.
- TTS tiếng Việt Piper rõ chữ nhưng còn "máy"; muốn giọng tự nhiên hơn: cloud TTS hoặc giọng thu âm (`--provider files`).
- Mốc từ chính xác chỉ có khi nhà cung cấp TTS trả về; nếu không, `karaoke_timing.py` ước lượng.

## Tài liệu

- `references/tts-providers.md` — chọn TTS, hợp đồng adapter, tốc độ đo thật, giọng thu âm
- `references/sync-and-karaoke.md` — mô hình thời gian, định dạng Caption, `createTikTokStyleCaptions`
- `references/sfx-and-music.md` — bảng cue mặc định theo layout, chọn nhạc, giấy phép
- `references/mixing-loudness.md` — mục tiêu độ ồn, ducking, kiểm tra, xử lý sự cố
