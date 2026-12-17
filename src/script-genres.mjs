/**
 * Multi-genre script architecture (pure ES module shared across backend & web UI).
 * Avoids forcing a single YouTube-retention / Quạ HD template on every topic or 9:16 video.
 */

const HUMOR_TREND_RE = /(?:hài|meme|cà\s*khịa|châm\s*biếm|trào\s*phúng|dí\s*dỏm|tếu|quay\s*xe|drama|comedy|satire|funny|parody)/i;
const CREATOR_SHORT_RE = /(?:quạ\s*hd|quahd|creator\s*short|speedramp|mẹo\s*edit|before\s*\/\s*after|edit\s*(?:video|capcut)|capcut|premiere\s*pro)/i;
const SHORT_PLATFORM_RE = /(?:tiktok|shorts|reels)/i;
const SHORT_PLATFORM_HINTS_RE = /(?:mẹo|tips|nhanh|jump\s*cut|trend\s*edit|quạ)/i;
const AFFILIATE_RE = /\b(shopee|lazada|tiki|amazon|shopify|tiktok\s*shop|affiliate|tiếp thị liên kết|giỏ hàng|link mua|chốt đơn|review sản phẩm|unboxing|worth\s+buying|product\s+review|honest\s+review)\b/i;
const NEWS_RE = /(?:bản\s*tin|điểm\s*tin|tin\s*tức|tin\s*nhanh|tin\s*nóng|cập\s*nhật\s*(?:thị\s*trường|tin|công\s*nghệ)|breaking\s*news|news\s*brief|market\s*update|tech\s*news|daily\s*brief|weekly\s*roundup)/i;
const INVESTIGATIVE_RE = /(?:điều\s*tra|phanh\s*phui|vụ\s*án|hồ\s*sơ(?:\s*mật|\s*vụ\s*án)?|đại\s*án|tham\s*nhũng|rửa\s*tiền|công\s*ty\s*ma|tử\s*hình|tội\s*phạm|bóc\s*phốt|vạch\s*trần|bê\s*bối|bí\s*mật\s*đằng\s*sau|johnny\s*harris|vox\s*style|true\s*crime|investigative|whistleblower|conspiracy)/i;
const DOCUMENTARY_RE = /(?:lịch\s*sử|chiến\s*thắng|kháng\s*chiến|chống\s+(?:thực\s*dân|ngoại\s*xâm|đế\s*quốc|quân\s+xâm\s*lược)|khởi\s*nghĩa|cách\s*mạng\s+tháng\s*tám|chiến\s*tranh\s+(?:thế\s*giới|việt\s*nam|đông\s*dương)|trận\s+(?:bạch\s*đằng|điện\s*biên|chi\s*lăng|đống\s*đa)|phim\s*tài\s*liệu|phóng\s*sự|chính\s*sử|documentary|triều\s*đại|vua\s|ngô\s*quyền|trần\s*hưng\s*đạo)/i;
const POETIC_RE = /(?:tản\s*văn|chiêm\s*nghiệm|triết\s*lý|chữa\s*lành|tâm\s*sự|cảm\s*xúc\s*sâu|lắng\s*đọng|thơ\s|essay|poetic|mindful|healing|câu\s*nói\s*truyền\s*cảm\s*hứng)/i;
const PRODUCT_TECH_NOUN = String.raw`(?:saas|\bapi\b|\bsdk\b|\bcli\b|phần\s*mềm|ứng\s*dụng|\bapp\b|nền\s*tảng|chatbot(?:\s*ai)?|ai\s*agent|tính\s*năng(?:\s*mới)?|phiên\s*bản(?:\s*mới)?|công\s*cụ\s*ai|web\s*app|software|platform|framework|developer\s*tool|ai\s*model)`;
const PRODUCT_LAUNCH_RE = new RegExp(
  String.raw`(?:ra\s*mắt\s*(?:sản\s*phẩm\s*)?${PRODUCT_TECH_NOUN}|${PRODUCT_TECH_NOUN}[^\n.;]{0,28}(?:ra\s*mắt|mới\s*ra\s*mắt)|(?:giới\s*thiệu|quảng\s*bá|quảng\s*cáo|demo|showcase|ra\s*mắt|launch(?:ing)?|introducing)\s*(?:cho\s*|our\s+|a\s+|the\s+)?(?:sản\s*phẩm\s*|dịch\s*vụ\s*)?${PRODUCT_TECH_NOUN}|(?:video|clip|làm\s*video)(?:\s+\d+\s*(?:s|giây))?\s+(?:về|cho|about|for)\s+${PRODUCT_TECH_NOUN}|\bsaas\b|product\s*launch|launch\s*video|kiểu\s*elevenlabs|elevenlabs\s*style|apple\s*keynote)`,
  'i',
);
const FABLE_EXCLUDE_RE = /chú\s*(?:thỏ|mèo|chó|gấu|chim|rùa|sóc|cáo)|cổ\s*tích|ngụ\s*ngôn/i;
const CHRONICLE_EXPLICIT_RE = /oversimplified|sử\s*ký|hồ\s*sơ\s*vượt\s*thời\s*gian/i;
const STICKMAN_BRIEF_RE = /(?:stickman|stikman|stick\s*figure|người\s*que|nguoi\s*que)/i;
const BLOCKY_3D_BRIEF_RE = /(?:roblox|brookhaven|bacon\s*hair|blocky\s*3d|machinima|nhân\s*vật\s*khối\s*3d)/i;
const CHRONICLE_STORY_RE = /(?:tiểu\s*sử|cuộc\s*đời|giai\s*thoại|oversimplified|hồ\s*sơ\s*vượt\s*thời\s*gian|sử\s*ký(?:\s*minh\s*họa)?|kể\s*chuyện\s*(?:lịch\s*sử|cuộc\s*đời|nhân\s*vật|danh\s*nhân|có\s*thật)|(?:kể\s*chuyện|câu\s*chuyện)\s+(?:về\s+)?(?:ông|bà|vua|tướng|nhà\s+\w+|cậu\s*bé|danh\s*nhân|nhân\s*vật)|biography\s+of|the\s+(?:true\s+)?story\s+of|rise\s+and\s+fall\s+of|how\s+[a-z0-9\s]{2,30}\s+(?:changed|conquered|built|survived))/i;
const CHRONICLE_PROPER_RE = /(?:[kK]ể\s*(?:câu\s*)?chuyện|[cC]âu\s*chuyện)\s+về\s+[A-ZĐÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ]/u;
const CUSTOM_STYLE_OVERRIDE_RE = /\b(3d|three\.?js|webgl|isometric|cyberpunk|synthwave|pixel\s*art|bauhaus|aurora|glassmorphism|liquid|shader|kính\s*mờ|sóng\s*lỏng|đẳng\s*trục|cắt\s*dán|collage|kurzgesagt|duolingo)\b/i;
const COMMERCIAL_RE = /(?:quảng\s*cáo|\btvc\b|brand\s*film|thương\s*hiệu|ra\s*mắt\s*(?:sản\s*phẩm|app|thương\s*hiệu)|khai\s*trương|giới\s*thiệu\s*(?:quán|công\s*ty|doanh\s*nghiệp|dịch\s*vụ|ứng\s*dụng|app)|promo|commercial|trailer)/i;
const STORYTELLING_RE = /(?:kể\s*chuyện|câu\s*chuyện|truyện\s*(?:ngắn|cổ\s*tích|ngụ\s*ngôn)|phim\s*ngắn|hoạt\s*hình\s*2d|cartoon|cổ\s*tích|ngụ\s*ngôn|hành\s*trình\s*của|nhật\s*ký|storytelling|short\s*film)/i;
const PARABLE_TWIST_RE = /(?:nghịch\s*lý|ngụ\s*ngôn\s*(?:hiện\s*đại|bẻ\s*lái|shorts)?|tiến\s*thoái\s*lưỡng\s*nan|thế\s*kẹt|đố\s*mẹo|câu\s*đố\s*(?:logic|tử\s*thần|hóc\s*búa)|(?:chuyện|điều)\s*gì\s*xảy\s*ra\s*nếu|giả\s*sử\s*nếu|giáo\s*[^\n.;]{0,36}khiên|ricksclips|ted[\s-]?ed\s*riddle|\bparadox\b|thought\s*experiment|unstoppable\s+spear)/i;
const EXPLAINER_ASK_RE = /(?:giải\s*thích|cơ\s*chế|quy\s*trình|hoạt\s*động\s*như\s*thế\s*nào|là\s*gì\b)|\b(?:explain(?:ing|ed)?|how\s+(?:does|do|it)\s+works?|how\s+[a-z0-9\s]{2,28}\s+works|what\s+is\b|why\s+(?:does|do|is)\b|under\s+the\s+hood|mechanism\s+of)\b/i;
const TUTORIAL_RE = /(?:hướng\s*dẫn|từng\s*bước|cách\s+(?:làm|cài\s*đặt|dùng|sử\s*dụng|tạo|thiết\s*lập)|bài\s*giảng|đào\s*tạo|onboarding|tutorial|how[\s-]?to|step[\s-]?by[\s-]?step)/i;

