#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadConfig, ROOT } from '../src/config.mjs';
import { launchBrowser, startStaticServer } from '../src/browser.mjs';
import { validateProject } from '../src/validate.mjs';
import { isSafeProjectRelPath, normalizeMediaAssetPaths, resolveMediaAssetFile } from '../src/media-path-fix.mjs';

const sampleAssets = [
  { id: 'upload-2d6da4216d07-image', kind: 'image', file: 'media/upload-2d6da4216d07.webp' },
  { id: 'upload-3a83f3513918-video', kind: 'video', file: 'media/upload-3a83f3513918.mp4' },
  { id: 'upload-6eb43ad7ac76-image', kind: 'image', file: 'media/upload-6eb43ad7ac76.webp' },
];

// 1. Unit tests for resolveMediaAssetFile & normalizeMediaAssetPaths
assert.equal(isSafeProjectRelPath('media/a.webp'), true);
assert.equal(isSafeProjectRelPath('../evil.webp'), false);
assert.equal(isSafeProjectRelPath('/abs/a.webp'), false);

// Canonical path stays untouched
assert.equal(resolveMediaAssetFile('media/upload-6eb43ad7ac76.webp', sampleAssets, 'image'), null);
// Bare filename & stem map cleanly
assert.equal(resolveMediaAssetFile('upload-2d6da4216d07.webp', sampleAssets, 'image'), 'media/upload-2d6da4216d07.webp');
assert.equal(resolveMediaAssetFile('upload-3a83f3513918', sampleAssets, 'video'), 'media/upload-3a83f3513918.mp4');
// Cross-type mismatch rejected
assert.equal(resolveMediaAssetFile('upload-3a83f3513918-video', sampleAssets, 'image'), null);
assert.equal(resolveMediaAssetFile('upload-2d6da4216d07-image', sampleAssets, 'video'), null);
// Prefixed / URL-wrapped / backslash / hybrid media/<id>.<ext> paths inside project normalize cleanly, while traversal & external hosts stay blocked
assert.equal(resolveMediaAssetFile('/media/upload-2d6da4216d07.webp', sampleAssets, 'image'), 'media/upload-2d6da4216d07.webp');
assert.equal(resolveMediaAssetFile('media/upload-2d6da4216d07-image.png', sampleAssets, 'image'), 'media/upload-2d6da4216d07.webp');
assert.equal(resolveMediaAssetFile('media/upload-3a83f3513918-video.mp4', sampleAssets, 'video'), 'media/upload-3a83f3513918.mp4');
assert.equal(resolveMediaAssetFile('media/upload-3a83f3513918-video.png', sampleAssets, 'image'), null);
assert.equal(resolveMediaAssetFile('/projects/any-proj/media/upload-3a83f3513918.mp4?t=1', sampleAssets, 'video'), 'media/upload-3a83f3513918.mp4');
assert.equal(resolveMediaAssetFile('http://localhost:3135/projects/abc/media/upload-2d6da4216d07.webp', sampleAssets, 'image'), 'media/upload-2d6da4216d07.webp');
assert.equal(resolveMediaAssetFile('./media\\upload-6eb43ad7ac76.webp', sampleAssets, 'image'), 'media/upload-6eb43ad7ac76.webp');
assert.equal(resolveMediaAssetFile('../evil.webp', sampleAssets, 'image'), null);
assert.equal(resolveMediaAssetFile('/abs/a.webp', sampleAssets, 'image'), null);
assert.equal(resolveMediaAssetFile('https://evil.test/media/upload-2d6da4216d07.webp', sampleAssets, 'image'), null);

const sampleCode = [
  'function setup4(V) {',
  "  V.image('s3', 'media/upload-6eb43ad7ac76.webp');",
  '  V.image("s4", \'upload-2d6da4216d07-image\');',
  "  V.video('s5', `upload-3a83f3513918-video`);",
  '  V.image(`s6`, `media/${dynName}.webp`);',
  "  V.image('cross', 'upload-3a83f3513918-video');",
  "  V.video('s7', { file: '/media/upload-3a83f3513918.mp4' });",
  '  V.html(\'h1\', { html: \'<img src="/projects/foo/media/upload-2d6da4216d07.webp"><img src="https://evil.test/x.png">\' });',
  "  V.kit.svgRig('r1', { parts: { body: { image: 'upload-6eb43ad7ac76-image' } } });",
  '}',
].join('\n');

