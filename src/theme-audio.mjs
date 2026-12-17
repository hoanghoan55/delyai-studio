import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  generateEnergyArc,
  MAJOR_PROGRESSIONS,
  MINOR_PROGRESSIONS,
  MUSIC_SUBSTYLES,
} from './music-genres.mjs';
import { emphasisActionType, emphasisSfxPolicy } from './emphasis.mjs';
import { resolveVisualPresentation } from './style-guides.mjs';

export function normalizeSfxMode(value) {
  const clean = String(value || '').trim().toLowerCase();
  if (clean === 'off' || clean === 'none' || clean === 'mute') return 'off';
  if (clean === 'minimal' || clean === 'sparse' || clean === 'low') return 'minimal';
  return 'auto';
}

const SPARSE_ALLOWED_ACTIONS = new Set([
  'impact',
  'comedy-freeze',
  'stamp',
  'success',
  'wrong',
  'correct',
  'glitch',
  'whip',
  'transition',
]);

let _builtinBgmCatalog = null;
function builtinBgmCatalog() {
  if (!_builtinBgmCatalog) {
    const items = [];
    try {
      const doc = JSON.parse(fs.readFileSync(new URL('../assets/bgm/manifest.json', import.meta.url), 'utf8'));
      for (const loop of doc?.loops || []) {
        if (!loop?.id || !loop?.file || !/^[a-z0-9-]+\.(?:wav|mp3|ogg|m4a)$/i.test(loop.file)) continue;
        if (!fs.existsSync(new URL(`../assets/bgm/${loop.file}`, import.meta.url))) continue;
        items.push(loop);
      }
    } catch {}
    _builtinBgmCatalog = items;
  }
  return _builtinBgmCatalog;
}

function builtinBgmById(id) {
  const key = String(id || '').trim();
  return key ? (builtinBgmCatalog().find(loop => loop.id === key) || null) : null;
}

export function selectAutoBuiltinBgm(identity = {}, duration = 30, { noVo = false, beatLocked = false, targetBpm = 0 } = {}) {
  const catalog = builtinBgmCatalog();
  if (!catalog.length) return null;
  const byId = id => catalog.find(item => item.id === id) || null;
  const dur = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : 30;
  const topic = String(identity.id || '');
  const substyle = String(identity.substyle || '');
  const family = String(identity.bgmFamily || '');

  let preferredIds;
  if (family === 'noir-dossier' || topic === 'investigative' || substyle === 'investigative-noir') {
    preferredIds = noVo
      ? ['noir-dossier-showreel-30s', 'cinematic-doc-showreel-30s', 'story-showreel-30s']
      : (dur > 95 ? ['noir-dossier-120s', 'noir-dossier-90s', 'cinematic-doc-120s'] : ['noir-dossier-90s', 'noir-dossier-120s', 'cinematic-doc-90s']);
  } else if (family === 'news-pulse') {
    preferredIds = noVo
      ? ['news-pulse-showreel-30s', 'tech-showreel-30s']
      : (dur <= 65 ? ['news-pulse-60s', 'news-pulse-90s'] : ['news-pulse-90s', 'news-pulse-60s']);
  } else if (family === 'piano-healing') {
    preferredIds = noVo
      ? ['piano-healing-showreel-30s', 'chill-rnb-showreel-30s']
      : (dur <= 65 ? ['piano-healing-60s', 'piano-healing-90s'] : ['piano-healing-90s', 'piano-healing-60s', 'chill-rnb-120s']);
  } else if (family === 'viet-heritage') {
    preferredIds = noVo
      ? ['viet-heritage-showreel-30s', 'epic-history-showreel-30s']
      : (dur <= 65 ? ['viet-heritage-60s', 'viet-heritage-90s'] : ['viet-heritage-90s', 'viet-heritage-60s']);
  } else if (family === 'epic-history') {
    preferredIds = noVo
      ? ['epic-history-showreel-30s', 'cinematic-doc-showreel-30s']
      : (dur <= 65 ? ['epic-history-60s', 'epic-history-90s'] : ['epic-history-90s', 'cinematic-doc-120s']);
  } else if (family === 'quirky-comedy') {
    preferredIds = noVo
      ? ['quirky-comedy-showreel-30s', 'funk-showreel-30s']
      : (dur <= 65 ? ['quirky-comedy-60s', 'quirky-comedy-90s'] : ['quirky-comedy-90s', 'quirky-comedy-60s']);
  } else if (family === 'kinetic-showreel' || (!family && beatLocked && noVo && targetBpm >= 120 && targetBpm <= 136)) {
    preferredIds = dur <= 35
      ? ['kinetic-showreel-30s', 'kinetic-showreel-60s', 'kinetic-showreel-90s']
      : dur <= 65
        ? ['kinetic-showreel-60s', 'kinetic-showreel-90s', 'kinetic-showreel-30s']
        : ['kinetic-showreel-90s', 'kinetic-showreel-60s', 'kinetic-showreel-30s'];
  } else if (family === 'acoustic-koc') {
    preferredIds = noVo
      ? ['acoustic-koc-showreel-30s', 'funk-showreel-30s']
      : (dur <= 65 ? ['acoustic-koc-60s', 'acoustic-koc-90s'] : ['acoustic-koc-90s', 'acoustic-koc-60s']);
  } else if (family === 'luxury-velvet') {
    preferredIds = noVo
      ? ['luxury-velvet-showreel-30s', 'neosoul-showreel-30s']
      : (dur <= 65 ? ['luxury-velvet-60s', 'luxury-velvet-90s'] : ['luxury-velvet-90s', 'luxury-velvet-60s']);
  } else if (family === 'cyber-pulse') {
    preferredIds = noVo
      ? ['cyber-pulse-showreel-30s', 'tech-showreel-30s']
      : (dur <= 65 ? ['cyber-pulse-60s', 'cyber-pulse-90s'] : ['cyber-pulse-90s', 'cyber-pulse-60s', 'cinematic-doc-120s']);
  } else if (family === 'curious-science') {
    preferredIds = noVo
      ? ['curious-science-showreel-30s', 'story-showreel-30s']
      : (dur <= 65 ? ['curious-science-60s', 'curious-science-90s'] : ['curious-science-90s', 'curious-science-60s']);
  } else if (family === 'lofi-focus') {
    preferredIds = noVo
      ? ['lofi-focus-showreel-30s', 'chill-rnb-showreel-30s']
      : (dur <= 65 ? ['lofi-focus-60s', 'lofi-focus-90s'] : ['lofi-focus-90s', 'lofi-focus-60s']);
  } else if (topic === 'dramatic' || substyle === 'dark-cyber' || (substyle === 'cinematic-hybrid' && topic !== 'nature')) {
    preferredIds = noVo
      ? ['cinematic-doc-showreel-30s', 'story-showreel-30s', 'tech-showreel-30s']
      : (dur > 95 ? ['cinematic-doc-120s', 'cinematic-doc-90s'] : ['cinematic-doc-90s', 'story-pulse-60s', 'story-flow-30s']);
  } else if (substyle === 'funk-creator' || substyle === 'groovy-hiphop' || topic === 'playful') {
    preferredIds = noVo
      ? ['funk-showreel-30s', 'neosoul-vocal-showreel-30s']
      : (dur <= 45 ? ['funk-shorts-30s', 'funk-shorts-60s'] : ['funk-shorts-60s', 'funk-shorts-30s']);
  } else if (topic === 'business') {
    preferredIds = noVo
      ? ['neosoul-showreel-30s', 'neosoul-vocal-showreel-30s', 'tech-showreel-30s']
      : (dur <= 45 ? ['neosoul-groove-30s', 'neosoul-groove-60s'] : ['neosoul-groove-60s', 'neosoul-groove-30s']);
  } else if (topic === 'nature' || substyle === 'ambient-ethereal') {
    preferredIds = noVo
      ? ['chill-rnb-showreel-30s', 'neosoul-showreel-30s']
      : (dur <= 45 ? ['chill-rnb-30s', 'chill-rnb-90s'] : dur <= 95 ? ['chill-rnb-90s', 'chill-rnb-120s'] : ['chill-rnb-120s', 'chill-rnb-90s']);
  } else if (substyle === 'upbeat-indie' || substyle === 'synthwave-pulse') {
    preferredIds = noVo
      ? ['synth-indie-showreel-30s', 'tech-showreel-30s']
      : (dur > 75 ? ['synth-indie-120s', 'synth-indie-60s'] : ['synth-indie-60s', 'synth-indie-120s']);
  } else if (topic === 'technology' || substyle === 'minimal-tech' || substyle === 'future-garage') {
    preferredIds = noVo
      ? ['tech-showreel-30s', 'synth-indie-showreel-30s']
      : (dur <= 45 ? ['tech-groove-30s', 'tech-pulse-60s'] : ['tech-pulse-60s', 'tech-groove-30s']);
  } else if (substyle === 'lofi-chillhop') {
    preferredIds = noVo
      ? ['chill-rnb-showreel-30s', 'neosoul-showreel-30s']
      : (dur <= 45 ? ['chill-rnb-30s', 'chill-rnb-90s'] : dur <= 95 ? ['chill-rnb-90s', 'chill-rnb-120s'] : ['chill-rnb-120s', 'chill-rnb-90s']);
  } else {
    preferredIds = noVo
      ? ['story-showreel-30s', 'cinematic-doc-showreel-30s']
      : (dur <= 45 ? ['story-flow-30s', 'story-pulse-60s'] : dur <= 75 ? ['story-pulse-60s', 'cinematic-doc-90s'] : ['cinematic-doc-90s', 'cinematic-doc-120s']);
  }

  let chosen = preferredIds.map(byId).find(Boolean) || catalog[0];
  if (beatLocked && targetBpm >= 40 && targetBpm <= 240 && chosen && Math.abs((chosen.bpm || 0) - targetBpm) > 16) {
    const showreelPool = catalog.filter(item => /showreel/i.test(item.id));
    const pool = showreelPool.length ? showreelPool : catalog;
    chosen = [...pool].sort((a, b) =>
      (Math.abs((a.bpm || 0) - targetBpm) - Math.abs((b.bpm || 0) - targetBpm))
      || (Math.abs((a.dur || 30) - dur) - Math.abs((b.dur || 30) - dur))
    )[0] || chosen;
  }
  return chosen;
}

