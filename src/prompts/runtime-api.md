# Canvas/WebAudio compatibility API — v3 dùng studio-api.md cho layer/GSAP

# MotionRuntime — hợp đồng giữa file project và runtime

File project là **một file JavaScript** chạy trong trình duyệt (Canvas 2D + WebAudio). Runtime nạp nó, vẽ từng khung hình theo thời gian `t`, và render âm thanh từ `score(K)`. Preview và video xuất ra dùng chung một runtime nên giống hệt nhau.

## 1. Cấu trúc file

```
/* PROJECT, SS, VO đã được hệ thống khai báo SẴN ở đầu file — KHÔNG tự khai báo lại */
const INK=..., SAND=..., ...            // bảng màu
function s1(t){...}  function s2(t){...}   // mỗi cảnh một hàm vẽ, t = giây TÍNH TỪ ĐẦU CẢNH
const SCENES=[{dur,hud,wipe,draw}, ...];   // dur = đúng số giây đã cho cho từng cảnh
function score(K){...}                  // nhạc nền + SFX, thời gian = giây TUYỆT ĐỐI của video
```

- `PROJECT = {title, hud, font, weights, bpm, dur, fps}`; `SS[i]` = giây bắt đầu cảnh i; `VO[i] = {t, d, x, s}` = câu thoại thứ i (giây bắt đầu tuyệt đối, độ dài, lời, chỉ số cảnh).
- `SCENES[i] = {dur, hud, wipe, draw}`
  - `dur`: đúng bằng độ dài cảnh đã cho (tổng phải bằng `PROJECT.dur`).
  - `hud`: màu chữ HUD (tiêu đề nhỏ + số cảnh + thanh tiến độ ở mép trên, **runtime tự vẽ**) — chọn màu đọc được trên nền cảnh.
  - `wipe`: màu tấm chắn chuyển cảnh khi RỜI cảnh này (runtime tự vẽ, 0.15 s phủ trước ranh giới + 0.15 s mở sau ranh giới). Đừng tự vẽ HUD/wipe.
  - `draw(t)`: hàm **thuần** theo `t`. Phải phủ kín canvas (bắt đầu bằng `bg(màu)`).
- Thời gian tuyệt đối của cảnh i: `T = t + SS[i]` (dùng khi cần bám thời điểm VO trong code hình).

## 2. Biến/hàm có sẵn (đừng khai báo lại trừ khi cần bản riêng)

Kích thước (đơn vị tương đối — **không bao giờ dùng px cứng**):
`ctx` (CanvasRenderingContext2D), `W`, `H`, `S=min(W,H)`, `U=S/100` (≈10.8 px ở 1080p). Chữ nhỏ nhất nên ≥ `U*2.2`. Lề an toàn = `PROJECT.safe` (ngang `side`, trên `top`, dưới `bottom`) — cùng con số mà bốn khuôn mẫu vẽ sẵn tự kẹp vào.
Vùng an toàn chữ (validator ĐO ĐIỂM ẢNH thật, không đoán): dải phụ đề runtime nằm ngay trên `PROJECT.captions.y` (= `1 − PROJECT.safe.bottom − .02`), nên nó KHÁC nhau theo định dạng — khung ngang ~`.90`, khung vuông ~`.84`, khung dọc ~`.78`. Bốn lỗi bị bắt: `CẮT CỤT` (đứng yên vượt mép ≥ 8px — chữ bay vào/ra mép thì không sao), `ĐÈ NHAU` (vết mực hai nhãn trùng nhau), `bị dải phụ đề che`, `CHỮ BỊ UI CHE` (nhãn ĐỨNG YÊN ≥0.75 s mà ≥25% hộp chữ rơi vào `PROJECT.ui` — vùng app thật sự vẽ đè lên video, khác với lề thiết kế `PROJECT.safe`; khung dọc có cả bốn phía, khung ngang chỉ có đáy). Warn nào cũng kèm toạ độ + số dòng.

