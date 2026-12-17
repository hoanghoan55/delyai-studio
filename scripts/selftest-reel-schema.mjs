#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  REEL_BPM,
  REEL_DURATIONS,
  REEL_SKILLS,
  DEFAULT_REEL_PALETTE,
  barsForDuration,
  contrastRatio,
  pickInkForBg,
  usableProductAssets,
  validateReelPlan,
  buildFallbackReelPlan,
  mergeLockedReelBlocks,
} from '../src/reel/schema.mjs';

assert.equal(REEL_BPM, 128);
assert.deepEqual(REEL_DURATIONS, [15, 30, 45, 60]);
assert.equal(REEL_SKILLS.length, 16);
assert.equal(barsForDuration(15), 8);
assert.equal(barsForDuration(30), 16);
assert.equal(barsForDuration(45), 24);
assert.equal(barsForDuration(60), 32);
assert.throws(() => barsForDuration(20), RangeError);
assert.ok(contrastRatio('#0E0E10', '#F2EFE6') >= 12);

// pickInkForBg chooses WCAG >= 4.5 ink across default & custom palettes
for (const [key, hex] of Object.entries(DEFAULT_REEL_PALETTE)) {
  const ink = pickInkForBg(hex, DEFAULT_REEL_PALETTE);
  assert.ok(
    contrastRatio(ink, hex) >= 4.5,
    `Expected contrast >= 4.5 for ${key} (${hex}), got ${contrastRatio(ink, hex)} with ${ink}`
  );
}
assert.ok(contrastRatio(pickInkForBg('#777777', { dark: '#666666', paper: '#888888' }), '#777777') >= 4.5);

// usableProductAssets filters unusable/probeFailed/logo and sorts upload-* ahead of research-*
const mixedAssets = [
  { id: 'research-1', kind: 'image', role: 'screenshot', usable: true },
  { id: 'research-bad', kind: 'image', role: 'screenshot', usable: false },
  { id: 'upload-logo', kind: 'image', role: 'logo', usable: true },
  { id: 'upload-broken', kind: 'video', role: 'screen-recording', probeFailed: true },
  { id: 'upload-demo', kind: 'video', role: 'screen-recording', duration: 6 },
];
const usable = usableProductAssets(mixedAssets);
assert.deepEqual(usable.map(a => a.id), ['upload-demo', 'research-1']);

// 1. Fallback plan without media -> 0 product blocks, valid 8-bar and 16-bar plans
const fb15 = buildFallbackReelPlan({ brandName: 'Claude Code', tagline: 'Trợ lý trong terminal', duration: 15 });
const v15 = validateReelPlan(fb15, { duration: 15, assets: [] });
assert.equal(v15.ok, true, `fb15 errors: ${v15.errors.join('; ')}`);
assert.equal(v15.plan.blocks.reduce((s, b) => s + b.span, 0), 8);
assert.equal(v15.plan.blocks.filter(b => b.skill === 'productHero' || b.skill === 'productFlow').length, 0);

// 2. Unusable research screenshot counts as 0 media (Review Focus #5)
const badResearchAssets = [{ id: 'research-1', kind: 'image', role: 'screenshot', usable: false }];
const fbBad = buildFallbackReelPlan({ brandName: 'Claude', duration: 15, assets: badResearchAssets });
assert.equal(validateReelPlan(fbBad, { duration: 15, assets: badResearchAssets }).ok, true);
assert.equal(fbBad.blocks.some(b => b.skill === 'productHero'), false);

// 3. Valid upload media -> fallback includes 1-2 product blocks and validates in/out bounds
const demoAssets = [
  { id: 'upload-1-video', kind: 'video', role: 'screen-recording', duration: 8, width: 1920, height: 1080 },
  { id: 'upload-2-image', kind: 'image', role: 'logo', width: 512, height: 512 },
];
const fb30 = buildFallbackReelPlan({ brandName: 'Delyai', duration: 30, assets: demoAssets });
const v30 = validateReelPlan(fb30, { duration: 30, assets: demoAssets });
assert.equal(v30.ok, true, `fb30 errors: ${v30.errors.join('; ')}`);
assert.ok(v30.plan.blocks.some(b => b.skill === 'productHero' && b.media?.assetId === 'upload-1-video'));
assert.equal(v30.plan.blocks[0].params?.logoAssetId, 'upload-2-image');

// 4. Validator rejects non-logo asset in logoAssetId, adjacent duplicate skills/bg, and word overflow
const broken = structuredClone(fb15);
broken.blocks[0].params = { logoAssetId: 'upload-1-video' };
broken.blocks[1].skill = broken.blocks[0].skill;
broken.blocks[1].bg = broken.blocks[0].bg;
broken.blocks[1].text = 'Một hai ba bốn năm sáu bảy';
const vBroken = validateReelPlan(broken, { duration: 15, assets: demoAssets });
assert.equal(vBroken.ok, false);
assert.ok(vBroken.errors.some(e => e.includes('logo')));
assert.ok(vBroken.errors.some(e => e.includes('liền kề')));
assert.ok(vBroken.errors.some(e => e.includes('từ')));

// 4b. Extra edge-case validations: duration mismatch, out-of-bounds in/out, >2 lines, sub >6 words, empty text, low contrast
assert.equal(validateReelPlan(fb15, { duration: 30, assets: [] }).ok, false);

