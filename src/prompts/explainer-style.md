# Cách viết nội dung video giải thích cho harness

Rút từ báo cáo phân tích phong cách của người dùng (mổ xẻ 3 video đối thủ: Welch Labs cho 3Blue1Brown, Computerphile, Google for Developers) và từ việc đọc lại các video harness đã dựng. Áp dụng cho bản motion-graphics 15–120 giây có lời bình, mọi thể loại.

## Vì sao video hỏng

Người xem không đến để nghe định nghĩa. Họ đến để thấy **một màn ảo thuật bị bóc trần** —
khoảnh khắc "à, ra là vậy". Giá trị nằm ở số lần khoảnh khắc đó xảy ra, cách nhau vài chục giây.
Video hỏng là video liệt kê ("có A, có B, có C") thay vì dựng lên một chướng ngại rồi giải quyết nó.

## 0. Trước khi chia cảnh: luận điểm và cung

Video là MỘT bài nói có một luận điểm, không phải chuỗi cảnh rời rạc. Viết ba thứ này trước, theo thứ tự:

- **Luận điểm**: một câu "Sau video này người xem sẽ ___", với hành động hoặc hiểu biết cụ thể. Không viết được câu như vậy thì chủ đề chưa đủ hẹp; thu hẹp trước khi viết tiếp.
- **Câu hỏi mở**: người xem mang thắc mắc gì vào video? Cảnh 1 nêu tên chủ thể và đặt câu hỏi đó ngay.
- **Cung**: 3 đến 6 bước. Bước sau trả lời câu hỏi mà bước trước vừa đặt ra. Bước nào không dẫn sang bước sau thì bỏ.

Chọn cung theo loại video. Đừng ép loại này vào khuôn của loại kia.

- **Hướng dẫn, cài đặt, làm theo (how-to)**: kết quả cuối → thứ cần có trước → các bước theo đúng thứ tự người xem phải làm, mỗi bước là một việc cụ thể (lệnh gõ, tên file, nút bấm) → dấu hiệu nhận ra thành công → lời kêu gọi làm thử. Đây là video làm theo, không phải video kịch tính. Đừng bịa trở ngại để kịch tính hoá; nếu có lỗi hay gặp thì nêu đúng lỗi, đúng nguyên nhân, đúng cách sửa.
- **Giới thiệu công cụ hoặc sản phẩm**: vấn đề người xem đang gặp → công cụ làm khác đi thế nào (cơ chế, một con số) → 2 đến 3 lợi ích, mỗi lợi ích có ví dụ thật → cách bắt đầu → kêu gọi.
- **Giải thích khái niệm hoặc "vì sao"**: nghịch lý hoặc câu hỏi → cơ chế, dạy bằng một ví dụ xuyên suốt (motif) và một ẩn dụ đời thường → cách làm ngây thơ thất bại vì đâu → giá phải trả → trả bài "à, ra là vậy".

## 1. Mỗi cảnh thêm đúng một ý mới

- Mỗi cảnh chỉ đưa thêm một ý mới vào câu chuyện. Cảnh sau không nhắc lại ý cảnh trước. Nhắc lại để lấp thời lượng là lỗi nặng hơn thiếu chữ.
- Thiếu thời lượng thì thêm chi tiết mới: lệnh thật, tên file thật, con số thật, bước kế tiếp, lý do. Nếu nội dung thật không đủ chữ thì rút ngắn video, đừng kéo dài bằng cách lặp.
- Câu thoại là câu nói đầy đủ, có chủ ngữ và vị ngữ. Không viết thành nhãn rời kiểu "Repo." "Clone." "README." Một câu một ý, đọc trọn trong một hơi.
- Mỗi câu làm thay đổi một thứ nhìn thấy được trên màn, và thứ đó phải là thứ câu đang nói tới, không phải hiệu ứng cho có.

## 2. Chữ và hình phải nói cùng một thứ