const EXPLICIT_VERBATIM_RE = /(?:giữ\s+nguyên\s+(?:kịch\s*bản|lời(?:\s*đọc|\s*thoại|\s*bình)?)|đọc\s+đúng\s+(?:lời|kịch\s*bản|nguyên\s*văn)|không\s+(?:sửa|đổi|viết\s+lại)\s+(?:lời|kịch\s*bản)|kịch\s*bản\s*gốc\s*:|lời\s*đọc\s*gốc\s*:|\bverbatim\b|\bexact\s+script\b)/i;
const LABELED_SCRIPT_LINE_RE = /^\s*(?:cảnh|scene|vo|lời\s*(?:đọc|thoại|bình)|shot|đoạn)\s*\d*\s*[:\-–]/gim;

export const SCRIPT_GENRES = [
  {
    id: 'explainer',
    label: 'Giải thích / Kiến thức',
    shortLabel: 'Giải thích',
    description: 'Nghịch lý mở đầu → Trực giác vs Sự thật → Nhân quả ABT → Ví dụ trực quan → Callback.',
    defaultVideoType: 'concept',
    defaultArchetype: 'visualizer',
    defaultVoiceFraction: 0.9,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: false,
  },
  {
    id: 'storytelling',
    label: 'Kể chuyện / Phim ngắn',
    shortLabel: 'Kể chuyện',
    description: 'Thiết lập bối cảnh & nhân vật → Sự cố khơi mào → Thử thách → Cao trào → Dư âm.',
    defaultVideoType: 'story',
    defaultArchetype: 'storyteller',
    defaultVoiceFraction: 0.82,
    fastShortsPacing: false,
    allowsGentleOpening: true,
    allowsOpenEnding: true,
  },
  {
    id: 'parable_twist',
    label: 'Ngụ ngôn / Nghịch lý Shorts',
    shortLabel: 'Nghịch lý / Bẻ lái',
    description: 'Khóa thế kẹt ngay câu 1 → Đẩy cược cực đại → Nước đi ngầm → Lật tẩy bất ngờ → Cắt ngay đỉnh điểm.',
    defaultVideoType: 'story',
    defaultArchetype: 'storyteller',
    defaultVoiceFraction: 0.9,
    fastShortsPacing: true,
    allowsGentleOpening: false,
    allowsOpenEnding: true,
  },
  {
    id: 'documentary',
    label: 'Tài liệu / Lịch sử',
    shortLabel: 'Tài liệu',
    description: 'Mốc sự kiện → Thế cục hai phía → Chuỗi nhân quả chính sử đầy đủ nguồn → Di sản.',
    defaultVideoType: 'documentary',
    defaultArchetype: 'documentarian',
    defaultVoiceFraction: 0.88,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: false,
  },
  {
    id: 'investigative',
    label: 'Điều tra / Hồ sơ (Dossier)',
    shortLabel: 'Điều tra',
    description: 'Định vị bản đồ / Hiện trường → Hồ sơ & manh mối đối chiếu → Quy mô hậu quả (3D) → Đóng dấu & Câu hỏi mở.',
    defaultVideoType: 'investigative',
    defaultArchetype: 'investigator',
    defaultVoiceFraction: 0.85,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: true,
  },
  {
    id: 'tutorial',
    label: 'Hướng dẫn / Đào tạo',
    shortLabel: 'Hướng dẫn',
    description: 'Kết quả đầu ra → Điều kiện → Từng bước đánh số (Thao tác → Kết quả) → Checklist.',
    defaultVideoType: 'howto',
    defaultArchetype: 'guide',
    defaultVoiceFraction: 0.88,
    fastShortsPacing: false,
    allowsGentleOpening: true,
    allowsOpenEnding: false,
  },
  {
    id: 'commercial',
    label: 'Quảng cáo / Thương hiệu',
    shortLabel: 'Quảng cáo',
    description: 'Khoảnh khắc cảm xúc → Xuất hiện thương hiệu tinh tế → Giá trị thật → Tagline mở.',
    defaultVideoType: 'commercial',
    defaultArchetype: 'brand_film',
    defaultVoiceFraction: 0.78,
    fastShortsPacing: false,
    allowsGentleOpening: true,
    allowsOpenEnding: true,
  },
  {
    id: 'product_launch',
    label: 'Ra mắt sản phẩm / SaaS',
    shortLabel: 'Ra mắt SaaS',
    description: 'Sản phẩm làm được gì → Tên/logo → Cách dùng (UI thật) → 2–3 bằng chứng (số đo, demo, so sánh) → Phạm vi → Bộ ba chữ + logo.',
    defaultVideoType: 'product',
    defaultArchetype: 'launch_showcase',
    defaultVoiceFraction: 0.86,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: false,
  },
  {
    id: 'affiliate_review',
    label: 'Review KOC / Bán hàng',
    shortLabel: 'Review KOC',
    description: 'Nỗi đau / điểm ăn tiền → Trải nghiệm & thông số thật → Trước/Sau → CTA giỏ hàng.',
    defaultVideoType: 'product',
    defaultArchetype: 'conversational',
    defaultVoiceFraction: 0.9,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: false,
  },
  {
    id: 'news_brief',
    label: 'Bản tin / Điểm tin',
    shortLabel: 'Bản tin',
    description: 'Kim tự tháp ngược: Headline cốt lõi trước → Dữ kiện chính → Tác động → Góc theo dõi.',
    defaultVideoType: 'news',
    defaultArchetype: 'journalist',
    defaultVoiceFraction: 0.9,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: true,
  },
  {
    id: 'satire_comedy',
    label: 'Hài / Châm biếm',
    shortLabel: 'Hài / Meme',
    description: 'Tình huống trớ trêu → Luật bộ ba bẻ lái & Nén tỉnh bơ → Tương phản Hình–Lời → Punchline.',
    defaultVideoType: 'entertainment',
    defaultArchetype: 'satire',
    defaultVoiceFraction: 0.88,
    fastShortsPacing: false,
    allowsGentleOpening: false,
    allowsOpenEnding: false,
  },
  {
    id: 'creator_short',
    label: 'Shorts nhịp nhanh (Quạ HD)',
    shortLabel: 'Shorts nhịp nhanh',
    description: '5 pha Quạ HD: Comment/Pain Hook → Breakdown 4–11 âm tiết → Twist trắng đen → Before/After.',
    defaultVideoType: 'howto',
    defaultArchetype: 'quahd-short',
    defaultVoiceFraction: 0.92,
    fastShortsPacing: true,
    allowsGentleOpening: false,
    allowsOpenEnding: false,
  },
  {
    id: 'poetic_essay',
    label: 'Tản văn / Cảm xúc',
    shortLabel: 'Tản văn',
    description: 'Mở chậm giàu hình ảnh → Lớp suy ngẫm → Chuyển góc nhìn êm → Kết mở + khoảng lặng.',
    defaultVideoType: 'essay',
    defaultArchetype: 'poetic',
    defaultVoiceFraction: 0.75,
    fastShortsPacing: false,
    allowsGentleOpening: true,
    allowsOpenEnding: true,
  },
  {
    id: 'verbatim_script',
    label: 'Giữ nguyên kịch bản gốc',
    shortLabel: 'Theo kịch bản gốc',
    description: 'Giữ nguyên lời thoại người dùng dán vào; chỉ chia nhịp đọc TTS & dựng hình khớp lời.',
    defaultVideoType: 'story',
    defaultArchetype: 'conversational',
    defaultVoiceFraction: 0.88,
    fastShortsPacing: false,
    allowsGentleOpening: true,
    allowsOpenEnding: true,
  },
];