const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const MAJOR_PROG_LIST = Object.values(MAJOR_PROGRESSIONS);
const MINOR_PROG_LIST = Object.values(MINOR_PROGRESSIONS);
const ARP_MODES = ['up', 'down', 'pendulum', 'sparkle', 'ostinato'];
const CHORD_COLORS = ['triad', 'seventh', 'add9', 'sus2'];
const MOTIF_SHAPES = [
  [0, 2, 4, 3],
  [0, 3, 2, 5],
  [4, 2, 1, 0],
  [0, 1, 4, 6],
  [2, 4, 3, 5],
  [0, 4, 6, 4],
];

const profiles = [
  { id: 'technology', words: /\b(api|github|repo|code|coding|developer|lap trinh|phan mem|du lieu|data|ai|model|chip|may tinh|cong nghe)\b/g, style: 'cinematic', bpm: 104, mode: 'minor', energy: .64, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] },
  { id: 'nature', words: /\b(thien nhien|moi truong|rung|bien|cay xanh|dong vat|wildlife|nature|forest|ocean|he sinh thai)\b/g, style: 'ambient', bpm: 82, mode: 'major', energy: .42, layers: ['pad', 'arp', 'lead'] },
  { id: 'business', words: /\b(doanh nghiep|kinh doanh|tai chinh|chi phi|ngan sach|dau tu|san pham|business|finance|startup|customer|khach hang)\b/g, style: 'chill', bpm: 100, mode: 'major', energy: .52, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] },
  { id: 'science', words: /\b(khoa hoc|vu tru|hanh tinh|tham hiem|khong gian|science|space|universe|discovery|kham pha)\b/g, style: 'cinematic', bpm: 92, mode: 'minor', energy: .62, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] },
  { id: 'playful', words: /\b(tro choi|game|vui nhon|hai huoc|tre em|cartoon|playful|thu vi)\b/g, style: 'upbeat', bpm: 122, mode: 'major', energy: .74, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] },
  { id: 'dramatic', words: /\b(nguy hiem|khung hoang|kinh di|bi an|tham hoa|canh bao|threat|danger|horror|crisis)\b/g, style: 'tension', bpm: 96, mode: 'minor', energy: .62, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] },
  { id: 'investigative', words: /\b(dieu tra|ho so|vu an|dai an|tham o|lua dao|rua tien|toi pham|pha an|phan quyet|toa an|tu hinh|chung than|chung cu|investigative|dossier|noir|true crime|scandal|fraud|verdict|trial|johnny harris|vox)\b/g, style: 'tension', bpm: 88, mode: 'minor', energy: .48, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] },
];
const fallback = { id: 'editorial', style: 'cinematic', bpm: 98, mode: 'minor', energy: .58, layers: ['bass', 'pad', 'arp', 'lead', 'drums'] };

