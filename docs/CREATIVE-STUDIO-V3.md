# Creative Studio v3 — kiến trúc và kiểm chứng

## Vấn đề trong bản cung cấp

`src/prompts.mjs` buộc Canvas 2D, chọn style_id từ thư viện, mở hook và kết CTA; tool build_video có enum
12 style rồi tự pin từ keyword. normalizeStoryboard bỏ style ngoài bảng và chỉ giữ vài trường, bắt mọi
cảnh có lời. M.project3D chỉ là phép chiếu Canvas; không có Three.js hay GSAP dependency.
Mẫu quán cà phê yêu cầu 15s nhưng xuất 16.875s do làm tròn cảnh theo bar. Code tự thêm “giảm 30%”,
“cách bạn 2 phút” và giờ mở cửa không xuất hiện trong storyboard. Việc đổi màu sang Cyberpunk không
đổi kiến trúc hay loại kịch bản.

## Luồng mới

Brief + hội thoại → creative brief (intent/audience/genre/narrative/concepts/facts/unknowns) → phân cảnh
với render_plan → TTS nếu có lời → timeline tự do theo frame và độ dài lời thật → code theo cụm →
prepare asset → GSAP seek → WebGL/SVG/image/Canvas layers → captions → validation/critic → MP4.
Creative brief ở cùng lượt storyboard để không tăng một lượt gọi model chỉ để chọn preset.

Genre/narrative/style_id/style_name/direction tự do. Một shot hoặc nhiều shot, ít lời hoặc không lời,
CTA/loop/cảm xúc/kết luận tùy mục đích. Engine enum chỉ xác định capability. Legacy storyboard không
có creative vẫn đi timeline theo bar để project cũ chạy được.

## Runtime

- Real Three.js core và GSAP được bundle bằng esbuild, pin bằng package-lock, chạy offline lúc render.
- Player tạo Studio riêng; V.object cache rig, V.seek cache GSAP timeline paused và seek bằng t.
- V.render3D dùng một WebGLRenderer chia sẻ các layer, alpha/preserveDrawingBuffer, color space sRGB.
- V.shader dùng ShaderMaterial; lỗi GLSL compile được báo. Thời gian uniform lấy từ t.
- setup(V) và setupN(V) preload SVG/ảnh trước frame đầu. SVG kiểm tra markup và tài nguyên ngoài.
- Composite Canvas dùng chung cho live preview, validator, temporal sampling và encode FFmpeg.
- Player unload dọn timelines, geometry, material, texture và WebGL context.

## Timing

V3 không làm tròn shot lên bar. Minimum của shot bảo vệ lead + gap + TTS + tail, căn theo frame.
Phần thời gian còn lại của target được phân bổ theo dur dự kiến bằng fractional remainders.
Không cắt/speed-up lời. Khi lời tối thiểu vượt target, duration tăng và cổng drift yêu cầu sửa nội dung.
Cảnh không thoại có minimum một frame, có thời lượng theo kế hoạch và không gọi TTS.

## QA

Static JS + render thực + kiểm tra chữ của pipeline cũ; bổ sung kiểm tra actual engine usage theo từng
shot từ draw/seek thật. Khai Three.js nhưng không gọi render3D không đạt. Revision WebGL và GSAP,
timeline/asset count, engine usage được ghi trong meta.validation.studio. Critic nhận creative brief
và facts để chấm đúng genre, kiểm tra chữ/số tự thêm. Critic vẫn là diagnostic, không chứng minh nội dung
đã fact-check độc lập. Không thể tự động chứng minh một video có ý tưởng “đột phá”.

## Hạn chế

Chưa preload addon loader/postprocess, WebGPU, mô hình 3D ngoài hay dynamic SVG markup từng frame.
SVG asset phải tĩnh, choreography dùng transform/clip. Generated code phải tránh state phụ thuộc frame,
callback GSAP và animation loop riêng. Chất lượng hình/kịch bản vẫn phụ thuộc model/provider và brief.
Các demo là code viết tay để chứng minh runtime; chúng không chứng minh chất lượng generation API thật.
