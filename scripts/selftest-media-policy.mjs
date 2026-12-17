#!/usr/bin/env node
/* Media Policy: when the agent should / should not use real images & videos. */
import assert from 'node:assert/strict';
import {
  assessAssetQuality, buildMediaDecisions, classifyAssetRole, detectDuplicateAssets,
  isMandatoryAsset, isReferenceOnlyAsset, planUploadedUsage, sceneMediaFit, allowsAutoFetchedMedia,
  summarizeMediaDecisions, MEDIA_POLICY_PROMPT_VI,
} from '../src/media-policy.mjs';
import { chooseRepresentation, ensureUploadedAssetsAssigned } from '../src/representation.mjs';
import { storyboardPrompt } from '../src/prompts.mjs';
import { parseMediaVisionResult } from '../src/media-vision.mjs';
import { normalizeVisualAssetMetadata } from '../src/visual-asset-metadata.mjs';

const up = (id, extra = {}) => ({ id, kind: 'image', file: `media/${id}.png`, width: 1920, height: 1080, role: 'photo', tags: ['uploaded', id], description: '', ...extra });
let passed = 0;
const ok = msg => { console.log('✔ ' + msg); passed++; };

/* 1. Mandatory / reference notes */
assert.equal(isMandatoryAsset(up('a', { userNote: 'Dùng bắt buộc ảnh này ở phần mở đầu' })), true);
assert.equal(isMandatoryAsset(up('a', { userNote: 'Phải dùng ảnh này' })), true);
assert.equal(isMandatoryAsset(up('a', { userNote: 'giữ nguyên tỉ lệ ảnh' })), false, 'giữ nguyên tỉ lệ is NOT a mandatory flag');
assert.equal(isReferenceOnlyAsset(up('a', { userNote: 'Chỉ tham khảo, đừng đưa vào video' })), true);
assert.equal(isReferenceOnlyAsset(up('a', { userNote: 'chỉ tham khảo — nhưng bắt buộc dùng' })), false, 'mandatory beats reference');
assert.equal(isReferenceOnlyAsset(up('a', { userNote: 'ảnh sản phẩm mặt trước' })), false);
ok('mandatory / reference-only notes detected (accent-insensitive, mandatory wins)');

/* 2. Quality */
assert.equal(assessAssetQuality(up('big')).severity, 'none');
assert.equal(assessAssetQuality(up('tiny', { width: 300, height: 200 })).severity, 'hard');
assert.equal(assessAssetQuality(up('lowish', { width: 1000, height: 480 })).severity, 'soft');
assert.equal(assessAssetQuality(up('vec', { file: 'media/logo.svg', width: 120, height: 120 })).severity, 'none', 'SVG vectors are resolution-independent');
assert.equal(assessAssetQuality(up('bad', { usable: false })).severity, 'hard');
assert.equal(assessAssetQuality(up('nodims', { width: undefined, height: undefined })).severity, 'none', 'unknown dimensions are not penalised');
assert.equal(assessAssetQuality(up('clip', { kind: 'video', file: 'media/c.mp4', duration: 0.4 })).severity, 'hard');
assert.equal(assessAssetQuality(up('poor', { vision: { summary: 'x', quality: 'poor' } })).severity, 'soft');
ok('quality assessment: hard vs soft, svg + unknown dims exempt');

/* 3. Roles */
assert.equal(classifyAssetRole(up('s', { role: 'screenshot' })), 'evidence');
assert.equal(classifyAssetRole(up('p', { role: 'photo' })), 'product');
assert.equal(classifyAssetRole(up('v', { kind: 'video', role: 'footage' })), 'broll');
assert.equal(classifyAssetRole(up('r', { userNote: 'chỉ tham khảo' })), 'reference');
assert.equal(classifyAssetRole({ id: 'research-x-image', kind: 'image', tags: ['auto-search'] }), 'evidence');
ok('roles: evidence / product / broll / reference');

/* 4. Duplicates keep the best one */
const d1 = up('d1', { vision: { summary: 'Màn hình dashboard doanh thu theo tháng' }, width: 1280, height: 720 });
const d2 = up('d2', { vision: { summary: 'Màn hình dashboard doanh thu theo tháng' }, width: 1280, height: 720 });
assert.equal(detectDuplicateAssets([d1, d2]).size, 1);
const d3 = up('d3', { vision: { summary: 'Màn hình dashboard doanh thu theo tháng' }, width: 1280, height: 720, userNote: 'bắt buộc' });
assert.equal(detectDuplicateAssets([d1, d3]).has('d3'), false, 'mandatory duplicate is never dropped');
ok('duplicate uploads dropped, mandatory kept');