const EMOTIONAL_STORY_RE = /\b(cam xuc|nghen lai|chia xa|mat mat|nuoc mat|co don|buon|chua lanh|tam su|lang dong|hoai niem|nho nhung|lan cuoi|so lan con lai)\b/;

/* Khớp NFC giữ dấu tiếng Việt cho các từ dễ trùng (nói/nối, đêm/đếm, chuyện/chuyển, thế/thẻ, nhận/nhãn);
   chỉ dùng bản không dấu cho cụm nhiều từ hoặc thuật ngữ tiếng Anh rõ nghĩa. */
const actionRules = [
  ['comedy-freeze', /(?:\b(?:comedy-freeze|freeze|bwtwist|twist|record.?scratch)\b|đóng băng|trắng đen|quay xe|ngắt nhạc|tự trào|khoan đã|bất ngờ hài)/, /\b(?:dong bang|trang den|quay xe|ngat nhac|tu trao|khoan da|bat ngo hai)\b/],
  ['wrong', /(?:\b(?:wrong|buzz)\b|sai lầm|lỗi sai|đánh dấu x|dấu x|gạch chéo|gạch đỏ|storychecklist|báo sai|không nên|tránh lỗi|thất bại|bị sai|bản cũ|giật khựng|giật khung)/, /\b(?:sai lam|loi sai|danh dau x|dau x|gach cheo|gach do|bao sai|khong nen|tranh loi|that bai|bi sai|ban cu|giat khung)\b/],
  ['correct', /(?:\b(?:correct|ding)\b|đúng chuẩn|chính xác|dấu tick|tick xanh|tích xanh|bản mới|mượt 60fps|chuẩn rồi|hợp lệ|bật thành công)/, /\b(?:dung chuan|chinh xac|dau tick|tick xanh|tich xanh|ban moi|muot 60fps|chuan roi|hop le|bat thanh cong)\b/],
  ['stamp', /(?:\b(?:stamp|verdict|classified|confidential|storystamp)\b|đóng mộc|mộc đỏ|con dấu|niêm phong|đóng dấu|sập xuống|phán quyết|tuyên án|truy nã)/, /\b(?:dong moc|moc do|con dau|niem phong|dong dau|sap xuong|phan quyet|tuyen an|truy na)\b/],
  ['highlight', /(?:\b(?:highlight|marker)\b|dạ quang|bôi vàng|tô vàng|gạch chân|gạch dòng|bút dạ|gạch bỏ)/, /\b(?:da quang|boi vang|to vang|gach chan|gach dong|but da|gach bo)\b/],
  ['paper', /(?:\b(?:dossier|paper|folio)\b|hồ sơ|bìa hồ sơ|lật giấy|trải giấy|xấp giấy|thẻ chứng cứ|tài liệu mật|rút thẻ|vỏ bọc)/, /\b(?:ho so|bia ho so|lat giay|trai giay|xap giay|the chung cu|tai lieu mat|rut the|vo boc)\b/],
  ['teletype', /(?:\b(?:gps|archive|teletype)\b|tọa độ|kinh độ|vĩ độ|định vị|mốc năm|địa danh|thẻ chương|phần 1|phần 2|phần 3|mã số|khóa tọa độ)/, /\b(?:toa do|kinh do|vi do|dinh vi|moc nam|dia danh|the chuong|phan 1|phan 2|phan 3|ma so|khoa toa do)\b/],
  ['whip', /(?:\b(?:whip|speedramp|speed curve)\b|đường cong tốc độ|tăng tốc|vụt qua|cut nhanh|lướt nhanh|chuyển cảnh nhanh|kéo tốc độ|whoosh nhanh)/, /\b(?:duong cong toc do|tang toc|vut qua|cut nhanh|luot nhanh|chuyen canh nhanh|keo toc do|whoosh nhanh)\b/],
  ['click', /(?:\b(?:click|toggle|switch|commentcard|tutorialframe)\b|bấm nút|nhấn nút|nhấp chuột|bật công tắc|tắt công tắc|bật motion blur|mở khung|ghim bình luận|chọn mục)/, /\b(?:bam nut|nhan nut|nhap chuot|bat cong tac|tat cong tac|bat motion blur|mo khung|ghim binh luan|chon muc)\b/],
  ['glitch', /(?:\b(?:glitch|error|bug)\b|nhiễu|lỗi hình|hỏng|vỡ màn hình|cảnh báo|nguy cơ|sự cố|rủi ro)/, /\b(?:loi hinh|vo man hinh|canh bao|nguy co|su co|rui ro)\b/],
  ['success', /(?:\b(?:finish|complete|success|done)\b|hoàn thành|thành công|xác nhận|kết quả|đạt được|thắng lợi|tối ưu|xong)/, /\b(?:hoan thanh|thanh cong|xac nhan|ket qua|dat duoc|thang loi|toi uu)\b/],
  ['node-connect', /(?:\b(?:link|connect|network|pipeline)\b|kết nối|liên kết|mạng lưới|đường dẫn|truyền dữ liệu|nối\s)/, /\b(?:ket noi|lien ket|mang luoi|duong dan|truyen du lieu)\b/],
  ['typing', /(?:\b(?:typing|type|terminal|cursor|prompt)\b|gõ chữ|đánh máy|nhập lệnh|gõ lệnh|code xuất hiện|dòng lệnh|con trỏ)/, /\b(?:go chu|danh may|nhap lenh|go lenh|code xuat hien|dong lenh|con tro)\b/],
  ['counter', /(?:\b(?:counter|count|metric|kpi)\b|đếm|tăng số|giảm số|thống kê|con số|phần trăm|%|biểu đồ|chỉ số|số liệu|tiến độ|tỉ lệ|tỷ lệ)/, /\b(?:dem so|tang so|giam so|thong ke|con so|phan tram|bieu do|chi so|so lieu|tien do|ti le|ty le)\b/],
  ['transition', /(?:\b(?:zoom|pan|move|slide|transition|swoop)\b|chuyển cảnh|di chuyển|trượt|xoay|lướt|lật trang)/, /\b(?:chuyen canh|di chuyen|lat trang)\b/],
  ['impact', /(?:\b(?:impact|collision|explosion|cta)\b|va chạm|nổ tung|đập mạnh|bùng nổ|đột phá|nhấn mạnh|call to action)/, /\b(?:va cham|no tung|dap manh|bung no|dot pha|nhan manh|call to action)\b/],
  ['reveal', /(?:\b(?:reveal|appear|show|pop|badge|chip|tag|card|storypill|traitpills)\b|hiện ra|xuất hiện|mở ra|bật sáng|lộ diện|thẻ\s|nhãn\s|hộp\s)/, /\b(?:hien ra|xuat hien|mo ra|bat sang|lo dien)\b/],
];

