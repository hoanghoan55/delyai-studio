/** Local art-direction reference data; no runtime code or remote instructions are loaded. */
import fs from 'node:fs';

export const STYLE_GUIDES = JSON.parse(fs.readFileSync(new URL('./prompts/style-guides.json', import.meta.url), 'utf8'));
const byId = new Map();
for (const guide of STYLE_GUIDES) for (const id of [guide.id, ...guide.aliases]) byId.set(id, guide);
const resolve = value => typeof value === 'string' ? byId.get(value.trim().toLowerCase()) : null;

export const VISUAL_PRESENTATIONS = ['world_action', 'editorial_slide'];

export const WORLD_ACTION_STYLE_IDS = new Set([
  'world_3d',
  'blocky_3d',
  'cartoon_2d',
  'stickman_cartoon',
  'frame_by_frame',
  'pixel_art',
]);

/** Style guides that each enforce an exclusive, self-contained visual kit world (do not combine two of them together). */
export const EXCLUSIVE_KIT_STYLE_IDS = new Set([
  'stickman_cartoon',
  'blocky_3d',
  'cartoon_2d',
  'story_chronicle',
  'investigative_dossier',
  'launch_minimal',
]);

export const EDITORIAL_SLIDE_STYLE_IDS = new Set([
  'tactile_3d',
  'isometric',
  'flat_vector',
  'line_art',
  'shape_morph',
  'bauhaus',
  'synthwave',
  'aurora_glass',
  'liquid_motion',
  'variety_captions',
  'sticker_explainer',
  'collage',
  'cyberpunk_hud',
  'investigative_dossier',
  'launch_minimal',
  'story_chronicle',
  'data_viz',
  'ui_demo',
]);

const EDITORIAL_ASK_RE = /\b(slide|infographic|ui|saas|app|dashboard|api|sdk|chart|bản\s*tin|báo\s*cáo|số\s*liệu|thống\s*kê|điều\s*tra|hồ\s*sơ|so\s*sánh\s*bảng|launch|ra\s*mắt\s*sản\s*phẩm|thuyết\s*trình)\b/i;
const PHYSICAL_WORLD_ASK_RE = /(?:(?:xây|làm)\s+[\p{L}\p{N}\s]{0,24}(?:đường|cầu|ao|chuồng|nhà|hồ|máy|đập|đê)|đào\s+ao|nuôi\s+[\p{L}\p{N}]{1,16}|ao\s+cá|trồng\s+cây|động\s*cơ|máy\s*nổ|cơ\s*chế\s+(?:hoạt\s*động|vật\s*lý|bên\s*trong)|mặt\s*cắt|hiện\s*trường|nấu\s*ăn|cấu\s*tạo|nhựa\s*đường|lớp\s*đất|thoát\s*nước|co\s*giãn|tác\s*động\s*vật\s*lý|mô\s*phỏng\s*3d|hoạt\s*hình\s*2d|người\s*que|stickman|blocky|roblox|kể\s*chuyện|câu\s*chuyện|truyện)/iu;

/**
 * Resolve visual presentation mode:
 * - 'world_action': scene objects & continuous environment act out the narration (no top slide titles; runtime bottom subtitles only)
 * - 'editorial_slide': typography-driven presentation, data cards, UI demos, and structured visual/text layout
 */
export function resolveVisualPresentation({
  visualPresentation = '',
  style_guides,
  style_id = '',
  stylePreset = '',
  scriptGenre = '',
  archetype = '',
  videoType = '',
  brief = '',
  noTts = false,
} = {}) {
  if (visualPresentation === 'world_action' || visualPresentation === 'editorial_slide') {
    return visualPresentation;
  }
  const cleanPreset = String(stylePreset || '').replace(/^preset:/, '').trim();
  if (cleanPreset === 'data_viz' || cleanPreset === 'ui_demo') return 'editorial_slide';
  const presetGuide = resolve(cleanPreset)?.id;
  if (presetGuide) {
    if (WORLD_ACTION_STYLE_IDS.has(presetGuide)) return 'world_action';
    if (EDITORIAL_SLIDE_STYLE_IDS.has(presetGuide)) return 'editorial_slide';
  }
  const guideIds = styleGuideIdsFor({ style_guides, style_id });
  if (guideIds.some(id => WORLD_ACTION_STYLE_IDS.has(id))) return 'world_action';
  if (guideIds.some(id => EDITORIAL_SLIDE_STYLE_IDS.has(id))) return 'editorial_slide';

  if (noTts) return 'editorial_slide';
  if (['product_launch', 'news_brief', 'investigative', 'affiliate_review'].includes(scriptGenre)) return 'editorial_slide';
  if (['launch_showcase', 'journalist', 'investigator'].includes(archetype)) return 'editorial_slide';
  const text = String(brief || '');
  if (EDITORIAL_ASK_RE.test(text)) return 'editorial_slide';
  if (['storytelling', 'parable_twist'].includes(scriptGenre) || videoType === 'story') return 'world_action';
  if (PHYSICAL_WORLD_ASK_RE.test(text)) return 'world_action';
  return 'editorial_slide';
}

/** Explicit [] means custom art direction. Legacy projects can use an exact reference-style alias. */
export function styleGuideIdsFor(sb = {}) {
  const requested = sb.style_guides === undefined ? [sb.style_id] : Array.isArray(sb.style_guides) ? sb.style_guides : [];
  const ids = [...new Set(requested.map(value => resolve(value)?.id).filter(Boolean))].slice(0, 2);
  if (ids.length === 2 && EXCLUSIVE_KIT_STYLE_IDS.has(ids[0]) && EXCLUSIVE_KIT_STYLE_IDS.has(ids[1])) {
    return [ids[0]];
  }
  return ids;
}