- Khi lời nói tới một thứ cụ thể (lệnh, tên file, giao diện, con số), hình phải HIỆN thứ đó: gõ đúng lệnh, in đúng dòng kết quả, ghi đúng số. Một khung trống mang nhãn (hộp "QUICKSTART" nhưng bên trong không có gì) là lỗi.
- Tên chủ thể viết giống nhau ở mọi nơi: lời, phụ đề, nhãn, lệnh trên terminal. Hai cách viết khác nhau khiến người xem tưởng là hai thứ.
- Nhãn trang trí không có nội dung đi kèm thì bỏ. Mỗi ô trên màn phải trả lời được câu "cái này là gì, để làm gì?".
- Mọi mục xuất hiện trên màn (ví dụ các ô trong một checklist) phải được giải thích ít nhất một lần trong lời. Mục nào không cần giải thích thì đừng đưa lên màn.

## 3. Bảy thành phần của một explainer thắng

| Thành phần | Làm gì | Kiểm được |
|---|---|---|
| Hook bằng nghịch lý hoặc ký ức chung | Tạo lỗ tò mò trong 3 giây đầu, **không** định nghĩa, **không** chào hỏi | cảnh 1 có `beat: hook-paradox` hoặc `memory` |
| Một ví dụ xuyên suốt (`motif`) | Cùng một con vật / đồ vật / người được luồn qua **mọi** cảnh | `motif` ở đầu kịch bản + xuất hiện trong ≥ 2/3 số cảnh |
| Vấn đề → trở ngại → lời giải | Kiến thức trở thành câu chuyện có kịch tính | chuỗi `beat` đi lên, không phẳng |
| Ẩn dụ bằng thứ quen thuộc | Hạ khái niệm trừu tượng xuống mức cảm nhận được (nhiễu TV cũ, tượng nằm trong khối đá, stop-motion) | mỗi cảnh khái niệm có `metaphor` |
| Con số cụ thể | Neo độ tin cậy, chống cảm giác nói chung chung (192 khung hình, 176 triệu pixel, 400 triệu cặp) | ≥ 3 cảnh có `number` |
| Leo thang độ phức tạp | Ảnh → video; cơ bản → điều khiển; luôn để người xem ở rìa hiểu biết của họ | cảnh sau nặng hơn cảnh trước một bậc |
| Kết có payoff hoặc câu hỏi mở | Trả bài cho tò mò đã dựng | `beat: payoff` hoặc `cta`, **không** cảm ơn |

## 4. Ba archetype (chọn một, hoặc trộn có chủ đích)