/* 5. planUploadedUsage */
const tiny = up('tiny', { width: 300, height: 200 });
const tinyMust = up('tiny-must', { width: 300, height: 200, userNote: 'dùng bắt buộc' });
const ref = up('ref', { userNote: 'chỉ tham khảo' });
const good = up('good');
const plan = planUploadedUsage([tiny, tinyMust, ref, good], { aspect: 16 / 9 });
assert.equal(plan.get('tiny').action, 'skip');
assert.match(plan.get('tiny').reason, /200px/);
assert.equal(plan.get('tiny-must').action, 'use', 'mandatory low-res file is still used');
assert.equal(plan.get('ref').action, 'reference');
assert.equal(plan.get('good').action, 'use');
ok('planUploadedUsage: skip tiny, force mandatory, reference not used');

/* 6. Scene fit: evidence avoids hook/cta/abstract */
const hook = { name: 'Mở đầu', beat: 'hook', render_plan: { contentType: 'abstract' } };
const demo = { name: 'Demo', beat: 'breakdown', visual: 'giao diện dashboard', render_plan: { contentType: 'ui' } };
assert.ok(sceneMediaFit(demo, { role: 'evidence' }) > sceneMediaFit(hook, { role: 'evidence' }));
assert.ok(sceneMediaFit({ name: 'Kết', beat: 'cta' }, { role: 'evidence' }) < sceneMediaFit(demo, { role: 'evidence' }));
assert.equal(allowsAutoFetchedMedia({ beat: 'hook' }), false);
assert.equal(allowsAutoFetchedMedia({ beat: 'cta' }), false);
assert.equal(allowsAutoFetchedMedia({ beat: 'body', contentType: 'abstract' }), false);
assert.equal(allowsAutoFetchedMedia({ beat: 'body', contentType: 'data' }), false);
assert.equal(allowsAutoFetchedMedia({ beat: 'body', contentType: 'ui' }), true);
ok('scene fit and auto-fetched media gate');

/* 7. ensureUploadedAssetsAssigned follows the policy */
const mkSb = () => ({
  scenes: [
    { name: 'Mở đầu', beat: 'hook', dur: 3, visual: 'Tiêu đề lớn', render_plan: { contentType: 'abstract', engines: ['canvas2d'], representation: { kind: 'canvas2d' } }, lines: [] },
    { name: 'Giao diện', beat: 'breakdown', dur: 5, visual: 'Giao diện dashboard thực tế', render_plan: { contentType: 'ui', engines: ['canvas2d'], representation: { kind: 'canvas2d' } }, lines: [] },
    { name: 'Khái niệm', beat: 'reveal', dur: 5, visual: 'Ý tưởng trừu tượng', render_plan: { contentType: 'abstract', engines: ['canvas2d'], representation: { kind: 'canvas2d' } }, lines: [] },
    { name: 'Kêu gọi', beat: 'cta', dur: 3, visual: 'Nút đăng ký', render_plan: { engines: ['canvas2d'], representation: { kind: 'canvas2d' } }, lines: [] },
  ],
  visualAssets: [],
});
const shot = up('shot', { role: 'screenshot', tags: ['uploaded', 'shot'] });
const res = ensureUploadedAssetsAssigned(mkSb(), { assets: [shot], aspect: 16 / 9 });
assert.equal(res.assigned.length, 1);
assert.equal(res.assigned[0].sceneIndex, 1, 'evidence screenshot goes to the UI scene, not hook/abstract/CTA');
assert.ok(res.decisions.find(d => d.assetId === 'shot' && d.decision === 'used'));

const res2 = ensureUploadedAssetsAssigned(mkSb(), { assets: [tiny, ref, good, tinyMust], aspect: 16 / 9 });
const placedIds = res2.sb.scenes.map(s => s.render_plan?.representation?.assetId).filter(Boolean);
assert.ok(placedIds.includes('good') && placedIds.includes('tiny-must'));
assert.ok(!placedIds.includes('tiny') && !placedIds.includes('ref'), 'skipped and reference-only files are not forced into scenes');
const dec = Object.fromEntries(res2.decisions.map(d => [d.assetId, d]));
assert.equal(dec.tiny.decision, 'skipped');
assert.equal(dec.ref.decision, 'reference');
assert.equal(dec.good.decision, 'used');
assert.match(dec.tiny.reason, /200px/);
const chat = summarizeMediaDecisions(res2.decisions);
assert.match(chat, /bỏ qua/);
assert.match(chat, /chỉ tham khảo/);
assert.match(chat, /bắt buộc/);
assert.equal(summarizeMediaDecisions(buildMediaDecisions({ storyboard: res.sb, assets: [shot] })), '', 'no chat noise when everything is simply used');
ok('ensureUploadedAssetsAssigned: policy placement + decisions + concise chat summary');

