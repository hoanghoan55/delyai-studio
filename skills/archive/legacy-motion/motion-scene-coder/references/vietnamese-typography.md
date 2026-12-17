# Chữ tiếng Việt trong cảnh

Mục lục: [Font](#font) · [Chuẩn hoá](#chuẩn-hoá) · [Khoảng cách dòng](#khoảng-cách-dòng) · [Viết hoa](#viết-hoa) · [Cỡ chữ và co chữ](#cỡ-chữ-và-co-chữ) · [Kiểm tra](#kiểm-tra)

## Font

Dùng font có subset `vietnamese` và nạp subset đó (`loadFont('normal', {weights, subsets:['vietnamese','latin','latin-ext']})`). Đã kiểm tra có: Be Vietnam Pro, Baloo 2, Inter, Montserrat, Playfair Display, Space Grotesk, Lexend, Manrope, Plus Jakarta Sans, Nunito, Anton, JetBrains Mono. Đã kiểm tra **không có**: Sora, Outfit, DM Sans, Fredoka, Syne, Archivo Black. Font mới: kiểm tra bằng `getInfo()` trước khi dùng:

```js
const i = require('@remotion/google-fonts/<Font>').getInfo(); console.log((i.subsets || Object.keys(i.unicodeRanges)).includes('vietnamese'));
```

## Chuẩn hoá

Mọi chuỗi từ JSON/LLM: `str.normalize('NFC')` trước khi hiển thị. NFD làm dấu rời khỏi chữ khi tách ký tự (kinetic type) và làm hỏng kiểm tra glyph.

## Khoảng cách dòng

Dấu chồng (ệ, ữ, ẩ…) cần chỗ: `line-height` tiêu đề ≥ 1.1–1.15, đoạn văn 1.3–1.4; đừng cắt `overflow: hidden` sát đỉnh chữ; cẩn thận khi `clip-path` hay mask cắt hộp chữ.

## Viết hoa

`text-transform: uppercase` với tiếng Việt cho chữ cao và nhiều dấu; chỉ dùng cho tiêu đề rất ngắn. Chữ viết hoa liền (`TÊN`) dùng được nhưng kiểm tra font có glyph hoa có dấu.

## Cỡ chữ và co chữ

Chuỗi do người dùng/LLM cung cấp có độ dài không đoán trước: luôn có đường thoát — co cỡ chữ theo độ dài (ví dụ `size = base * min(1, maxChars / text.length)`), `maxWidth` + xuống dòng theo từ, hoặc cắt chữ ở bước Visual Director. Cỡ chữ tối thiểu 24 px trên canvas 1080 (lint cảnh báo).

## Kiểm tra

- Render still với chuỗi dài nhất của mỗi layout (stress test).
- Soi mắt: dấu có bị cắt, có chồng lên dòng trên không.
- `smoke_test.tsx` chỉ bắt lỗi ném ra, **không** bắt chữ tràn/cắt; cần nhìn hình.
