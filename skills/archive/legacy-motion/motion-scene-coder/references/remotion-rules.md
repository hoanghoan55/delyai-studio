# Quy tắc Remotion cho cảnh tái lập

Mục lục: [Mô hình](#mô-hình) · [API đã dùng và kiểm tra](#api-đã-dùng-và-kiểm-tra) · [Điều cấm](#điều-cấm) · [Font](#font) · [Âm thanh](#âm-thanh) · [Phương tiện](#phương-tiện) · [Hiệu năng](#hiệu-năng) · [Chuyển cảnh chồng lấn](#chuyển-cảnh-chồng-lấn)

## Mô hình

Remotion render mỗi khung hình **độc lập** bằng cách đặt `useCurrentFrame()` rồi chụp. Do đó cảnh phải là *hàm thuần của (frame, props)*: cùng khung → cùng hình. Mọi thứ khác (state, timer, CSS animation, đồng hồ hệ thống) sẽ lệch giữa các lần render hoặc giữa các khung.

## API đã dùng và kiểm tra

Những API dưới đây xuất hiện trong recipe và đã qua type-check (Remotion 4.0.533):
`useCurrentFrame`, `useVideoConfig` (`width, height, fps, durationInFrames`), `interpolate(frame, in, out, {extrapolateLeft, extrapolateRight, easing})`, `spring({frame, fps, config:{damping, stiffness, mass}})`, `Easing.out/inOut(Easing.cubic)`, `AbsoluteFill`, `Sequence({from, durationInFrames, name})`, `Audio({src, volume (số hoặc hàm của frame), loop})`, `staticFile`, `random(seed)`, `Img`, `Composition({id, component, width, height, fps, durationInFrames, defaultProps, calculateMetadata})`, `@remotion/google-fonts/<Font>` (`loadFont(style, {weights, subsets})` → `{fontFamily}`), `@remotion/captions` (`Caption`, `createTikTokStyleCaptions`), `@remotion/transitions` (`TransitionSeries`, `linearTiming`, presentations `fade/slide/wipe`).
Có trong gói nhưng chưa dùng trong recipe (đọc tài liệu chính thức trước khi dựa vào): `OffthreadVideo`, `Series`, `Loop`, các presentation khác (`flip`, `clockWipe`, `iris`, …), `@remotion/media-utils`.

## Điều cấm

| Cấm | Vì sao | Thay bằng |
|---|---|---|
| CSS `transition`, `animation`, `@keyframes` | chạy theo đồng hồ thật, không theo khung | `interpolate`/`spring` |
| `Math.random()` | mỗi khung khác nhau | `random('seed')` |
| `Date.now()`, `new Date()` (trong hiển thị động) | không tái lập | frame / props |
| `setTimeout`, `setInterval`, `requestAnimationFrame` | không đồng bộ khung | frame |
| `framer-motion`, `react-spring`, `gsap` trong cảnh Remotion | hoạt ảnh theo đồng hồ | `spring()` của remotion (GSAP chỉ cho HyperFrames) |
| `useState` + `useEffect` điều khiển hoạt ảnh | không tái lập | suy ra từ frame |
| `<img>`, `<video>` thô | không đợi tải xong trước khi chụp | `<Img>`, `<OffthreadVideo>` |
| `toLocaleString()` không locale | khác nhau theo môi trường | `toLocaleString('vi-VN', …)` |
| `fetch`/storage trong cảnh | khó tái lập, lỗi mạng khi render | truyền dữ liệu qua `inputProps`/`calculateMetadata` |

`scripts/lint_scene.py` bắt phần lớn các mẫu này.

## Font

- Nạp ở **module scope** (`withFonts('glass-dark')` trong `Video.tsx`) để Remotion đợi font trước khi chụp.
- Subset phải gồm `'vietnamese'` (và `'latin'`, `'latin-ext'`). Font không có subset Việt sẽ làm mất dấu — xem danh sách đã kiểm tra ở `motion-visual-director/references/design-languages.md`.
- Tải font cần mạng khi render lần đầu; render server nên có mạng tới nguồn font hoặc dùng font cục bộ.

## Âm thanh

- Giọng: `<Sequence from={Math.round(narration.start_s*fps)}><Audio src={staticFile('vo/s1.wav')}/></Sequence>` (đã dùng trong `Video.tsx`).
- SFX: mỗi cue là một `<Sequence>` + `<Audio volume={dbToLinear(gain_db)}/>`.
- Nhạc: `volume` là hàm của frame → ducking bằng `duckVolume(frame, voiceWindows)`.
- Master loudness chuẩn hoá ngoài Remotion bằng `motion-audio-director/scripts/mix_master.py` nếu cần −14 LUFS chính xác; mix trong Remotion chỉ là gần đúng.

## Phương tiện

Ảnh/video/âm thanh để trong `public/`, gọi bằng `staticFile()`. Tải trước (không dùng URL ngoài lúc render). Ảnh lớn: nén/đổi kích thước trước; `Img` đợi tải xong.

## Hiệu năng

`backdropFilter`/`filter: blur` lớn ở nhiều phần tử đồng thời làm render chậm rõ rệt; giữ ≤ vài thẻ kính mỗi khung. Giữ DOM nhỏ; tránh SVG hàng nghìn phần tử; không tạo lại mảng lớn mỗi khung (dùng `useMemo`).

## Chuyển cảnh chồng lấn

`TransitionSeries` làm tổng thời lượng = Σ(Sequence) − Σ(Transition). `timeline.json` từ `cue_sheet.py` **không tính chồng lấn**: nếu dùng `TransitionSeries`, cộng lại phần chồng lấn vào `durationInFrames` của composition và dời mốc âm thanh các cảnh sau, hoặc dùng wipe tự vẽ trong `SceneShell` (không chồng lấn — cách mà recipe mặc định dùng, qua mờ vào/ra ngắn).
