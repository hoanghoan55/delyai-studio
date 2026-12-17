import assert from 'node:assert/strict';
import { STYLE_GUIDES, styleGuideIdsFor, styleGuideCatalog, styleGuideContext, resolveVisualPresentation } from '../src/style-guides.mjs';
import { storyboardPrompt, storyboardBiblePrompt, codegenPrompt, editPrompt } from '../src/prompts.mjs';
import { normalizeStoryboard } from '../src/agent.mjs';
import { critiquePrompt } from '../src/critique.mjs';
import { normalizeProductionKit, normalizeSceneEvents } from '../src/creative.mjs';
import { STYLE_PRESET_GROUPS } from '../web/src/stylePresets.mjs';

let passed = 0;
const pass = label => { passed++; console.log('✔ ' + label); };
assert.equal(STYLE_GUIDES.length, 22);
assert.equal(new Set(STYLE_GUIDES.map(g => g.id)).size, 22);
for (const g of STYLE_GUIDES) {
  for (const field of ['when', 'geometry', 'materials', 'lighting', 'typography', 'composition', 'motion', 'transitions', 'avoid', 'acceptance']) {
    assert.ok(typeof g[field] === 'string' && g[field].length > 40, `${g.id}.${field}`);
  }
  assert.ok(g.engines.length);
}
pass('22 hướng mỹ thuật (gồm world_3d) có đủ hướng dẫn dựng hình và tiêu chí quan sát');

assert.deepEqual(styleGuideIdsFor({ style_id: '03-isometric' }), ['isometric']);
assert.deepEqual(styleGuideIdsFor({ style_id: 'cartoon-svg' }), ['cartoon_2d']);
assert.deepEqual(styleGuideIdsFor({ style_id: 'oversimplified' }), ['story_chronicle']);
assert.deepEqual(styleGuideIdsFor({ style_id: 'stickman' }), ['stickman_cartoon']);
assert.deepEqual(styleGuideIdsFor({ style_id: 'roblox' }), ['blocky_3d']);
assert.deepEqual(styleGuideIdsFor({ style_id: 'johnny-harris' }), ['investigative_dossier']);
assert.deepEqual(styleGuideIdsFor({ style_id: 'elevenlabs-style' }), ['launch_minimal']);
assert.ok(styleGuideContext({ style_guides: ['cartoon_2d'] }).includes('V.kit.svgRig'));
assert.ok(styleGuideContext({ style_guides: ['story_chronicle'] }).includes('V.kit.storyActor'));
assert.ok(styleGuideContext({ style_guides: ['stickman_cartoon'] }).includes('V.kit.stickRig'));
assert.ok(styleGuideContext({ style_guides: ['blocky_3d'] }).includes('V.kit.blockyActor'));
assert.ok(styleGuideContext({ style_guides: ['investigative_dossier'] }).includes('V.kit.dossierCard'));
assert.ok(styleGuideContext({ style_guides: ['launch_minimal'] }).includes('V.kit.voiceOrb'));
assert.deepEqual(styleGuideIdsFor({ style_id: 'my_original_concept' }), []);
assert.deepEqual(styleGuideIdsFor({ style_id: 'isometric', style_guides: [] }), []);
assert.deepEqual(styleGuideIdsFor({ style_guides: ['flat_vector', 'flat_vector', '../../private', 'aurora_glass', 'pixel_art'] }), ['flat_vector', 'aurora_glass']);
assert.deepEqual(styleGuideIdsFor({ style_guides: ['investigative_dossier', 'launch_minimal'] }), ['investigative_dossier'], 'incompatible exclusive kit guides must keep primary only');
assert.deepEqual(styleGuideIdsFor({ style_guides: ['investigative_dossier', 'isometric'] }), ['investigative_dossier', 'isometric'], 'exclusive kit guide may still pair with compatible non-kit guide');
assert.deepEqual(styleGuideIdsFor({ style_guides: 'flat_vector' }), []);
pass('Chọn tối đa hai hướng hợp lệ, hỗ trợ nhãn tham khảo, giữ lựa chọn custom');

const raw = { title: 'Chip thành hệ thống', style_id: 'my_original_concept', style_guides: ['isometric'],
  creative: { planningVersion: 4, narration: 'none', direction: 'Màu thương hiệu và bố cục riêng' },
  productionKit: { materials: ['gốm mờ'], typography: ['font local'] },
  scenes: [{ name: 'Chip', dur: 5, lines: [], utteranceIds: [], render_plan: { engines: ['three'] } }] };
const sb = normalizeStoryboard(raw, { fonts: ['Geist'], language: 'vi' });
assert.equal(sb.style_id, raw.style_id);
assert.deepEqual(sb.style_guides, ['isometric']);
assert.deepEqual(normalizeStoryboard(sb, { fonts: ['Geist'], language: 'vi' }).style_guides, sb.style_guides);
assert.equal(sb.productionKit.materials[0], 'gốm mờ');
assert.deepEqual(normalizeStoryboard({ ...raw, style_id: '03-isometric', style_guides: undefined }, { fonts: ['Geist'], language: 'vi' }).style_guides, ['isometric']);
pass('Storyboard lưu hướng tham khảo qua normalize/resume, giữ concept và kit riêng');

const planning = storyboardPrompt({ brief: 'Giới thiệu GPU cho doanh nghiệp', fonts: ['Geist'], pinned: { id: 'custom_brand' } });
for (const g of STYLE_GUIDES) assert.ok(planning.includes('`' + g.id + '`'), g.id);
assert.ok(planning.includes('style_guides'));
assert.ok(planning.includes('custom_brand'));
assert.ok(styleGuideCatalog().length < 6500);
pass('Lập storyboard nhận danh mục theo mục đích brief, không khóa concept vào thư viện');