const hash = value => crypto.createHash('sha256').update(String(value)).digest();
const density = (tl, t) => (tl.vo || []).some(v => t >= v.t - .05 && t < v.t + v.d + .1);

function pickSubstylePool(chosenId, words) {
  if (chosenId === 'technology') {
    const isNews = /\b(tin tuc|tong hop|top \d|ban tin|diem tin|tuan|cap nhat|news|weekly|digest|roundup|bulletin)\b/.test(words);
    const isShowcase = /\b(quang ba|dich vu|san pham|showcase|platform|delyai|website|landing page|ung dung|giai phap|startup|khach hang|tien loi|tiet kiem)\b/.test(words);
    const isDev = /\b(github|repo|code|coding|developer|lap trinh|terminal|api|thu vien|source|nguyen li|giai thich)\b/.test(words);
    const isCyber = /\b(bao mat|an ninh|lo hong|nguy co|threat|hacker|canh bao|rui ro)\b/.test(words);
    const isEpic = /\b(dot pha|trailer|cinematic|epic|dien anh|tuong lai|sieu tri tue)\b/.test(words);

    if (isNews) return ['upbeat-indie', 'synthwave-pulse', 'minimal-tech'];
    if (isDev) return ['lofi-chillhop', 'minimal-tech', 'future-garage'];
    if (isShowcase) return ['upbeat-indie', 'future-garage', 'minimal-tech', 'synthwave-pulse'];
    if (isCyber) return ['dark-cyber', 'synthwave-pulse', 'minimal-tech'];
    if (isEpic) return ['cinematic-hybrid', 'synthwave-pulse', 'dark-cyber'];
    return ['minimal-tech', 'synthwave-pulse', 'lofi-chillhop', 'future-garage', 'upbeat-indie', 'cinematic-hybrid'];
  }
  if (chosenId === 'business') return ['lofi-chillhop', 'upbeat-indie', 'minimal-tech', 'future-garage'];
  if (chosenId === 'nature') return ['ambient-ethereal', 'lofi-chillhop', 'cinematic-hybrid'];
  if (chosenId === 'science') return ['cinematic-hybrid', 'ambient-ethereal', 'minimal-tech', 'synthwave-pulse'];
  if (chosenId === 'playful') return ['upbeat-indie', 'future-garage'];
  if (chosenId === 'dramatic') return ['dark-cyber', 'cinematic-hybrid'];
  if (chosenId === 'investigative') return ['investigative-noir', 'cinematic-hybrid'];
  return ['lofi-chillhop', 'minimal-tech', 'upbeat-indie', 'cinematic-hybrid', 'future-garage', 'synthwave-pulse'];
}

function detectBgmFamily(words, { scriptGenre = '', styleGuides = [], chosenId = '' } = {}) {
  if (scriptGenre === 'investigative' || styleGuides.includes('investigative_dossier') || chosenId === 'investigative') {
    return 'noir-dossier';
  }
  if (/\b(cybersecurity|an ninh mang|bao mat|lo hong|zero[\s-]?day|hacker|tan cong mang|ma doc|ransomware|phishing|deepfake|nguy co ai|ai nguy hiem|canh bao nguy|data breach|ro ri du lieu|dark web)\b/.test(words)
    || (chosenId === 'dramatic' && /\b(ai|cong nghe|cyber|mang|du lieu|he thong)\b/.test(words))) {
    return 'cyber-pulse';
  }
  if (/\b(su viet|lich su viet nam|dai viet|van lang|au lac|bach dang|dien bien phu|chi lang|dong da|nha tran|nha ly|nha le|nha nguyen|vua hung|ngo quyen|tran hung dao|quang trung|le loi|hai ba trung|ba trieu|trieu dai|co trang|a dong|dan tranh|van hoa viet|di san viet)\b/.test(words)) {
    return 'viet-heritage';
  }
  if (scriptGenre === 'parable_twist') {
    return /\b(vua|hoang de|chiec khien|ngon giao|guom|thanh kiem|lau dai|hiep si|cuoc chien|van quan|trieu dai|lich su|trung co)\b/.test(words) ? 'epic-history' : 'quirky-comedy';
  }
  if (styleGuides.includes('story_chronicle')
    || /\b(tieu su|cuoc doi|giai thoai|danh nhan|oversimplified|ho so vuot thoi gian|su ky)\b/.test(words)) {
    return 'epic-history';
  }
  if (scriptGenre === 'documentary' || /\b(lich su|chien thang|khang chien|khoi nghia|cach mang|chien tranh|the chien|de che|co dai|trung co|phim tai lieu|chinh su|su thi|documentary|historical|chronicle)\b/.test(words)) {
    return 'epic-history';
  }
  if (scriptGenre === 'news_brief' || /\b(ban tin|diem tin|tin tuc|tin nhanh|tin nong|thoi su|breaking news|news brief|tong hop tin)\b/.test(words)) {
    return 'news-pulse';
  }
  if (scriptGenre === 'affiliate_review' || /\b(koc|kol|shopee|lazada|tiki|tiktok shop|affiliate|tiep thi lien ket|gio hang|link mua|chot don|deal hoi|voucher|unbox|dap hop|review san pham|danh gia san pham|my pham|skincare|lifestyle)\b/.test(words)) {
    return 'acoustic-koc';
  }
  if (/\b(cao cap|sang trong|xa xi|dang cap|thuong luu|tinh hoa|luxury|premium|prestige|exclusive|haute|dong ho cao cap|nuoc hoa|trang suc|resort|biet thu|khach san 5 sao|fine dining|brand film)\b/.test(words)
    || (scriptGenre === 'commercial' && !/\b(shopee|lazada|gia re|sale|khuyen mai|koc|saas|api|phan mem)\b/.test(words))) {
    return 'luxury-velvet';
  }
  if (scriptGenre === 'tutorial' || /\b(huong dan|tung buoc|step[\s-]?by[\s-]?step|onboarding|bai giang|dao tao|cach lam|cach cai dat|cach dung|cach su dung|cach tao|cach thiet lap|tutorial|how[\s-]?to|walkthrough|live coding)\b/.test(words)) {
    return 'lofi-focus';
  }
  if (chosenId === 'science' || /\b(kurzgesagt|khoa hoc|vu tru|hanh tinh|thien ha|ho den|luong tu|vat ly|sinh hoc|tien hoa|nguyen tu|phan tu|dna|he mat troi|khong gian|kham pha khoa hoc|kham pha vu tru|space|universe|cosmos|quantum|astrophysics)\b/.test(words)) {
    return 'curious-science';
  }
  if (scriptGenre === 'poetic_essay' || /\b(tan van|chiem nghiem|triet ly|chua lanh|tam su|cam xuc|nghen lai|lang dong|nuoc mat|chia xa|mat mat|co don|nho nhung|hoai niem|lan cuoi|so lan con lai|healing|mindful|poetic|sau lang|binh yen|tinh lang)\b/.test(words)) {
    return 'piano-healing';
  }
  if (scriptGenre === 'satire_comedy' || /\b(cham biem|trao phung|ca khia|meme|quay xe|di dom|hai kich|troll|satire|parody|quirky)\b/.test(words)
    || (/\b(hai|hai huoc|comedy|funny)\b/.test(words) && !/\b(tro choi|game|tre em)\b/.test(words))) {
    return 'quirky-comedy';
  }
  if (/\b(kinetic|kinetic typography|beat[\s-]?locked|128\s*bpm|fast cut|don dap)\b/.test(words)) {
    return 'kinetic-showreel';
  }
  return '';
}

