/**
 * Shared selectable caption styles catalog (pure ES module used by backend, timeline header & React UI).
 */

export const CAPTION_STYLES = [
  {
    id: 'classic',
    label: 'Hộp mờ Karaoke (Mặc định)',
    shortLabel: 'Hộp mờ Karaoke',
    description: 'Khung tối mờ ở đáy kèm vệt sáng chạy theo từ đang đọc',
  },
  {
    id: 'shorts_pop',
    label: 'Shorts Viền Đậm 1-2 Từ',
    shortLabel: 'Shorts 1-2 từ',
    description: 'Cụm 1-2 từ trắng cỡ lớn viền đen dày nảy theo giọng đọc',
  },
  {
    id: 'hormozi',
    label: 'Hormozi / CapCut Nổi Từ',
    shortLabel: 'Hormozi nổi từ',
    description: 'Cụm 2-3 từ đậm viền đen, bật thẻ màu nổi ngay từ đang đọc',
  },
  {
    id: 'cinema',
    label: 'Phim Điện Ảnh (Vàng Cổ Điển)',
    shortLabel: 'Điện ảnh vàng',
    description: 'Phụ đề vàng ấm không hộp nền, viền đen mảnh kiểu rạp phim',
  },
  {
    id: 'minimal_tag',
    label: 'Thẻ Sáng Tối Giản (SaaS)',
    shortLabel: 'Thẻ sáng tối giản',
    description: 'Thẻ trắng gọn theo bề rộng chữ, chữ tối sắc nét',
  },
  {
    id: 'off',
    label: 'Tắt phụ đề',
    shortLabel: 'Tắt phụ đề',
    description: 'Không hiển thị phụ đề tự động trên video',
  },
];

export const CAPTION_STYLE_IDS = CAPTION_STYLES.map(s => s.id);
const CAPTION_STYLE_SET = new Set(CAPTION_STYLE_IDS);

export function normalizeCaptionStyle(value, fallback = 'classic') {
  if (value === false) return 'off';
  if (value === true || value == null) return fallback;
  const clean = String(value).trim().toLowerCase();
  if (!clean || clean === 'auto') return fallback;
  if (clean === 'none' || clean === 'off') return 'off';
  return CAPTION_STYLE_SET.has(clean) ? clean : fallback;
}

export function resolveDefaultCaptionStyle({
  captionStyle = '',
  captions = undefined,
  scriptGenre = '',
  format = '',
} = {}) {
  if (captions === false || String(captionStyle || '').trim().toLowerCase() === 'off') return 'off';
  const explicit = normalizeCaptionStyle(captionStyle, '');
  if (explicit) return explicit;
  if (scriptGenre === 'parable_twist') return 'shorts_pop';
  if ((scriptGenre === 'creator_short' || scriptGenre === 'affiliate_review') && format === 'tiktok') {
    return 'hormozi';
  }
  return 'classic';
}
