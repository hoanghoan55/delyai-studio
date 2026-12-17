import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeProjectTemplateCompatibility,
  applyBrandKitOverrides,
  evaluateComposerPreflight,
  inferNotificationTone,
  inferNotificationCategory,
  selectUnseenCreditGrantNotifications,
} from '../src/compatibility.mjs';
import { UserTemplateStore } from '../src/user-templates.mjs';

// 1. analyzeProjectTemplateCompatibility
{
  const kpiCode = `
    function setup(V) {
      V.kit.svgRig('brand-mascot', { parts: { body: { image: "media/brand-mascot.png" } } });
      V.chart('s1_kpi', { type: 'bar', data: [46, 9.6] });
    }
    function s1(t) { R.txt("Wi-Fi 7"); }
    function s2(t) { R.txt("46 Gbps"); }
    const SCENES = [{ label: 'Cảnh 1', dur: 5 }, { label: 'Cảnh 2', dur: 5 }];
  `;
  const ideal = analyzeProjectTemplateCompatibility({
    meta: { format: 'youtube' },
    sb: { style_id: 'minimal_data', scenes: [{}, {}] },
    codeBody: kpiCode,
    slots: [
      { id: '1', kind: 'text' },
      { id: '2', kind: 'number' },
      { id: '3', kind: 'text' },
      { id: '4', kind: 'number' },
    ],
  });
  assert.equal(ideal.tier, 'ideal');
  assert.equal(ideal.recommendedMode, 'strict');
  assert.equal(ideal.canSave, true);
  assert.equal(ideal.flags.hasExternalMedia, false, 'brand-mascot.png should not flag external media');

  const reel = analyzeProjectTemplateCompatibility({ meta: { mode: 'reel' } });
  assert.equal(reel.tier, 'unsupported');
  assert.equal(reel.canSave, false);
  assert.deepEqual(reel.reasons, ['reel_mode']);

  const manifest = analyzeProjectTemplateCompatibility({ meta: { sceneManifestV1: true } });
  assert.equal(manifest.tier, 'unsupported');
  assert.equal(manifest.canSave, false);

  const missing = analyzeProjectTemplateCompatibility({ missingScenes: true });
  assert.equal(missing.tier, 'unsupported');
  assert.equal(missing.canSave, false);

  const mediaTpl = analyzeProjectTemplateCompatibility({
    meta: { format: 'youtube' },
    sb: { scenes: [{ representation: { assetId: 'img-1' } }, {}] },
    codeBody: 'V.media.image("media/demo.jpg");',
    slots: [{ id: '1', kind: 'text' }, { id: '2', kind: 'text' }, { id: '3', kind: 'text' }, { id: '4', kind: 'text' }],
  });
  assert.equal(mediaTpl.tier, 'remix_recommended');
  assert.equal(mediaTpl.recommendedMode, 'remix');
  assert.ok(mediaTpl.reasons.includes('external_media'));

  const chronicleTpl = analyzeProjectTemplateCompatibility({
    meta: { format: 'youtube', scriptGenre: 'investigative' },
    sb: { style_id: 'investigative_dossier', scenes: [{}, {}] },
    codeBody: 'V.kit.geoEarth3D("e"); V.kit.dossierCard("c");',
    slots: [{ id: '1', kind: 'text' }, { id: '2', kind: 'text' }, { id: '3', kind: 'text' }, { id: '4', kind: 'text' }],
  });
  assert.equal(chronicleTpl.tier, 'remix_recommended');
  assert.ok(chronicleTpl.reasons.includes('narrative_style'));

  const shaderTpl = analyzeProjectTemplateCompatibility({
    sb: { scenes: [{}, {}] },
    codeBody: 'const m = new THREE.ShaderMaterial({});',
    slots: [{ id: '1', kind: 'text' }, { id: '2', kind: 'text' }, { id: '3', kind: 'text' }, { id: '4', kind: 'text' }],
  });
  assert.equal(shaderTpl.tier, 'remix_recommended');
  assert.ok(shaderTpl.reasons.includes('procedural_visuals'));

  const lowDensity = analyzeProjectTemplateCompatibility({
    sb: { scenes: [{}, {}, {}, {}] },
    slots: [{ id: '1', kind: 'text' }],
  });
  assert.equal(lowDensity.tier, 'remix_recommended');
  assert.ok(lowDensity.reasons.includes('low_slot_density'));
}

// 2. applyBrandKitOverrides immutability
{
  const kit = {
    id: 'bkit-test',
    name: 'Test Brand',
    voiceDna: { enabled: true, persona: 'Chuyên gia' },
    mascot: { enabled: true, name: 'Robo' },
    visual: { lockPalette: true, palette: { accent1: '#10B981' } },
  };
  const updated = applyBrandKitOverrides(kit, { voiceDna: true, mascot: false, lockPalette: false });
  assert.equal(updated.voiceDna.enabled, true);
  assert.equal(updated.mascot.enabled, false);
  assert.equal(updated.visual.lockPalette, false);
  assert.equal(kit.mascot.enabled, true, 'Original Brand Kit must never be mutated');
  assert.equal(kit.visual.lockPalette, true);
}

