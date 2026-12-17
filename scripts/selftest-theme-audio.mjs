import assert from 'node:assert/strict';
import fs from 'node:fs';
import { actionTypeFor, audioIdentity, generateThemeAudioPlan, selectAutoBuiltinBgm } from '../src/theme-audio.mjs';
import { audioPlanKey, compileAudioPlan } from '../src/audio-plan.mjs';
import { recommendAudioMix } from '../src/audio-review.mjs';

const manifestLoops = JSON.parse(fs.readFileSync(new URL('../assets/bgm/manifest.json', import.meta.url), 'utf8')).loops;
const manifestIds = new Set(manifestLoops.map(l => l.id));

const cases = [
  ['Giới thiệu GitHub API và code cho lập trình viên', 'technology'],
  ['Khám phá thiên nhiên, rừng và biển', 'nature'],
  ['Trò chơi vui nhộn dành cho trẻ em', 'playful'],
  ['Báo cáo chi phí và tài chính doanh nghiệp', 'business'],
];
for (const [brief, expected] of cases) assert.equal(audioIdentity(brief).id, expected);

const timeline = {
  duration: 30, bpm: 100, scenes: [{ start: 0, dur: 15 }, { start: 15, dur: 15 }],
  events: [
    { id: 's1-type', scene: 0, t: 2, action: 'Gõ chữ trong terminal' },
    { id: 's1-type-near', scene: 0, t: 2.3, action: 'Gõ chữ tiếp' },
    { id: 's1-static', scene: 0, t: 7, action: 'Giữ hình yên' },
    { id: 's2-connect', scene: 1, t: 19, action: 'Kết nối các nút' },
    { id: 's2-result', scene: 1, t: 25, action: 'Kết quả hoàn thành' },
  ], shots: [], vo: [{ t: 1, d: 5 }, { t: 17, d: 6 }],
};
const project = { brief: cases[0][0], creative: { intent: 'Giải thích nhanh sản phẩm' }, scenes: [{ name: 'Mở' }, { name: 'Kết' }] };
const raw = generateThemeAudioPlan(project, timeline), again = generateThemeAudioPlan(project, timeline);
assert.deepEqual(raw, again, 'cùng brief + timeline phải dựng cùng âm thanh');
assert.equal(raw.sections.length, 1, 'một nền nhạc xuyên video');
assert.equal(raw.sections[0].start, 0);
assert.equal(raw.sections[0].end, timeline.duration);
assert.equal(manifestIds.size, 59, `manifest.json phải có đúng 59 BGM tracks, nhận ${manifestIds.size}`);
assert.equal(raw.sections[0].arrangement, undefined, 'chế độ tự động ưu tiên track thu sẵn, không sinh synth arrangement');
assert.ok(manifestIds.has(raw.sections[0].bgmId), `auto bgmId phải nằm trong 59 track manifest: ${raw.sections[0].bgmId}`);
assert.equal(raw.sections[0].bgmId, 'tech-groove-30s');
assert.equal(raw.cues.length, 4, 'mỗi hành động có cue riêng; hình tĩnh không tự có SFX');
assert.deepEqual(raw.cues.map(c => c.eventId), ['s1-type', 's1-type-near', 's2-connect', 's2-result']);

const compiled = compileAudioPlan(raw, timeline);
assert.deepEqual(compiled, compileAudioPlan(raw, timeline));
const bgmEvt = compiled.events.find(e => e.kind === 'bgm' && e.bus === 'music');
assert.ok(bgmEvt, 'compileAudioPlan phải tạo event bgm');
assert.equal(bgmEvt.t, 0);
assert.equal(bgmEvt.dur, timeline.duration);
assert.equal(bgmEvt.playbackRate, 1, 'auto BGM phát đúng BPM gốc để giữ nguyên cao độ');
assert.ok(compiled.events.filter(e => e.bus === 'sfx').every(e => timeline.events.some(x => x.id === e.eventId)));
assert.ok(compiled.events.filter(e => e.bus === 'sfx').every(e => e.t + e.dur <= timeline.duration));

