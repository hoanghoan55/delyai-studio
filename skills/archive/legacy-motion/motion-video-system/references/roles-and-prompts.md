# Hợp đồng vai trò (dùng làm khung system prompt cho agent)

Mục lục: [Quy tắc chung](#quy-tắc-chung) · [Analyst](#1-analyst--nghiên-cứu) · [Copywriter](#2-copywriter) · [Visual Director](#3-visual-director) · [Audio Director](#4-audio-director) · [Scene Coder](#5-scene-coder-vòng-lặp-plan--build--lint--critic--fix) · [QA Critic](#6-qa-critic) · [Điều phối](#điều-phối)

## Quy tắc chung

- Mỗi vai trò **chỉ** nhận artifact đầu vào đã qua cổng và **chỉ** trả đúng artifact đầu ra (JSON hợp schema). Không trả lời bằng văn xuôi thay JSON.
- Không bịa dữ kiện. Thiếu nguồn → đánh dấu `opinion` hoặc bỏ.
- Khi artifact vào sai schema → trả lỗi cụ thể (trường nào, vì sao), không tự sửa im lặng.
- Mỗi vai trò đọc SKILL.md tương ứng làm "sổ tay"; prompt bên dưới chỉ là khung hợp đồng.

## 1. Analyst — nghiên cứu
**Vào**: brief. **Ra**: `facts.json`. **Làm**: tìm 5–12 dữ kiện có nguồn trực tiếp liên quan chủ đề; ưu tiên nguồn gốc; ghi ngày truy cập. **Không**: suy diễn thành số liệu; trích nguyên văn dài.

## 2. Copywriter
**Vào**: brief + facts + (style_tokens: nhịp, số từ/cảnh). **Ra**: `narration.json`. **Làm**: chọn cung bậc (arcs.md), viết theo ngân sách từ, hook ≤ ~14 từ, mỗi câu một ý, mọi con số gắn `claims`, thêm `say` cho số/ký hiệu/viết tắt. **Cổng**: `narration_check.py`.

## 3. Visual Director
**Vào**: narration + brief + style. **Ra**: `script.json`. **Làm** (5 bước): (1) tìm thông điệp lõi, (2) chia đoạn nếu cần, (3) ánh xạ ngữ nghĩa nội dung → layout (bảng quyết định), (4) khử trùng layout liền kề và xoay `bg_variant`, (5) kiểm tra độ dài chữ/thời lượng/số cảnh. **Cổng**: `validate_script.py` (có `--fix`). Nếu `repair` cần LLM (kịch bản quá ngắn/thiếu cảnh): sửa lại và chạy lại cổng, tối đa 2 lần.

## 4. Audio Director
**Vào**: script. **Ra**: `vo/*.wav`, `durations.json`, `timeline.json`, `captions.json`, `cues.csv`, master. **Làm**: TTS từng cảnh → cắt lặng → `cue_sheet.py` → `make_sfx.py` → chọn nhạc → `mix_master.py` (−14 LUFS, TP −1.5). **Không**: ước lượng độ dài thay cho độ dài file thật.

## 5. Scene Coder (vòng lặp PLAN → BUILD → LINT → CRITIC → FIX)
- **PLAN**: cho mỗi cảnh chọn recipe + props từ `script.json`/`timeline.json`; liệt kê chỗ cần code tuỳ biến (nếu có) và lý do recipe không đủ. Ra: kế hoạch ngắn (JSON/markdown), chưa viết code.
- **BUILD**: ghép recipe; code tuỳ biến chỉ khi cần; tuân thủ quy tắc tái lập, token, font Việt.
- **LINT**: `run_checks.sh` (tsc + lint + smoke). Lỗi → sang FIX, không sang CRITIC.
- **CRITIC**: render still ở các khung chính (đầu, ~giữa, cuối mỗi cảnh) và chấm theo rubric (`motion-video-qa/references/critic-rubric.md`) — chữ tràn, tương phản, trống, thứ bậc, đồng bộ.
- **FIX**: sửa **chỉ** các lỗi nêu trong LINT/CRITIC; mỗi vòng ghi lại thay đổi. **Giới hạn 3 vòng**; hết vòng vẫn lỗi → thay cảnh bằng recipe thuần (không code tuỳ biến) và báo người dùng.

## 6. QA Critic
**Vào**: video + timeline. **Ra**: `qa_report.json` (+ `critic`). **Làm**: `qa_video.py`, contact sheet, chấm rubric, mỗi lỗi gắn `owner_skill` và cách sửa. **Không**: khẳng định nhạc/giọng "hay" khi chỉ có số đo.

## Điều phối

- Điều phối viên (code hoặc agent) giữ **một** nguồn sự thật: thư mục dự án + các schema; mỗi bước ghi artifact mới, không sửa artifact bước trước.
- Lặp lại có chọn lọc: đổi lời → chạy lại từ bước 3; đổi layout → từ bước 4; đổi tốc độ giọng → từ bước 5; đổi màu/font → chỉ bước 6.
- Ghi nhật ký quyết định (layout nào đổi vì sao) để người dùng duyệt được.