Toán/thời gian:
- `clamp(v,a=0,b=1)`, `lerp(a,b,p)`, `TAU`
- `seg(t,start,dur)` → tiến độ 0..1 của đoạn [start, start+dur]. **Công cụ chính để dựng animation.**
- `E.lin|in|out|io|expo|sine|back|elastic|bounce(p)` p∈[0,1]. `E.back` / `E.elastic` vọt quá 1 rồi về 1 (dùng cho "pop"); `E.out`, `E.expo` cho trượt vào; `E.io` cho chuyển động qua lại.
- `zs(p)` = `max(p,.001)` — scale an toàn: `ctx.scale(zs(p),zs(p))`.
- `rnd(seed)` → hàm random có seed (xác định). **Cấm `Math.random`.**
- `mkPal([màu...])`.

Vẽ:
- `bg(màu)` tô kín nền.
- `rr(x,y,w,h,r)` bắt đầu path hình chữ nhật bo góc — sau đó tự gọi `ctx.fill()` / `ctx.stroke()` / `ctx.clip()`.
- `fnt(cỡ, độ đậm)` chuỗi font; `txt(chuỗi,x,y,cỡ,màu,alpha=1,độ đậm=500,căn='center')` vẽ chữ căn giữa dọc (tự save/restore).
- `type(chuỗi,x,y,{size,weight,track,color,alpha,align,baseline})` như `txt` nhưng đặt được **tracking** (`track` tính bằng em: `-.02` cho tiêu đề lớn, `+.08` cho nhãn IN HOA). Thang cỡ/weight/tracking/leading đầy đủ nằm trong phần Tay nghề; `txt`/`fit` vẫn đúng cho chữ thường.
- `fit(chuỗi,cỡ tối đa,bề rộng tối đa,độ đậm)` → cỡ chữ vừa khít (dùng cho mọi chữ có thể dài).
- `lay(chuỗi,cỡ,bề rộng tối đa,(ch,x,i,z)=>{...},độ đậm=900)` rải từng ký tự căn giữa theo W/2; callback nhận ký tự, x giữa ký tự, chỉ số, cỡ chữ thực. Dùng với `L` để làm chữ rơi/nảy/so le.
- `L(ch,x,y,góc xoay,scale,màu,viền|null,alpha=1)` vẽ MỘT ký tự theo cỡ chữ của lần `lay` gần nhất.
- `nfc(s)` chuẩn hóa Unicode NFC — bọc mọi chuỗi tiếng Việt khi tự đo bằng `ctx.measureText`.
- `spark(cx,cy,r,xoay,màu,n=12,độ dày=.16)` tia sao; `pill(nhãn,x,y,cỡ,nền,chữ,tiến độ 0..1,canTrai=false)` nhãn viên thuốc pop-in; `burst(cx,cy,r,tiến độ,màu,n=10)` tia nổ khi 0<p<1.

Khuôn mẫu vẽ sẵn — **dùng thay vì tự viết roundRect/fillRect/measureText**: mỗi khuôn tự kẹp vào vùng an toàn (`PROJECT.safe` trừ dải phụ đề) và tự thu cỡ chữ nên chặn CẮT CỤT / chữ bị phụ đề che ngay từ nguồn; đo trên 58 build, chỗ tự viết sinh 55 lỗi cú pháp + 23 lần NaN.
- `card({x,y,w,h,p,title,body,accent,fill,edge,ink,size})` thẻ nội dung (tiêu đề + các dòng tự xuống dòng); trả về hộp THẬT đã kẹp → thẻ sau đặt ở `hộp.y + hộp.h + lề`.
- `stat({v,p,unit,label,x,y,size,col})` số ĐẾM LÊN theo `p`, số + đơn vị chung MỘT nhãn (hai nhãn số rời nhau là cách phổ biến nhất để bị ĐÈ NHAU), phân tách hàng nghìn kiểu Việt.
- `bars({data,max,x,y,w,h,p,col,unit})` biểu đồ cột: `data` = `[số]` hoặc `[{v,label}]`, cột mọc so le theo `p`, giá trị và nhãn TỰ THU cho vừa ô của từng cột.
- `code({lines,x,y,w,h,p,title,hi,col})` thẻ code/terminal: các dòng monospace dùng CHUNG một cỡ theo dòng dài nhất (không tràn mép), hiện dần theo ký tự.
- `wrap(chuỗi,maxW,cỡ,độ đậm)` → mảng dòng vừa bề rộng (khi tự dàn chữ ngoài `card`).
Khuôn KHÔNG thay `cam()` — vẫn bọc phần vẽ của cảnh vào `cam`. Validator đếm số cảnh dùng khuôn và báo khi cả video không cảnh nào dùng mà code tự viết ≥8 hộp bo góc.

