# Motion Design v2 — nghiên cứu và quyết định thiết kế

Khảo sát ngày 14/10/2026, nguồn https://github.com/yihui-dev/awesome-opus5-5-videos,
commit `92aee2f586ac0715cb3cbcb6384834f98a33383d`.

## Phạm vi và giới hạn

Đã lập chỉ mục toàn bộ 703 mục trong data/videos.json: 369 motion, 116 explainer,
117 cảnh 3D, 101 interactive. Có 684 văn bản prompt khác nhau, 356 prompt motion khác nhau;
207 mục được nguồn đánh dấu prompt_partial. Vì vậy không gọi đây là hơn 850 kịch bản hoàn chỉnh.
Đã đọc sâu 12 prompt thuộc nhiều hướng thiết kế. Đã mở ba cặp clip original/remake trên Skillry,
phát clip, tải ba original và kiểm tra contact sheet các mốc 2 giây. Không xem hết 703 video,
không đánh đồng bản remake với output gốc, không xác minh độc lập model tác giả sử dụng.
Tên Opus 5.5 là cách bộ sưu tập tự mô tả; bản nâng cấp chuyển kỹ thuật thiết kế vào pipeline,
không thay model hoặc đảm bảo tái tạo năng lực của một model cụ thể.

## Những gì quan sát trực tiếp

- @twoclipping: container chuyển từ điều khiển nhỏ thành player, slider, tabs, chart và search.
  Điểm neo trung tâm được giữ; khoảng trống lớn, icon đơn giản, chữ có timing riêng.
- @heyiamnick: cùng hình học đi từ nét giấy sang bản vẽ và light-line. Texture nằm trong hình,
  nét ẩn của khối có dashed line; bar chart thành vật thể có chiều sâu. HUD hợp phong cách này.
- @brainextends: artwork và player nối các shot thay đổi. Chữ tiết chế, artwork là chủ thể.
  Gradient và hold cuối được dùng có lý do: không thể cấm chúng cho toàn bộ bộ sưu tập.

## Bảy nguyên tắc chuyển thành hành vi của dự án

1. Thiết kế chuỗi trạng thái và một hero có danh tính. Handoff gồm silhouette, anchor, màu,
   kích thước và quan hệ nội dung. Entry cảnh kế lấy đúng exit cảnh trước.
2. Choreography cụ thể trước khi viết code: thứ tự entry → diễn giải → reveal → morph → handoff.
   VO là đồng hồ chính của video có lời; beat nhạc cho điểm nhấn được chọn.
3. Motion có điểm kết thúc xác định. Spring analytic, không state tích phân; normalized spring
   chạm đích đúng duration. Anticipation và thời lượng motion là hai thông số khác nhau.
4. Typography xây bố cục. Chữ cũ ra trước chữ mới vào cùng slot; mask và khoảng trống tạo nhịp.
5. Art direction có vật liệu. Clean UI, editorial type, pencil, blueprint, scanline có quy tắc riêng.
   Không ép HUD/texture/gradient vào mọi phim.
6. Mỗi hiệu ứng phải giúp người xem hiểu điều gì. Camera khóa là lựa chọn hợp lệ; không quota
   nổ hạt, whoosh, shake, boom, pulse hoặc idle. Khoảng nghỉ có chủ đích được phép.
7. Chất lượng xuất cần chứng cứ: seek ngược, frame từng beat, triplet ranh giới, kiểm tra FPS thật,
   font/khung chữ và âm thanh sau mux. Model không thể tự chứng minh mỹ thuật chỉ bằng một prompt.

## Nguồn đọc sâu

Các liên kết sau trỏ tới prompt gốc; tóm tắt là phân tích của bản nâng cấp, không chép prompt nguyên văn.

