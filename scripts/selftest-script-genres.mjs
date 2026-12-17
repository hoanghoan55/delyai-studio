import assert from 'node:assert/strict';
import {
  SCRIPT_GENRES,
  SCRIPT_GENRE_IDS,
  normalizeScriptGenre,
  getScriptGenre,
  detectUserProvidedScript,
  isChronicleStoryBrief,
  resolveScriptGenre,
  resolveDefaultStyleGuide,
  buildNarrativeGenreGuide,
  buildStoryboardGenreNote,
} from '../src/script-genres.mjs';
import {
  VIDEO_TYPES,
  ARCHETYPES,
  HOOK_TYPES,
  creativeBriefPrompt,
  normalizeCreativeBrief,
  creativeBriefFingerprint,
} from '../src/creative-brief.mjs';
import {
  isCreatorShortMode,
  NARRATIVE_SYSTEM,
  narrativePrompt,
} from '../src/narrative.mjs';
import { storyboardPrompt, storyboardBiblePrompt } from '../src/prompts.mjs';

// 1. Registry completeness (13 genres + verbatim_script)
assert.equal(SCRIPT_GENRES.length, 14);
for (const expectedId of [
  'explainer',
  'storytelling',
  'parable_twist',
  'documentary',
  'investigative',
  'tutorial',
  'commercial',
  'product_launch',
  'affiliate_review',
  'news_brief',
  'satire_comedy',
  'creator_short',
  'poetic_essay',
  'verbatim_script',
]) {
  assert.ok(SCRIPT_GENRE_IDS.includes(expectedId), `Missing genre id: ${expectedId}`);
  const entry = getScriptGenre(expectedId);
  assert.equal(entry.id, expectedId);
  assert.ok(entry.label && entry.shortLabel && entry.description);
}
assert.equal(normalizeScriptGenre(' STORYTELLING '), 'storytelling');
assert.equal(normalizeScriptGenre('unknown_genre'), '');

// Expanded creative-brief constants remain backward compatible
for (const vt of ['concept', 'product', 'howto', 'story', 'commercial', 'news', 'documentary', 'essay', 'entertainment']) {
  assert.ok(VIDEO_TYPES.includes(vt));
}
for (const arch of ['visualizer', 'conversational', 'guide', 'satire', 'quahd-short', 'storyteller', 'documentarian', 'journalist', 'brand_film', 'poetic']) {
  assert.ok(ARCHETYPES.includes(arch));
}
assert.ok(HOOK_TYPES.includes('atmospheric') && HOOK_TYPES.includes('headline'));

// 2. Break 9:16 lock-in: 9:16 format alone does NOT force creator_short / Quạ HD
assert.equal(
  resolveScriptGenre({ brief: 'Kể câu chuyện chú thỏ dũng cảm bằng hoạt hình 2D', format: 'tiktok' }),
  'storytelling',
);
assert.equal(
  isCreatorShortMode({ brief: 'Kể câu chuyện chú thỏ dũng cảm bằng hoạt hình 2D', format: 'tiktok' }),
  false,
);
assert.equal(
  resolveScriptGenre({ brief: 'Quảng cáo quán cà phê khai trương cuối tuần', format: 'tiktok' }),
  'commercial',
);
assert.equal(
  resolveScriptGenre({ brief: 'Làm video ra mắt API chuyển giọng nói thành văn bản kiểu ElevenLabs', format: 'square' }),
  'product_launch',
);
assert.ok(ARCHETYPES.includes('launch_showcase'));
assert.ok(buildNarrativeGenreGuide({ genreId: 'product_launch' }).includes('bằng chứng'));
assert.ok(buildStoryboardGenreNote('product_launch').includes('V.kit.transcriptReveal'));
assert.equal(
  resolveScriptGenre({ brief: 'Bản tin nóng thị trường AI tuần này', format: 'tiktok' }),
  'news_brief',
);
assert.equal(
  resolveScriptGenre({ brief: 'Tản văn chữa lành những ngày mưa', format: 'tiktok' }),
  'poetic_essay',
);
assert.equal(
  resolveScriptGenre({ brief: 'Chiến thắng Bạch Đằng năm 938 Ngô Quyền', format: 'tiktok' }),
  'documentary',
);
assert.equal(
  resolveScriptGenre({ brief: 'Hồ sơ điều tra đường dây rửa tiền xuyên biên giới kiểu Johnny Harris', format: 'youtube' }),
  'investigative',
);
assert.equal(
  resolveScriptGenre({ brief: 'Làm video TikTok kiểu Quạ HD 45s sửa lỗi motion blur', format: 'tiktok' }),
  'creator_short',
);
assert.equal(
  isCreatorShortMode({ brief: 'Làm video TikTok kiểu Quạ HD 45s sửa lỗi motion blur', format: 'tiktok' }),
  true,
);