Font: `PROJECT.font` đã được nạp; `txt/lay/pill` tự dùng. Nếu tự đặt `ctx.font` hãy dùng `fnt(cỡ,độ đậm)`.

Camera điện ảnh + trọng lượng cú đập — bọc TOÀN BỘ phần vẽ của cảnh vào `cam`:
- `cam(t, keys, draw, opts)`; `keys=[{t, x?, y?, zoom?, rot?, ease?}]` với t theo giây **CỤC BỘ** của cảnh, x/y theo **U** (% cạnh ngắn: `x:-8` = trôi 8%), `rot` theo **ĐỘ**, `ease` tên easing (`io` mặc định). `draw()` là callback vẽ cảnh.
- `opts.handheld` — mặc định **KHÔNG truyền** (để camera trượt mượt trên ray/tripod, giữ chữ, thẻ và biểu đồ đứng vững sắc nét). Chỉ truyền `{amp:.04, freq:.35}` cho thể loại điều tra hiện trường / phóng sự gai góc (`investigative`); **CẤM dùng `handheld`** cho explainer, tutorial, SaaS/product_launch, bản tin, review KOC, thương hiệu cao cấp, tản văn.
- `opts.hits = [[giâyCụcBộ, level 1..5, {cx, cy, color?, rMax?, warm?, cool?, spark?, axis?:[x,y]}]]` — **một phần tử = trọn một cú đập**: runtime tự làm đủ 6 lớp từ khuỵu anticipation tới vignette (bảng + thông số từng lớp: tay nghề §2). Đừng tự viết lại các lớp đó.
  - `cx/cy/rMax` chấp cả hai hệ: phân số (`cx:.5`, `rMax:.62`) lẫn pixel (`cx:W*.5`, `rMax:U*42`) — runtime tự nhận, >1.5 là pixel.
  - **Truyền `color` = màu nhấn của cảnh**: mặc định trắng, mà trắng trên nền giấy sáng thì gần như không thấy (đã soi khung hình thật).
- `level` 1..5 (bảng thang level ở tay nghề §2; 5 = đỉnh duy nhất). Biên độ theo % cạnh ngắn nên khung ngang/dọc cảm giác như nhau.
- Thứ tự cộng dồn: camera chính → handheld → shake → punch zoom.
- **Nền không bao giờ hở viền — `cam()` tự lo (overscan + clamp):** `zoom < 1` bị kẹp về 1, mỗi khung phóng
  thêm 6% dự phòng, xoay bao nhiêu phóng thêm bấy nhiêu, và pan bị kẹp trong phần thừa tính theo **trục nghiêng
  của camera** (muốn trượt xa phải zoom sâu hơn).
  Đừng tự viết `translate/scale` để né — validator quét 4 mép và báo `HỞ NỀN ở mép …, N px`.
- `cam(...)` và `R.cam(...)` như nhau (tự tham chiếu). **Đừng đặt tên biến là `R`** (`const R = ...` trong hàm cảnh): nó CHE mất runtime trong phạm vi đó và mọi `R.txt`/`R.cam` phía sau nổ "Cannot access 'R' before initialization" — dùng `rad`, `r0`. Validator đếm số cảnh gọi `cam`, đếm cú đập theo level (ngân sách nhấn), flash ≤3/giây và nối tiếng–hình (xem tay nghề §2).

