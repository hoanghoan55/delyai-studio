# Font trong repo

`fonts.json` là DANH SÁCH FONT MODEL ĐƯỢC PHÉP CHỌN (đổ thẳng vào prompt kịch bản qua
`availableFonts`). Ba family ở đây tải từ google/fonts, mỗi family mang giấy phép **SIL Open Font
License 1.1** của chính nó — LICENSE gốc của repo (MIT) CHỈ áp dụng cho code.

Lệch đã biết (đo 13/10, chưa xử lý vì cần chủ project quyết):
- `scripts/fetch-fonts.mjs:13` tải "Be Vietnam Pro" nhưng `fonts.json` không nêu ⇒ tải về cũng không
  ai dùng; muốn dùng phải thêm vào `fonts.json` (và khi đó số font model chọn đổi, build cũ có thể khác font).
- Trên đĩa máy dev có 4 file tĩnh `BeVietnamPro-{Regular,Medium,SemiBold,Bold}.ttf` không family nào
  nêu, tên khác với file bộ tải ghi (`BeVietnamPro.ttf`). Chúng bị gitignore nên không vào repo;
  **không tự xóa** vì chúng là dữ liệu người dùng tải tay từ trước.