// 3. Explicit user override wins over heuristics
assert.equal(
  resolveScriptGenre({ scriptGenre: 'commercial', brief: 'Làm video kiểu Quạ HD 45s', format: 'tiktok' }),
  'commercial',
);
assert.equal(
  isCreatorShortMode({ scriptGenre: 'storytelling', brief: 'Video TikTok mẹo edit nhanh', format: 'tiktok' }),
  false,
);

// 4. Verbatim user script detection
assert.equal(
  detectUserProvidedScript('Giữ nguyên kịch bản sau và tạo hoạt họa minh họa: Trời hôm nay xanh ngắt.'),
  true,
);
assert.equal(
  detectUserProvidedScript(`
    Cảnh 1: Mở ra khung cảnh thành phố buổi sáng yên bình với ánh nắng dịu nhẹ qua ô cửa kính.
    Cảnh 2: Nhân vật bước vào bàn làm việc và bật máy tính để bắt đầu ngày mới.
    Cảnh 3: Hệ thống tự động hoàn thành công việc giúp anh mỉm cười nhẹ nhõm.
  `),
  true,
);
assert.equal(detectUserProvidedScript('Giải thích cách Wi-Fi 6 hoạt động trong 60s'), false);
assert.equal(
  resolveScriptGenre({ brief: 'Hãy giữ nguyên lời đọc: Đây là câu chuyện của tôi.', format: 'youtube' }),
  'verbatim_script',
);

// 5. Distinct narrative guides across genres (not forced into single Cold Open / ABT / Callback mold)
const storyPrompt = narrativePrompt({
  brief: 'Câu chuyện cậu bé trồng cây ở vùng đất khô cằn',
  duration: 45,
  format: 'tiktok',
  scriptGenre: 'storytelling',
});
assert.match(storyPrompt, /CẤU TRÚC KỂ CHUYỆN \/ PHIM NGẮN/);
assert.doesNotMatch(storyPrompt, /QUẠ HD CREATOR SHORTS/);
assert.doesNotMatch(storyPrompt, /Cold Open/);

const newsPrompt = narrativePrompt({
  brief: 'Điểm tin công nghệ sáng nay',
  duration: 30,
  format: 'youtube',
  scriptGenre: 'news_brief',
});
assert.match(newsPrompt, /Kim tự tháp ngược/i);

const commercialPrompt = narrativePrompt({
  brief: 'TVC thương hiệu cà phê đặc sản',
  duration: 30,
  format: 'tiktok',
  scriptGenre: 'commercial',
});
assert.match(commercialPrompt, /QUẢNG CÁO \/ THƯƠNG HIỆU/);

const poeticPrompt = narrativePrompt({
  brief: 'Tản văn buổi chiều trên sân ga',
  duration: 45,
  format: 'tiktok',
  scriptGenre: 'poetic_essay',
});
assert.match(poeticPrompt, /TẢN VĂN \/ CẢM XÚC/);
assert.match(poeticPrompt, /mở chậm tự nhiên/i);

const verbatimPrompt = narrativePrompt({
  brief: 'Giữ nguyên kịch bản gốc: Cảnh 1 nắng lên.',
  duration: 30,
  scriptGenre: 'verbatim_script',
});
assert.match(verbatimPrompt, /CHẾ ĐỘ BÁM SÁT KỊCH BẢN GỐC/);

assert.ok(NARRATIVE_SYSTEM.includes('đa thể loại'));
assert.ok(NARRATIVE_SYSTEM.includes('KHÔNG áp một khuôn chung'));

// 6. Creative brief & storyboard genre hooks
const cbPromptStory = creativeBriefPrompt({ brief: 'Phim ngắn cậu bé và chú chó', duration: 60, format: 'tiktok', scriptGenre: 'storytelling' });
assert.match(cbPromptStory, /"storytelling"/);
assert.notEqual(
  creativeBriefFingerprint({ brief: 'a', duration: 60, scriptGenre: 'explainer' }, { facts: [] }),
  creativeBriefFingerprint({ brief: 'a', duration: 60, scriptGenre: 'storytelling' }, { facts: [] }),
);
const normStoryCb = normalizeCreativeBrief({
  videoType: 'story',
  archetype: 'invalid_arch',
  scriptGenre: 'storytelling',
  thesis: 'Tình bạn vượt qua thử thách',
  motif: { subject: 'chiếc khăn đỏ', why: 'gắn kết' },
  hook: { options: [{ type: 'atmospheric', text: 'Buổi chiều gió lộng trên đồi' }], chosen: 0 },
  arc: [{ purpose: 'Mở' }, { purpose: 'Biến cố' }, { purpose: 'Kết' }],
}, null, { duration: 30 });
assert.equal(normStoryCb.archetype, 'storyteller');
assert.equal(normStoryCb.scriptGenre, 'storytelling');