Đồng hồ vần (chữ bật ĐÚNG LÚC được đọc, không dán cả câu):
- `R.ns(i)` → số vần của câu VO thứ i (tiếng Việt: "không thể" = 2).
- `R.st(i,k)` → giây CỤC BỘ của cảnh chứa câu i, tại lúc vần thứ k (0-based) bắt đầu.
- `R.sp(i,f)` → giây cục bộ ở phân đoạn f∈[0,1] của câu. Đồng hồ thật lấy từ nhận dạng lại WAV; nếu project không có đồng hồ thật thì nội suy đều — ba hàm luôn trả số dùng được.
- Dùng khi chữ trên màn hình (`on`) dài hơn một vần: cho từng NHÓM chữ j trong n nhóm,
  `const a = R.sp(i, j/n); const p = E.back(seg(t, a, .35));` → nhóm j pop đúng lúc giọng đọc tới đó.
  SFX `tick`/`pop` trong `score` đặt tại giây TUYỆT ĐỐI `SS[VO[i].s] + R.sp(i, (j+.5)/n)` để khớp đúng lúc đó.
- Vần nhấn mạnh nhất của câu thường là vần mang con số hoặc từ phủ định — đọc `SS`/`VO` để đoán, đừng máy móc đều tay.
- `R.` là tự tham chiếu hợp lệ trong code project (runtime nhét scope bằng `with(R)`), viết `R.sp(i,f)` hay `sp(i,f)` đều chạy.
- Validator đếm số **cảnh** chạm đồng hồ: dưới một nửa số cảnh có `R.ns/R.st/R.sp` là bị cảnh báo (warn, không chặn render).

Nhịp nhạc cho hình (cách dùng chi tiết: tay nghề §1c):
- `R.pulse(k=4)` → 1 ngay tại **mỗi phách** = ~2,13 cú/giây ở 128 bpm. `R.downPulse(k=3)` → rơi ở **đầu ô nhịp** (4 phách một cú = ~0,53 Hz): thưa gấp 4 mà vẫn trúng nhạc, **đây là API nhịp tùy chọn**; Motion Design v2 không bắt buộc pulse trong bất kỳ cảnh nào.
- `R.beatPhase()` / `R.barPhase()` → vị trí 0..1 trong phách / trong ô nhịp — nền trôi loop-able.
- `R.nextBeat(t, subdiv=1)` → giây CỤC BỘ mà phách kế tiếp rơi tới (subdiv=2 là 1/8 note) — mốc để bắt đầu hiệu ứng SỚM 1–3 frame trước beat.
- `R.bt` = giây mỗi phách (= 60/bpm). `R.now` = giây tuyệt đối của khung hình đang vẽ, `R.sceneStart` = mốc tuyệt đối của cảnh (hiếm khi cần).
- Validator **không** đo độ phủ pulse nữa ("cảnh nào có chạm pulse" — đo kiểu đó sinh ra beat-spam: mọi cảnh nhún mọi beat để qua cổng).
  Nó đo **TẦN SỐ**: `motion.beatCov[<cảnh>] = {kick, bar}` = phần thời lượng cảnh chạy nguồn nhịp nhanh/chậm, báo `Nhịp đập … Hz` khi `kick ≥ 0.6` (cảnh báo, không chặn xuất), và vẫn đo điểm QUÁ TẢI — ngân sách nhấn, khoảng thở, flash, camera bỏ trống.
  Ngân sách nhấn tính THEO GIÂY (công thức + ví dụ 30/90/180 s ở tay nghề §2) — cao trào hiếm theo TỈ LỆ, không theo số tuyệt đối.

/** Envelope RMS của GIỌNG ĐỌC, 0..1 tại giây TUYỆT ĐỐI (`energy.json` dựng từ WAV lời bình; thiếu file → trả 0).
    `R.pulse` là nhịp nhạc, đây là nhịp LỜI: giọng lên thì hình nở, lặng thì lắng. Hệ số nhỏ thôi (.03–.08). */
R.energy(t)   // 0..1 — const e = R.energy(R.now); scale = 1 + e*.05
R.voiced(t)   // mức lời > .12 — gate bật/tắt theo lúc đang nói

