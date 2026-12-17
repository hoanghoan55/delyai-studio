# SFX và nhạc nền

Mục lục: [Nguyên tắc](#nguyên-tắc) · [Cue mặc định theo layout](#cue-mặc-định-theo-layout) · [Thư viện SFX](#thư-viện-sfx) · [Nhạc nền](#nhạc-nền) · [Giấy phép](#giấy-phép)

## Nguyên tắc

- Mỗi cue gắn với **một sự kiện hình ảnh** (vào cảnh, thẻ xuất hiện, số đếm xong, nút CTA). Không có sự kiện → không SFX.
- Quy ước thường dùng: đặt SFX trùng hoặc **hơi sớm** (vài khung) so với điểm nhấn hình để tai và mắt thấy cùng lúc; chỉnh bằng tai.
- Mật độ: tránh hơn một SFX mỗi ~0.4 s; cảnh nhiều lời ít SFX hơn.
- Phân tầng: SFX "to" (impact, boom) cho khoảnh khắc lớn (hook, CTA); SFX nhỏ (pop, tick) cho chi tiết.
- Giữ họ âm thanh thống nhất trong một video (cùng độ sáng/độ dài đuôi).

## Cue mặc định theo layout

`cue_sheet.py` sinh sẵn. Muốn khác: sửa mảng `cues` trong `timeline.json` (đây là file `mix_master.py` và `Video.tsx` đọc; `cues.csv` chỉ là bản xuất để xem). Gain là dB so với file SFX (đã chuẩn hoá đỉnh ~ −3 dBFS):

| Layout | Cue |
|---|---|
| mọi cảnh trừ cảnh đầu | `whoosh` −10 dB trước cảnh 0.12 s; `whoosh` −10 dB trước khi ra cảnh 0.35 s (nếu `transition_out` ≠ none) |
| hook_* | `impact` −8 lúc bắt đầu; `whoosh` −12 khi chữ vào |
| big_stat, stat_row | `pop` −9 + `riser` −16 + `chime` −12 sau 1.3 s (đếm xong) cho mỗi số |
| bar_chart | `pop` −10 mỗi cột; `chime` −13 cuối |
| steps_checklist, timeline_roadmap | `pop` −10 + `tick` −14 mỗi bước; `chime` −12 khi xong |
| feature_cards, icon_grid | `whoosh` −16 + `pop` −10 mỗi thẻ |
| before_after | `pop` −10 (trước), `chime` −11 (sau) |
| code_card | 14 × `tick` −16 khi gõ |
| chat_demo | `pop` −11 mỗi tin |
| quote_card | `chime` −13 |
| image_spotlight | `whoosh` −12, `pop` −12 (chú thích) |
| cta_end | `riser` −12 → `impact` −8 → `chime` −11 (nút) |

## Thư viện SFX

`make_sfx.py` tổng hợp 9 file WAV bằng numpy (không bản quyền): `whoosh, swoosh, pop, tick, click, boom, impact, chime, riser`. Đủ cho UI/motion sạch sẽ; đơn giản hơn thư viện thương mại. Thay bằng bộ của bạn: giữ **cùng tên file** trong `sfx/` để `cue_sheet`/`mix_master` chạy tiếp; chuẩn hoá đỉnh quanh −3 dBFS.

## Nhạc nền

- Nhạc không lời; nhịp 100–128 bpm cho explainer, nhanh hơn cho promo; tông trung tính để không tranh giọng.
- Độ dài ≥ video hoặc loop mượt (`mix_master.py` tự loop).
- Chọn theo design language: glass-dark/web3 điện tử êm; luxury piano/ambient chậm; playful ukulele/pop; corporate acoustic sạch; sale/neubrutalism nhịp mạnh.
- Mức: `--music-db -20` là điểm bắt đầu; nhạc tự bị hạ khi có giọng (sidechain `ratio 8`, attack 15 ms, release 300 ms).
- Nhạc có nhịp rõ → dùng `--bpm` và `--snap bar` ở `cue_sheet.py` để chuyển cảnh trùng nhịp.
- Muốn nhạc sinh từ code, nhịp khớp cảnh sẵn: dùng `code-video-studio` (engine WebAudio của nó tạo nhạc theo lưới nhịp).

## Giấy phép

Chỉ dùng nhạc/SFX có giấy phép thương mại rõ ràng và lưu bằng chứng (nguồn, điều khoản, ngày). Nhạc "miễn phí" trên mạng thường không đủ để đăng quảng cáo; nền tảng có thể gỡ video do khiếu nại bản quyền.