const badClip = structuredClone(fb30);
const heroIdx = badClip.blocks.findIndex(b => b.skill === 'productHero');
badClip.blocks[heroIdx].userMedia = { assetId: 'upload-1-video', in: 2, out: 12 };
const vBadClip = validateReelPlan(badClip, { duration: 30, assets: demoAssets });
assert.equal(vBadClip.ok, false);
assert.ok(vBadClip.errors.some(e => e.includes('in/out')));

const badText = structuredClone(fb15);
badText.blocks[1].text = '   ';
badText.blocks[6].text = 'Dòng một\nDòng hai\nDòng ba';
badText.blocks[7].sub = 'Một hai ba bốn năm sáu bảy';
badText.blocks[1].ink = 'paper'; // paper (#F2EFE6) on accent (#EF4B3A) has contrast ~3.07 < 4.5
const vBadText = validateReelPlan(badText, { duration: 15, assets: [] });
assert.equal(vBadText.ok, false);
assert.ok(vBadText.errors.some(e => e.includes('trống')));
assert.ok(vBadText.errors.some(e => e.includes('dòng')));
assert.ok(vBadText.errors.some(e => e.includes('chữ phụ')));
assert.ok(vBadText.errors.some(e => e.includes('tương phản')));

// 5. mergeLockedReelBlocks keeps locked block id, skill, span, and userMedia when AI rewrites plan (Review Focus #2)
const basePlan = structuredClone(fb30);
const prodIdx = basePlan.blocks.findIndex(b => b.skill === 'productHero');
basePlan.blocks[prodIdx].id = 'b-prod';
basePlan.blocks[prodIdx].locked = true;
basePlan.blocks[prodIdx].bg = 'electric';
basePlan.blocks[prodIdx].text = 'SẢN PHẨM';
basePlan.blocks[prodIdx].sub = 'xem ngay';
basePlan.blocks[prodIdx].userMedia = { assetId: 'upload-1-video', in: 1.5, out: 4.5, focus: [0.2, 0.2, 0.5, 0.5] };

const aiRewrite = buildFallbackReelPlan({ brandName: 'Delyai Mới', duration: 30, assets: [] });
const merged = mergeLockedReelBlocks(basePlan, aiRewrite);
const lockedBlock = merged.plan.blocks.find(b => b.id === 'b-prod');
assert.ok(lockedBlock, 'Locked block must survive AI rewrite');
assert.equal(lockedBlock.locked, true);
assert.equal(lockedBlock.skill, 'productHero');
assert.equal(lockedBlock.bg, 'electric');
assert.equal(lockedBlock.text, 'SẢN PHẨM');
assert.equal(lockedBlock.sub, 'xem ngay');
assert.equal(lockedBlock.bar, basePlan.blocks[prodIdx].bar);
assert.deepEqual(lockedBlock.userMedia, { assetId: 'upload-1-video', in: 1.5, out: 4.5, focus: [0.2, 0.2, 0.5, 0.5] });
assert.deepEqual(lockedBlock.media, { assetId: 'upload-1-video', in: 1.5, out: 4.5, focus: [0.2, 0.2, 0.5, 0.5] });
assert.equal(merged.plan.blocks.reduce((s, b) => s + b.span, 0), 16);
assert.equal(validateReelPlan(merged.plan, { duration: 30, assets: demoAssets }).ok, true);

// 5b. mergeLockedReelBlocks supports allowMove: true when nextPlan keeps locked id at a new bar
const movedNext = structuredClone(aiRewrite);
movedNext.blocks.splice(4, 1, { ...structuredClone(lockedBlock), bar: 8, span: 2 });
const mergedMoved = mergeLockedReelBlocks(basePlan, movedNext, { allowMove: true });
const movedBlock = mergedMoved.plan.blocks.find(b => b.id === 'b-prod');
assert.ok(movedBlock);
assert.equal(movedBlock.bar, 8);
assert.equal(validateReelPlan(mergedMoved.plan, { duration: 30, assets: demoAssets }).ok, true);

// 5c. mergeLockedReelBlocks warns when locked block conflicts with opener/closer role
const badLockPrev = structuredClone(fb15);
badLockPrev.blocks[0].locked = true;
badLockPrev.blocks[0].skill = 'shapeMorph';
const mergedWarn = mergeLockedReelBlocks(badLockPrev, buildFallbackReelPlan({ brandName: 'Test', duration: 15 }));
assert.ok(mergedWarn.warnings.length > 0);

// 6. 45s (24 bars) & 60s (32 bars) Quạ HD Creator fallback plans validate cleanly (0, 1, and 2+ products)
for (const duration of [45, 60]) {
  const expectedBars = barsForDuration(duration);
  const p0 = buildFallbackReelPlan({ brandName: 'Quạ Studio', duration, format: 'tiktok' });
  assert.equal(p0.bars, expectedBars);
  assert.equal(p0.blocks.reduce((s, b) => s + b.span, 0), expectedBars);
  assert.equal(validateReelPlan(p0, { duration, assets: [] }).ok, true, `Expected valid ${duration}s plan with 0 assets`);

  const p1 = buildFallbackReelPlan({ brandName: 'Quạ Studio', duration, format: 'tiktok', assets: [demoAssets[0]] });
  assert.equal(validateReelPlan(p1, { duration, assets: [demoAssets[0]] }).ok, true, `Expected valid ${duration}s plan with 1 asset`);

  const p2 = buildFallbackReelPlan({ brandName: 'Quạ Studio', duration, format: 'shorts', assets: demoAssets });
  assert.equal(validateReelPlan(p2, { duration, assets: demoAssets }).ok, true, `Expected valid ${duration}s plan with 2 assets`);
}

console.log('✔ selftest-reel-schema passed');