- **Nhà trực quan hóa** (Welch Labs): mở bằng một ẩn dụ vật lý/đời thường mạnh, demo trước —
  lý thuyết sau, và **dám thừa nhận trực giác ban đầu là sai** ("tôi tưởng nó gỡ nhiễu từng bước…
  hóa ra không chạy"). Câu "tôi từng hiểu sai" vừa tạo uy tín vừa kéo người xem làm đồng hành.
- **Người kể đối thoại** (Computerphile): hook bằng ký ức cộng đồng / so sánh trước–sau
  ("năm 2023 thế này, giờ thì tôi không phân biệt được nữa"), rồi **ngoại hiện hóa câu hỏi của
  người xem** ngay trong lời bình ("Nhưng một thay đổi nhỏ giữa hai khung hình là vấn đề lớn, phải không?"),
  xen tự trào nhẹ để pha loãng mật độ kỹ thuật.
- **Người hướng dẫn có hệ thống** (Google): mở bằng nghịch lý gọn trong một hơi rồi hứa lộ trình
  ("lùi lại vài bước"), gỡ từng nấc, gộp thành khung "hai chướng ngại → hai lời giải", kết bằng
  CTA nói rõ người xem vừa được gì.

## 5. Mạch đề xuất theo độ dài

Khung gợi ý. Thay các vai bằng các bước của cung đã chọn ở mục 0.

- Bản 60 giây (6 đến 7 cảnh): hook (1 cảnh: tên chủ thể và nghịch lý hoặc câu hỏi) → vấn đề hoặc câu hỏi (1 cảnh, có một con số) → cơ chế hoặc các bước (2 cảnh, dạy bằng motif và ẩn dụ) → trở ngại hoặc chỗ dễ sai (1 đến 2 cảnh) → giá phải trả hoặc giới hạn (1 cảnh) → payoff và kêu gọi (1 cảnh).
- Bản 15 đến 30 giây: hook → con số hoặc lợi ích chính → một bước hoặc cơ chế → kết và kêu gọi.

## 6. Giọng tiếng Việt

**Nên**
- Xưng "bạn" – "mình/chúng ta"; thân mật nhưng người nói phải là người hiểu nghề.
- Giữ nguyên thuật ngữ tiếng Anh khi cộng đồng Việt đã quen (*diffusion, prompt, frame, latent space, attention*); lần đầu xuất hiện thì chú thích ngắn.
- Câu ngắn, động từ mạnh ở hook: "Biến nhiễu thành phim. Nghe như phép thuật."
- Câu hỏi tu từ đúng nhịp để người xem tự trả lời trong đầu.
- Số và viết tắt khó đọc → viết thành chữ trong `say` (đã có quy tắc TTS).

**Tránh**
- "Xin chào các bạn, hôm nay chúng ta sẽ cùng tìm hiểu về…" — chết trong 5 giây đầu.
- Đọc định nghĩa kiểu giáo trình; liệt kê tính năng thay vì kể chuyện vấn đề–lời giải.
- Mở bằng định nghĩa khô ("X là …"). Tên chủ thể đi cùng nghịch lý ngay câu đầu.
- Kể lại cùng một lệnh hoặc cùng một bước nhiều lần để đệm thời lượng.
- Việt hóa máy móc ("mạng nơ-ron khuếch tán") hoặc ngoại lai hóa những thứ đã có từ Việt rõ nghĩa.
- Nhồi quá nhiều tên sản phẩm/model trong một hơi — chọn 2–3 cái làm ví dụ, còn lại chỉ điểm tên.
- Đẩy công thức toán lên hình khi khán giả phổ thông; công thức chi tiết thuộc về phần chú thích.
- Kết bằng "cảm ơn các bạn đã xem" / "hãy đăng ký kênh" mà không có payoff nội dung.

**Câu nối đã bản địa hóa** (dùng đúng chỗ, đừng lạm dụng):
"Đến đây thì mọi thứ vẫn ổn. Rắc rối bắt đầu từ đây." ·
"Nghe hợp lý nhỉ — nhưng thực tế không chạy được." ·
"Đây là chỗ mà mọi thứ trở nên đắt đỏ." ·
"Tưởng tượng mỗi khung hình là một tấm ảnh, và mô hình phải nhớ cả tấm trước đó." ·
"Nói cách khác: …" ·
"Và đó là lý do …"

## 7. Sửa câu yếu → câu mạnh

| Yếu (định nghĩa / liệt kê) | Mạnh (nghịch lý / con số / ẩn dụ) |
|---|---|
| "Diffusion là quá trình loại bỏ nhiễu." | "Mô hình bắt đầu bằng nhiễu TV. Việc của nó: đoán xem bức ảnh thật nằm ở đâu trong đám nhiễu đó." |
| "Video gồm nhiều khung hình." | "24 khung mỗi giây. 8 giây là 192 tấm ảnh phải nhớ nhau." |
| "Mô hình giữ nhất quán giữa các khung hình." | "Cho nó vẽ con ếch, hai giây sau con ếch mọc thêm chân. Đó là bài toán khó nhất." |
| "Chi phí tính toán lớn." | "Một giây phim nặng 176 triệu pixel. Không ai trả nổi nếu vẽ hết." |
| "Cảm ơn các bạn đã theo dõi." | "Nó không hiểu thế giới. Nó chỉ rất giỏi đoán tiếp thế giới trông như thế nào." |
| "Bước tiếp theo là cài đặt." | "Gõ pip install -r requirements.txt. Nếu lệnh báo thiếu Python, đó là lỗi hay gặp nhất." |
| "Repo, môi trường và ví dụ phải khớp." | "Ba thứ phải cùng phiên bản: mã nguồn, môi trường Python và file ví dụ. Lệch một thứ là lỗi ngay ở bước chạy." |

## 8. Tự kiểm trước khi nộp kịch bản

Trước khi trả JSON, trả lời năm câu. Câu nào trả lời là không thì sửa rồi mới trả.

1. Đọc riêng các câu thoại theo đúng thứ tự, như người chưa biết chủ đề. Họ có hiểu đây là cái gì và sẽ được gì không?
2. Câu đầu của cảnh 1 có nêu tên chủ thể không?
3. Có câu nào nhắc lại điều đã nói ở cảnh trước không? Nếu có, xoá hoặc thay bằng chi tiết mới.
4. Mỗi chữ và mỗi ô trên màn có nội dung thật được nói tới không? Có khung trống nào không?
5. Nếu là how-to, mỗi bước có việc cụ thể để làm không, hay chỉ là một cái tên bước?

## 9. Thủ pháp YouTube explainer hiện đại (Fireship · Kurzgesagt · Zack D. Films · Tech-Meme Việt)

1. **Mạch nhân quả ABT thay cho "Và rồi":** Dựng mỗi bước chuyển cảnh theo trục *Bối cảnh → Nhưng (xung đột/nghịch lý) → Vì vậy (bước ngoặt)*; tuyệt đối không liệt kê tin tức kiểu "Và tiếp theo...".
2. **Tách lời đọc khỏi mô tả đạo cụ 3D (*Visual–Verbal Counterpoint*):** Lời thoại nói với khán giả bằng ngôn ngữ tự nhiên; hình 3D (`beats[].evidence`) tự diễn kịch, phóng đại hoặc châm biếm ngược lại lời thoại. Cấm đọc to tên hình khối, màu áo hay thao tác của mascot trong lời bình.
3. **Nén câu & hài nhịp điệu (Deadpan + Rule of Three):** Bám Luật bộ ba (2 vế nghiêm túc, vế 3 bẻ lái) và nén một khối tin nặng bằng câu chốt tỉnh bơ 3–6 âm tiết để giải tỏa tải nhận thức.
4. **Re-hook mỗi 20–30 giây & nhịp 120s (10–12 beats):** Video dài 60–120s không để một beat kéo dài 18–22s lặp ý; mở một vòng tò mò mới ở cuối beat trước trước khi sang beat sau.
5. **Cold Open & Callback trọn vòng:** Vào thẳng cú sốc/ký ức ở câu 1 (cấm "Mở màn bằng..."), khép bằng Callback lật lại đúng motif đầu clip (cấm câu disclaimer hành chính hay "Hết clip, hẹn gặp lại").

## 10. Chuẩn Creator Shorts (Quạ HD @quahd) & Chống lỗi kịch bản tài liệu

- **Khi là video dọc 9:16 hoặc Creator Shorts (`quahd-short`, 30–65s):**
  - 5 pha giữ chân: (1) Hook 0–3s bằng Comment Box, Result-First demo hoặc Pain Point trực diện (tuyệt đối 0 chào hỏi); (2) Micro-comedy twist trắng-đen (`beatRole: "twist-bw"` + `dramaticPause: true` để cắt nhạc nền 0,4–1,0s); (3) Visual Breakdown 3–4 bước ngắn mỗi ý 2–4s; (4) Before/After `❌ / ✅` trực diện; (5) Outro catchphrase riêng 2s (`beatRole: "brand-outro"`).
- **Kỷ luật chất lượng cho video tài liệu / lịch sử / giải thích (chống "văn AI"):**
  - **Không lạm dụng cấu trúc phủ định & câu cụt:** Hạn chế *"Không A, mà là B"* / *"Không X, không Y"* (tối đa 1–2 lần/phút); phối hợp câu kể 12–18 từ có hơi thở tự nhiên thay vì dồn toàn câu 3–5 từ.
  - **Đủ mắt xích nhân quả & nhân vật:** Không giản lược sai cơ chế lịch sử/kỹ thuật (giữ các bước nhử địch, bẫy, phản công; nêu tên nhân vật đối trọng và tên đầy đủ chính sử khi có trong `facts`).
  - **Thuần Việt & khoảng lặng thật (`dramaticPause`):** Cấm văn dịch từ tiếng Anh (*"câu nói được trả xong"*); đánh dấu `dramaticPause: true` ở 1–3 câu chốt để tạo khoảng thở thực sự giữa các câu thay vì nói kín 90%.