/** Nhịp nhạc THẬT đã phân tích từ nhạc nền tải lên hoặc nhạc nền có sẵn trong giọng đọc tải lên (`music-rhythm.json`).
    GỌI KHÔNG THAM SỐ để mặc định dùng giây tuyệt đối R.now (TUYỆT ĐỐI KHÔNG truyền `t` cục bộ của cảnh cho V.bgmBeat/V.bgmDrop/V.bgmBass). */
V.bgmBeat(t=R.now, decay=4)    // 0..1 — xung nhịp theo tiếng trống/beat thật của bài nhạc
V.bgmBar(t=R.now, decay=3)     // 0..1 — xung đầu ô nhịp (4 phách) thật
V.bgmBass(t=R.now)             // 0..1 — độ đập sub-bass/kick 20 Hz thật (mượt, không gắt)
V.bgmEnergy(t=R.now)           // 0..1 — năng lượng nhạc nền theo thời gian thực
V.bgmDrop(t=R.now, dur=0.65)   // 0..1 — phát sáng/nảy mạnh ngay các điểm DROP thật của nhạc
V.bgmHit(t=R.now, dur=0.35)    // 0..1 — xung tại các điểm nhấn nhịp mạnh (kick/snare nhấn)
R.bgmNextBeat(t)               // giây CỤC BỘ của phách thật tiếp theo trong cảnh (để đặt anticipation)

## 3. Phụ đề — runtime tự vẽ, KHÔNG tự viết

Phụ đề theo VO là **lớp runtime** (câu đang đọc, pill nền tối dưới khung, vẽ NGOÀI mọi camera — `PROJECT.captions` do header hệ thống bật). KHÔNG định nghĩa `cap`/`caption`/`sub` hay tự vẽ phụ đề trong project — sẽ bị ĐÚP hai lớp chữ.

## 4. Âm thanh: `score(K)`

Mọi thời gian là **giây tuyệt đối** của video. `K.BT` = 60/bpm (một phách), `K.BAR`=4·BT, `K.bpm`, `K.dur`, `K.mtof(midi)`.

Hai bus riêng — đừng coi chúng như một:
- **Giường nhạc**: `K.kick K.hat K.clap K.crash K.bass K.pluck K.stab`. Khi có lời, bus này bị giảm mạnh VÀ cắt bớt 2.5 kHz để giọng lọt qua.
- **SFX điểm nhấn**: `K.whoosh K.boom K.punch K.riser K.pop K.shimmer K.glitch K.drop K.blip`. Chỉ giảm ~−6 dB khi có lời, KHÔNG bị nuốt theo giường nhạc — nên đừng tăng `vol` của SFX để "gánh" nữa.
- `K.osc`/`K.nz` tự chế mặc định ra bus nhạc; muốn vào bus SFX thì truyền `dest = K.BUS.sfx`.
- Mỗi lần gọi preset được ghi vào `projects/<id>/cues.json`; validator đọc nó và báo nếu một beat dồn >3 SFX nổi, hoặc 25% cuối video không có sự kiện nào.
Envelope chung: attack tuyến tính lên `vol` trong `atk` → giảm mũ xuống 20% trong `dec` → tắt dần về 0 trong `rel`.

