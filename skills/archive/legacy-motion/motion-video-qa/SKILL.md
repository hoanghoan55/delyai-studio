---
name: motion-video-qa
description: Quality-check and ship motion-graphics videos - automated technical checks with ffprobe/ffmpeg (size, codec, fps, duration, LUFS and true peak, black frames, frozen or silent segments, scene pacing), a 10-point critic rubric with owner-skill routing, contact sheets and key-frame review, platform delivery specs (TikTok, Reels, Shorts, YouTube with verified sources and caveats), SRT export and a delivery checklist. Use when the user asks if a video is ready to publish, wants a review or critique, "kiểm tra video", "QA", "xuất cho TikTok/Reels/YouTube", export settings, captions file, or when a pipeline needs the final critic step.
---

# Motion Video QA

Bước cuối của hệ thống: **đo được gì thì đo, nhìn được gì thì nhìn, nghe được gì thì nhờ người nghe**, rồi giao hàng đúng chuẩn nền tảng. Mỗi lỗi tìm ra phải có *chủ sở hữu* (skill nào sửa).

**Vào**: video thành phẩm (+ `timeline.json`, `script.json`). **Ra**: `qa_report.json`, contact sheet, danh sách lỗi có chủ sở hữu, gói giao hàng.

## Quy trình

1. **Đo kỹ thuật** (không cần người):
   ```bash
   python3 scripts/qa_video.py out/final.mp4 --preset tiktok --json qa_report.json --sheet sheet.png
   ```
   Preset: `tiktok | reels | shorts` (9:16 1080×1920), `youtube` (16:9 1920×1080), `web`. Báo: kích thước, codec, pix_fmt, fps, độ dài, **LUFS + LRA + true peak**, khung đen, đoạn tĩnh, đoạn im lặng, **nhịp đổi cảnh** (nhận ra cả chuyển cảnh bằng wipe).
2. **Xem hình**: mở `sheet.png` (12 khung đều nhau) rồi trích thêm khung ở các thời điểm quyết định: 0.3 s (hook), giữa mỗi cảnh, 0.5 s trước cuối. `ffmpeg -ss 8.8 -i out/final.mp4 -frames:v 1 f.png`.
3. **Chấm rubric** (`references/critic-rubric.md`): 10 tiêu chí 0–2; mỗi điểm < 2 phải ghi lỗi cụ thể + `owner_skill` + cách sửa.
4. **Nhờ người nghe/xem thật** những gì máy không đo được: phát âm, nhịp, cảm giác nhạc, chữ có "đọc được" trên điện thoại.
5. **Giao hàng** (`references/platform-specs.md` + checklist dưới).
6. Có lỗi → trả về đúng skill (bảng `references/troubleshooting.md`), sửa, **chạy lại từ bước 1** (đừng chỉ chạy lại bước thấy lỗi).

## Những gì script đo và giới hạn

| Kiểm tra | Mức | Ghi chú |
|---|---|---|
| Không có luồng video/audio | LỖI | `--no-audio` nếu cố ý |
| Kích thước ≠ preset | LỖI | |
| codec ≠ h264/aac, pix_fmt ≠ yuv420p, fps < 24 hoặc > 60 | CẢNH BÁO | |
| LUFS ngoài −14 ± 2 | CẢNH BÁO | mục tiêu −14 là mức phổ biến; nền tảng khác nhau |
| True peak > −1,0 dBFS | CẢNH BÁO | nguy cơ méo sau khi nền tảng nén lại |
| Thời lượng ngoài khoảng khuyến nghị của preset | CẢNH BÁO | giới hạn cứng khác nhau theo nền tảng |
| Khung đen > 0.25 s (> 1 s = LỖI) | CẢNH BÁO/LỖI | chỉ bắt đen thật (nền tối của thiết kế không bị tính) |
| Đoạn tĩnh ≥ 1 s | GHI CHÚ | thường là end card; cũng lộ cảnh thiếu chuyển động nền |
| Cảnh < 1.5 s / liền mạch > 9 s | CẢNH BÁO | nhịp |
| Audio im lặng ≥ 2.5 s | GHI CHÚ | |

Không đo được: phát âm, độ hay của nhạc, chữ tràn/cắt, tương phản, đúng/sai của nội dung. Đừng khẳng định những điều này khi chỉ có số đo.

Ví dụ thực: video 30 s của `code-video-studio` → 1080p, −13,3 LUFS, true peak −0,8 dBFS (script cảnh báo TP > −1,0), 6 cảnh tại 3,8 / 9,4 / 15,0 / 20,65 / 26,3 s (khớp ranh giới thật), và ghi nhận đoạn tĩnh 18,4–20,1 s ở một cảnh chỉ có nền gợn sóng nhẹ.

## Checklist giao hàng

- [ ] `qa_video.py` PASS (cảnh báo còn lại đã cân nhắc)
- [ ] Đã xem contact sheet **và** khung đầu/giữa/cuối từng cảnh
- [ ] Người dùng đã nghe thử (đặc biệt tên riêng/số)
- [ ] Mọi số liệu/tuyên bố có nguồn (`facts.json`)
- [ ] Nhạc/SFX/ảnh/font có giấy phép dùng thương mại; lưu bằng chứng
- [ ] Phụ đề: `captions.json` → SRT (`scripts/captions_to_srt.py`) nếu đăng kèm
- [ ] Thumbnail/khung bìa chọn từ khung đẹp nhất (`ffmpeg -ss <t> -i video -frames:v 1 cover.png`)
- [ ] Tên file rõ ràng: `<dự-án>_<khổ>_<độ-dài>s_v<n>.mp4`; giữ bản gốc chưa nén
- [ ] Đối chiếu thông số nền tảng đích còn hiệu lực (xem `platform-specs.md`: ngày kiểm tra và chỗ nguồn mâu thuẫn)

## Tài liệu

- `references/critic-rubric.md` — rubric 10 tiêu chí và định dạng lỗi
- `references/platform-specs.md` — thông số nền tảng (đã tra, có nguồn và ghi chú độ tin cậy)
- `references/troubleshooting.md` — triệu chứng → nguyên nhân → sửa → skill chịu trách nhiệm