const tl = { duration: 5, bpm: 100, bar: 2.4, scenes: [{ start: 0, dur: 5 }], vo: [], audioPlan: { version: 1 } };
const whole = codegenPrompt({ sb, tl, header: '' });
const chunk = codegenPrompt({ sb, tl, header: '', chunk: { index: 1, scenes: [0], names: ['s1'] }, contract: 'shared' });
const context = styleGuideContext(sb);
assert.ok(context.includes('OrthographicCamera'));
assert.ok(whole.includes(context)); assert.ok(chunk.includes(context));
assert.ok(!whole.includes(styleGuideContext({ style_guides: ['aurora_glass'] })));
assert.ok(context.length < 4500);
assert.ok(whole.includes('Không viết score(K)') || whole.includes('không viết score(K)'));
assert.ok(whole.includes('Mọi duration, VO, SS đã khóa'));
pass('Mọi chunk nhận cùng hướng chi tiết, không nhét cả thư viện hoặc thay hợp đồng âm thanh/timing');

const edited = editPrompt({ instruction: 'Làm chủ thể sáng hơn', sb, code: 'function s1(t){}', header: '', tl });
assert.ok(edited.includes(context));
assert.equal(styleGuideContext({ style_id: 'unknown' }), '');
assert.doesNotThrow(() => editPrompt({ instruction: 'sửa', code: '', header: '', tl }));
pass('Sửa hình giữ hướng mỹ thuật, project cũ/custom không bị ép phong cách mới');

const review = critiquePrompt({ ...sb, brief: 'GPU', scenes: sb.scenes });
assert.ok(review.includes('Isometric 2.5D [isometric]'));
assert.ok(review.includes('Không suy diễn chuyển động giữa ảnh'));
assert.ok(!review.includes('Aurora & Glassmorphism'));
assert.ok(!critiquePrompt({ scenes: [] }).includes('THAM CHIẾU MỸ THUẬT ĐÃ CHỌN'));
pass('Reviewer hiện có nhận tiêu chí quan sát đúng hướng đã chọn, không suy diễn hoặc thêm lượt review');

assert.equal(STYLE_PRESET_GROUPS.length, 2, 'Style selector must split into 2 top-level presentation groups');
assert.equal(STYLE_PRESET_GROUPS[0].presentationMode, 'world_action');
assert.equal(STYLE_PRESET_GROUPS[1].presentationMode, 'editorial_slide');
assert.ok(STYLE_PRESET_GROUPS[0].items.some(i => i.id === 'world_3d'));
assert.ok(STYLE_PRESET_GROUPS[1].items.some(i => i.id === 'tactile_3d'));
assert.equal(resolveVisualPresentation({ brief: 'Cách xây một con đường nhựa không bị lún' }), 'world_action');
assert.equal(resolveVisualPresentation({ style_guides: ['world_3d'] }), 'world_action');
assert.equal(resolveVisualPresentation({ style_guides: ['tactile_3d'], brief: 'Cách xây một con đường nhựa' }), 'editorial_slide');
assert.equal(resolveVisualPresentation({ brief: 'Ra mắt SaaS dashboard quản lý kho' }), 'editorial_slide');

const worldPrompt = storyboardPrompt({ brief: 'Cách xây một con đường nhựa', fonts: ['Be Vietnam Pro'], visualPresentation: 'world_action', narrative: { narration: 'voiceover', utterances: [{ id: 'u1', text: 'Rải nhựa đường.' }], beats: [{ id: 'b1', utteranceIds: ['u1'] }] } });
const worldBible = storyboardBiblePrompt({ brief: 'Cách xây một con đường nhựa', fonts: ['Be Vietnam Pro'], visualPresentation: 'world_action' });
const worldCode = codegenPrompt({ sb: { title: 'Road 3D', style_guides: ['world_3d'], creative: { visualPresentation: 'world_action' }, scenes: [{ name: 'Road', dur: 5, lines: [], render_plan: { engines: ['three'] } }] }, tl: { duration: 5, bpm: 100, bar: 2.4, scenes: [{ start: 0, dur: 5 }], vo: [], audioPlan: { version: 1 } }, header: '' });
const worldCritique = critiquePrompt({ title: 'Road 3D', creative: { visualPresentation: 'world_action' }, style_guides: ['world_3d'], scenes: [] });
assert.match(worldPrompt, /WORLD ACTION — KHÔNG CHỮ SLIDE/);
assert.match(worldBible, /world-wide\|world-closeup\|cross-section/);
assert.match(worldCode, /WORLD ACTION — KHÔNG CHỮ SLIDE/);
assert.match(worldCritique, /Chế độ trình bày: world_action/);

const pk = normalizeProductionKit({ materials: [{ name: 'Asphalt', roughness: 0.45 }, 'Soil'] });
assert.ok(!pk.materials.some(m => m.includes('[object Object]')), 'normalizeProductionKit must serialize objects cleanly');
const evs = normalizeSceneEvents([{ id: 'e1', action: 'Nứt', anchor: { utteranceId: 'u1', phrase: 'nứt vỡ', edge: 'start' } }, { id: 'e2', action: 'Nước chảy', anchor: { utteranceId: 'u1', frac: 0.65 } }]);
assert.equal(evs[0].anchor.phrase, 'nứt vỡ');
assert.equal(evs[0].anchor.offset, undefined);
assert.equal(evs[1].anchor.frac, 0.65);
pass('Phân tách 2 nhóm phong cách world_action / editorial_slide, vá serialize productionKit & anchor.phrase/frac');
console.log(`\n${passed} kiểm thử style guides đạt.`);