const { code: fixedCode, fixes } = normalizeMediaAssetPaths(sampleCode, sampleAssets);
assert.equal(fixes.length, 5, `Expected 5 fixes, got ${JSON.stringify(fixes)}`);
assert.ok(fixedCode.includes("V.image(\"s4\", 'media/upload-2d6da4216d07.webp')"));
assert.ok(fixedCode.includes("V.video('s5', `media/upload-3a83f3513918.mp4`)"));
assert.ok(fixedCode.includes("V.image('s3', 'media/upload-6eb43ad7ac76.webp')"));
assert.ok(fixedCode.includes('V.image(`s6`, `media/${dynName}.webp`)'));
assert.ok(fixedCode.includes("V.image('cross', 'upload-3a83f3513918-video')"));
assert.ok(fixedCode.includes("V.video('s7', 'media/upload-3a83f3513918.mp4')"));
assert.ok(fixedCode.includes('<img src="media/upload-2d6da4216d07.webp">'));
assert.ok(fixedCode.includes('<img src="https://evil.test/x.png">'));
assert.ok(fixedCode.includes("image: 'media/upload-6eb43ad7ac76.webp'"));
console.log('✔ Unit checks: id rewrite, basename/stem, prefixed/URL unwrap, html <img>, svgRig image, security boundaries');

// 2. Real Chromium validation checks: missingMedia blocking + runtime lazy visual-assets.json recovery
const tmpRoot = fs.mkdtempSync(path.join(ROOT, '.cache/selftest-media-path-fix-'));
const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'projects') });
const projDir = path.join(cfg.projectsDir, 'probe');
fs.mkdirSync(path.join(projDir, 'media'), { recursive: true });

const ffmpeg = cfg.ffmpeg || 'ffmpeg';
const pngRes = spawnSync(ffmpeg, [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'lavfi', '-i', 'color=c=#22c55e:s=64x64:d=1',
  '-frames:v', '1', path.join(projDir, 'media', 'photo-aaa.png'),
]);
assert.equal(pngRes.status, 0, String(pngRes.error || pngRes.stderr));

const mp4Res = spawnSync(ffmpeg, [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'lavfi', '-i', 'color=c=#3b82f6:s=160x160:r=30:d=2',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
  path.join(projDir, 'media', 'clip-bbb.mp4'),
]);
assert.equal(mp4Res.status, 0, String(mp4Res.error || mp4Res.stderr));

fs.writeFileSync(path.join(projDir, 'visual-assets.json'), JSON.stringify({
  assets: [
    { id: 'photo-aaa-image', kind: 'image', file: 'media/photo-aaa.png', width: 64, height: 64 },
    { id: 'clip-bbb-video', kind: 'video', file: 'media/clip-bbb.mp4', width: 160, height: 160, duration: 2 },
  ],
}, null, 2));

const baseHead = `const PROJECT={title:'Media Path Fix',font:'Be Vietnam Pro',dur:2,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['image','video']}]};const SS=[0],VO=[];\n`;
const tailDraw = [
  'function s1(t){',
  "  bg('#0b0e14');",
  "  V.drawImage('img1',{x:16,y:16,w:120,h:120});",
  "  V.drawVideo('vid1',{t:Math.min(1.8,t),x:160,y:16,w:140,h:140});",
  '}',
  'const SCENES=[{dur:2,draw:s1}];function score(K){}',
].join('\n');