export const SCRIPT_GENRE_IDS = SCRIPT_GENRES.map(g => g.id);
const GENRE_BY_ID = Object.fromEntries(SCRIPT_GENRES.map(g => [g.id, g]));

export function normalizeScriptGenre(value) {
  const clean = String(value || '').trim().toLowerCase();
  return GENRE_BY_ID[clean] ? clean : '';
}

export function getScriptGenre(id) {
  return GENRE_BY_ID[normalizeScriptGenre(id)] || GENRE_BY_ID.explainer;
}

/**
 * Detect whether the user explicitly pasted a script or asked to preserve exact wording.
 */
export function detectUserProvidedScript(brief = '', dialogue = '') {
  const combined = `${brief || ''}\n${dialogue || ''}`.trim();
  if (!combined) return false;
  if (EXPLICIT_VERBATIM_RE.test(combined)) return true;
  const labeledMatches = combined.match(LABELED_SCRIPT_LINE_RE) || [];
  if (labeledMatches.length >= 3) {
    const wordCount = combined.split(/\s+/).filter(Boolean).length;
    if (wordCount >= 25) return true;
  }
  return false;
}

const ARCHETYPE_TO_GENRE = {
  'quahd-short': 'creator_short',
  satire: 'satire_comedy',
  storyteller: 'storytelling',
  documentarian: 'documentary',
  investigator: 'investigative',
  journalist: 'news_brief',
  brand_film: 'commercial',
  launch_showcase: 'product_launch',
  poetic: 'poetic_essay',
  guide: 'tutorial',
};

export function isChronicleStoryBrief(text = '') {
  const s = String(text || '').trim();
  if (!s) return false;
  if (!CHRONICLE_EXPLICIT_RE.test(s) && FABLE_EXCLUDE_RE.test(s)) return false;
  return CHRONICLE_STORY_RE.test(s) || CHRONICLE_PROPER_RE.test(s);
}

/**
 * Resolve effective script genre cleanly without forcing Quạ HD onto every 9:16 video.
 */
export function resolveScriptGenre({
  scriptGenre = '',
  brief = '',
  dialogue = '',
  format = '',
  creativeBrief = null,
  research = null,
} = {}) {
  const explicit = normalizeScriptGenre(scriptGenre);
  if (explicit) return explicit;

  if (detectUserProvidedScript(brief, dialogue)) return 'verbatim_script';

  const cbGenre = normalizeScriptGenre(creativeBrief?.scriptGenre);
  if (cbGenre) return cbGenre;

  const cbArch = String(creativeBrief?.archetype || '').trim().toLowerCase();
  if (ARCHETYPE_TO_GENRE[cbArch]) return ARCHETYPE_TO_GENRE[cbArch];

  const text = `${brief || ''}\n${dialogue || ''}`;
  const fmt = String(format || '').trim().toLowerCase();

  if (CREATOR_SHORT_RE.test(text) || (SHORT_PLATFORM_RE.test(`${text}\n${fmt}`) && SHORT_PLATFORM_HINTS_RE.test(text))) {
    return 'creator_short';
  }
  if (research?.ecommerce?.isEcommerce || AFFILIATE_RE.test(text)) {
    return 'affiliate_review';
  }
  if (HUMOR_TREND_RE.test(text)) {
    return 'satire_comedy';
  }
  if (NEWS_RE.test(text)) {
    return 'news_brief';
  }
  if (INVESTIGATIVE_RE.test(text)) {
    return 'investigative';
  }
  if (!EXPLAINER_ASK_RE.test(text) && !TUTORIAL_RE.test(text) && PRODUCT_LAUNCH_RE.test(text)) {
    return 'product_launch';
  }
  if (PARABLE_TWIST_RE.test(text)) {
    return 'parable_twist';
  }
  if (!EXPLAINER_ASK_RE.test(text) && !INVESTIGATIVE_RE.test(text) && isChronicleStoryBrief(text)) {
    return 'storytelling';
  }
  if (DOCUMENTARY_RE.test(text)) {
    return 'documentary';
  }
  if (POETIC_RE.test(text)) {
    return 'poetic_essay';
  }
  if (COMMERCIAL_RE.test(text)) {
    return 'commercial';
  }
  if (STORYTELLING_RE.test(text) && !EXPLAINER_ASK_RE.test(text)) {
    return 'storytelling';
  }
  if (TUTORIAL_RE.test(text)) {
    return 'tutorial';
  }
  return 'explainer';
}