export function audioIdentity(brief, creative = {}, opts = {}) {
  const styleList = Array.isArray(opts?.styleGuides) ? opts.styleGuides : [];
  const source = [brief, creative.intent, creative.genre, creative.direction, creative.signature, creative.rationale, creative.tone, ...styleList].filter(Boolean).join(' ');
  const words = fold(source);
  const explicitInvestigative = opts?.scriptGenre === 'investigative'
    || styleList.includes('investigative_dossier')
    || /\binvestigative_dossier\b/.test(words);
  const explicitLaunch = !explicitInvestigative && (opts?.scriptGenre === 'product_launch'
    || styleList.includes('launch_minimal')
    || /\blaunch_minimal\b/.test(words));
  const explicitParable = !explicitInvestigative && !explicitLaunch && opts?.scriptGenre === 'parable_twist';
  const explicitChronicle = !explicitInvestigative && !explicitLaunch && (styleList.includes('story_chronicle')
    || /\b(story_chronicle|oversimplified|ho so vuot thoi gian)\b/.test(words)
    || opts?.scriptGenre === 'storytelling');
  const ranked = profiles.map(profile => ({ profile, score: [...words.matchAll(profile.words)].length }))
    .sort((a, b) => b.score - a.score);
  const chosen = explicitInvestigative
    ? profiles.find(p => p.id === 'investigative')
    : explicitLaunch
      ? profiles.find(p => p.id === 'technology')
      : (ranked[0]?.score ? ranked[0].profile : fallback);
  const seed = hash(words);

  const pool = pickSubstylePool(chosen.id, words);
  let subKey = pool[seed[5] % pool.length];

  if (chosen.id === 'investigative') {
    const asksCinematicWithoutNoir = /\b(cinematic|epic|trailer)\b/.test(words)
      && !/\b(noir|dossier|ho so|dieu tra|johnny harris|vox|investigative_dossier)\b/.test(words);
    subKey = asksCinematicWithoutNoir ? 'cinematic-hybrid' : 'investigative-noir';
  } else if (explicitLaunch) {
    subKey = /\bgarage\b/.test(words) ? 'future-garage' : 'minimal-tech';
  } else if (explicitParable) {
    subKey = /\b(vua|hoang de|chiec khien|ngon giao|guom|thanh kiem|lau dai|hiep si|cuoc chien|van quan|trieu dai|lich su|trung co)\b/.test(words) ? 'cinematic-hybrid' : 'upbeat-indie';
  } else if (explicitChronicle) {
    subKey = /\b(lang dong|binh yen|calm|healing|yen binh|tinh lang|buon)\b/.test(words) ? 'ambient-ethereal' : 'cinematic-hybrid';
  } else {
    if (/\b(cinematic|dien anh|trailer|epic|movie)\b/.test(words)) subKey = 'cinematic-hybrid';
    if (chosen.id !== 'dramatic' && /\b(upbeat|vui|soi dong|nang dong)\b/.test(words)) subKey = 'upbeat-indie';
    if (/\b(chill|thu gian|nhe nhang|lofi)\b/.test(words)) subKey = 'lofi-chillhop';
    if (/\b(ambient|thien|calm|yen binh)\b/.test(words)) subKey = 'ambient-ethereal';
    if (/\b(synthwave|retro|cyberpunk|neon)\b/.test(words)) subKey = 'synthwave-pulse';
    if (/\b(garage|lofi tech|minimal)\b/.test(words)) subKey = 'future-garage';
    const isEmotionalStory = EMOTIONAL_STORY_RE.test(words);
    const isCreatorRequest = !isEmotionalStory && (creative?.archetype === 'quahd-short' || /\b(qua\s*hd|quahd|creator\s*short|youtube\s*shorts|tiktok|reels|funk|groovy|hiphop|speedramp)\b/.test(words));
    if (isCreatorRequest) {
      subKey = seed[5] % 2 === 0 ? 'funk-creator' : 'groovy-hiphop';
    } else if (isEmotionalStory && subKey === 'upbeat-indie') {
      subKey = 'ambient-ethereal';
    }
  }

  const sub = MUSIC_SUBSTYLES[subKey] || MUSIC_SUBSTYLES['minimal-tech'];
  const style = sub.style;
  let mode = sub.mode;
  if (chosen.id === 'investigative' || chosen.id === 'dramatic') {
    mode = 'minor';
  } else if (explicitLaunch) {
    mode = 'major';
  } else if (/\b(upbeat|vui|soi dong|nang dong)\b/.test(words)) mode = 'major';
  else if (seed[10] % 4 === 0) {
    // Allow 25% mode flip on neutral substyles for extra harmonic color variety
    mode = mode === 'major' ? 'minor' : 'major';
  }

  const [minBpm, maxBpm] = sub.bpmRange;
  const bpm = minBpm + (seed[4] % (maxBpm - minBpm + 1));
  const energy = clamp(sub.energy + ((seed[11] % 5) - 2) * 0.03, 0.35, 0.85);
  const rootMidi = 45 + (seed[0] % 15); // A2..B3 (well within 36..72)

  const progList = mode === 'major' ? MAJOR_PROG_LIST : MINOR_PROG_LIST;
  const progression = [...progList[seed[6] % progList.length]];

  const baseShape = MOTIF_SHAPES[seed[1] % MOTIF_SHAPES.length];
  const motifShift = seed[2] % 3;
  const motif = baseShape.map((step, idx) => (step + (idx % 2 ? motifShift : 0)) % 7);

  const arpMode = seed[7] % 3 === 0
    ? ARP_MODES[seed[7] % ARP_MODES.length]
    : sub.arpMode;
  const leadVariant = seed[8] % 4;
  const chordColor = seed[9] % 3 === 0
    ? CHORD_COLORS[seed[9] % CHORD_COLORS.length]
    : sub.chordColor;

  const filterJitter = ((seed[12] % 5) - 2) * 180;
  const palette = {
    ...sub.palette,
    filterHz: clamp(sub.palette.filterHz + filterJitter, 800, 5200),
  };

  const layers = style === 'ambient'
    ? ['pad', 'arp', 'lead']
    : ['bass', 'pad', 'arp', 'lead', 'drums'];
  const bgmFamily = detectBgmFamily(words, { scriptGenre: opts?.scriptGenre, styleGuides: styleList, chosenId: chosen.id });

  return {
    id: chosen.id,
    substyle: sub.id,
    ...(bgmFamily ? { bgmFamily } : {}),
    style,
    bpm,
    mode,
    energy,
    swing: sub.swing,
    rootMidi,
    motif,
    progression,
    arpMode,
    leadVariant,
    chordColor,
    layers,
    palette,
  };
}