// 3. evaluateComposerPreflight
{
  const baseBrand = {
    id: 'bkit-1',
    voiceDna: { enabled: true },
    mascot: { enabled: true },
    visual: { lockPalette: true },
  };
  const baseTpl = {
    id: 'utpl-1',
    name: 'Khuon KPI',
    format: 'youtube',
    duration: 20.4,
    compatibility: { tier: 'ideal' },
  };

  // Happy path (including normal 15s composer vs 20.4s template)
  const clean = evaluateComposerPreflight({
    isFreshVideo: true,
    isAuthenticated: true,
    credits: 100,
    requiredCredits: 10,
    format: 'youtube',
    duration: 15,
    isNoTts: false,
    hasCustomVo: false,
    attachmentKinds: [],
    scriptGenre: '',
    stylePresetId: '',
    userTemplate: baseTpl,
    userTemplateMode: 'strict',
    brandKit: baseBrand,
    brandKitOverrides: { voiceDna: true, mascot: true, lockPalette: true },
  });
  assert.equal(clean.items.length, 0, 'Happy path (15s vs 20.4s template) should have 0 warnings');

  // All conflicts + priority sort (error first)
  const conflicted = evaluateComposerPreflight({
    isFreshVideo: true,
    mode: 'reel',
    isAuthenticated: true,
    credits: 5,
    requiredCredits: 15,
    format: 'tiktok',
    duration: 60,
    isNoTts: true,
    hasCustomVo: true,
    attachmentKinds: ['image'],
    scriptGenre: 'verbatim_script',
    stylePresetId: 'preset:investigative_dossier',
    userTemplate: { ...baseTpl, duration: 15, compatibility: { tier: 'remix_recommended', shortReason: 'Có ảnh ngoài' } },
    userTemplateMode: 'strict',
    brandKit: baseBrand,
    brandKitOverrides: { voiceDna: true, mascot: true, lockPalette: true },
  });
  const ids = conflicted.items.map(i => i.id);
  assert.equal(conflicted.items[0].id, 'insufficient_credits');
  assert.equal(conflicted.items[0].severity, 'error');
  for (const expected of [
    'reel_mode_clash',
    'template_strict_attachments',
    'template_strict_custom_vo',
    'template_strict_format_mismatch',
    'template_strict_duration_drift',
    'template_remix_recommended',
    'template_strict_style_override',
    'brand_mascot_narrative_clash',
    'brand_voice_verbatim_clash',
    'brand_no_tts',
  ]) {
    assert.ok(ids.includes(expected), `Expected advisory "${expected}"`);
  }

  // Turning off mascot & voiceDna overrides clears those Brand Kit advisories
  const overridden = evaluateComposerPreflight({
    isFreshVideo: true,
    isAuthenticated: true,
    credits: 50,
    requiredCredits: 10,
    format: 'youtube',
    duration: 15,
    isNoTts: false,
    hasCustomVo: false,
    attachmentKinds: [],
    scriptGenre: 'verbatim_script',
    stylePresetId: 'preset:story_chronicle',
    userTemplate: null,
    brandKit: baseBrand,
    brandKitOverrides: { voiceDna: false, mascot: false, lockPalette: true },
  });
  assert.equal(overridden.items.length, 0);
}

// 4. inferNotificationTone & inferNotificationCategory
{
  assert.equal(inferNotificationTone('Không lưu được lời phụ đề.'), 'error');
  assert.equal(inferNotificationTone('Tài khoản không đủ 10 Credits.'), 'error');
  assert.equal(inferNotificationTone('Thời lượng 90s chỉ mở từ Gói Mở Khóa.'), 'warning');
  assert.equal(inferNotificationTone('Đã tắt Brand Kit cho video tiếp theo.'), 'info');
  assert.equal(inferNotificationTone('Đã lưu khuôn "Khuon DelyTech" (61 ô nội dung).'), 'success');

  assert.equal(inferNotificationCategory('Đã xuất video MP4 hoàn tất'), 'export');
  assert.equal(inferNotificationCategory('Số dư còn 5 Credits'), 'credits');
  assert.equal(inferNotificationCategory('Đang áp dụng Brand Kit DelyTech AI'), 'brand');
  assert.equal(inferNotificationCategory('Chuyển sang Chế độ Co giãn linh hoạt tương thích'), 'compatibility');
  assert.equal(inferNotificationCategory('Tải giọng đọc VO thất bại'), 'media');
}

