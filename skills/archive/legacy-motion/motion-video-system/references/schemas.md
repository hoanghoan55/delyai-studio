# Schema các artifact giữa các bước

Mục lục: [brief.json](#briefjson) · [facts.json](#factsjson) · [narration.json](#narrationjson) · [script.json](#scriptjson-cảnh) · [durations.json và vo/](#durationsjson-và-vo) · [timeline.json](#timelinejson) · [captions.json](#captionsjson) · [style_tokens.json](#style_tokensjson) · [qa_report.json](#qa_reportjson)

Mọi file là UTF-8; chuỗi tiếng Việt chuẩn hoá **NFC**. Thời gian tính bằng giây (số thực) trừ khi tên trường có `_frame`/`Ms`.

## brief.json

```json
{ "topic": "Lên kế hoạch tuần trong 10 phút",
  "goal": "người xem thử phương pháp trong Chủ nhật này",
  "audience": "dân văn phòng 22–35 tuổi",
  "language": "vi", "aspect": "9:16", "fps": 30, "target_duration_s": 35,
  "tone": "thân thiện, nhanh", "design_language": "glass-dark",
  "cta": "Thử ngay Chủ nhật này", "reference_style": "ref_analysis/style_tokens.json | null",
  "must_include": [], "must_avoid": ["so sánh với thương hiệu cụ thể"] }
```

## facts.json

```json
{ "facts": [ { "id": "f1", "statement": "…", "source": "URL hoặc tên tài liệu", "retrieved": "2026-10-09",
               "confidence": "verified | reported | opinion" } ] }
```
Quy tắc: số liệu/tuyên bố có thể kiểm chứng phải có `source`. `opinion` dùng cho ý kiến tác giả và không được diễn đạt như thống kê.

## narration.json

```json
{ "meta": {"language": "vi", "target_duration_s": 35},
  "segments": [ { "id": "s1", "role": "hook|point|data|proof|how|feature|story|cta",
                  "text": "chữ hiển thị/phụ đề", "say": "lời đọc nếu khác text (tuỳ chọn)", "claims": ["f1"] } ] }
```
Mỗi segment ↔ một cảnh. `say` viết số/ký hiệu/viết tắt thành chữ.

## script.json (cảnh)

Do Visual Director tạo, `validate_script.py` kiểm tra, `cue_sheet.py` và Scene Coder đọc.

```json
{ "meta": {"title": "…", "language": "vi", "aspect": "9:16", "fps": 30, "target_duration_s": 35, "design_language": "glass-dark"},
  "scenes": [ { "id": "s1", "role": "hook", "layout": "hook_question", "bg_variant": "base|alt|accent",
                "narration": "lời đọc của cảnh", "duration_s": 4.2,
                "on_screen": {"headline": "…", "sub": "…"},
                "items": [ {"title": "…", "desc": "…", "value": 10, "suffix": " phút", "label": "…"} ],
                "lines": ["$ npm i"], "image": "đường dẫn thật (image_spotlight)",
                "sfx": ["whoosh"], "transition_out": "wipe|none" } ] }
```
`layout` thuộc `motion-visual-director/assets/layouts.json`. Trường nào dùng cho layout nào: bảng trong `motion-visual-director/references/layout-catalog.md`.

## durations.json và vo/

`vo/<scene_id>.wav` (mono/stereo, đã cắt khoảng lặng đầu/cuối ≤ 0.05 s) và `durations.json` = `{"s1": 3.42, …}` (độ dài file thật, giây).

## timeline.json

Do `cue_sheet.py` tạo. Thời lượng cảnh = max(tối thiểu của layout, lead + giọng + tail) làm tròn lên khung hình (hoặc bar/beat).

```json
{ "fps": 30, "total_s": 28.0, "total_frames": 840, "snap": "bar", "bpm": 120,
  "scenes": [ { "id": "s1", "layout": "…", "start_s": 0, "end_s": 4, "start_frame": 0, "duration_frames": 120,
                "narration": {"file": "vo/s1.wav", "start_s": 0.55, "end_s": 3.1, "abs_start_s": 0.55},
                "reveal_s": [1.2, 1.9] } ],
  "cues": [ {"t": 0.0, "sfx": "impact", "gain_db": -8, "scene": "s1", "why": "mở đầu"} ] }
```
`reveal_s` = thời điểm TUYỆT ĐỐI mỗi item xuất hiện (ước lượng chia đều hoặc theo mốc từ nếu có).

## captions.json

Mảng đúng kiểu `Caption` của `@remotion/captions`: `{text, startMs, endMs, timestampMs, confidence, pageBreakAfter?}`; từ thứ 2 trở đi có khoảng trắng đầu (`" chào"`). Mốc thật từ TTS nếu có; nếu không, `karaoke_timing.py` ước lượng.

## style_tokens.json

Do `analyze_reference.py` tạo: `video` (kích thước, fps, độ dài), `pacing` (số cảnh, độ dài trung bình, lần đổi cảnh/phút), `rhythm` (chuỗi D/L), `palette.roles` (ink, paper, accents), `palette.all`, `text` (OCR), `audio` (LUFS, BPM ước lượng), `scenes[]`, `unmeasured[]`.

## qa_report.json

Do `qa_video.py --json` tạo: `duration`, `width`, `height`, `fps`, `vcodec`, `acodec`, `loudness{lufs,lra,true_peak}`, `black[]`, `freeze[]`, `silence[]`, `scene_bounds[]`, `pacing`, `errors[]`, `warnings[]`, `notes[]`. Phần phê bình (rubric) do người/LLM thêm vào: `critic{scores, issues[{severity, owner_skill, fix}]}`.