| Hàm | Ý nghĩa |
|---|---|
| `K.osc(type,f0,f1,t,atk,dec,vol,rel=.08,lp=0)` | oscillator `'sine'|'triangle'|'sawtooth'|'square'`, tần số trượt mũ f0→f1 trong atk+dec, lowpass `lp` Hz (0 = tắt). Riser: `osc('sawtooth',300,1500,t,.9,.1,.05,.4,2200)`. Thud: `osc('sine',230,70,t,.002,.13,.45)` |
| `K.nz(t,atk,dec,filter,f0,f1,vol,Q=1,rel=.05)` | nhiễu trắng qua biquad `'lowpass'|'highpass'|'bandpass'`, tần số cắt trượt f0→f1. Tick: `nz(t,.001,.018,'bandpass',3800,3800,.05,3)` |
| `K.kick(t,vol=1)` `K.hat(t,vol=.1)` `K.clap(t,vol=.5)` `K.crash(t,vol=.3)` | trống |
| `K.bass(t,freq,dur,vol=.4)` | bass sub+saw |
| `K.pluck(t,freq,vol=.1)` | nốt pluck sáng, tắt nhanh (arp, giai điệu) |
| `K.stab(t,dur,vol=.08,notes?)` | hợp âm pad/stab (mặc định vòng Am–F–C–G theo bar; truyền `notes` = mảng Hz để đổi) |
| `K.blip(t,freq,vol=.1,dur=.2)` | chuông/ping ngắn — hợp với pentatonic |
| `K.boom(t,dur=1,vol=1)` | va đập trầm — CHỈ cú hình level ≥4 + chốt cuối, không đặt ở mọi ranh giới (cổng "Tiếng bùm ở mọi mở cảnh") |
| `K.whoosh(t,dur=.45,vol=.16)` | hơi gió quét 180→2200 Hz, đỉnh ở cuối `dur` rồi lắng theo đuôi (đặt TRƯỚC khoảnh khắc va đập). Muốn rõ hơn thì kéo `dur` dài ra, ĐỪNG tăng `vol` — trần quét đã hạ 3.8→2.2 kHz vì user báo chói |

**Mix (đợt 3) — ba thứ khiến video nghe như có phòng, không phải hai tiếng chồng nhau:**
- `K.dip(t, ms=.14, db=-7, bus='music'|'sfx')` — **nhường chỗ trước cú đập**: kéo gain xuống `db` trong khoảng `ms` quanh `t`. Validator bắt: mọi cú hình level ≥4 phải có một `K.dip(t - .12)` phía trước (cùng `t` tuyệt đối với `K.boom(t)`).
- `K.space(v)` — độ vang chung của bus SFX (mặc định `.12`, cho phép `0`…`.6`). Công nghệ/khô → `.06`; sử thi, hang đá, khoảng lặng dài → `.3`. Gọi MỘT lần ở đầu `score()`.
- `K.setKey(rootMidi, scale)` — khoá giọng, `scale` ∈ `minor|major|dorian|mixolydian|pentMin|pentMaj`; mặc định `K.setKey(45,'minor')` (Am — đúng vòng hợp âm của `K.stab`).
- `K.qt(freqHz)` — đổi một tần số về bậc gần nhất của khoá. `blip/pop/shimmer/riser` **tự** quantize nên không cần gọi tay; dùng `K.qt` cho `K.osc`/`K.blip` tự chế.

Bộ SFX mở rộng (tự ghép từ osc/nz/blip — đặt tên hằng ở đầu score()):
```js
const pop=(t,f=700,v=.16)=>{K.osc('sine',f*.6,f*1.5,t,.002,.1,v*.8,.2);K.blip(t+.02,f*1.5,v*.6,.14)};      // chip/thẻ bật ra
const thud=(t,f=230,v=.45)=>{K.osc('sine',f,f*.3,t,.002,.13,v);K.blip(t,f*2.2,.1,.08)};                    // va đập
const tick=(t,f=3800,v=.05)=>K.nz(t,.001,.018,'bandpass',f,f,v,3);                                         // gõ phím/đếm
const chime=(t,v=.13)=>[523.25,659.25,783.99,1046.5].forEach((f,i)=>K.blip(t+i*.05,f,v,.5));                // hoàn tất
const snap=(t,v=.5)=>K.nz(t,.002,.2,'lowpass',2400,180,v,.8);                                             // click chọn
const stamp=(t,v=.7)=>{K.osc('sine',90,35,t,.002,.35,v);K.nz(t,.002,.25,'lowpass',1400,120,v*.9)};         // đóng dấu
const buzz=(t,v=.16)=>{K.osc('sawtooth',110,110,t,.002,.35,v,.08,700);K.osc('square',116,116,t,.002,.35,v*.3,.08,700)}; // báo sai
const scratch=(t,v=.5)=>K.nz(t,.001,.22,'bandpass',5200,900,v,2.5);                                         // gạch xoẹt
const bleep=(t,v=.12)=>K.osc('square',1000,1000,t,.002,.5,v,.08);                                          // che tiếng chửi
const siren=(t,v=.09)=>{K.osc('sawtooth',420,820,t,.002,.9,v,.1);K.osc('sawtooth',820,420,t+.9,.9,v,.1)};   // báo động
const typing=(t,v=.22)=>K.nz(t,.001,.012,'highpass',3400,3400,v,.7);                                        // gõ terminal
```

