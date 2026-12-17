import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, loadConfig } from '../src/config.mjs';
import { readVisualAssets, chooseRepresentation, planRepresentations } from '../src/representation.mjs';
import { normalizeVisualAssetMetadata } from '../src/visual-asset-metadata.mjs';
import {
  extractMediaPreviewFrames,
  parseMediaVisionResult,
  enrichProjectAssets,
  updateProjectMediaMetadata,
} from '../src/media-vision.mjs';

const cfg = loadConfig();
const ffmpeg = cfg.ffmpeg || 'ffmpeg';
const tmpDir = fs.mkdtempSync(path.join(ROOT, '.cache/media-vision-'));

try {
  // 1. Generate a real 640x360 PNG + 3s MP4 test demo video via ffmpeg
  const mediaDir = path.join(tmpDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const imgFile = 'media/demo-ui.png';
  const vidFile = 'media/demo-flow.mp4';

  const imgGen = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=0.1',
    '-frames:v', '1', path.join(tmpDir, imgFile),
  ], { windowsHide: true });
  assert.equal(imgGen.status, 0, 'ffmpeg failed to create fixture PNG');

  const vidGen = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=15:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(tmpDir, vidFile),
  ], { windowsHide: true });
  assert.equal(vidGen.status, 0, 'ffmpeg failed to create fixture MP4');

  // 2. Verify real frame extraction (single image + 3x2 contact sheet grid for video)
  const imgPrev = extractMediaPreviewFrames(tmpDir, { kind: 'image', file: imgFile }, { ffmpeg });
  assert.equal(imgPrev.mode, 'image');
  assert.ok(Buffer.from(imgPrev.base64, 'base64').subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'Expected valid JPEG header');

  const vidPrev = extractMediaPreviewFrames(tmpDir, { kind: 'video', file: vidFile, width: 640, height: 360, duration: 3 }, { ffmpeg });
  assert.equal(vidPrev.mode, 'video-grid-3x2');
  assert.equal(vidPrev.timestamps.length, 6);
  const vidJpeg = Buffer.from(vidPrev.base64, 'base64');
  assert.ok(vidJpeg.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'Expected valid contact-sheet JPEG header');
  assert.ok(vidJpeg.length > 2000, 'Contact sheet JPEG unexpectedly tiny');

  // Optional check on real project recorded video (3x2 extraction stability check)
  const realProjDir = path.join(ROOT, 'projects/20261202-150041-lam-video-gioi-thieu-5-repo-github-lam-y');
  const realProjVid = 'media/research-23f52f1cba71.mp4';
  if (fs.existsSync(path.join(realProjDir, realProjVid))) {
    const realPrev = extractMediaPreviewFrames(realProjDir, { kind: 'video', file: realProjVid, width: 1280, height: 720, duration: 10 }, { ffmpeg });
    assert.equal(realPrev.mode, 'video-grid-3x2', 'Real project video must extract 3x2 contact sheet');
    assert.equal(realPrev.timestamps.length, 6);
    assert.ok(Buffer.from(realPrev.base64, 'base64').subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'Real video JPEG must be valid');
  }

  // 3. Verify parser clamps image anchors cleanly, and omits anchors while keeping segments on video
  const parsedImg = parseMediaVisionResult('```json\n' + JSON.stringify({
    summary: 'Màn hình Dashboard thanh toán',
    subject: 'Checkout Panel',
    role: 'screenshot',
    focalPoint: { x: 1.5, y: 0.4 },
    suggestedTreatment: 'device-browser',
    tags: ['checkout', 'saas'],
    anchors: [{ id: 'cta-pay', kind: 'cta', label: 'Nút Thanh Toán', rect: { x: 0.7, y: 0.8, w: 0.5, h: 0.4 } }],
  }) + '\n```', { kind: 'image' });
  assert.equal(parsedImg.focalPoint.x, 1);
  assert.ok(parsedImg.anchors[0].rect.x + parsedImg.anchors[0].rect.w <= 1.000001);
  assert.equal(parsedImg.suggestedTreatment, 'device-browser');

  const parsedVid = parseMediaVisionResult('```json\n' + JSON.stringify({
    summary: 'Luồng thanh toán trực tuyến',
    subject: 'Checkout Demo Video',
    role: 'screen-recording',
    focalPoint: { x: 0.5, y: 0.5 },
    suggestedTreatment: 'device-browser',
    tags: ['checkout', 'video'],
    anchors: [{ id: 'should-drop', kind: 'cta', label: 'Ignore on video', rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.2 } }],
    segments: [
      { id: 'seg-intro', from: -1, to: 1.4, label: 'Mở trang giỏ hàng', suggestedRate: 1.0 },
      { id: 'seg-checkout', from: 1.4, to: 9.0, label: 'Bấm nút thanh toán nhanh', suggestedRate: 2.5, rect: { x: 0.6, y: 0.7, w: 0.3, h: 0.2 } },
    ],
  }) + '\n```', { kind: 'video', duration: 3 });

  assert.equal(parsedVid.anchors.length, 0, 'Video vision result must never emit anchors');
  assert.equal(parsedVid.segments[0].from, 0);
  assert.equal(parsedVid.segments[1].to, 3);
  assert.equal(parsedVid.segments[1].suggestedRate, 2.5);
  assert.equal(parsedVid.suggestedTreatment, 'device-browser');

  // 4. Write initial visual-assets manifest (including DOM junk anchors & user pin-* anchor) and run enrichProjectAssets
  const pinnedAnchor = { id: 'pin-custom', kind: 'cta', label: 'User Pinned CTA', source: 'user', rect: { x: 0.2, y: 0.2, w: 0.3, h: 0.2 } };
  fs.writeFileSync(path.join(tmpDir, 'visual-assets.json'), JSON.stringify({
    assets: [
      { id: 'img-1', kind: 'image', file: imgFile, width: 640, height: 360, role: 'photo', anchors: [{ id: 'cta-2', kind: 'cta', label: 'Toggle navigation', rect: { x: 0.01, y: 0.01, w: 0.08, h: 0.05 } }, { id: 'cta-3', kind: 'cta', label: 'Copilot', rect: { x: 0.8, y: 0.01, w: 0.1, h: 0.05 } }], tags: ['uploaded'], description: 'raw upload' },
      { id: 'img-pinned', kind: 'image', file: imgFile, width: 640, height: 360, role: 'screenshot', anchors: [pinnedAnchor], tags: ['uploaded'], description: 'pinned shot' },
      { id: 'vid-1', kind: 'video', file: vidFile, width: 640, height: 360, duration: 3, fps: 15, role: 'footage', anchors: [{ id: 'panel-1', kind: 'panel', label: 'raw', rect: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }], tags: ['uploaded'], description: 'raw clip' },
    ],
  }, null, 2));

  let callCount = 0;
  const mockChat = async (_cfg, req) => {
    callCount++;
    assert.ok(Array.isArray(req.messages[1].content));
    assert.ok(req.messages[1].content.some(p => p.type === 'image_url' && p.image_url.url.startsWith('data:image/jpeg;base64,')));
    const textPart = req.messages[1].content.find(p => p.type === 'text')?.text || '';
    if (textPart.includes('VIDEO')) {
      return {
        text: JSON.stringify({
          summary: 'Video quay thao tác nhập prompt và nhấn xuất MP4',
          subject: 'Trình tạo video AI',
          role: 'screen-recording',
          suggestedTreatment: 'device-browser',
          segments: [
            { id: 's-prompt', from: 0, to: 1.2, label: 'Nhập prompt tạo cảnh', suggestedRate: 1.25 },
            { id: 's-export', from: 1.2, to: 3.0, label: 'Xuất MP4 hoàn chỉnh', suggestedRate: 2.0, rect: { x: 0.72, y: 0.08, w: 0.22, h: 0.12 } },
          ],
          tags: ['export', 'workflow'],
        }),
      };
    }
    return {
      text: JSON.stringify({
        summary: 'Giao diện bảng giá gói Pro nổi bật',
        subject: 'Bảng giá SaaS',
        role: 'screenshot',
        suggestedTreatment: 'device-browser',
        focalPoint: { x: 0.5, y: 0.45 },
        anchors: [{ id: 'pro-card', kind: 'cta', label: 'Nút nâng cấp Pro', rect: { x: 0.35, y: 0.25, w: 0.3, h: 0.5 } }],
        tags: ['pricing', 'pro'],
      }),
    };
  };

  const enriched = await enrichProjectAssets({ router: { url: 'http://localhost', key: 'k', model: 'm' } }, tmpDir, null, { chatFn: mockChat, ffmpeg });
  assert.equal(enriched.analyzed.length, 3);
  assert.equal(enriched.warnings.length, 0);

  // Verify DOM junk anchors were replaced on img-1, pin-* preserved on img-pinned, and video has 0 anchors
  const afterVisionInv = readVisualAssets(tmpDir);
  const img1 = afterVisionInv.assets.find(a => a.id === 'img-1');
  const imgPinned = afterVisionInv.assets.find(a => a.id === 'img-pinned');
  const vid1 = afterVisionInv.assets.find(a => a.id === 'vid-1');
  assert.deepEqual(img1.anchors.map(a => a.id), ['pro-card'], 'Auto DOM junk anchors must be replaced by Vision anchors');
  assert.equal(imgPinned.anchors[0].id, 'pin-custom', 'Explicit pin-* user anchor must be preserved across Vision enrichment');
  assert.equal((vid1.anchors || []).length, 0, 'Video asset must have zero anchors after enrichment');

  // Second pass without force must skip already analyzed assets
  const second = await enrichProjectAssets({ router: { url: 'http://localhost', key: 'k', model: 'm' } }, tmpDir, null, { chatFn: mockChat, ffmpeg });
  assert.equal(second.analyzed.length, 0);
  assert.equal(callCount, 3);

  // 5. Verify user PATCH metadata update & representation/shot planning
  const patched = updateProjectMediaMetadata(tmpDir, 'vid-1', {
    userNote: 'Clip demo chính cho bước xuất video',
    preferredTreatment: 'perspective-3d',
    clipRange: { in: 0.5, out: 2.8, rate: 1.5 },
  });
  assert.ok(patched.description.includes('Clip demo chính cho bước xuất video'));
  assert.equal(patched.preferredTreatment, 'perspective-3d');
  assert.equal(patched.clipRange.rate, 1.5);

  const inv = readVisualAssets(tmpDir);
  assert.equal(inv.warnings.length, 0);
  assert.equal(inv.assets.length, 3);

  const chosen = chooseRepresentation({ contentType: 'ui', visibleEvent: 'Bấm nút nâng cấp bảng giá Pro' }, { assets: inv.assets, aspect: 16 / 9 });
  assert.equal(chosen.assetId, 'img-1');
  assert.equal(chosen.mediaShot.frameStyle, 'device-browser');

  const plannedVid = planRepresentations({
    scenes: [{ dur: 2.5, name: 'Export', visual: 'Xuất MP4 hoàn chỉnh nhanh chóng', render_plan: { representation: { kind: 'video', assetId: 'vid-1' } } }],
  }, { assets: inv.assets, durations: [2.5] });
  const vShot = plannedVid.scenes[0].render_plan.representation.mediaShot;
  assert.equal(vShot.in, 0.5);
  assert.equal(vShot.out, 2.8);
  assert.equal(vShot.rate, 1.5);
  assert.equal(vShot.frameStyle, 'perspective-3d');

  // Verify metadata sanitizer accepts new optional fields without warnings
  const metaCheck = normalizeVisualAssetMetadata(patched);
  assert.equal(metaCheck.warnings.length, 0);

  console.log('✔ Media Vision contact-sheet extraction, metadata enrichment, user patch & segment shot planning passed');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