/**
 * Pick default visual style guide ID for simple unpinned prompts while honoring user pins and explicit material requests.
 */
export function resolveDefaultStyleGuide({
  scriptGenre = '',
  brief = '',
  dialogue = '',
  pinnedStyleId = '',
  creativeBrief = null,
  research = null,
} = {}) {
  if (String(pinnedStyleId || '').trim()) return '';
  const text = `${brief || ''}\n${dialogue || ''}`;
  if (BLOCKY_3D_BRIEF_RE.test(text)) return 'blocky_3d';
  if (STICKMAN_BRIEF_RE.test(text) && !/\b3d\b/i.test(text)) return 'stickman_cartoon';
  if (CUSTOM_STYLE_OVERRIDE_RE.test(text)) return '';
  const genre = resolveScriptGenre({ scriptGenre, brief, dialogue, creativeBrief, research });
  if (genre === 'product_launch') return 'launch_minimal';
  if (genre === 'investigative') return 'investigative_dossier';
  if (genre === 'parable_twist') return 'story_chronicle';
  if (genre === 'storytelling' && isChronicleStoryBrief(text)) return 'story_chronicle';
  return '';
}

function humorAddonBlock() {
  return `
PHONG CÁCH HÀI & BẮT TREND (Fireship / Kurzgesagt / Tech-Meme Việt):
- **Luật bộ ba bẻ lái (Rule of Three):** Dựng 2 vế nghiêm túc song song rồi bẻ lái bất ngờ, phũ hoặc đời thường ở vế thứ 3.
- **Nén tỉnh bơ (Deadpan Understatement):** Sau một thông tin công nghệ lớn/kỹ thuật nặng, chốt ngay bằng một câu bình luận siêu ngắn, tỉnh queo kiểu dân tech nói chuyện với nhau.
- **Tương phản Hình–Lời:** Lời bình kể nghiêm túc/tỉnh bơ, còn \`beats[].evidence\` dàn dựng cảnh 3D châm biếm, phóng đại hoặc tự trào.`;
}

/**
 * Build tailored narrative structure & craft instructions for the resolved script genre.
 */
