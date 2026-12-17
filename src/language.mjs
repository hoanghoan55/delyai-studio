/**
 * Language normalization and prompt language detection helpers shared across Node and web UI.
 */

export const SUPPORTED_LANGUAGES = Object.freeze(['vi', 'en']);
export const ELEVENLABS_DEFAULT_EN_VOICE_ID = 'nPczCjzI2devNBz1zQrb';

export function normalizeLanguage(value, fallback = 'vi') {
  const clean = String(value || '').trim().toLowerCase();
  if (/^(?:en(?:-[a-z]+)?|english|tiếng\s*anh|tieng\s*anh)$/.test(clean)) return 'en';
  if (/^(?:vi(?:-[a-z]+)?|viet(?:namese)?|tiếng\s*việt|tieng\s*viet)$/.test(clean)) return 'vi';
  return fallback;
}

export function isEnglishLanguage(value) {
  return normalizeLanguage(value, 'vi') === 'en';
}

const stripNoise = text => String(text || '')
  .replace(/https?:\/\/\S+/gi, ' ')
  .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
  .replace(/`[^`]*`/g, ' ');

const EXPLICIT_VI_DIRECTIVE_RE = /\b(?:bằng\s+tiếng\s+việt|video\s+tiếng\s+việt|(?:lời\s*(?:bình|đọc|thoại)|thuyết\s+minh|phụ\s+đề|kịch\s+bản)\s+(?:bằng\s+)?tiếng\s+việt|dịch\s+sang\s+tiếng\s+việt|in\s+vietnamese|vietnamese\s+(?:video|narration|voiceover|script))\b/i;
const EXPLICIT_EN_DIRECTIVE_RE = /(?:^|[^\p{L}])(?:bằng\s+tiếng\s+anh|video\s+tiếng\s+anh|(?:lời\s*(?:bình|đọc|thoại)|thuyết\s+minh|phụ\s+đề|kịch\s+bản)\s+(?:bằng\s+)?tiếng\s+anh|tiếng\s+anh\s+100%|in\s+english|english\s+(?:video|narration|voiceover|script|version))\b/iu;
const NEGATED_EN_DIRECTIVE_RE = /\b(?:không|khong|đừng|dung|tránh|tranh|no|not|without|don't|do not)\s+(?:làm|tạo|viết|dùng|nói|nêu|chỉ|bằng|in|write|make|use)?\s*(?:bằng\s+)?(?:tiếng\s+anh|english)\b/i;

export function detectExplicitLanguageDirective(text = '') {
  const cleaned = stripNoise(text);
  if (!cleaned.trim()) return '';
  if (EXPLICIT_VI_DIRECTIVE_RE.test(cleaned)) return 'vi';
  if (EXPLICIT_EN_DIRECTIVE_RE.test(cleaned) && !NEGATED_EN_DIRECTIVE_RE.test(cleaned)) return 'en';
  return '';
}

const VI_DIACRITICS_RE = /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;
const VI_ASCII_WORDS = new Set([
  'lam', 'tao', 'dung', 'viet', 'kich', 'canh', 'giay', 'phut', 'giong', 'nhac',
  'khong', 'cua', 'nhung', 'trong', 'duoc', 'nay', 'cho', 'voi', 'gioi', 'thieu',
  'giai', 'thich', 'huong', 'dan',
]);
const EN_HINT_WORDS = new Set([
  'the', 'and', 'for', 'our', 'with', 'from', 'into', 'about', 'this', 'that',
  'these', 'those', 'their', 'your', 'its', 'which', 'what', 'why', 'how',
  'where', 'when', 'every', 'without', 'through', 'under', 'between', 'behind',
  'inside', 'before', 'after', 'is', 'are', 'was', 'were', 'will', 'using',
  'create', 'make', 'build', 'explain', 'explainer', 'introduce', 'showcase',
  'history', 'story', 'guide', 'tutorial', 'review', 'promo', 'launch', 'featuring',
]);

export function detectNaturalPromptLanguage(text = '') {
  const explicit = detectExplicitLanguageDirective(text);
  if (explicit) return explicit;
  const cleaned = stripNoise(text);
  if (!cleaned.trim()) return '';
  if (VI_DIACRITICS_RE.test(cleaned)) return 'vi';
  const words = cleaned.toLowerCase().match(/\b[a-z]+\b/g) || [];
  let viHits = 0;
  for (const w of words) {
    if (VI_ASCII_WORDS.has(w) && ++viHits >= 2) return 'vi';
  }
  if (words.length >= 5) {
    let enHits = 0;
    for (const w of words) {
      if (EN_HINT_WORDS.has(w) && ++enHits >= 2) return 'en';
    }
  }
  return '';
}
