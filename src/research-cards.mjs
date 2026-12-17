/**
 * Fact cards: deterministic typing and ranking of research quotes. No model call and no new claims:
 * a card only re-labels an exact sourceQuote so the writer can see which evidence is concrete enough
 * to put on screen (numbers, comparisons) before it spends words on vague definitions.
 */
const UNIT = '%|phần trăm|percent|x|lần|triệu|tỷ|nghìn|ngàn|million|billion|thousand|k|ms|fps|gb|mb|tb|tokens?|parameters?|tham số|users?|người dùng|giây|seconds?|phút|minutes?|năm|years?|tháng|months?|\\$|usd|đồng|vnd';
const NUMBER = new RegExp(`(?:\\$\\s?)?\\d[\\d.,]*\\s?(?:${UNIT})(?![\\p{L}\\p{N}])|\\b\\d{1,3}(?:[.,]\\d{3})+(?![\\p{L}\\p{N}])|\\b\\d{2,}(?:[.,]\\d+)*(?![\\p{L}\\p{N}])`, 'giu');
const YEAR = /\b(?:19|20)\d{2}\b/;
const COMPARISON = /(?:(?<![\p{L}\p{N}])hơn(?![\p{L}\p{N}])|so với|thay vì|trước đây|(?<![\p{L}\p{N}])vs\.?(?![\p{L}\p{N}])|compared (?:to|with)|(?<![\p{L}\p{N}])than(?![\p{L}\p{N}])|faster|slower|instead of|rather than|before and after|thay thế)/iu;
const EXAMPLE = /(?:ví dụ|chẳng hạn|for example|e\.g\.|such as|for instance|case study|tình huống)/i;
const DEFINITION = /(?:(?<![\p{L}\p{N}])là(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])is an?(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])refers? to(?![\p{L}\p{N}])|nghĩa là|được định nghĩa|(?<![\p{L}\p{N}])means(?![\p{L}\p{N}])|gọi là)/iu;

const VIDEO_HOST = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|facebook\.com|instagram\.com)$/i;
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };

export const CARD_TYPES = ['number', 'comparison', 'example', 'definition', 'date', 'claim'];

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

export function extractNumbers(text) {
  const out = [];
  for (const hit of String(text || '').match(NUMBER) || []) {
    const token = clean(hit);
    if (/^(?:19|20)\d{2}$/.test(token)) continue; // a bare year is a date, not a measurement
    if (!out.includes(token)) out.push(token);
  }
  return out.slice(0, 6);
}

export function classifyFact(quote) {
  const text = clean(quote);
  const numbers = extractNumbers(text);
  const comparison = COMPARISON.test(text);
  let type = 'claim';
  if (numbers.length) type = 'number'; // a comparison that carries a number is the strongest card; scoreFact boosts it
  else if (comparison) type = 'comparison';
  else if (EXAMPLE.test(text)) type = 'example';
  else if (YEAR.test(text)) type = 'date';
  else if (DEFINITION.test(text)) type = 'definition';
  return { type, numbers, comparison };
}

/** Higher = more worth showing. Penalises scraped markdown, stitched excerpts, spoken transcripts and fragments. */
export function scoreFact(quote, kind, url = '') {
  const text = clean(quote);
  let score = { number: 5, comparison: 4, example: 3.5, definition: 2, date: 2, claim: 1 }[kind.type];
  if (kind.numbers.length && kind.comparison) score += 1.5;
  score += Math.min(kind.numbers.length, 3) * .3;
  if (text.length < 40) score -= 2;
  else if (text.length >= 70 && text.length <= 260) score += .5;
  if (/^#{1,6}\s|\|\s*---|^\W*$/.test(text)) score -= 2;
  if (/\.\.\./.test(text)) score -= .5;
  if (!/[.!?。…]$|[.!?]["')\]]?$/.test(text) && text.length > 60) score -= .3;
  // Titles and transcripts: a video title or a spoken "number 1, ask..." is not a measurement.
  if (/#\w{3,}|\|\s*YouTube\b|\bnumber \d\b|\b(?:subscribe|like and subscribe)\b/i.test(text)) score -= 3;
  if (VIDEO_HOST.test(hostOf(url))) score -= 2;
  // User-uploaded documents are primary source evidence, so prioritize them over generic web snippets.
  if (String(url || '').startsWith('doc://')) score += 1;
  return Math.round(score * 100) / 100;
}


/** Typed, ranked cards from research.facts. Order is stable for equal scores. */
export function factCards(research) {
  const cards = (research?.facts || []).map((fact, index) => {
    const quote = clean(fact.sourceQuote || fact.text);
    const kind = classifyFact(quote);
    return { id: fact.id, type: kind.type, numbers: kind.numbers, visual: kind.type === 'number' || kind.type === 'comparison',
      sourceId: fact.sourceId, url: fact.url, sourceQuote: quote, score: scoreFact(quote, kind, fact.url), index };
  }).filter(card => card.id && card.sourceQuote);
  return cards.sort((a, b) => b.score - a.score || a.index - b.index).map(({ index, ...card }) => card);
}

/** One line per type so the prompt can say what kind of evidence it has, not just how much. */
export function cardSummary(cards) {
  const counts = Object.fromEntries(CARD_TYPES.map(type => [type, cards.filter(card => card.type === type).length]));
  return { total: cards.length, counts, visualIds: cards.filter(card => card.visual).slice(0, 8).map(card => card.id) };
}