export function buildNarrativeGenreGuide({
  genreId = 'explainer',
  duration = 30,
  beatRange = '5–6 beats (~6–8s/beat)',
  brief = '',
  dialogue = '',
  research = null,
} = {}) {
  const genre = getScriptGenre(genreId);
  const rehookRule = duration >= 45
    ? '\n- Cài re-hook (mở vòng tò mò mới nối từ beat trước sang beat sau) đều đặn mỗi 20–30 giây để giữ retention.'
    : '';
  const hasHumor = HUMOR_TREND_RE.test(`${brief}\n${dialogue}`);
  const commonTail = `
- Chống văn dịch & sáo rỗng: KHÔNG dùng cụm dịch thô ("Nó là một cuộc cách mạng", "trong thế giới ngày nay", "hãy cùng tìm hiểu"); nếu đề tài nghiêm túc thì không nhét slang "toang", "quay xe".
- Tách bạch lời & hình (*Visual-Verbal Counterpoint*): \`utterances[].text\` tuyệt đối KHÔNG đọc to tên đạo cụ/nhân vật/hiệu ứng 3D (những thứ đó chỉ mô tả ở \`beats[].evidence\` để đội dựng hình xử lý).
- CẤM viết câu disclaimer hành chính ("Đây là clip giải trí...", "Hết clip, hẹn gặp lại...").`;

  if (genre.id === 'verbatim_script') {
    return `CHẾ ĐỘ BÁM SÁT KỊCH BẢN GỐC (VERBATIM · ${duration}s):
- Người dùng đã cung cấp lời thoại / kịch bản cụ thể trong brief hoặc hội thoại. TUYỆT ĐỐI KHÔNG tự ý viết lại thành khuôn Hook–Vấn đề–Giải pháp hay Quạ HD!
- Nhiệm vụ bắt buộc:
  1. Giữ nguyên văn từng câu, đại từ, giọng điệu và thứ tự ý người dùng cung cấp (chỉ tách đoạn hợp lý để TTS đọc mượt, hoặc tinh chỉnh tối thiểu nếu brief cho phép để đảm bảo câu hoàn chỉnh).
  2. Dàn dựng \`beats\` thật giàu tính thị giác (\`claim\`, \`evidence\` mô tả cảnh quay/hoạt họa/đạo cụ khớp từng đoạn lời).
  3. Gắn \`dramaticPause: true\` tại những điểm nhấn nghỉ cảm xúc tự nhiên trong kịch bản gốc; không nhét thêm câu quảng cáo hoặc Callback ngoài ý bản gốc.`;
  }

  if (genre.id === 'parable_twist') {
    return `CẤU TRÚC NGỤ NGÔN / NGHỊCH LÝ BẺ LÁI SHORTS (${duration}s — Nhịp RicksClips / TED-Ed Riddles):
- Phân bổ ${beatRange}; mỗi beat đẩy đúng một nấc căng thẳng hoặc cú lật mới, cắt cảnh dứt khoát mỗi 3–4 giây:
  1. **Premise Lock (0–3s):** Khóa ngay thế kẹt hoặc hai quy luật/phe đối nghịch không thể cùng đúng ngay trong câu 1 (0 chào hỏi, 0 rào đón triết lý).
  2. **ABT Escalation ("Vì vậy → Nhưng"):** Đẩy quy mô cược lên cực đại (hai vạn quân đối đầu, ván cược sinh tử...), rồi lộ nước đi ngầm hoặc lỗ hổng của một phía.
  3. **Visual Reveal (\`dramaticPause: true\`):** Ngắt nhịp ~0.4s rồi phơi bày sự thật trớ trêu qua 1 đạo cụ đắt giá trong \`beats[].evidence\` (bản thiết kế đóng dấu đỏ \`IMPOSSIBLE\`, khế ước rỗng...).
  4. **Snap Irony Payoff:** Chốt đúng 1 câu ngắn mô tả tình thế bế tắc cuối cùng rồi DỪNG NGAY LẬP TỨC — CẤM câu tổng kết dạy đời ("Bài học rút ra là...", "Qua câu chuyện trên...").
- Nhịp nói Shorts tốc độ cao: câu ngắn gọn 7–15 âm tiết, ưu tiên \`voiceFraction\` khoảng **0.88–0.92**; giữ nguyên *Visual-Verbal Counterpoint* (không đọc to tên hiệu ứng/đạo cụ).${commonTail}`;
  }

  if (genre.id === 'storytelling') {
    const chronicleNote = isChronicleStoryBrief(`${brief}\n${dialogue}`)
      ? '\n- **Kỹ thuật kể chuyện tiểu sử / sử ký minh họa (OverSimplified):**\n  + Mở bằng nghịch lý hoặc tương phản con người cụ thể (nếu kể về danh nhân, gọi rõ tên trong 2 nhịp đầu, 0 chào hỏi, 0 xin like/đăng ký kênh).\n  + Khi có giai thoại nổi tiếng dễ nhầm, bóc tách ngắn **Giai thoại vs. Đời thật** rồi rút 3–4 nét tính cách thật ngắn gọn (`traitPills`) thay cho kể lể dài dòng.\n  + Gắn mốc địa danh + năm (`Virginia, 1740`) và đặt `dramaticPause: true` khi sang chương mới (với video ≥ 45s).\n  + Đan xen 1–2 câu đối thoại ngắn trực tiếp giữa hai nhân vật ở bước ngoặt, và dùng một hình ảnh biểu tượng tiết chế (ghế trống, chiếc rương, cánh cổng khóa, bàn đo đất) làm khoảng lắng cảm xúc.'
      : '';
    return `CẤU TRÚC KỂ CHUYỆN / PHIM NGẮN (${duration}s — Nhân vật & Cung cảm xúc tự nhiên):
- Phân bổ ${beatRange} theo mạch kể chuyện tự nhiên: **Bối cảnh & Nhân vật → Biến cố khơi mào → Chuỗi thử thách leo thang → Bước ngoặt / Cao trào → Lắng đọng & Dư âm**.
- Mở đầu tự do: Có thể mở bằng một khung cảnh cụ thể, một lời thoại/nghịch lý con người, hoặc một sự kiện khơi gợi — KHÔNG ép giật tít clickbait kiểu quảng cáo hay ép câu hỏi sáo rỗng.${chronicleNote}
- Nhịp nói kể chuyện: Giữ câu văn giàu hình ảnh và cảm xúc (10–22 âm tiết), chừa khoảng thở nhân vật (\`dramaticPause: true\` tại 1–3 điểm lắng); ưu tiên \`voiceFraction\` khoảng **0.78–0.85** để nhường chỗ cho diễn xuất hình ảnh/nhân vật và âm nhạc.
- Kết mở / Dư âm: Chốt bằng hình ảnh đọng lại, sự thay đổi của nhân vật hoặc một chiêm nghiệm nhẹ — KHÔNG ép kết bằng CTA bán hàng hay Callback gượng ép.${commonTail}${hasHumor ? humorAddonBlock() : ''}`;
  }

  if (genre.id === 'investigative') {
    return `CẤU TRÚC ĐIỀU TRA / HỒ SƠ PHÁ ÁN (${duration}s — Chuỗi bằng chứng & Quy mô trực quan):
- Phân bổ ${beatRange} theo nhịp phóng sự điều tra kiểu Johnny Harris / Vox: **Định vị tọa độ & Bối cảnh địa lý → Manh mối đầu tiên trên bàn hồ sơ → Lật mạng lưới liên hệ / Bút dạ quang soi chi tiết → Minh họa quy mô tài chính/hậu quả 3D → Phán quyết / Đóng dấu & Hệ quả / Câu hỏi điều tra sắc bén**.${rehookRule}
- Văn phong sắc sảo, điềm tĩnh, giàu tính chứng cứ (tên hồ sơ, con số quy mô, tọa độ, mốc ngày có căn cứ); ưu tiên \`voiceFraction\` khoảng **0.82–0.88**, cho phép 1 \`dramaticPause: true\` trước cú chốt phán quyết/câu hỏi mở.
- **QUY TẮC CÂU KẾT ĐIỀU TRA (BẮT BUỘC)**: Câu cuối KHÔNG ĐƯỢC kết bằng câu hành chính mơ hồ hoặc sáo rỗng vô nghĩa (CẤM tuyệt đối kiểu: "phần dân sự vẫn mở", "vụ việc vẫn đang tiếp tục", "câu chuyện chưa kết thúc", "thời gian sẽ trả lời"). Phải chốt bằng **một hệ quả thực tế với người xem/xã hội hoặc một câu hỏi điều tra trực diện neo trên số liệu đã chứng minh** (ví dụ: lỗ hổng giám sát nào cho phép con số đó kéo dài nhiều năm, hoặc làm sao thu hồi nổi số tiền khổng lồ đó — hoàn toàn không bịa thêm sự kiện ngoài research).${commonTail}`;
  }

  if (genre.id === 'documentary') {
    return `CẤU TRÚC TÀI LIỆU / LỊCH SỬ (${duration}s — Chính xác dữ kiện & Chuỗi nhân quả):
- Phân bổ ${beatRange}; mỗi beat là một chặng lịch sử/sự kiện rõ ràng: **Mốc thời gian & Bối cảnh → Tương quan lực lượng / Xung đột → Chuỗi nhân quả thực tế (đầy đủ tên nhân vật đối trọng, chiến thuật, nguồn chính sử) → Bước ngoặt quyết định → Di sản**.${rehookRule}
- Văn phong điềm tĩnh, uy tín, giữ mạch văn xuôi tròn câu 12–22 âm tiết có liên kết nhân quả rõ ràng; CHỐNG lặp cấu trúc phủ định kiểu AI ("Không phải A. Không phải B. Mà là C.") và KHÔNG dùng tiếng lóng hiện đại ("quay xe", "toang", "cực gắt").
- Khóa bối cảnh/chủ thể ngay 3 giây đầu; đi đủ toàn bộ trục thời gian và các giai đoạn trọng tâm mà đề bài nêu (không dừng ở chương đầu sách giáo khoa rồi bỏ dở các mốc quyết định về sau).
- Mỗi beat phải đứng vững trên mốc năm, tên nhân vật, địa danh, chiến thuật hoặc số liệu thực; CẤM câu đệm triết lý sáo rỗng ("Cả dân tộc đứng trước câu hỏi lớn...", "Lịch sử bước sang trang mới...") hay tóm tắt chung chung kiểu sách giáo khoa.
- Giữ nguyên sự thật & mắt xích phức tạp (nhử địch, bẫy, bối cảnh kinh tế/xã hội), không giản lược sai bản chất chỉ để câu văn ngắn.${commonTail}`;
  }

  if (genre.id === 'tutorial') {
    return `CẤU TRÚC HƯỚNG DẪN / ĐÀO TẠO (${duration}s — Rõ ràng, Tuần tự, Dễ làm theo):
- Phân bổ ${beatRange} theo mạch sư phạm thực hành: **Cam kết đầu ra cụ thể (trong X giây làm được gì) → Điều kiện / Nguyên lý ngắn → Từng bước đánh số rõ (Thao tác → Kết quả nhìn thấy → Lỗi hay gặp cần tránh) → Tóm tắt Checklist áp dụng**.${rehookRule}
- Văn phong trực diện, mạch lạc, hướng dẫn bước nào nói gọn bước đó; tránh vòng vo triết lý hay chêm ẩn dụ rườm rà làm loãng thao tác. CHỐNG lặp cấu trúc phủ định kiểu AI ("Không phải A. Không phải B. Mà là C.").${commonTail}${hasHumor ? humorAddonBlock() : ''}`;
  }

  if (genre.id === 'commercial') {
    return `CẤU TRÚC QUẢNG CÁO / THƯƠNG HIỆU (${duration}s — Brand Storytelling & Khoảng thở thị giác):
- Phân bổ ${beatRange}: **Khoảnh khắc đời thường / Cảm xúc đồng cảm → Điểm chạm thương hiệu hoặc sản phẩm xuất hiện tự nhiên → 2–3 giá trị khác biệt thật sự (lên hình rõ) → Tagline & Lời mời trải nghiệm tinh tế**.
- Ngôn từ tinh gọn, có nhịp nhạc, gợi cảm giác cao cấp/tin cậy; chừa khoảng nghỉ để sản phẩm, chuyển động và âm thanh tỏa sáng (ưu tiên \`voiceFraction\` khoảng **0.72–0.84**, gắn \`dramaticPause: true\` trước câu Tagline chốt).
- Gọi tên sản phẩm/thương hiệu và vấn đề thực tế ngay 1–2 nhịp đầu (trừ khi brief yêu cầu teaser giấu tên); các nhịp giữa phải thể hiện 2–3 tính năng, cơ chế hoặc thông số có thật thành bằng chứng thị giác thay vì ẩn dụ chung chung.
- Chỉ dùng thông số/tính năng có thật trong brief/tài liệu; không tự bịa giá, khuyến mãi hay cam kết quá đà. Kết gọn bằng hình ảnh thương hiệu — không ép Callback kiểu YouTube explainer.${commonTail}${hasHumor ? humorAddonBlock() : ''}`;
  }

  if (genre.id === 'product_launch') {
    return `CẤU TRÚC RA MẮT SẢN PHẨM / SAAS (${duration}s — Mỗi câu một bằng chứng):
- Phân bổ ${beatRange}: **Câu mở nói sản phẩm làm được gì (gọi tên ngay) → Tên/logo sản phẩm → Cách dùng nhìn thấy được (giao diện/thao tác thật) → 2–3 bằng chứng cụ thể (số đo như độ trễ/độ chính xác, demo thật, so sánh đối thủ chỉ khi brief/research có số) → Phạm vi (ngôn ngữ, kênh, quy mô) → Bộ ba động từ chốt + tên thương hiệu/tagline**.
- Mỗi câu thoại phải có MỘT hình chứng minh trực tiếp mô tả rõ ở \`beats[].evidence\`; không có cảnh nào chỉ để trang trí.
- Văn phong tự tin, gãy gọn (8–16 âm tiết/câu); ưu tiên \`voiceFraction\` khoảng **0.82–0.90** để nhịp hình nối liền mạch.
- Nếu sản phẩm liên quan giọng nói/chat/tổng đài, có thể chèn 1 câu demo tình huống khách thật nói/nhắn để sản phẩm trực tiếp xử lý trên màn hình.
- CHỈ nêu số liệu, độ trễ hoặc benchmark so sánh có trong brief/tài liệu; không tự bịa số hay ẩn dụ chung chung. Kết gọn bằng bộ ba động từ + tagline thương hiệu — không ép Callback kiểu explainer.${commonTail}`;
  }

  if (genre.id === 'affiliate_review') {
    const productHint = research?.ecommerce?.productNameHint ? ` ("${research.ecommerce.productNameHint}")` : '';
    return `CẤU TRÚC AFFILIATE / REVIEW SẢN PHẨM (${duration}s — KOC Chuyển đổi cao):
- Phân bổ ${beatRange} theo 4 chặng thực chiến: **(1) Hook 3 giây đầu chạm thẳng vào nỗi đau hoặc điểm ăn tiền đắt giá nhất của sản phẩm${productHint}** → **(2) Điểm nổi bật & Thông số / Trải nghiệm thực tế (chỉ nêu thông số có trong brief/hội thoại/nguồn, tuyệt đối không bịa giá hoặc % giảm giá)** → **(3) Giá trị thực tế trước & sau khi dùng / Lưu ý thật** → **(4) Kết bằng CTA tự nhiên thúc đẩy bấm giỏ hàng / link sản phẩm**.
- Giọng văn: Gần gũi, chân thực như người dùng thật chia sẻ kinh nghiệm; tuyệt đối tránh văn phong lý thuyết chung chung.${commonTail}${hasHumor ? humorAddonBlock() : ''}`;
  }

  if (genre.id === 'news_brief') {
    return `CẤU TRÚC BẢN TIN / ĐIỂM TIN (${duration}s — Kim tự tháp ngược):
- Phân bổ ${beatRange} theo **Kim tự tháp ngược (Inverted Pyramid)**:
  1. **Headline & Tin nóng (0–5s):** Nêu ngay sự kiện/con số trọng tâm nhất trong câu đầu tiên — không rào đón ẩn dụ.
  2. **Dữ kiện cốt lõi (Ai · Cái gì · Khi nào · Số liệu xác thực):** Trình bày mạch lạc, chính xác từng nguồn trích dẫn.
  3. **Tác động & Ý nghĩa thực tế:** Việc này ảnh hưởng gì tới người xem / ngành?
  4. **Theo dõi tiếp:** Mốc kế tiếp hoặc câu chốt bản tin gọn gàng.
- Giọng văn khách quan, trung lập, tốc độ gãy gọn như phát thanh viên / bản tin chuyên sâu; KHÔNG nhét joke gượng hay Callback giả tạo, CHỐNG lặp cấu trúc phủ định kiểu AI ("Không phải A. Không phải B. Mà là C.").${commonTail}`;
  }

  if (genre.id === 'poetic_essay') {
    return `CẤU TRÚC TẢN VĂN / CẢM XÚC (${duration}s — Sâu lắng, Nhịp thở chậm & Dư âm):
- Phân bổ ${beatRange}: **Mở bằng một chi tiết/hình ảnh gợi cảm giác → Tầng suy ngẫm lắng sâu → Chuyển góc nhìn dịu dàng → Kết mở giàu dư âm**.
- CHO PHÉP mở chậm tự nhiên (không ép Cold Open giật gân 3 giây đầu); câu văn giàu nhịp điệu văn học Việt (10–24 âm tiết), chọn từ ngữ tinh tế, hạn chế khẩu ngữ công nghiệp.
- Bắt buộc tạo khoảng lặng cho hình ảnh và nhạc nền (ưu tiên \`voiceFraction\` khoảng **0.70–0.80**, dùng \`dramaticPause: true\` ở 2–3 câu chuyển ý đắt giá). Kết bằng sự đồng cảm hoặc câu hỏi mở nhẹ — KHÔNG ép Callback hay CTA.${commonTail}`;
  }

  if (genre.id === 'creator_short') {
    return `NHỊP DỰNG SHORTS NHANH & CÔNG THỨC QUẠ HD CREATOR SHORTS (${duration}s — Beat Roles & Jump Cut Rhythm):
- Phân bổ ${beatRange}; mỗi beat là một nhịp nhanh gọn, không lê thê.
- Phân vai \`beatRole\` cho từng utterance theo mạch 5 chặng (chỉ dùng đúng giá trị hợp lệ của \`beatRole\`):
  1. \`comment-hook\` / \`pain-hook\` / \`result-first\` (0–3s): Mở bằng comment người xem, nỗi đau thực tế, hoặc kết quả trước — 0 chào hỏi.
  2. \`breakdown\` (3–42s): Bóc tách từng mẹo/bước cụ thể; câu ngắn 4–11 âm tiết cho nhịp fast-paced Jump Cut. Có thể cài \`rehook\` giữa các bước.
  3. \`twist-bw\` (cao trào giữa clip): Tối đa 1 cú bẻ lái hài/nghịch lý hoặc cảnh báo sai lầm, gắn \`dramaticPause: true\` trên đúng 1 utterance này để ngắt nhạc nền ~0.55s.
  4. \`before-after\` (đối chiếu): Chốt so sánh sai–đúng / cũ–mới trực diện.
  5. \`callback\` / \`brand-outro\` (cuối clip): Đóng gói takeaway, nối vòng về câu hỏi đầu và chốt thương hiệu gọn.
- Ưu tiên câu gọn 4–12 âm tiết, đan xen nhịp ngắt nhanh; đặt tối đa 1 \`dramaticPause: true\` tại \`twist-bw\`. Có thể dùng đại từ thân mật ("anh em", "tụi mình") nếu hợp ngữ cảnh creator, nhưng không lạm dụng slang vô nghĩa.${commonTail}${hasHumor ? humorAddonBlock() : ''}`;
  }

  if (genre.id === 'satire_comedy') {
    return `NHỊP DỰNG HÀI CHÂM BIẾM & CHỐT CÚ LẬT (${duration}s):
- Phân bổ ${beatRange}; mỗi beat chứa 2–4 cụm lời, đóng góp một nấc thang leo tới cú bẻ lái, không dậm chân tại chỗ.
- Cold Open: Mở thẳng vào tình huống trớ trêu hoặc khẳng định "tỉnh queo" gây tò mò ngay 3 giây đầu (0 chào hỏi).${rehookRule}
- Nhịp nói cho tai nghe: Giữ mạch văn chắc gọn, CHỐNG lặp cấu trúc phủ định kiểu AI ("Không phải A. Không phải B. Mà là C."), phối câu dẫn 10–18 từ với cú chốt 3–6 từ đúng lúc, gắn \`dramaticPause: true\` trước punchline.
- Kết gọn bằng Callback lật lại đúng tình huống/meme 3 giây đầu.${commonTail}${humorAddonBlock()}`;
  }

  // Default: 'explainer' (YouTube Explainer / Knowledge)
  return `NHỊP DỰNG & KỸ THUẬT VIẾT EXPLAINER KIẾN THỨC (${duration}s):
- Phân bổ ${beatRange}; mỗi beat chứa 2–4 cụm lời, đóng góp đúng một bước ngoặt nhân quả (**Nhưng / Vì vậy**), không dậm chân tại chỗ.
- Cold Open & Khóa chủ thể 3 giây đầu: câu đầu đi thẳng vào xung đột/ký ức/nghịch lý và nêu rõ chủ thể đang giải thích ngay 3 giây đầu (0 chào hỏi, 0 câu dẫn meta "Mở màn bằng...", không giấu tên sản phẩm/đề tài sang nửa sau trừ khi brief yêu cầu teaser bí ẩn).${rehookRule}
- Proof-over-Poetry: ít nhất 60% số beat thân bài phải truyền tải cơ chế vận hành, tính năng, thông số hoặc ví dụ xác thực từ research; cấm thay dữ kiện bằng câu đệm ẩn dụ chung chung.
- Nhịp nói cho tai nghe: viết văn xuôi nói miệng tròn câu 10–22 âm tiết có liên kết nhân quả tự nhiên ("nhờ vậy", "bởi lẽ đó", "hệ quả là"); ghép thành câu hoàn chỉnh 2.5–4.5 giây/utterance thay vì bẻ vụn thành hàng loạt mẩu 4–7 từ cụt lủn; CHỐNG lặp cấu trúc phủ định kiểu AI ("Không phải A. Không phải B. Mà là C.") và KHÔNG xả liên tiếp >1 câu cụt 3–6 âm tiết (cả bài 30s tối đa 1–2 câu chốt ngắn ở bước ngoặt).
- Kết gọn bằng Callback (lật lại motif/câu hỏi đầu clip).${commonTail}${hasHumor ? humorAddonBlock() : ''}`;
}

