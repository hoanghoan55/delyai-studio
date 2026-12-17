# Logo thương hiệu

Thư mục này chứa SVG logo **đã được phép dùng**, để project video tham chiếu thay vì vẽ lại.

## Trạng thái

`manifest.json` đăng ký từng logo. Hiện `logos: []` — **chưa cài logo nào**. Khi rỗng:

- prompt codegen ghi "chưa cài logo thương hiệu nào — không vẽ lại logo";
- `V.logo(id)` ném lỗi rõ ràng nếu project gọi;
- render bình thường, không có cảnh báo lạ.

## Thêm logo

```bash
node scripts/fetch-logos.mjs <thư-mục-chứa-svg>
```

Script sẽ kiểm tra từng SVG (không script/`on*`/tài nguyên ngoài, ≤ 200 KB), chép vào thư mục này và
ghi/cập nhật entry trong `manifest.json`. Chạy lại nhiều lần không nhân đôi entry và **không xoá**
`license`/`source` đã có.

Có thể khai tay trong `manifest.json`:

```json
{
  "id": "claude",
  "name": "Claude",
  "brand": "Anthropic",
  "file": "claude.svg",
  "hex": "#D97757",
  "source": "user-provided",
  "license": "Nhãn hiệu của Anthropic. Chỉ dùng nội bộ/minh họa."
}
```

## Quy tắc dùng

- Logo là **nhãn hiệu của chủ sở hữu**, không phải tài sản của repo này. Chỉ dùng cho nội bộ hoặc minh
  họa; không phân phối lại, không dùng để ám chỉ chứng thực.
- Không đổi màu, không bóp méo, không cắt xén logo. Nếu cần logo đơn sắc, dùng file đơn sắc do chủ sở
  hữu phát hành, không tự tô lại.
- `hex` là màu thương hiệu để dùng cho nền/nhãn **xung quanh** logo (không phải để tô logo).
- Không tự vẽ lại logo bằng `R.txt`, path hay primitive. Không có id trong manifest thì dùng wordmark
  bằng font của project, không bắt chước dấu hiệu nhận dạng.