| Tác giả / mục | Điều học được | Đã xem clip |
|---|---|---|
| [twoclipping-402193](https://skillry.dev/ai-videos/opus-5-5/twoclipping-402193) | Container morph, content timing, trực tiếp click/drag | Có |
| [heyiamnick-119558](https://skillry.dev/ai-videos/opus-5-5/heyiamnick-119558) | Một nét xuyên suốt ba vật liệu, wireframe, hatch | Có |
| [brainextends-606193](https://skillry.dev/ai-videos/opus-5-5/brainextends-606193) | Artwork nhất quán, player nối shot, chữ tiết chế | Có |
| [howdevelop-733090](https://skillry.dev/ai-videos/opus-5-5/howdevelop-733090) | Hình minh họa cơ chế sản phẩm, không slide liệt kê | Chỉ prompt |
| [verbove-268381](https://skillry.dev/ai-videos/opus-5-5/verbove-268381) | UI có dữ liệu thật, morph đúng cùng container | Chỉ prompt |
| [songkeys-384673](https://skillry.dev/ai-videos/opus-5-5/songkeys-384673) | Kể chuyện bằng hình, ít lời giải thích | Chỉ prompt |
| [twoclipping-551116](https://skillry.dev/ai-videos/opus-5-5/twoclipping-551116) | Poster film, khác biệt motion liên tục và beat snapping | Chỉ prompt |
| [twoclipping-747965](https://skillry.dev/ai-videos/opus-5-5/twoclipping-747965) | Iris thay zoom vào điểm nhỏ, state table để retime | Chỉ prompt |
| [gdgtify-929495](https://skillry.dev/ai-videos/opus-5-5/gdgtify-929495) | Typography tạo kiến trúc cho thông điệp | Chỉ prompt |
| [techhalla-498547](https://skillry.dev/ai-videos/opus-5-5/techhalla-498547) | Mask bắt nguồn từ chữ cũ, loại hiệu ứng tùy art direction | Chỉ prompt |
| [notdwd-998633](https://skillry.dev/ai-videos/opus-5-5/notdwd-998633) | Một hero nhận diện, caption gắn timestamp | Chỉ prompt |
| [gdgtify-393073](https://skillry.dev/ai-videos/opus-5-5/gdgtify-393073) | Chuyển động diễn tả phép toán, không trang trí cho lời | Chỉ prompt |

Chỉ mục toàn bộ liên kết và hash prompt ở `references/opus-gallery-index.json`.
Video/nhạc tham chiếu thuộc tác giả, không đóng gói lại trong ZIP.
Demo của dự án là code và nhạc tổng hợp mới, không dùng clip, artwork hay nhạc của tác giả.

## Triển khai

- `src/design.mjs`: normalize vật liệu/camera và continuity plan theo timeline TTS thật.
- `src/prompts.mjs`, `src/prompts/codegen-craft.md`: kế hoạch và ngữ pháp thiết kế v2 được nạp thực sự.
- `src/timeline.mjs`: header chứa handoff toàn video, mọi cụm code dùng cùng dữ liệu.
- `web/runtime.js`: analytic spring, path morph, ink, masks, SVG Path2D và chiếu 3D.
- Renderer tắt wipe/HUD mặc định cho v2; project cũ hoặc fixture khai version 1 vẫn xem được.
- UI: 30/60 fps và temporal sampling. FPS export thay đồng hồ lấy frame, không chỉ số frame.
- `scripts/design-inspect.mjs`: evidence sheet và repeatability, không gọi model.

Đây vẫn là Canvas 2D + WebAudio, không thêm Three.js/GLSL hoặc backend tạo ảnh/video AI.
Giả lập khối 3D dùng phép chiếu đỉnh và cạnh; không hứa vật liệu photorealistic.
Kiểm thử model thật không thực hiện vì ZIP không có API key và không được dùng credential của bạn.
QA máy kiểm tra kỹ thuật; bạn vẫn cần duyệt bố cục và chuyển động do model thực tế tạo.

Tài liệu FFmpeg dùng để sửa chuẩn hóa âm lượng hai pass:
https://ffmpeg.org/ffmpeg-filters.html#loudnorm