/**
 * Concise visual & pacing framing note passed to storyboard prompts so visuals match the script genre.
 */
export function buildStoryboardGenreNote(genreId = 'explainer', { brief = '', dialogue = '' } = {}) {
  switch (normalizeScriptGenre(genreId)) {
    case 'storytelling': {
      const chronicle = isChronicleStoryBrief(`${brief}\n${dialogue}`);
      return `# ĐỊNH HƯỚNG THỊ GIÁC KỂ CHUYỆN (STORYTELLING)
- Ưu tiên diễn xuất nhân vật, biểu cảm, chuyển cảnh mượt theo mạch cảm xúc và giữ khoảng thở thị giác (không ép nhãn "Before/After" hay đồ họa UI rối mắt nếu câu chuyện không cần).
- Dàn cảnh kể chuyện minh họa với **5 góc máy đổi nhịp** thay vì đứng im 1 góc toàn cảnh: Toàn cảnh địa danh–năm (\`V.kit.placeDateTitle\` + \`V.kit.storyCamera\`) → Trung cảnh hành động (\`V.kit.storyActor\` \`view:'full'\`) → Cận mặt cảm xúc (\`view:'closeup'\`) → Đối thoại qua vai (\`view:'overShoulder'\` + \`V.kit.dialogueQuote\`) → Nhìn từ sau lưng về chân trời (\`view:'back'\`), kết hợp nhãn pill ngắn (\`V.kit.storyPill\`, \`traitPills\`, \`storyChecklist\`, \`storyStamp\`, \`chapterCard\`), bản đồ (\`V.kit.parchmentMap\`) và đạo cụ biểu tượng (\`V.kit.symbolicStill\`).${chronicle ? '\n- Với chủ đề tiểu sử / kể chuyện lịch sử / giai thoại: mặc định chọn `"style_guides": ["story_chronicle"]` (trừ khi người dùng đã chọn hướng khác).' : ''}\n`;
    }
    case 'parable_twist':
      return '# ĐỊNH HƯỚNG THỊ GIÁC NGỤ NGÔN / NGHỊCH LÝ SHORTS (PARABLE TWIST 2.5D)\n- Mặc định chọn `"style_guides": ["story_chronicle"]` (trừ khi người dùng đã chọn hướng khác) để tạo chất hoạt họa đầu tròn trắng viền mực đậm trên bối cảnh 2.5D sâu.\n- Đổi góc máy dồn dập 3–4 giây/lần qua `V.kit.storyBackdrop` (`\'standoffRoad\'`, `\'courtyard\'`, `\'warTent\'`, `\'forgeNight\'`) + `V.kit.storyActor({ style:\'stick\', outfit:\'king\'|\'blacksmith\'|\'cloak\', hair:\'crownGold\'|\'crownSilver\', sweat:true, emotion:\'nervous\', prop:\'spear\'|\'shield\', longShadow:true })` + `V.kit.armyFormation` + `V.kit.storyGlow` (lóe sáng trên khiên/ngọn nến) + `V.kit.symbolicStill` (`\'anvil\'`, `\'blueprint\'`) + `V.kit.storyStamp` (`IMPOSSIBLE`).\n- TUYỆT ĐỐI KHÔNG chèn bảng chương đen `chapterCard` dài làm đứt nhịp Shorts.\n';
    case 'investigative':
      return '# ĐỊNH HƯỚNG THỊ GIÁC ĐIỀU TRA HỒ SƠ (INVESTIGATIVE DOSSIER)\n- Kết hợp định vị địa lý 3D (`V.kit.geoEarth3D`, `V.kit.geoCity3D`), bàn hồ sơ 2.5D (`V.kit.deskBackdrop`, `V.kit.dossierCard`, `V.kit.markerHighlight`, `V.kit.stampSlam`, `V.kit.scatterSlips`, `V.kit.telemetryHud`), quy mô vật chứng 3D (`V.kit.scaleVault3D`) và slate đen Noir (`V.kit.docTitleCard`) kèm SFX giấy/dạ quang/đóng mộc.\n- Cảnh phán quyết/đóng dấu BẮT BUỘC dùng `V.kit.stampSlam` (không tự vẽ chữ vòng tròn quanh mộc); cảnh kết Noir chỉ dùng `V.kit.docTitleCard` tối giản + fade to black 0.4s, KHÔNG nhồi biểu đồ D3 thừa 2 cột hay thẻ trắng chung chung ("Bị cáo 1..4") tranh sáng với câu chốt.\n';
    case 'documentary':
      return '# ĐỊNH HƯỚNG THỊ GIÁC TÀI LIỆU / LỊCH SỬ\n- Dùng bản đồ chiến thuật, mốc thời gian, biểu đồ tương quan và cảnh tái hiện trang nghiêm; giữ tone màu điện ảnh, tránh meme hoặc sticker hài thiếu nghiêm túc.\n';
    case 'product_launch':
      return '# ĐỊNH HƯỚNG THỊ GIÁC RA MẮT SẢN PHẨM (PRODUCT LAUNCH MINIMAL)\n- Nếu người dùng chưa chọn phong cách khác, mặc định ưu tiên `"style_guides": ["launch_minimal"]`.\n- Nền trắng ngà tối giản + MỘT gradient thương hiệu, giữ nhiều khoảng trống (>=35%); tránh nhồi màu sắc hay icon trang trí.\n- Dựng lại giao diện sản phẩm sạch sẽ làm hero (`V.kit.chatThread`, `V.kit.codeType`, `V.kit.ui`).\n- Mỗi câu thoại đi kèm hình chứng minh trực tiếp: `V.kit.benchmarkBars` (cột mình đậm, đối thủ xám), `V.kit.metricCounter` (số đo chạy), `V.kit.transcriptReveal` (chữ hiện khớp đồng hồ giọng đọc), `V.kit.voiceOrb` (nhân vật AI phản ứng theo giọng), `V.kit.wireGlobe` (phạm vi ngôn ngữ/khu vực), `V.kit.cardCarousel` (băng chuyền tính năng), `V.kit.particleField` (bảo mật/quy mô), `V.kit.wordTriad` (bộ ba chữ chốt) và `V.kit.brandLockup` (logo / đồng thương hiệu).\n- Ưu tiên nối cảnh liền mạch: giữ lại một phần tử (thẻ/khung/quả cầu) rồi biến hình sang cảnh sau bằng `V.kit.morphRect` hoặc zoom xuyên qua, hạn chế tối đa cắt cứng.\n';
    case 'commercial':
      return '# ĐỊNH HƯỚNG THỊ GIÁC QUẢNG CÁO / THƯƠNG HIỆU\n- Tôn vinh chủ thể / sản phẩm với bố cục thoáng sang trọng, ánh sáng định hình và nhịp cắt giàu nhịp điệu; dành khoảng nghỉ sạch cho Tagline thương hiệu ở cuối.\n';
    case 'news_brief':
      return '# ĐỊNH HƯỚNG THỊ GIÁC BẢN TIN (NEWS BRIEF)\n- Mở cảnh headline + từ khóa/số liệu rõ nét; nhấn mạnh dữ kiện kiểm chứng, biểu đồ xu hướng và quote nguồn trực diện, dễ quét nhanh trên màn hình.\n';
    case 'poetic_essay':
      return '# ĐỊNH HƯỚNG THỊ GIÁC TẢN VĂN / CẢM XÚC\n- Ưu tiên không gian âm (negative space), ánh sáng dịu, chuyển động chậm khoan thai và các `holds` có chủ đích để người xem cảm nhận nhịp thở.\n';
    case 'creator_short':
      return '# ĐỊNH HƯỚNG THỊ GIÁC CREATOR SHORTS NHỊP NHANH\n- Tận dụng jump-cut dứt khoát, kinetic text nhấn chữ đúng nhịp và các kit tương tác (`commentCard`, `beforeAfterSplit`, `bwTwistZoom`, `speedrampCurve`) khi phù hợp nội dung.\n';
    case 'tutorial':
      return '# ĐỊNH HƯỚNG THỊ GIÁC HƯỚNG DẪN / ĐÀO TẠO\n- Chia rõ từng bước có đánh số, spotlight/callout trực tiếp vào thao tác hoặc thành phần cần chú ý và thẻ checklist chốt cuối.\n';
    case 'verbatim_script':
      return '# ĐỊNH HƯỚNG THỊ GIÁC BÁM KỊCH BẢN GỐC\n- Bám sát từng đoạn lời người dùng giữ nguyên; thiết kế cảnh chuyển động bổ trợ hình ảnh trực tiếp cho từng câu thoại mà không thêm cảnh CTA/Before-After ngoài ý.\n';
    default:
      return '';
  }
}