const nature = generateThemeAudioPlan({ brief: cases[1][0] }, timeline);
const playful = generateThemeAudioPlan({ brief: cases[2][0] }, timeline);
const business = generateThemeAudioPlan({ brief: cases[3][0] }, timeline);
const investigative45 = generateThemeAudioPlan(
  { brief: 'Tóm tắt vụ án Trương Mỹ Lan — đại án Vạn Thịnh Phát và SCB', styleGuides: ['investigative_dossier'], scriptGenre: 'investigative' },
  { ...timeline, duration: 45 },
);
const investigative110 = generateThemeAudioPlan(
  { brief: 'Tóm tắt vụ án Trương Mỹ Lan — đại án Vạn Thịnh Phát và SCB', styleGuides: ['investigative_dossier'], scriptGenre: 'investigative' },
  { ...timeline, duration: 110 },
);
assert.equal(nature.sections[0].bgmId, 'chill-rnb-30s');
assert.equal(playful.sections[0].bgmId, 'funk-shorts-30s');
assert.equal(business.sections[0].bgmId, 'neosoul-groove-30s');
assert.equal(investigative45.sections[0].bgmId, 'noir-dossier-90s');
assert.equal(investigative110.sections[0].bgmId, 'noir-dossier-120s');
const newsBrief60 = generateThemeAudioPlan({ brief: 'Bản tin nhanh tài chính và công nghệ sáng nay', audioMode: 'auto', scriptGenre: 'news_brief' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const newsBrief90 = generateThemeAudioPlan({ brief: 'Bản tin tổng hợp thị trường chứng khoán tuần', audioMode: 'auto', scriptGenre: 'news_brief' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const healing60 = generateThemeAudioPlan({ brief: 'Tản văn chữa lành và chiêm nghiệm cuộc sống', audioMode: 'auto', scriptGenre: 'poetic_essay' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const healing90 = generateThemeAudioPlan({ brief: 'Kể chuyện sâu lắng bên ly trà chiều bình yên', audioMode: 'auto', scriptGenre: 'poetic_essay' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const history60 = generateThemeAudioPlan({ brief: 'Lịch sử Đế chế La Mã qua phim tài liệu sử thi', audioMode: 'auto', scriptGenre: 'documentary' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const history90 = generateThemeAudioPlan({ brief: 'Những trận chiến thay đổi lịch sử nhân loại', audioMode: 'auto', scriptGenre: 'documentary' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const viet60 = generateThemeAudioPlan({ brief: 'Sử Việt hào hùng: Chiến thắng Bạch Đằng nhà Trần', audioMode: 'auto', scriptGenre: 'documentary' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const viet90 = generateThemeAudioPlan({ brief: 'Di sản văn hóa Đại Việt và hào khí Đông A', audioMode: 'auto' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const comedy60 = generateThemeAudioPlan({ brief: 'Video hài châm biếm meme bẻ lái cực gắt', audioMode: 'auto', scriptGenre: 'satire_comedy' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const comedy90 = generateThemeAudioPlan({ brief: 'Tiểu phẩm hài hước trào phúng công sở', audioMode: 'auto', scriptGenre: 'satire_comedy' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
assert.equal(newsBrief60.sections[0].bgmId, 'news-pulse-60s');
assert.equal(newsBrief90.sections[0].bgmId, 'news-pulse-90s');
assert.equal(healing60.sections[0].bgmId, 'piano-healing-60s');
assert.equal(healing90.sections[0].bgmId, 'piano-healing-90s');
assert.equal(history60.sections[0].bgmId, 'epic-history-60s');
assert.equal(history90.sections[0].bgmId, 'epic-history-90s');
assert.equal(viet60.sections[0].bgmId, 'viet-heritage-60s');
assert.equal(viet90.sections[0].bgmId, 'viet-heritage-90s');
assert.equal(comedy60.sections[0].bgmId, 'quirky-comedy-60s');
assert.equal(comedy90.sections[0].bgmId, 'quirky-comedy-90s');
const koc60 = generateThemeAudioPlan({ brief: 'Review sản phẩm kem chống nắng trên TikTok Shop cho KOC', audioMode: 'auto', scriptGenre: 'affiliate_review' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const koc90 = generateThemeAudioPlan({ brief: 'Mở hộp và đánh giá sản phẩm gia dụng thông minh affiliate', audioMode: 'auto', scriptGenre: 'affiliate_review' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const luxury60 = generateThemeAudioPlan({ brief: 'Brand film đồng hồ cao cấp thượng lưu sang trọng', audioMode: 'auto', scriptGenre: 'commercial' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const luxury90 = generateThemeAudioPlan({ brief: 'Phim thương hiệu nước hoa xa xỉ đẳng cấp quý tộc', audioMode: 'auto', scriptGenre: 'commercial' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const cyber60 = generateThemeAudioPlan({ brief: 'Cảnh báo tấn công ransomware và lỗ hổng zero-day an ninh mạng', audioMode: 'auto', scriptGenre: 'explainer' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const cyber90 = generateThemeAudioPlan({ brief: 'Nguy cơ AI deepfake và rủi ro rò rỉ dữ liệu hệ thống', audioMode: 'auto', scriptGenre: 'explainer' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const sci60 = generateThemeAudioPlan({ brief: 'Khám phá vũ trụ hố đen và vật lý lượng tử kiểu Kurzgesagt', audioMode: 'auto', scriptGenre: 'explainer' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const sci90 = generateThemeAudioPlan({ brief: 'Bí ẩn thiên hà và hệ mặt trời trong không gian sâu', audioMode: 'auto', scriptGenre: 'explainer' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const tutorial60 = generateThemeAudioPlan({ brief: 'Hướng dẫn từng bước cài đặt và lập trình API thực chiến', audioMode: 'auto', scriptGenre: 'tutorial' }, { duration: 45, vo: [{ t: 0.5, d: 3 }], events: [] });
const tutorial90 = generateThemeAudioPlan({ brief: 'Bài giảng onboarding quy trình coding chuẩn đội ngũ', audioMode: 'auto', scriptGenre: 'tutorial' }, { duration: 85, vo: [{ t: 0.5, d: 3 }], events: [] });
const reel30 = generateThemeAudioPlan({ brief: 'Video motion graphics tốc độ cao', creative: { narration: 'none', mode: 'reel' } }, { duration: 30, bpm: 128, timing: 'bars', vo: [], events: [] });
const reel60 = generateThemeAudioPlan({ brief: 'Video motion graphics tốc độ cao', creative: { narration: 'none', mode: 'reel' } }, { duration: 55, bpm: 128, timing: 'bars', vo: [], events: [] });
const reel90 = generateThemeAudioPlan({ brief: 'Kinetic typography beat-locked 128 BPM dồn dập', creative: { narration: 'none', mode: 'reel' } }, { duration: 85, bpm: 128, timing: 'bars', vo: [], events: [] });
assert.equal(koc60.sections[0].bgmId, 'acoustic-koc-60s');
assert.equal(koc90.sections[0].bgmId, 'acoustic-koc-90s');
assert.equal(luxury60.sections[0].bgmId, 'luxury-velvet-60s');
assert.equal(luxury90.sections[0].bgmId, 'luxury-velvet-90s');
assert.equal(cyber60.sections[0].bgmId, 'cyber-pulse-60s');
assert.equal(cyber90.sections[0].bgmId, 'cyber-pulse-90s');
assert.equal(sci60.sections[0].bgmId, 'curious-science-60s');
assert.equal(sci90.sections[0].bgmId, 'curious-science-90s');
assert.equal(tutorial60.sections[0].bgmId, 'lofi-focus-60s');
assert.equal(tutorial90.sections[0].bgmId, 'lofi-focus-90s');
assert.equal(reel30.sections[0].bgmId, 'kinetic-showreel-30s');
assert.equal(reel60.sections[0].bgmId, 'kinetic-showreel-60s');
assert.equal(reel90.sections[0].bgmId, 'kinetic-showreel-90s');

const noVoTech = generateThemeAudioPlan(
  { brief: cases[0][0], creative: { narration: 'none' } },
  { ...timeline, vo: [] },
);
assert.match(noVoTech.sections[0].bgmId, /showreel-30s$/, 'video không thoại ưu tiên showreel track');
assert.equal(selectAutoBuiltinBgm({ id: 'investigative', substyle: 'investigative-noir', bgmFamily: 'noir-dossier' }, 30, { noVo: true })?.id, 'noir-dossier-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ id: 'investigative', substyle: 'investigative-noir' }, 30, { noVo: true })?.id, 'noir-dossier-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'news-pulse' }, 30, { noVo: true })?.id, 'news-pulse-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'piano-healing' }, 30, { noVo: true })?.id, 'piano-healing-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'epic-history' }, 30, { noVo: true })?.id, 'epic-history-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'viet-heritage' }, 30, { noVo: true })?.id, 'viet-heritage-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'quirky-comedy' }, 30, { noVo: true })?.id, 'quirky-comedy-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'acoustic-koc' }, 30, { noVo: true })?.id, 'acoustic-koc-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'luxury-velvet' }, 30, { noVo: true })?.id, 'luxury-velvet-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'cyber-pulse' }, 30, { noVo: true })?.id, 'cyber-pulse-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'curious-science' }, 30, { noVo: true })?.id, 'curious-science-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'lofi-focus' }, 30, { noVo: true })?.id, 'lofi-focus-showreel-30s');
assert.equal(selectAutoBuiltinBgm({ bgmFamily: 'kinetic-showreel' }, 30, { noVo: true })?.id, 'kinetic-showreel-30s');

const silent = generateThemeAudioPlan({ brief: 'Video không dùng nhạc, không dùng SFX' }, timeline);
assert.equal(silent.musicGain, 0); assert.equal(silent.sfxGain, 0);
assert.equal(silent.sections.length, 0);
assert.equal(compileAudioPlan(silent, timeline).events.length, 0, 'yêu cầu tắt âm được giữ nguyên');

const long = { ...timeline, duration: 120, scenes: [{ start: 0, dur: 120 }], events: [] };
const longPlan = compileAudioPlan(generateThemeAudioPlan(project, long), long);
const longBgm = longPlan.events.find(e => e.kind === 'bgm' && e.bus === 'music');
assert.ok(longBgm && longBgm.dur === 120 && longBgm.playbackRate === 1, 'video dài vẫn giữ một track bgm phủ trọn 120s');

const measured = { voice: [{ speechRms: .1, musicMarginDb: 27, sfxMarginDb: 11 }], stems: { mix: { metrics: { peak: .7 } } } };
const correction = recommendAudioMix(measured, raw);
assert.ok(correction.musicDb > raw.mix.musicDb, 'nhạc quá nhỏ phải được nâng sau khi đo stem');
assert.equal(recommendAudioMix(measured, { ...raw, generator: undefined }), null, 'không tự đổi mix người dùng chỉnh');
assert.equal(recommendAudioMix({ ...measured, stems: { mix: { metrics: { peak: .95 } } } }, raw), null, 'không nâng khi thiếu headroom');

// Verify diversity across distinct briefs & style guides + cache invalidation
const diverseBriefs = [
  'Top 5 tin tức AI nổi bật tuần này cho developer',
  'Giải thích nguyên lí hoạt động của thuật toán tìm đường trong Rust',
  'Quảng bá nền tảng SaaS Delyai Studio giúp tạo video tự động',
  'Phân tích lỗ hổng bảo mật zero-day mới trên trình duyệt',
  'Video giới thiệu đột phá mô hình AI thế hệ mới chuẩn điện ảnh',
  'Báo cáo tăng trưởng startup thương mại điện tử quý 4',
];
const autoPlans = diverseBriefs.map(b => generateThemeAudioPlan({ brief: b }, timeline));
const distinctBgms = new Set(autoPlans.map(p => p.sections[0].bgmId));
assert.ok(distinctBgms.size >= 3, 'phải chọn được nhiều track Lyria khác nhau theo nội dung: ' + [...distinctBgms]);

const keyBase = audioPlanKey({ creative: { intent: 'doc' }, scenes: [], style_guides: [] }, timeline, 'Hồ sơ SCB', null, null, { scriptGenre: '' });
const keyStyle = audioPlanKey({ creative: { intent: 'doc' }, scenes: [], style_guides: ['investigative_dossier'] }, timeline, 'Hồ sơ SCB', null, null, { scriptGenre: '' });
const keyGenre = audioPlanKey({ creative: { intent: 'doc' }, scenes: [], style_guides: [] }, timeline, 'Hồ sơ SCB', null, null, { scriptGenre: 'investigative' });
const keyMinimal = audioPlanKey({ creative: { intent: 'doc' }, scenes: [], style_guides: [] }, timeline, 'Hồ sơ SCB', null, null, { scriptGenre: 'investigative', sfxMode: 'minimal' });
const keyOff = audioPlanKey({ creative: { intent: 'doc' }, scenes: [], style_guides: [] }, timeline, 'Hồ sơ SCB', null, null, { scriptGenre: 'investigative', sfxMode: 'off' });
assert.notEqual(keyBase, keyStyle, 'audioPlanKey phải đổi khi style_guides thay đổi');
assert.notEqual(keyBase, keyGenre, 'audioPlanKey phải đổi khi scriptGenre thay đổi');
assert.notEqual(keyGenre, keyMinimal, 'audioPlanKey phải đổi khi sfxMode=minimal');
assert.notEqual(keyMinimal, keyOff, 'audioPlanKey phải đổi khi sfxMode=off');

// World-action sparse SFX & manual sfxMode checks
const denseWorldTl = {
  duration: 30,
  bpm: 96,
  scenes: [{ start: 0, dur: 10 }, { start: 10, dur: 10 }, { start: 20, dur: 10 }],
  vo: [{ t: 0.5, d: 8 }, { t: 10.5, d: 8 }, { t: 20.5, d: 8 }],
  shots: [],
  events: [
    { id: 'w1', scene: 0, t: 1, action: 'Đào hố đất ao mới hiện ra' },
    { id: 'w2', scene: 0, t: 2.2, action: 'Vịt bơi ngang qua mặt nước' },
    { id: 'w3', scene: 0, t: 4.0, action: 'Kết nối đường ống dẫn nước' },
    { id: 'w4', scene: 0, t: 5.5, action: 'Mưa va chạm mạnh sạt bờ đất' },
    { id: 'w5', scene: 0, t: 7.0, action: 'Camera xoay nhẹ ngắm ao', emphasis: { level: 2, kind: 'punch' } },
    { id: 'w6', scene: 1, t: 10.3, action: 'Chuyển cảnh sang sân sau chuồng vịt' },
    { id: 'w7', scene: 1, t: 13.0, action: 'Hiển thị cá giống dưới đáy' },
    { id: 'w8', scene: 1, t: 16.0, action: 'Gõ chữ cập nhật bảng' },
    { id: 'w9', scene: 2, t: 22.0, action: 'Đạt kết quả hoàn thành ao sạch cá béo' },
  ],
};
const worldAuto = generateThemeAudioPlan({ brief: 'Đào ao đất thả vịt và cá', styleGuides: ['world_3d'], visualPresentation: 'world_action' }, denseWorldTl);
assert.equal(worldAuto.generator.sfxMode, 'minimal', 'world_action phải tự chọn chế độ SFX tối giản');
assert.ok(worldAuto.cues.length <= 4, `world_action 30s phải thưa SFX (<=4), nhận ${worldAuto.cues.length}`);
assert.ok(worldAuto.cues.every(c => !['node-connect', 'typing', 'reveal', 'click', 'teletype', 'counter'].includes(c.actionType)), `world_action không được dùng SFX UI: ${worldAuto.cues.map(c => c.actionType)}`);
assert.ok(worldAuto.cues.every(c => !c.id.startsWith('emph-')), 'world_action không tự chèn emphasis SFX dày đặc');
const worldCueTimes = worldAuto.cues.map(c => denseWorldTl.events.find(e => e.id === c.eventId).t).sort((a, b) => a - b);
for (let i = 1; i < worldCueTimes.length; i++) {
  assert.ok(worldCueTimes[i] - worldCueTimes[i - 1] >= 5, `cooldown SFX tối giản phải >= 5s (${worldCueTimes.join(', ')})`);
}
const manualMinimal = generateThemeAudioPlan({ brief: 'Giới thiệu API phần mềm', sfxMode: 'minimal' }, timeline);
assert.equal(manualMinimal.generator.sfxMode, 'minimal');
assert.ok(manualMinimal.cues.length <= 2, `editorial bật minimal cũng phải lọc bỏ UI/typing dày (${manualMinimal.cues.length})`);
const manualOff = generateThemeAudioPlan({ brief: 'Giới thiệu API phần mềm', sfxMode: 'off' }, timeline);
assert.equal(manualOff.generator.sfxMode, 'off');
assert.equal(manualOff.cues.length, 0, 'sfxMode=off phải tắt sạch SFX');
assert.equal(manualOff.sfxGain, 0, 'sfxMode=off phải đặt sfxGain=0');

// P0/P1 smart SFX & musicCut checks
assert.equal(actionTypeFor({ action: 'Nói chuyện trong đêm để nhận thế đứng' }), null, 'giữ dấu tiếng Việt: nói/chuyện/đêm/nhận/thế không được kích hoạt SFX giả');
assert.equal(actionTypeFor({ action: 'Kết nối đường dẫn dữ liệu' }), 'node-connect');
assert.equal(actionTypeFor({ action: 'Đếm số phần trăm tăng trưởng' }), 'counter');
assert.equal(actionTypeFor({ action: 'Chuyển cảnh sang phòng khách' }), 'transition');

const unmatchedTl = {
  duration: 20, bpm: 100, scenes: [{ start: 0, dur: 10 }, { start: 10, dur: 10 }],
  vo: [{ t: 1, d: 6 }, { t: 11, d: 6 }], shots: [],
  events: [
    { id: 'u1', scene: 0, t: 2, action: 'Nhân vật bước đi suy nghĩ' },
    { id: 'u2', scene: 0, t: 5, action: 'Mắt nhìn lên bầu trời sao' },
    { id: 'u3', scene: 1, t: 13, action: 'Bàn tay nắm lấy chiếc lá' },
  ],
};
const unmatchedPlan = generateThemeAudioPlan({ brief: 'Video kể chuyện nhẹ nhàng' }, unmatchedTl);
assert.equal(unmatchedPlan.cues.length, 0, 'không được tự bịa fallback reveal/node-connect/transition cho hành động không khớp');

const emotionalTiktokPlan = generateThemeAudioPlan(
  { brief: 'Tản văn cảm xúc đăng TikTok về số lần còn lại bên bố mẹ', creative: {} },
  { duration: 20, bpm: 90, scenes: [{ start: 0, dur: 20 }], vo: [{ t: 1, d: 1.0, beatRole: 'twist-bw', dramaticPause: true }], events: [] },
);
assert.equal(emotionalTiktokPlan.musicCuts, undefined, 'video cảm xúc nhắc TikTok không được chặt nhạc + vine-boom');

const longTwistTl = {
  duration: 20, bpm: 124, scenes: [{ start: 0, dur: 20 }],
  vo: [
    { t: 1.0, d: 2.8, beatRole: 'twist-bw', dramaticPause: true },
    { t: 3.9, d: 2.0 },
    { t: 8.0, d: 0.75, beatRole: 'twist-bw', dramaticPause: true },
    { t: 10.0, d: 2.0 },
  ],
  events: [],
};
const twistPlan = generateThemeAudioPlan({ brief: 'Mẹo speedramp TikTok', creative: { archetype: 'quahd-short' } }, longTwistTl);
assert.equal(twistPlan.musicCuts?.length, 1, 'không cắt ngang giữa câu dài khi phía sau không có khoảng nghỉ đủ');
assert.ok(twistPlan.musicCuts[0].end >= 8.0 + 0.75, 'câu ngắn twist phải giữ tắt nhạc tới sau khi đọc dứt chữ');
assert.ok(twistPlan.musicCuts[0].fadeOutMs >= 60 && twistPlan.musicCuts[0].fadeInMs >= 180, 'fade cắt/mở nhạc phải đủ mượt');

const overlapCutCompiled = compileAudioPlan(
  {
    intent: 'test', ending: 'end', musicGain: 0.3, sfxGain: 0.7, duck: 0.65, space: 0.1,
    musicCuts: [{ start: 2.0, end: 2.6, resumeSfx: 'vine-boom', resumeGain: 0.6 }],
    sections: [{ id: 's1', start: 0, end: 8, intent: 'bg', harmony: 'Am', timbre: 'loop', bgmId: 'funk-shorts-30s', bgmGain: 0.3, notes: [] }],
    cues: [],
  },
  { duration: 8, bpm: 120, scenes: [{ start: 0, dur: 8 }], events: [], vo: [{ t: 2.4, d: 2.0 }] },
);
const voicedResume = overlapCutCompiled.events.find(e => e.sampleId === 'vine-boom');
assert.ok(voicedResume && voicedResume.duckOverride < 0.7 && voicedResume.filterHz <= 3600, 'resumeSfx trùng VO phải duck & lọc bớt tần số chói');

const quietSfxReview = {
  voice: [{ speechRms: 0.2, musicMarginDb: 14, sfxMarginDb: 19 }],
  cues: [{ speechRms: 0.2, sfxToVoiceMarginDb: 19 }],
  stems: { mix: { metrics: { peak: 0.7 } } },
};
assert.equal(recommendAudioMix(quietSfxReview, raw), null, 'không được tự bơm sfxDb to lên sát giọng nói');
const loudSfxReview = {
  voice: [{ speechRms: 0.2, musicMarginDb: 14, sfxMarginDb: 9 }],
  cues: [{ speechRms: 0.2, sfxToVoiceMarginDb: 9 }],
  stems: { mix: { metrics: { peak: 0.7 } } },
};
const sfxTrim = recommendAudioMix(loudSfxReview, raw);
assert.ok(sfxTrim && sfxTrim.sfxDb < raw.mix.sfxDb, 'SFX quá lớn lấn giọng nói phải được tự hạ xuống');

console.log('✔ Theme audio: Tự động chọn từ 59 track MP3 theo chủ đề/thời lượng, giữ SFX neo hình, SFX tối giản cho world_action & sfxMode');