export function styleGuideCatalog() {
  return `# THAM KHẢO MỸ THUẬT THEO BRIEF
Đây là các hướng tham khảo, không phải danh sách concept bắt buộc. Đọc mục đích, đối tượng, cảm xúc và dữ kiện của brief trước khi chọn.
Chọn style_guides gồm 1 hướng chính, thêm tối đa 1 hướng phụ nếu tương thích và giải thích vai trò trong creative.rationale; [] khi cần concept riêng. Không ghép hai bộ kit xung đột (ví dụ không trộn \`investigative_dossier\` với \`launch_minimal\`, hoặc \`blocky_3d\` với \`stickman_cartoon\`).
style_id/style_name vẫn là tên concept của video; không cần đổi thành ID thư viện. Ưu tiên hướng người dùng đã chọn, màu thương hiệu và asset local có thật.
PHÂN BIỆT 2 NHÓM PHONG CÁCH:
- Nhóm Diễn hoạt vật thể (không chữ slide: \`world_3d\`, \`blocky_3d\`, \`cartoon_2d\`, \`stickman_cartoon\`, \`frame_by_frame\`, \`pixel_art\`): môi trường liên tục, hành động & góc máy kể chuyện trực tiếp khớp lời, KHÔNG đặt tiêu đề slide ở trên.
- Nhóm Đồ họa chữ & Thuyết trình (\`tactile_3d\`, \`isometric\`, \`launch_minimal\`, \`investigative_dossier\`, \`story_chronicle\`, v.v.): giữ vùng chữ tiêu đề/số liệu/thẻ sạch sẽ trên sân khấu thiết kế.
Không chọn chỉ vì có từ khóa AI/công nghệ. Cân nhắc khả năng dựng và asset; không dùng nhãn style thay cho kế hoạch hình cụ thể.
${STYLE_GUIDES.map(g => `- \`${g.id}\` (${g.name}) [${WORLD_ACTION_STYLE_IDS.has(g.id) ? 'vật thể diễn hoạt' : 'đồ họa chữ/slide'}]: ${g.when} Engine có thể dùng: ${g.engines.join('/')}.`).join('\n')}
Đưa đặc trưng đã chọn vào creative.direction, productionKit và render_plan/shots: geometry, vật liệu, ánh sáng, chữ, bố cục và chuyển cảnh phải thành quyết định cụ thể.
Nếu phối hai hướng, xác định hướng chính cho hình/bố cục và phạm vi của hướng phụ; không trộn hai hệ vật liệu/camera mâu thuẫn.`;
}

const FIELDS = { geometry: 'Hình khối', materials: 'Vật liệu', lighting: 'Ánh sáng', typography: 'Chữ',
  composition: 'Bố cục', motion: 'Chuyển động', transitions: 'Chuyển cảnh', avoid: 'Lỗi cần tránh', acceptance: 'Khung hình cần đạt' };
export function styleGuideReviewContext(sb = {}) {
  const guides = styleGuideIdsFor(sb).map(id => byId.get(id));
  if (!guides.length) return '';
  return `# THAM CHIẾU MỸ THUẬT ĐÃ CHỌN
Chỉ báo vấn đề quan sát được trong ảnh/dải khung hình, tôn trọng biến thể trong creative.direction và kit của video.
Không suy diễn chuyển động giữa ảnh, không đòi mọi kỹ thuật mẫu, không coi mô tả dự kiến là bằng chứng đã đạt.
${guides.map(g => `${g.name} [${g.id}]:\nKhung hình cần đạt: ${g.acceptance}\nLỗi cần tránh khi có bằng chứng: ${g.avoid}`).join('\n')}`;
}

export function styleGuideContext(sb = {}) {
  const guides = styleGuideIdsFor(sb).map(id => byId.get(id));
  if (!guides.length) return '';
  return `# HƯỚNG DẪN HIỆN THỰC MỸ THUẬT
Áp dụng kỹ thuật phù hợp concept đã chốt; yêu cầu người dùng, dữ kiện, font/asset local và productionKit cụ thể có ưu tiên hơn ví dụ tham khảo.
Giữ cùng hệ tỷ lệ, chữ, vật liệu và ánh sáng giữa các chunk. Không tự đổi duration, lời đọc, TTS hoặc audio plan để sửa hình.
Engine dưới đây là gợi ý khả năng, không bắt dùng tất cả: hiện thực engine đã khai trong render_plan bằng API thực sự có trong runtime.
${guides.map((g, i) => `## ${i === 0 ? 'Hướng chính' : 'Hướng phụ (chỉ trong phạm vi creative.direction đã chốt)'}: ${g.name} [${g.id}]\nKỹ thuật phù hợp: ${g.engines.join(', ')}.\n` + Object.entries(FIELDS).map(([key, label]) => `${label}: ${g[key]}`).join('\n')).join('\n\n')}
Kiểm hình theo acceptanceFrame và hướng đã chọn: silhouette, chủ thể/nền, chữ có dấu, vật liệu, khoảng trống và điểm nối cảnh.
Đây là tiêu chí thiết kế để kiểm bằng hình thật, không tự tạo cổng chặn, quota hiệu ứng hoặc vòng gọi model/TTS mới.`;
}
