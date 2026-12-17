# Motion Agent Creative Studio v3 — cài và chạy trên Windows

Bản này đổi cả tư duy kịch bản lẫn cách dựng hình. Art direction là mô tả tự do; không còn tự khóa
vào 12 style. Công nghệ được chọn theo từng cảnh: Three.js, GLSL, SVG, ảnh local và Canvas; GSAP
điều khiển choreography theo đồng hồ video. Không mặc định hook–problem–solution–CTA.

## 1. Chuẩn bị

- Node.js **22.12 trở lên** (Node 24 cũng được).
- FFmpeg trong PATH. PowerShell: `ffmpeg -version`. Nếu thiếu, cài FFmpeg rồi mở lại terminal.
- Chromium được cài ở bước dưới, hoặc dùng Chrome có sẵn qua `CHROME_PATH`.
- Giải nén vào một thư mục mới, ví dụ `D:\Motion-Agent-v3`. Không đè lên bản đang chạy.

```powershell
cd D:\Motion-Agent-v3
npm ci
npx playwright-core install chromium
npm run build
Copy-Item .env.example .env
npm run demo:studio
npm start
```

Mở **http://localhost:3210**. Trong danh sách có hai demo `creative-cafe` và `creative-dna`.
Demo đã có code và MP4, không cần khóa LLM/TTS để xem hoặc render lại.
Nếu ZIP được giải nén thêm một thư mục ngoài, hãy `cd` vào thư mục có `package.json`.

## 2. Chuyển cấu hình từ bản cũ

Sao chép `.env` của bản đang chạy vào thư mục mới, giữ cấu hình model/router/TTS của bạn.
Chỉ chép các project muốn giữ từ `projects`; không chép `src`, `web`, `node_modules` hay `.cache`.
Sau đó chạy `npm ci` và `npm run build` như trên. Không cần tự cài Three.js/GSAP riêng.
Các thư viện được bundle local trong `assets/vendor`, không tải CDN lúc render.

Trong `.env`, cấu hình endpoint tương thích OpenAI và model ID thật của dịch vụ bạn đang dùng:

```dotenv
NINEROUTER_URL=http://localhost:20128
NINEROUTER_KEY=YOUR_KEY
LLM_MODEL=YOUR_STORYBOARD_MODEL_ID
LLM_CHAT_MODEL=YOUR_CHAT_MODEL_ID
LLM_CODE_MODEL=YOUR_CODE_MODEL_ID
LLM_CRITIC_MODEL=YOUR_VISION_MODEL_ID
TTS_URL=YOUR_TTS_ENDPOINT
TTS_KEY=YOUR_TTS_KEY
```

`LLM_CODE_MODEL` viết geometry, shader và GSAP: chất lượng code phụ thuộc model này.
Bỏ trống các model theo pha để dùng `LLM_MODEL`. Video không thoại bỏ TTS; video có lời vẫn cần
TTS được cấu hình như bản cũ. Các dấu `YOUR_...` chỉ là chỗ để bạn thay, không phải giá trị chạy được.

## 3. Tạo video mới

Tạo **project mới** để dùng pipeline kịch bản v3. Sửa project cũ chỉ giữ timeline/kịch bản cũ;
muốn đổi cách kể thì yêu cầu viết lại kịch bản hoặc tạo project mới.

Brief nên chứa chủ đề, người xem, mục tiêu/cảm xúc, thời lượng, điều đã biết và kỹ thuật nếu cần.
Không phải chọn một style trong menu. Ví dụ:

> Làm phim thương hiệu cà phê 15 giây cho dân văn phòng, gợi một khoảng nghỉ giữa ngày.
> Tự đề xuất concept mỹ thuật hợp nội dung; dùng Three.js thật để tạo ly gốm có ánh sáng và
> camera, GSAP cho choreography. Ít lời hoặc không lời, không ép CTA. Không bịa tên quán,
> địa chỉ, giờ mở cửa hay giảm giá. Tránh card, neon và HUD.

> Giải thích cấu trúc DNA cho học sinh trong 30 giây. Tự thiết kế mạch kể từ cấu trúc đến mối
> quan hệ giữa hai mạch. Dùng Three.js cho xoắn kép, SVG cho sơ đồ phụ, chữ đọc được.
> Không dùng giọng quảng cáo, không kết bằng lời mua hàng.

> Một bài thơ thị giác 20 giây về mưa. Không giọng đọc. Tự sáng tạo mỹ thuật nhẹ, dùng shader
> tạo gợn nước và SVG cho nét mực; có khoảng thở, kết bằng loop, không bắt buộc 3D.

Tab **Kịch bản** hiển thị concept, mạch kể, ngôn ngữ mỹ thuật và engine của từng cảnh.
Validator kiểm tra actual render của các engine đã khai; không chấp nhận chỉ ghi chữ “Three.js”.

## 4. Render demo / kiểm thử

```powershell
node bin/motion-agent.mjs check creative-cafe
node bin/motion-agent.mjs render creative-cafe --size 1280x720
node bin/motion-agent.mjs render creative-dna --size 1280x720
npm run test:studio
```

Video nằm trong `projects\<id>\out.mp4`. Hình mượt hơn: `--fps 60 --samples 2`, đổi lại render chậm hơn.
Các demo được viết để minh họa khả năng runtime, không phải template gửi cho model để sao chép.

## 5. Khi lỗi

- Không mở được Chromium: chạy lệnh cài Chromium ở trên, hoặc đặt `CHROME_PATH` đến Chrome thật.
- `ffmpeg` không nhận: đặt `FFMPEG_PATH=C:/.../ffmpeg.exe` trong `.env`.
- Thiếu Studio runtime: chạy `npm run build` và khởi động lại.
- Chưa có ảnh: cung cấp ảnh và đặt trong thư mục project; không để model bịa tên asset.
- Shader lỗi: báo lỗi compile để model sửa; runtime không lặng lẽ đổi thành Canvas giả 3D.
- Lời TTS vượt thời lượng: cắt/viết lại lời hoặc tăng thời lượng; hệ thống không cắt mất đuôi lời.

## Phạm vi thực tế

Có core Three.js (mesh, instancing, material, light, camera), GSAP timeline, GLSL, SVG tĩnh được decode
rồi animate layer, ảnh local, Canvas/WebAudio. Chưa tích hợp sẵn loader GLTF/FBX, addon postprocessing,
WebGPU hay editor Blender. Final canvas ghép layer để xuất video; geometry/ánh sáng vẫn do WebGL dựng.
SVG không được thay markup mỗi frame; dùng layer/clip hoặc geometry/shader cho morph động phức tạp.

Demo và engine đã được kiểm thử local. Chưa chạy generation bằng model/API thật của bạn vì phiên này
không có cấu hình đó. Pipeline mở khả năng sáng tạo, không bảo đảm mọi model tự tạo được video đẹp
ngay lần đầu; hãy đánh giá actual frame và phản hồi để chỉnh concept/code.