Quy tắc chọn: chữ bật ra=pop · điểm nhấn lớn=thud/stamp · gõ chữ=chuỗi tick cách ~0.05s · hoàn tất=chime · phủ nhận/báo sai=buzz/scratch · chuyển cảnh=whoosh+crash (boom chỉ cho cú đập hình và chốt cuối). Tổng vol khi chồng nhiều âm ≤ .8; giọng đọc luôn nổi trên SFX.

Mức âm lượng gợi ý (runtime tự hạ nhạc+SFX dưới giọng đọc và thêm limiter): kick .5–1, hat .06–.14, clap .3–.5, bass .3–.45, pluck .05–.1, blip .06–.15, boom ≤ 1.1.

## 5. Quy tắc đồng bộ (quan trọng nhất)

1. **Mỗi lần một phần tử xuất hiện theo lời thoại, nó vào đúng `VO[i].t`** (anticipation tối đa −0.1 s): `seg(t, VO[i].t - SS[n], .5)`.
2. **Mỗi lần xuất hiện có SFX tương ứng cùng thời điểm** trong `score`: `pop`/`whoosh`/`blip` tại `VO[i].t` (+ độ trễ của animation nếu pop ở giữa chuyển động).
3. Chuyển cảnh: SFX chỉ nếu có sự kiện cần âm thanh. Không bundle whoosh/crash mỗi ranh giới, không bắt buộc boom kết. Hero morph không có âm vẫn hợp lệ.
4. Nhạc theo lưới nhịp `K.BT`: kick trên mỗi phách, hat lệch nửa phách, bass theo gốc hợp âm; mỗi cảnh một "độ dày" khác nhau (intro thưa → thân bài dày → finale có "drop" tại `VO[cuối].t`). Giữ trong cùng một giọng/điệu (mặc định Am–F–C–G: gốc 55, 43.65, 65.41, 49 Hz).
5. Animation và hold phục vụ chủ đề; không bắt idle hay một trần đứng yên cố định.
6. Không đặt nội dung quan trọng trong 0.15 s cuối của cảnh (bị wipe phủ) hay vừa sau ranh giới.

## 6. Cấm (validator sẽ báo lỗi)

`Math.random`, `Date`, `performance.now`, `fetch/XMLHttpRequest/WebSocket`, `document/window/localStorage`, `eval/new Function/import/export/require`, `setTimeout/setInterval/requestAnimationFrame`, `new Image` (dùng V.image để preload asset local). Ảnh local được preload bằng V; font local. Không tự tải tài nguyên bên ngoài. Không giữ trạng thái giữa các khung (draw là hàm thuần của `t`). Không để NaN/Infinity đi vào `ctx` (chia cho 0, `seg` với dur=0, …). Không dùng `shadowBlur` lớn hoặc > 3000 lệnh vẽ mỗi khung.

## 7. Chất lượng thiết kế

- Phong cách motion-graphics đậm: hình khối phẳng, bảng màu 4–6 màu (nền nhất quán theo art direction, không ép xen kẽ), chữ lớn, nhiều tương phản. Mỗi cảnh một ẩn dụ hình ảnh cụ thể (icon vẽ bằng path, biểu đồ, giao diện chat, thẻ…), không để chữ trơn trên nền trơn.
- Motion Design v2: nền tĩnh và camera locked đều hợp lệ; tập trung vào hero morph, mask chữ và choreography. Không burst/overshoot theo quota.
- Chữ tiếng Việt: luôn `nfc()`, đo bằng `fit` để không tràn; không dùng chữ nhỏ hơn `U*2.2`.
- Bố cục theo tỉ lệ `W`,`H`; mặc định video 16:9.


