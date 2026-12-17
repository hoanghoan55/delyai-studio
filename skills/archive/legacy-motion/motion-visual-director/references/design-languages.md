# Ngôn ngữ thiết kế

Mục lục: [Cách chọn](#cách-chọn) · [Bảng so sánh](#bảng-so-sánh) · [Chi tiết từng ngôn ngữ](#chi-tiết-từng-ngôn-ngữ) · [Tuỳ biến theo thương hiệu](#tuỳ-biến-theo-thương-hiệu) · [Font tiếng Việt](#font-tiếng-việt)

Giá trị cụ thể (màu, bo góc, bóng, lò xo) nằm ở `motion-scene-coder/assets/recipes/tokens.ts` — đó là điểm khởi đầu để chỉnh theo thương hiệu, không phải chân lý. Ghi `meta.design_language` trong `script.json`.

## Cách chọn

1. Nếu có `style_tokens.json` từ video mẫu: chọn ngôn ngữ gần nhất theo palette/nhịp/bo góc rồi chỉnh tokens cho khớp.
2. Nếu không: chọn theo **khán giả + loại sản phẩm + tông** (bảng dưới). Mỗi video chỉ **một** ngôn ngữ.
3. Chưa chắc → `glass-dark` (an toàn cho công nghệ/AI) hoặc `corporate` (an toàn cho B2B/thông tin).

## Bảng so sánh

| Ngôn ngữ | Hợp với | Cảm giác | Chuyển động | Thận trọng |
|---|---|---|---|---|
| `neubrutalism` | công cụ sáng tạo, indie, startup trẻ | thô, đậm, viền đen, bóng cứng | nhanh, dứt khoát | dễ mệt nếu nhiều màu chói; giữ 2–3 màu |
| `glass-dark` | AI, SaaS, app công nghệ | hiện đại, sâu, kính mờ trên nền tối | mượt, trung bình | backdrop-filter nặng khi render; kính chỉ vài thẻ/khung |
| `web3` | crypto, AI, game, sự kiện công nghệ | neon, lưới, phát sáng | năng lượng cao | chữ nhỏ trên nền neon khó đọc; kiểm tra tương phản |
| `luxury` | bất động sản cao cấp, thời trang, đồng hồ, dịch vụ cao cấp | vàng–đen, serif, khoảng trắng rộng | chậm, thanh lịch | cần nhịp chậm hơn; đừng nhồi chữ |
| `playful` | giáo dục trẻ em, ứng dụng đại chúng, đồ ăn | tròn, nảy, màu tươi | nảy, vui | nghe "trẻ con" với khán giả chuyên nghiệp |
| `corporate` | tài chính, B2B, doanh nghiệp, tin tức | sạch, tin cậy, nền sáng | điềm đạm | dễ nhạt; cần một điểm nhấn màu rõ |
| `sale` | khuyến mãi, thương mại điện tử, flash sale | đỏ/vàng, sọc, nhãn giá | dồn dập | gây mệt nếu dài; chỉ dùng với ưu đãi thật |

## Chi tiết từng ngôn ngữ

**neubrutalism** — nền kem `#FFF4D6`, thẻ trắng viền 4 px đen, bóng cứng 8 px, nhấn đỏ/xanh/vàng; font Space Grotesk 700 + Be Vietnam Pro. Lò xo cứng (damping ~11, stiffness ~220), stagger 4 khung.

**glass-dark** — nền xanh đen `#0A0F1F`, thẻ kính `rgba(255,255,255,.07)` + viền mờ + blur 24 px, nền aurora (ba quầng màu cyan/tím/hồng), chữ trắng; Be Vietnam Pro 800/500. Lò xo êm (damping ~16, stiffness ~120).

**web3** — nền gần đen tím `#07030F`, lưới chuyển động, thẻ viền tím phát sáng, nhấn tím/xanh dương/mint; Space Grotesk 700.

**luxury** — nền `#0B0B0B`, nhấn vàng `#C9A24B`, đường viền mảnh, bo góc nhỏ; Playfair Display 700 + Be Vietnam Pro 300. Lò xo rất êm (damping ~30), stagger 9 khung: **chậm hơn** các ngôn ngữ khác.

**playful** — nền hồng nhạt `#FFF1F5`, thẻ trắng viền 3 px tím đen, bóng đặc; Baloo 2 800 + Nunito. Lò xo nảy (damping ~8).

**corporate** — nền `#F7F9FC`, thẻ trắng viền xám mảnh, bóng mềm, nhấn xanh dương; Plus Jakarta Sans + Inter. Lò xo điềm đạm.

**sale** — nền đỏ `#E10600` xen đen, nhấn vàng `#FFE600`, nền sọc chạy; Anton (chỉ có độ đậm 400, rất đậm) + Be Vietnam Pro 700. Lò xo gắt, stagger 3 khung.

## Tuỳ biến theo thương hiệu

Giữ cấu trúc `Tokens`; chỉ đổi: `bg.*`, `text.*`, `accent*`, `radius`, `shadow`. Giữ tương phản chữ/nền ≥ 4.5:1 cho chữ thường (kiểm tra bằng mắt trên contact sheet và công cụ). Logo thương hiệu: thêm vào cảnh `hook_title`/`cta_end` bằng `<Img>` từ `public/`.

## Font tiếng Việt

Chỉ dùng font đã **kiểm tra có tập ký tự tiếng Việt** (qua `getInfo()` của `@remotion/google-fonts`): Be Vietnam Pro, Baloo 2, Inter, Montserrat, Playfair Display, Space Grotesk, Lexend, Manrope, Plus Jakarta Sans, Nunito, Anton, JetBrains Mono. **Không có** subset tiếng Việt trong gói kiểm tra: Sora, Outfit, DM Sans, Fredoka, Syne, Archivo Black (kết quả với `@remotion/google-fonts` 4.0.533). Luôn nạp với `subsets: ['vietnamese','latin','latin-ext']`.