const srv = await startStaticServer(cfg);
const browser = await launchBrowser(cfg);
try {
  // 2a. Genuinely nonexistent file MUST fail validateProject via studio.missingMedia
  fs.writeFileSync(
    path.join(projDir, 'project.js'),
    baseHead + "function setup(V){V.image('img1','media/does-not-exist.png');V.video('vid1','media/clip-bbb.mp4');}\n" + tailDraw,
  );
  const badRep = await validateProject(cfg, 'probe', { base: srv.base, browser, fast: true });
  assert.equal(badRep.ok, false, 'Expected nonexistent asset to fail validateProject');
  assert.ok(
    badRep.errors.some(e => e.includes('Thiếu tư liệu') && e.includes('media/does-not-exist.png')),
    `Expected missingMedia error, got: ${JSON.stringify(badRep.errors)}`,
  );
  console.log('✔ validateProject blocks nonexistent media assets');

  // 2b. ID-shaped paths lazily recover from visual-assets.json in web/studio.js + web/studio-video.js
  fs.writeFileSync(
    path.join(projDir, 'project.js'),
    baseHead + "function setup(V){V.image('img1','photo-aaa-image');V.video('vid1','clip-bbb-video');}\n" + tailDraw,
  );
  const recoveredRep = await validateProject(cfg, 'probe', { base: srv.base, browser, fast: true });
  assert.equal(recoveredRep.ok, true, `Expected lazy recovery to pass validateProject, errors: ${JSON.stringify(recoveredRep.errors)}`);
  assert.deepEqual(recoveredRep.studio.missingMedia, []);
  console.log('✔ Runtime lazy visual-assets.json fallback recovers image + video IDs cleanly');

  // 2c. V.kit.drawMedia auto-infers video kind when omitted & tolerates accidental 3-arg string path + frame/from/to aliases
  const drawMediaHardened = [
    "function setup(V){V.image('img1','media/photo-aaa.png');V.video('vid1','media/clip-bbb.mp4');}",
    'function s1(t){',
    "  bg('#0b0e14');",
    "  V.kit.drawMedia('vid1',{t:Math.min(1.8,t),x:16,y:16,w:120,h:120,fit:'cover'});",
    "  V.kit.drawMedia('vid1','media/clip-bbb.mp4',{t:Math.min(1.8,t),from:0,to:1.5,frame:'device-phone',x:160,y:16,w:140,h:220,fit:'cover'});",
    "  V.kit.drawMedia('img1',{x:16,y:150,w:90,h:90,frame:'perspective-3d'});",
    '}',
    'const SCENES=[{dur:2,draw:s1}];function score(K){}',
  ].join('\n');
  fs.writeFileSync(path.join(projDir, 'project.js'), baseHead + drawMediaHardened);
  const hardenedRep = await validateProject(cfg, 'probe', { base: srv.base, browser, fast: true });
  assert.equal(hardenedRep.ok, true, `Expected hardened drawMedia calls to pass validateProject, errors: ${JSON.stringify(hardenedRep.errors)}`);
  assert.deepEqual(hardenedRep.studio.missingMedia, []);
  console.log('✔ V.kit.drawMedia auto-infers video kind and tolerates 3-arg/frame/from/to aliases');

  // 2d. Runtime recovers prefixed /projects/<id>/media/... paths, hybrid media/<id>.ext, { file } objects, and HTML <img> + data URI while keeping ../evil and external URLs blocked
  const tinyPngData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const recoveredPrefixCode = [
    `const PROJECT={title:'Prefix Fix',font:'Be Vietnam Pro',dur:2,fps:30,captions:false,motion:{version:3},renderPlans:[{engines:['image','video','html']}]};const SS=[0],VO=[];`,
    `function setup(V){`,
    `  V.image('img1','/projects/probe/media/photo-aaa.png?v=1');`,
    `  V.image('img2','media/photo-aaa-image.png');`,
    `  V.video('vid1',{file:'/media/clip-bbb.mp4'});`,
    `  V.video('vid2','media/clip-bbb-video.mp4');`,
    `  V.html('card',{width:200,height:120,html:'<div style="display:flex"><img src="/projects/probe/media/photo-aaa.png" style="width:40px;height:40px"><img src="${tinyPngData}" style="width:20px;height:20px"></div>'});`,
    `}`,
    `function s1(t){bg('#0b0e14');V.drawImage('img1',{x:16,y:16,w:80,h:80});V.drawImage('img2',{x:100,y:16,w:40,h:40});V.drawVideo('vid1',{t:Math.min(1.8,t),x:150,y:16,w:70,h:70});V.drawVideo('vid2',{t:Math.min(1.8,t),x:230,y:16,w:70,h:70});V.drawHTML('card',{x:16,y:140,w:200,h:120});}`,
    `const SCENES=[{dur:2,draw:s1}];function score(K){}`,
  ].join('\n');
  fs.writeFileSync(path.join(projDir, 'project.js'), recoveredPrefixCode);
  const prefixRep = await validateProject(cfg, 'probe', { base: srv.base, browser, fast: true });
  assert.equal(prefixRep.ok, true, `Expected prefixed/object/html media recovery to pass, errors: ${JSON.stringify(prefixRep.errors)}`);
  assert.deepEqual(prefixRep.studio.missingMedia, []);

  for (const badPath of ['../evil.mp4', '/abs/a.webp', 'https://evil.test/a.png']) {
    fs.writeFileSync(
      path.join(projDir, 'project.js'),
      baseHead + `function setup(V){V.video('vid1',${JSON.stringify(badPath)});}\nfunction s1(t){bg('#000');V.drawVideo('vid1',{t,x:0,y:0,w:100,h:100});}\nconst SCENES=[{dur:2,draw:s1}];function score(K){}`,
    );
    const badSecRep = await validateProject(cfg, 'probe', { base: srv.base, browser, fast: true });
    assert.equal(badSecRep.ok, false, `Unsafe media path MUST still be blocked: ${badPath}`);
  }
  console.log('✔ Runtime recovers prefixed/object/html media paths while blocking ../, /abs/, and external URLs');

  console.log('selftest-media-path-fix: OK');
} finally {
  await browser.close().catch(() => {});
  await srv.close().catch(() => {});
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
}