## Motion Design v2 (M = R.M)
Các project mới có `PROJECT.motion.version=2`: runtime không chèn wipe, HUD mặc định tắt,
không quota camera/energy/syllable. Project cũ không có motion vẫn dùng renderer cũ.

- `M.spring(t,start=0,duration=.45,omega=24)` → p∈[0,1], lò xo tới hạn chuẩn hóa, kết đúng duration.
- `M.land(t,beatTime,duration=.4,omega=24)` → chuẩn bị ở beatTime-duration, kết đúng beat.
- `M.beatTime(index,bpm=R.bpm)` → thời điểm beat theo số thứ tự từ 0.
- `M.track(t,keys,omega=24)` → object nội suy, keys tăng dần `{t,x,y,...}`; số và #rrggbb.
- `M.mix(a,b,p)`, `M.color(a,b,p)` → nội suy object / màu.
- `M.hero(R.now)` → trạng thái tuyệt đối từ `PROJECT.motion.handoffs`, hoặc null nếu không khai.
  Trả x,y,w,h,radius (tỷ lệ khung), rotation (độ), color, from,to,p. Không nhân U vào các tỷ lệ.
- `M.drawHero(R.now,{color?,width?,fill?,hatch?})` → vẽ morph hero có 96 điểm, width pixel.
- `M.points(shape,count=96,radius=.15)` → tọa độ chuẩn −1..1; shape line/circle/triangle/square/hexagon/roundrect.
- `M.pathMorph(a,b,p)` → hai path CÙNG số điểm; `M.path(points,close=true)` tạo canvas path.
- `M.hatch({x,y,w,h,spacing?,angle?,color?,width?,progress?})`: tọa độ pixel, angle radian,
  hatching clip trong rect. Muốn fill polygon: `ctx.save();M.path(points);ctx.clip();M.hatch({...});ctx.restore()`.
- `M.scanlines({x,y,w,h,color?,pitch?,brightness?,progress?})`: brightness số 0..1 hoặc hàm vị trí 0..1.
- `M.pencil(points,{t?,seed?,color?,width?,wobble?,progress?})`: points pixel, nhiễu sine seed xác định.
- `M.maskText(s,x,y,size,color,p,{weight=800,maxW=W*.8,direction=1})`: mask reveal trong slot,
  tọa độ pixel. fit+nfc tự động. Chữ cũ phải rời slot trước chữ mới vào.
- `M.project3D([x,y,z],{rx?,ry?,rz?,focal?,cx?,cy?})`: góc radian; trả [screenX,screenY,depth].
  Vẽ khối qua các đỉnh/cạnh Canvas; không phải Three.js hoặc GLSL.
- `M.svgPath(d,{x?,y?,scale?,fill?,stroke?,width?})`: SVG path string vào native Path2D.

Không dùng state tồn dư giữa frame. Mỗi lần draw reset transform, stroke/fill nếu cần.
Chỉ khi `PROJECT.motion?.handoffs?.[i]` khác `null` (chế độ morph v2 cũ) mới có morph cuối cảnh tại `PROJECT.motion.handoffs[i].morphStart`.
Với mọi cảnh chuẩn (`handoffs[i] == null` hoặc Creative Studio v4): GIỮ NGUYÊN chủ thể chính và tiêu đề/chữ ý chính ở `alpha = 1` xuyên suốt từ lúc reveal sớm (`t <= Math.min(0.55, dur * 0.2)`) tới sát ranh giới cảnh (`t >= dur - 0.12`, riêng cảnh cuối giữ `alpha = 1` đến đúng `t = dur`) — tuyệt đối KHÔNG tự fade-out chữ hay chủ thể chính từ giữa cảnh hoặc `.65s` trước cuối cảnh!

- `M.geometry(draw)`: đánh dấu wireframe/hình học có chủ đích, để cổng hộp UI trống không báo nhầm. Không dùng cho UI thiếu nội dung; cổng chữ vẫn hoạt động. M.drawHero tự đánh dấu.