/* 8. chooseRepresentation: auto-fetched media blocked in hook/abstract, reference + hard-low-quality never auto-attach */
const research = { id: 'research-acme-image', kind: 'image', file: 'media/research-acme.png', width: 1440, height: 900, role: 'screenshot', tags: ['auto-search', 'acme', 'dashboard'], description: 'Acme dashboard analytics report' };
const sceneText = 'Acme dashboard analytics report';
const inHook = chooseRepresentation({ contentType: 'ui' }, { text: sceneText, sceneText, assets: [research], aspect: 16 / 9, beat: 'hook' });
assert.notEqual(inHook.assetId, 'research-acme-image', 'auto-fetched media never lands in the Hook');
const inAbstract = chooseRepresentation({ contentType: 'abstract', representation: { kind: 'image', assetId: 'research-acme-image' } }, { text: sceneText, sceneText, assets: [research], aspect: 16 / 9, beat: 'body' });
assert.notEqual(inAbstract.assetId, 'research-acme-image', 'auto-fetched media not forced into an abstract concept scene even if the model asks');
const inEvidence = chooseRepresentation({ contentType: 'ui' }, { text: sceneText, sceneText, assets: [research], aspect: 16 / 9, beat: 'body' });
assert.equal(inEvidence.assetId, 'research-acme-image', 'auto-fetched media is allowed as evidence for a matching UI scene');
const refAsset = up('ref-shot', { role: 'screenshot', userNote: 'chỉ tham khảo', description: 'Acme dashboard analytics report' });
const refPick = chooseRepresentation({ contentType: 'ui' }, { text: sceneText, sceneText, assets: [refAsset], aspect: 16 / 9, beat: 'body' });
assert.notEqual(refPick.assetId, 'ref-shot');
const tinyAsset = up('tiny-shot', { role: 'screenshot', width: 200, height: 150, description: 'Acme dashboard analytics report' });
const tinyPick = chooseRepresentation({ contentType: 'ui' }, { text: sceneText, sceneText, assets: [tinyAsset], aspect: 16 / 9, beat: 'body' });
assert.notEqual(tinyPick.assetId, 'tiny-shot');
ok('chooseRepresentation honours auto-fetched gate, reference-only and hard quality');

/* 9. Prompts teach the agent */
const prompt = storyboardPrompt({ brief: 'giới thiệu app', assets: [good, tiny, ref, tinyMust] });
assert.ok(prompt.includes(MEDIA_POLICY_PROMPT_VI), 'storyboard prompt embeds the shared media policy');
assert.match(prompt, /TƯ LIỆU NGƯỜI DÙNG TẢI LÊN/);
assert.match(prompt, /TƯ LIỆU KHÔNG ĐƯA VÀO VIDEO/);
assert.match(prompt, /mustUse/);
assert.match(prompt, /KHÔNG dùng media khi/);
const heldSection = prompt.slice(prompt.indexOf('TƯ LIỆU KHÔNG ĐƯA VÀO VIDEO'));
assert.ok(heldSection.includes('tiny:') && heldSection.includes('ref:'), 'held-back files and reasons are listed for the agent');
ok('storyboardPrompt embeds policy + held-back list');

/* 10. Vision quality is parsed and persisted */
const parsed = parseMediaVisionResult(JSON.stringify({ summary: 'Ảnh mờ', subject: 'x', role: 'photo', usable: true, quality: 'poor' }), { kind: 'image' });
assert.equal(parsed.quality, 'poor');
assert.equal(parseMediaVisionResult(JSON.stringify({ summary: 's', quality: 'weird' }), { kind: 'image' }).quality, null);
assert.equal(normalizeVisualAssetMetadata({ vision: { summary: 's', quality: 'good' } }).metadata.vision.quality, 'good');
ok('vision quality parsed and whitelisted in metadata');

console.log(`\n✔ Media policy: ${passed} groups passed`);
