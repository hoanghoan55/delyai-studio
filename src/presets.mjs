/* Preset định dạng nền tảng: kích thước render + vùng an toàn UI (tỉ lệ khung bị UI nền tảng che) + gợi ý bố cục cho prompt.
   `safe` = LỀ THIẾT KẾ (dạy trong prompt, áp cho chữ và hình chính). `ui` = vùng mà app THẬT SỰ vẽ đè lên
   khung; chỉ những vùng này mới có máy đo (cổng CHỮ BỊ UI CHE, web/runtime.js) vì warn phải nói đúng
   nguyên nhân. Vì sao tách: 13/10 cổng đầu tiên đo `safe` cho mọi format và bắn trên CẢ 6/6 build thật
   cũ — 9/16 hit là chữ ở 6% trên của khung NGANG, nơi YouTube không vẽ gì lên (thanh tiến trình và hàng
   nút nằm ở ĐÁY). Cổng đúng vẫn là nhiễu nếu nguyên nhân nó nêu là bịa.

   `safe.side` có mặt cho MỌI format (6%) vì nó là MỘT nguồn số cho cả prompt lẫn runtime: trước đây
   YouTube/square không khai, nên runtime tự dùng .045 cứng, prompt in 6%, runtime-api.md nói 5% — ba
   con số cho cùng một lề và model nào theo đúng prompt cũng bị runtime kẹp ở chỗ khác. */
export const FORMATS = {
  youtube: { key: 'youtube', w: 1920, h: 1080, aspect: '16/9', label: 'YouTube 16:9', safe: { top: .06, bottom: .08, side: .06 },
    ui: [{ edge: 'bottom', frac: .08, why: 'thanh tiến trình + hàng nút của trình phát (chế độ toàn màn hình)' }],
    layout: 'bố cục ngang, được phép chia hai cột; chữ phụ có thể sát mép trên/dưới hơn' },
  tiktok: { key: 'tiktok', w: 1080, h: 1920, aspect: '9/16', label: 'TikTok / Shorts / Reels 9:16', safe: { top: .16, bottom: .20, side: .06 },
    ui: [{ edge: 'top', frac: .12, why: 'thanh tab "Đang theo dõi / Dành cho bạn" + ô tìm kiếm' },
      { edge: 'bottom', frac: .20, why: 'tên tác giả + lời bình + hàng nút' },
      { edge: 'right', frac: .06, why: 'cột nút thích / bình luận / tăng theo' },
      { edge: 'left', frac: .06, why: 'nút quay lại và thanh trượt tiến trình dọc' }],
    layout: 'KHUNG DỌC: một chủ thể lớn ở giữa màn; MỌI chữ nằm trong vùng an toàn (bỏ 12% trên và 20% dưới vì UI nền tảng che); hook chữ rất to trong 3 giây đầu; chuyển cảnh nhanh hơn' },
  square: { key: 'square', w: 1080, h: 1080, aspect: '1/1', label: 'Facebook / Instagram 1:1', safe: { top: .10, bottom: .16, side: .06 },
    ui: [{ edge: 'bottom', frac: .16, why: 'tên tài khoản + nút hành động của bảng tin' }],
    layout: 'KHUNG VUÔNG: bố cục tâm đối xứng, chữ to, ít chi tiết ở rìa' },
};
export const getFormat = k => FORMATS[k] || FORMATS.youtube;

/* Chuẩn âm lượng khi render. Cổng QA (scripts/qa_video.py:18) đã nhắm
   −14 LUFS ±2 và true peak ≤ −1 dBFS từ lâu, còn render thì ghi chết −16/−1.5: mọi video dựng ra
   đều nhẹ hơn mục tiêu 2 LU → nền tảng tự nâng lên và nâng cả tiếng nền. −14 là chuẩn các nền tảng vẫn
   normalise về. TP đặt −1.8 chứ không phải −1.5 vì ĐO trên build 150604: loudnorm giữ đúng đích khi tính,
   nhưng mã hoá AAC 256k cộng thêm ~0.4 dB đỉnh → file ra −1.4. Chừa sẵn 0.3 dB.
   48 kHz + AAC 256k là sàn mà YouTube/TikTok còn giữ nguyên được sau khi transcode. */
export const AUDIO = { lufs: -14, tp: -1.8, lra: 11, sr: 48000, bitrate: '256k' };