export function actionTypeFor(event, shot = '') {
  const raw = [event?.action, shot].filter(Boolean).join(' ').normalize('NFC').toLowerCase();
  const folded = fold(raw);
  const byText = actionRules.find(([, accentedRe, foldedRe]) => accentedRe.test(raw) || foldedRe.test(folded))?.[0] || null;
  if (byText) return byText;
  if (event?.kind === 'boom') return 'impact';
  return null;
}

/** One musical identity, one bed, and only cues anchored to visible timeline events. */
export function generateThemeAudioPlan({ brief = '', creative = {}, scenes = [], customBgm = null, customVo = null, scriptGenre = '', styleGuides = [], visualPresentation = '', sfxMode = 'auto' } = {}, tl) {
  if (!(tl?.duration > 0)) throw new Error('Timeline âm thanh cần duration > 0');
  const request = fold([brief, creative.direction, creative.intent].filter(Boolean).join(' '));
  const noMusic = customBgm?.mode === 'none' || /\b(khong (dung |can )?nhac|tat nhac|no music|mute music|without music|khong bgm)\b/.test(request);
  const explicitNoSfx = /\b(khong (dung |can )?(sfx|tieng dong|hieu ung am thanh)|tat (sfx|tieng dong)|no sfx|mute sfx)\b/.test(request);
  const reqSfxMode = normalizeSfxMode(sfxMode);
  const noVo = creative?.narration === 'none' || !(tl.vo && tl.vo.length);
  const presentationMode = resolveVisualPresentation({
    visualPresentation: visualPresentation || creative?.visualPresentation || '',
    style_guides: styleGuides,
    scriptGenre: scriptGenre || creative?.scriptGenre || '',
    archetype: creative?.archetype || '',
    videoType: creative?.videoType || '',
    brief,
    noTts: noVo,
  });
  const effectiveSfxMode = (explicitNoSfx || reqSfxMode === 'off')
    ? 'off'
    : (reqSfxMode === 'minimal' || (reqSfxMode === 'auto' && presentationMode === 'world_action'))
      ? 'minimal'
      : 'auto';
  const noSfx = effectiveSfxMode === 'off';
  const sparseSfx = effectiveSfxMode === 'minimal';
  const identity = audioIdentity(brief, creative, { scriptGenre, styleGuides });
  const beatLocked = creative?.mode === 'reel' || (noVo && Number.isFinite(tl?.bpm) && tl?.timing === 'bars');
  if (beatLocked) {
    if (Number.isFinite(tl?.bpm) && tl.bpm >= 40 && tl.bpm <= 240) identity.bpm = tl.bpm;
    else if (creative?.mode === 'reel') identity.bpm = 128;
    identity.swing = 0;
  }
  if (noVo) {
    identity.energy = clamp(identity.energy + .1, .56, .9);
    if ((creative?.mode === 'reel' || identity.style !== 'ambient') && identity.layers.length < 5) {
      identity.layers = ['bass', 'pad', 'arp', 'lead', 'drums'];
    }
  }
  const baseArc = generateEnergyArc(tl.duration, identity.energy);
  const sceneArc = (tl.scenes || []).map((scene, i, list) => {
    const actionText = fold([scenes[i]?.visual, scenes[i]?.name, scenes[i]?.render_plan?.visibleEvent].filter(Boolean).join(' '));
    const emphasis = /\b(dinh diem|bat ngo|quan trong|climax|reveal|ket qua|bung no)\b/.test(actionText) ? .15 : 0;
    const progress = list.length > 1 ? i / (list.length - 1) : 0;
    const floorE = noVo ? .44 : .25;
    const baseE = identity.energy + (noVo ? .14 * progress : .1 * progress) + emphasis - (i === list.length - 1 ? .08 : 0);
    const isInvestLast = identity.id === 'investigative' && i === list.length - 1;
    return {
      at: clamp(scene.start / tl.duration, 0, 1),
      energy: isInvestLast ? clamp(Math.min(baseE, .24), .16, .24) : clamp(baseE, floorE, .96),
    };
  });
  const arcPoints = new Map();
  for (const pt of baseArc) arcPoints.set(pt.at, pt.energy);
  const lastSceneAt = identity.id === 'investigative' && (tl.scenes || []).length > 1
    ? clamp(tl.scenes[tl.scenes.length - 1].start / tl.duration, 0, 1)
    : 1;
  for (const point of sceneArc) if (point.at > 0 && point.at < 1) arcPoints.set(point.at, point.energy);
  if (identity.id === 'investigative' && (tl.scenes || []).length > 1) {
    for (const [at, val] of [...arcPoints.entries()]) {
      if (at >= lastSceneAt) arcPoints.set(at, at >= .99 ? .16 : clamp(Math.min(val, .24), .16, .24));
    }
  }
  const arc = [...arcPoints].sort((a, b) => a[0] - b[0]).map(([at, energy]) => ({ at, energy }));
  const hasUserBgm = !noMusic && customBgm?.mode === 'user' && typeof customBgm.file === 'string' && /^[a-z0-9-]+\.wav$/.test(customBgm.file);
  const hasBuiltinBgm = !noMusic && !hasUserBgm && customBgm?.mode === 'builtin' && typeof customBgm.id === 'string' && customBgm.id.trim().length > 0;
  const embeddedVoMusic = !hasUserBgm && !hasBuiltinBgm && Boolean(customVo?.rhythm?.hasEmbeddedMusic);
  const suppressMusic = noMusic || embeddedVoMusic;
  const autoBuiltinMeta = (!suppressMusic && !hasUserBgm && !hasBuiltinBgm)
    ? selectAutoBuiltinBgm(identity, tl.duration, { noVo, beatLocked, targetBpm: identity.bpm })
    : null;
  const useBuiltinBgm = hasBuiltinBgm || Boolean(autoBuiltinMeta);
  const builtinMeta = hasBuiltinBgm ? builtinBgmById(customBgm.id) : autoBuiltinMeta;
  const customBgmGain = clamp(Number.isFinite(Number(customBgm?.gain)) ? Number(customBgm.gain) : 0.35, 0.05, 0.8);
  const userBgmBpm = (hasUserBgm && Number.isFinite(Number(customBgm?.rhythm?.bpm)) && Number(customBgm.rhythm.bpm) >= 40 && Number(customBgm.rhythm.bpm) <= 240)
    ? Math.round(Number(customBgm.rhythm.bpm))
    : (Number.isFinite(tl?.bpm) && tl.bpm >= 40 && tl.bpm <= 240 ? tl.bpm : identity.bpm);
  const autoBpm = beatLocked ? identity.bpm : (autoBuiltinMeta?.bpm || identity.bpm);
  const section = (hasUserBgm || useBuiltinBgm)
    ? {
        id: 'theme',
        start: 0,
        end: tl.duration,
        intent: hasUserBgm
          ? `Nhạc nền tải lên: ${customBgm.name || customBgm.id || customBgm.file}`
          : hasBuiltinBgm
            ? `Nhạc nền có sẵn: ${customBgm.id}`
            : `Nhạc nền tự động: ${autoBuiltinMeta.id} (${identity.id} · ${autoBuiltinMeta.mood})`,
        harmony: `${identity.mode} · giữ nguyên bản phối gốc`,
        timbre: hasUserBgm ? 'uploaded stereo WAV loop' : `built-in loop ${hasBuiltinBgm ? customBgm.id : autoBuiltinMeta.id}`,
        groove: {
          bpm: hasUserBgm ? userBgmBpm : hasBuiltinBgm ? (builtinMeta?.bpm || userBgmBpm) : autoBpm,
          swing: 0,
          humanizeMs: 0,
          velocityJitter: 0,
        },
        ...(hasUserBgm
          ? { customBgm: { id: customBgm.id || customBgm.file.replace(/\.wav$/, ''), file: customBgm.file, ...(customBgm.name ? { name: String(customBgm.name).slice(0, 120) } : {}) } }
          : { bgmId: hasBuiltinBgm ? customBgm.id.trim() : autoBuiltinMeta.id }),
        bgmGain: (hasUserBgm || hasBuiltinBgm) ? customBgmGain : (noVo ? 0.42 : 0.28),
        notes: [],
      }
    : {
        id: 'theme',
        start: 0,
        end: tl.duration,
        intent: `Chủ đề ${identity.id} (${identity.substyle}), biến tấu theo nhịp kể xuyên suốt video`,
        harmony: `${identity.mode} (${identity.chordColor}) · root MIDI ${identity.rootMidi} · motif ${identity.motif.join('-')}`,
        timbre: `pad ${identity.palette.padWave}, lead ${identity.palette.leadWave}, arp ${identity.palette.arpWave} (${identity.arpMode})`,
        groove: {
          bpm: identity.bpm,
          swing: beatLocked ? 0 : (identity.swing ?? 0.08),
          humanizeMs: beatLocked ? 0 : (identity.substyle === 'lofi-chillhop' ? 9 : 5),
          velocityJitter: noVo ? .15 : .11,
        },
        arrangement: {
          version: 3,
          substyle: identity.substyle,
          style: identity.style,
          energy: identity.energy,
          rootMidi: identity.rootMidi,
          mode: identity.mode,
          progression: identity.progression,
          chordColor: identity.chordColor,
          arpMode: identity.arpMode,
          leadVariant: identity.leadVariant,
          layers: identity.layers,
          motif: identity.motif,
          arc,
          palette: identity.palette,
        },
      };
  const cues = [];
  let lastType = '';
  let lastCueT = -999;
  const maxSparseCues = Math.max(2, Math.round(tl.duration / 8));
  const minSparseGapSec = 5.0;
  const emphasisEvents = [];
  for (const event of noSfx ? [] : tl.events || []) {
    if (!Number.isFinite(event.t) || event.t < 0 || event.t >= tl.duration - .06) continue;
    if (event.emphasis) { if (!sparseSfx) emphasisEvents.push(event); continue; }
    const shot = (tl.shots || []).find(s => s.scene === event.scene && event.t >= s.start && event.t < s.start + s.dur);
    const action = fold(event.action);
    const still = /\b(giu (hinh|yen)|dung yen|hold|static|still|khong doi|im lang)\b/.test(action);
    if (still) continue;
    const type = actionTypeFor(event, shot?.visibleEvent);
    if (!type) continue;
    if (sparseSfx) {
      if (!SPARSE_ALLOWED_ACTIONS.has(type)) continue;
      if (type === 'transition' || type === 'whip') {
        const sc = tl.scenes?.[event.scene];
        const isSceneEntry = Boolean(sc && event.scene > 0 && Math.abs(event.t - sc.start) <= 0.85);
        if (!isSceneEntry) continue;
      }
      if (cues.length >= maxSparseCues || event.t - lastCueT < minSparseGapSec) continue;
    } else if (type === lastType && !['typing', 'paper', 'teletype'].includes(type) && event.t - lastCueT < 1.2) {
      continue;
    }
    const available = Math.min(tl.duration, (tl.scenes?.[event.scene]?.start ?? 0) + (tl.scenes?.[event.scene]?.dur ?? tl.duration)) - event.t;
    if (available < .08) continue;
    lastType = type;
    lastCueT = event.t;
    const voiced = density(tl, event.t), strong = ['impact', 'success', 'glitch', 'comedy-freeze', 'wrong', 'correct', 'whip', 'click', 'stamp'].includes(type);
    const cueGain = sparseSfx
      ? (noVo ? (strong ? .48 : .38) : voiced ? (strong ? .34 : .26) : (strong ? .42 : .32))
      : (noVo ? (strong ? .64 : .52) : voiced ? (strong ? .44 : .36) : (strong ? .54 : .46));
    cues.push({
      id: `auto-${event.id}`, eventId: event.id, kind: 'action', actionType: type,
      priority: strong ? 7 : 4, offset: 0, gain: cueGain,
      pan: 0, count: ['typing', 'counter', 'node-connect', 'glitch', 'paper', 'teletype'].includes(type) ? (noVo ? 5 : 4) : (sparseSfx ? 2 : 3),
      span: Math.max(.03, Math.min(available, strong ? .34 : .45)),
    });
  }
  /* Cú nhấn giọng: chỉ chèn SFX khi timestamp đo thật (Deepgram), bỏ level 1, lệch pre-roll nhẹ và nhường >=2.2s với cue khác. */
  const cueTime = new Map((tl.events || []).map(e => e.id === undefined ? ['', -9] : [e.id, e.t]));
  for (const event of sparseSfx ? [] : emphasisEvents) {
    const policy = emphasisSfxPolicy(event.emphasis, event.timingSource);
    if (!policy.allow) continue;
    if (cues.some(c => Math.abs(((cueTime.get(c.eventId) ?? -9) + (c.offset || 0)) - (event.t + policy.offset)) < 2.2)) continue;
    const sceneEnd = Math.min(tl.duration, (tl.scenes?.[event.scene]?.start ?? 0) + (tl.scenes?.[event.scene]?.dur ?? tl.duration));
    const available = sceneEnd - event.t;
    if (available < .08) continue;
    const type = emphasisActionType(event.emphasis);
    const safeOffset = Math.max(-event.t, policy.offset);
    cues.push({
      id: `emph-${event.id}`, eventId: event.id, kind: 'action', actionType: type,
      priority: policy.level >= 3 ? 6 : 4, offset: +safeOffset.toFixed(3), gain: policy.gain,
      pan: 0, count: 1, subtle: policy.subtle, filterHz: policy.filterHz,
      span: Math.max(.03, Math.min(available - safeOffset, policy.span)),
    });
    cueTime.set(event.id, event.t);
  }
  const isEmotionalStory = EMOTIONAL_STORY_RE.test(request);
  const creatorAudioMode = !isEmotionalStory && (creative?.archetype === 'quahd-short'
    || /\b(qua\s*hd|quahd|creator\s*short|youtube\s*shorts|tiktok|reels|speedramp)\b/.test(request));
  const musicCuts = [];
  if (!suppressMusic && !isEmotionalStory && !sparseSfx && !noSfx && (creatorAudioMode || (tl.vo || []).some(v => v.beatRole === 'twist-bw'))) {
    const voList = [...(tl.vo || [])].filter(v => Number.isFinite(v.t) && v.d > 0).sort((a, b) => a.t - b.t);
    for (let vi = 0; vi < voList.length; vi++) {
      const v = voList[vi];
      if (!(v.beatRole === 'twist-bw' || (creatorAudioMode && v.dramaticPause))) continue;
      if (!(v.d > 0.25) || v.t + 0.3 >= tl.duration) continue;
      let start, end;
      if (v.d <= 1.6) {
        // Short punchy twist line: hold music off until the line finishes so drop never slams mid-word.
        start = +Math.max(0, v.t - 0.06).toFixed(3);
        end = +Math.min(tl.duration - 0.05, v.t + v.d + 0.08).toFixed(3);
      } else {
        // Longer sentence: cut only in the trailing pause before the next utterance when enough silence exists.
        const nextVo = voList[vi + 1];
        const gapAfter = nextVo ? nextVo.t - (v.t + v.d) : Math.min(0.6, tl.duration - (v.t + v.d));
        if (gapAfter < 0.38) continue;
        start = +(v.t + v.d + 0.03).toFixed(3);
        end = +Math.min(tl.duration - 0.05, start + Math.min(0.65, gapAfter - 0.05)).toFixed(3);
      }
      if (end - start >= 0.35 && !musicCuts.some(c => start < c.end + 1.5 && end > c.start - 1.5)) {
        musicCuts.push({ start, end, fadeOutMs: 65, fadeInMs: 220, ...(noSfx ? {} : { resumeSfx: 'vine-boom', resumeGain: 0.52 }) });
      }
      if (musicCuts.length >= 4) break;
    }
  }
  return {
    generator: { version: 3, identity, sfxMode: effectiveSfxMode, ...(autoBuiltinMeta ? { autoBgmId: autoBuiltinMeta.id } : {}) },
    intent: autoBuiltinMeta
      ? `Âm thanh ${identity.id} (${autoBuiltinMeta.id}) theo brief và nhịp hình`
      : `Âm thanh ${identity.id} (${identity.substyle}) theo brief và nhịp hình`,
    ending: 'Rút dần lớp nhạc và kết thúc gọn cùng hình cuối',
    musicContinuity: 'continuous',
    silenceIntent: embeddedVoMusic
      ? (noSfx
          ? 'Giọng đọc tải lên đã có sẵn nhạc nền và đã tắt hiệu ứng âm thanh'
          : 'Giọng đọc tải lên đã có sẵn nhạc nền — giữ nguyên bản phối gốc và tắt nhạc AI tự động')
      : (noMusic && noSfx ? 'Người dùng yêu cầu tắt cả nhạc và hiệu ứng âm thanh'
          : noMusic ? 'Người dùng yêu cầu tắt nhạc nền'
            : noSfx ? 'Người dùng yêu cầu tắt SFX — chỉ giữ giọng đọc & nhạc nền'
              : sparseSfx ? 'Chế độ SFX tối giản cho diễn hoạt vật thể — giữ khoảng thở tự nhiên, không chèn âm UI dày đặc'
                : 'Không có sự kiện âm thanh phù hợp thì giữ khoảng lặng'),
    musicGain: suppressMusic ? 0 : (noVo ? .46 : .3), sfxGain: noSfx ? 0 : (sparseSfx ? (noVo ? .65 : .52) : (noVo ? .88 : .8)), duck: noVo ? .82 : .72, space: noVo ? .16 : .1,
    mix: { mode: 'balanced', musicDb: noVo ? -4.5 : -8, sfxDb: sparseSfx ? (noVo ? -2.5 : -3.5) : (noVo ? -.5 : -1), musicDuckDb: noVo ? -1.5 : ((hasUserBgm || useBuiltinBgm) ? -4.5 : -3), sfxDuckDb: noVo ? -1 : -2 },
    sections: suppressMusic ? [] : [section], cues,
    ...(embeddedVoMusic ? { embeddedVoMusic: true } : {}),
    ...(musicCuts.length && !suppressMusic ? { musicCuts } : {}),
  };
}