// 5. UserTemplateStore summarizes legacy templates & blocks reel save
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'utpl-notif-test-'));
  try {
    const store = new UserTemplateStore(tmpDir);
    const legacyTpl = {
      id: 'utpl-legacy-1',
      ownerId: 'u-1',
      name: 'Legacy Infographic',
      format: 'youtube',
      duration: 20,
      codeBody: 'function s1(t){ R.txt("Hello"); } const SCENES=[{label:"S1",dur:5}];',
      slots: [{ id: 's1_t1', kind: 'text' }, { id: 's1_t2', kind: 'number' }],
      sceneGuides: [{ index: 0, origDur: 5 }],
      storyboardSkeleton: { style_id: 'minimal_data', scenes: [{ index: 0 }] },
    };
    const summary = store.summarize(legacyTpl);
    assert.equal(summary.compatibility.tier, 'ideal');
    assert.equal(summary.compatibility.recommendedMode, 'strict');

    const projDir = path.join(tmpDir, 'proj-reel-1');
    fs.mkdirSync(projDir, { recursive: true });
    fs.writeFileSync(path.join(projDir, 'meta.json'), JSON.stringify({ id: 'proj-reel-1', ownerId: 'u-1', mode: 'reel' }));
    fs.writeFileSync(path.join(projDir, 'body.js'), 'function s1(t){} const SCENES=[{label:"S1",dur:5}];');
    const mockAgent = {
      meta: (pid) => JSON.parse(fs.readFileSync(path.join(tmpDir, pid, 'meta.json'), 'utf8')),
      dir: (pid) => path.join(tmpDir, pid),
    };
    await assert.rejects(
      () => store.saveFromProject(mockAgent, 'proj-reel-1', { ownerId: 'u-1' }),
      (err) => err?.status === 400 && /Showreel 128 BPM/.test(err.message),
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 6. selectUnseenCreditGrantNotifications
{
  const nowMs = Date.parse('2026-12-09T02:00:00Z');
  const txs = [
    // Excluded: pre-cutoff historical tx
    {
      id: 'tx_old_cutoff',
      delta: 20,
      kind: 'admin_adjust',
      reason: 'Old grant before cutoff',
      createdAt: '2026-12-07T09:00:00Z',
    },
    // Excluded: already seen
    {
      id: 'tx_seen',
      delta: 15,
      kind: 'admin_adjust',
      reason: 'Already seen adjustment',
      createdAt: '2026-12-08T19:00:00Z',
    },
    // Excluded: non-compensation kinds and non-positive delta
    {
      id: 'tx_grant',
      delta: 20,
      kind: 'grant',
      reason: 'Đăng ký nhanh qua Google OAuth',
      createdAt: '2026-12-08T19:05:00Z',
    },
    {
      id: 'tx_upgrade',
      delta: 220,
      kind: 'upgrade',
      reason: 'Admin nâng cấp Creator Pro',
      createdAt: '2026-12-08T19:10:00Z',
    },
    {
      id: 'tx_charge',
      delta: -10,
      kind: 'charge',
      reason: 'Tạo bản nháp',
      createdAt: '2026-12-08T19:12:00Z',
    },
    {
      id: 'tx_deduct_admin',
      delta: -5,
      kind: 'admin_adjust',
      reason: 'Trừ thủ công',
      createdAt: '2026-12-08T19:15:00Z',
    },
    // Included (newer first in input array, should come out oldest first)
    {
      id: 'tx_refund_1',
      delta: 10,
      kind: 'refund',
      reason: 'Hoàn Credit lỗi render',
      createdAt: '2026-12-08T20:00:00Z',
    },
    {
      id: 'tx_comp_1',
      delta: 20,
      kind: 'admin_adjust',
      reason: 'Tặng +20 Credits miễn phí vì xảy ra lỗi mất kết nối server AI tạm thời.',
      createdAt: '2026-12-08T19:30:00Z',
    },
    // Excluded: older than maxAgeMs
    {
      id: 'tx_expired_window',
      delta: 10,
      kind: 'admin_adjust',
      reason: 'Too old relative to nowMs',
      createdAt: '2026-12-08T18:30:00Z',
    },
  ];

  const selected = selectUnseenCreditGrantNotifications(txs, ['tx_seen'], {
    nowMs,
    maxAgeMs: 7 * 3600_000,
  });
  assert.deepEqual(
    selected.map((s) => s.txId),
    ['tx_comp_1', 'tx_refund_1'],
    'Should select unseen positive admin_adjust/refund within age window ordered oldest first',
  );
  assert.equal(selected[0].title, 'Đã cộng +20 Credits miễn phí vào tài khoản');
  assert.equal(selected[0].detail, 'Tặng +20 Credits miễn phí vì xảy ra lỗi mất kết nối server AI tạm thời.');
  assert.equal(selected[0].dedupeKey, 'credit-tx:tx_comp_1');
  assert.deepEqual(selected[0].action, { label: 'Xem tài khoản & Credit', kind: 'open-account' });

  assert.equal(selected[1].title, 'Đã hoàn +10 Credits vào tài khoản');
  assert.deepEqual(selected[1].action, { label: 'Xem tài khoản & Credit', kind: 'open-account' });
}

console.log('✔ Unified compatibility, Brand Kit override, Composer preflight & notification classification PASS');