const sbStory = storyboardPrompt({ brief: 'Phim ngắn hoạt hình 2D', duration: 30, format: 'tiktok', scriptGenre: 'storytelling' });
assert.match(sbStory, /ĐỊNH HƯỚNG THỊ GIÁC KỂ CHUYỆN/);
const sbBibleNews = storyboardBiblePrompt({ brief: 'Bản tin thị trường', duration: 60, format: 'youtube', scriptGenre: 'news_brief' });
assert.match(sbBibleNews, /ĐỊNH HƯỚNG THỊ GIÁC BẢN TIN/);

for (const id of SCRIPT_GENRE_IDS) {
  const g = buildNarrativeGenreGuide({ genreId: id, duration: 60, beatRange: '7–9 beats' });
  assert.ok(typeof g === 'string' && g.length > 80);
  assert.equal(typeof buildStoryboardGenreNote(id), 'string');
}

// 7. Simple-prompt auto-routing for product_launch / launch_minimal & chronicle storytelling
for (const brief of [
  'Ra mắt tính năng mới cho app học tiếng Anh',
  'Video giới thiệu phần mềm quản lý bán hàng',
  'Làm video kiểu ElevenLabs cho sản phẩm của tôi',
  'Làm video giới thiệu app Delyai',
  'Làm video quảng cáo cho API chuyển giọng nói',
  'Video 30s về chatbot AI chăm sóc khách hàng',
  'Giới thiệu sản phẩm SaaS quản lý kho',
]) {
  assert.equal(resolveScriptGenre({ brief }), 'product_launch', `Expected product_launch for "${brief}"`);
  assert.equal(resolveDefaultStyleGuide({ brief }), 'launch_minimal', `Expected launch_minimal default for "${brief}"`);
}
assert.equal(resolveDefaultStyleGuide({ brief: 'Video giới thiệu app Delyai', pinnedStyleId: 'swiss_grid' }), '');
assert.equal(resolveDefaultStyleGuide({ brief: 'Video 3D giới thiệu app Delyai' }), '');
assert.equal(resolveScriptGenre({ brief: 'Review sản phẩm tai nghe Shopee chốt đơn' }), 'affiliate_review');

for (const brief of [
  'Kể chuyện về cuộc đời George Washington',
  'Làm video kể chuyện lịch sử về Ngô Quyền',
  'Giai thoại về Albert Einstein thời đi học',
]) {
  assert.equal(isChronicleStoryBrief(brief), true, `Expected chronicle story for "${brief}"`);
  assert.equal(resolveScriptGenre({ brief }), 'storytelling', `Expected storytelling for "${brief}"`);
  assert.equal(resolveDefaultStyleGuide({ brief }), 'story_chronicle', `Expected story_chronicle default for "${brief}"`);
}
assert.equal(resolveScriptGenre({ brief: 'Chiến thắng Bạch Đằng năm 938 Ngô Quyền' }), 'documentary');
assert.equal(resolveScriptGenre({ brief: 'Kể câu chuyện chú thỏ dũng cảm bằng hoạt hình 2D' }), 'storytelling');
assert.equal(resolveDefaultStyleGuide({ brief: 'Kể câu chuyện chú thỏ dũng cảm bằng hoạt hình 2D' }), '');

for (const brief of [
  'Ngọn giáo đâm thủng mọi thứ đối đầu chiếc khiên bất bại',
  'Nghịch lý con tàu Theseus trong 45 giây Shorts',
  'Kể chuyện ngụ ngôn bẻ lái về hai người thợ rèn',
]) {
  assert.equal(resolveScriptGenre({ brief, format: 'tiktok' }), 'parable_twist', `Expected parable_twist for "${brief}"`);
  assert.equal(resolveDefaultStyleGuide({ brief }), 'story_chronicle', `Expected story_chronicle default for "${brief}"`);
}
assert.match(buildNarrativeGenreGuide({ genreId: 'parable_twist', duration: 45 }), /NGỤ NGÔN \/ NGHỊCH LÝ BẺ LÁI/);
assert.match(buildStoryboardGenreNote('parable_twist'), /standoffRoad/);

console.log('selftest-script-genres: OK');
