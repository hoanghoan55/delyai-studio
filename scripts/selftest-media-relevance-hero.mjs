import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';
import { chooseRepresentation, planRepresentations, ensureUploadedAssetsAssigned, isPure2DStyle, isAutoSearchAsset } from '../src/representation.mjs';
import { chooseVisualTreatment } from '../src/visual-treatment.mjs';
import { planMediaShot } from '../src/media-shot-plan.mjs';
import { codegenPrompt, storyboardPrompt } from '../src/prompts.mjs';
import { is2DIllustratedBrief, shouldSkipAutoWebCapture, shouldSkipWebSearch, exaQueriesFromBrief, collectResearch, reconcileBriefWithResearch } from '../src/research.mjs';

const uploaded = (id, extra = {}) => ({ id, kind: 'image', file: id + '.png', width: 1080, height: 1920, role: 'screenshot', tags: ['uploaded', id], description: '', ...extra });
const blog = uploaded('confer-blog', { description: 'Confer blog connectors oauth token', tags: ['uploaded', 'confer', 'blog'] });
const other = uploaded('pricing-page', { description: 'pricing plans checkout', tags: ['uploaded', 'pricing'] });

/* ---- A. relevance gate ---- */
// scene text matches nothing: an uploaded asset must NOT be attached just because it is "uploaded"
const unrelated = chooseRepresentation({ contentType: 'ui' }, { text: 'email chay qua may chu ben thu ba', assets: [blog, other], aspect: 9 / 16 });
assert.equal(unrelated.assetId, undefined, 'unrelated uploaded asset must not be attached');
assert.notEqual(unrelated.kind, 'image');

// brief words must not match every scene: only scene text is scored
const planned = planRepresentations({ scenes: [
  { name: 'Mo dau', visual: 'tieu de lon', dur: 4, render_plan: { contentType: 'ui' }, lines: [] },
  { name: 'Blog Confer', visual: 'trang blog confer connectors oauth token', dur: 4, render_plan: { contentType: 'ui' }, lines: [] },
] }, { brief: 'confer blog connectors oauth token website', assets: [blog, other], aspect: 9 / 16, durations: [4, 4] });
assert.equal(planned.scenes[0].render_plan.representation.assetId, undefined, 'brief keywords must not attach media to an unrelated scene');
assert.equal(planned.scenes[1].render_plan.representation.assetId, 'confer-blog', 'scene that really shows the page keeps its screenshot');

// an explicitly requested asset id is honoured even without keyword overlap
assert.equal(chooseRepresentation({ representation: { kind: 'image', assetId: 'pricing-page' } }, { text: 'xyz', assets: [blog, other], aspect: 9 / 16 }).assetId, 'pricing-page');

// the same auto-picked asset is not spread over many scenes
const many = planRepresentations({ scenes: Array.from({ length: 4 }, (_, i) => ({ name: 'Confer blog ' + i, visual: 'confer blog connectors oauth token', dur: 4, render_plan: { contentType: 'ui' }, lines: [] })) },
  { assets: [blog], aspect: 9 / 16, durations: [4, 4, 4, 4] });
assert.equal(many.scenes.filter(s => s.render_plan.representation.assetId === 'confer-blog').length, 2, 'auto-picked asset capped at 2 scenes');

/* ---- B. media as hero ---- */
const tr = chooseVisualTreatment({ contentType: 'ui' }, { kind: 'image', asset: blog, aspect: 9 / 16 });
assert.equal(tr.family, 'media');
assert.ok(tr.heroRect && tr.heroRect.h >= .6 && tr.heroRect.w >= .88, 'portrait canvas hero rect must cover most of the frame: ' + JSON.stringify(tr.heroRect));
const trWide = chooseVisualTreatment({ contentType: 'ui' }, { kind: 'image', asset: blog, aspect: 16 / 9 });
assert.ok(trWide.heroRect.w * trWide.heroRect.h >= .55, 'landscape hero rect must cover at least 55% of the frame');

// frame follows the asset shape instead of a wide browser around a narrow page
assert.equal(planMediaShot({}, { asset: blog, shotDuration: 4, aspect: 9 / 16 }).frameStyle, 'device-phone');
const wideShot = { id: 'wide-shot', kind: 'image', width: 2560, height: 1440, role: 'screenshot' };
assert.equal(planMediaShot({}, { asset: wideShot, shotDuration: 4, aspect: 9 / 16 }).frameStyle, 'device-browser');
assert.equal(planMediaShot({}, { asset: { ...blog, role: 'photo' }, shotDuration: 4, aspect: 9 / 16 }).frameStyle, undefined, 'photos stay frameless');
assert.equal(planMediaShot({ representation: { mediaShot: { frameStyle: 'perspective-3d' } } }, { asset: blog, shotDuration: 4, aspect: 9 / 16 }).frameStyle, 'perspective-3d', 'explicit frame hint still wins');

// the codegen prompt tells the model that media is the hero and other content overlays it
const sb = { title: 'p', creative: {}, scenes: [{ name: 'Blog', visual: 'trang blog', lines: [{ x: 'mot' }],
  render_plan: { engines: ['canvas2d', 'image'], representation: planned.scenes[1].render_plan.representation } }] };
const prompt = codegenPrompt({ sb, tl: { scenes: [{ start: 0, dur: 5 }], vo: [{ t: .2, d: 2, x: 'mot' }], duration: 5, fps: 30 }, header: '', format: 'tiktok' });
assert.ok(/nhân vật chính/i.test(prompt) && /callout|chồng lên/.test(prompt), 'prompt must make media the hero with overlays');
assert.ok(/W\*0?\.\d+/.test(prompt) && /H\*0?\.\d+/.test(prompt), 'prompt must give the hero rect in W/H terms');
const sbp = storyboardPrompt({ brief: 'x', assets: [blog] });
assert.ok(/chỉ\s+gắn\s+`?representation\.assetId`?/i.test(sbp) && /KHÔNG lấy ảnh hoặc video của sản phẩm\/repo A gắn nhầm/i.test(sbp), 'storyboard prompt must forbid attaching media to unrelated scenes');
assert.ok(/trình chiếu video sạch/i.test(sbp), 'storyboard prompt must specify clean video playback');

/* ---- E. Wrong-scene rejection across multi-repo / multi-product metadata ---- */
{
  const hermesShot = {
    id: 'research-hermes-img',
    kind: 'image',
    file: 'media/hermes.png',
    width: 1280,
    height: 720,
    role: 'screenshot',
    tags: ['github', 'repo', 'ai', 'agent', 'open-source', 'hermes'],
    description: 'GitHub repo Hermes Agent autonomous memory skill system',
    vision: { subject: 'Hermes Agent GitHub Repository' },
    sourceURL: 'https://github.com/nousresearch/hermes-agent',
  };
  const paperclipShot = {
    id: 'research-paperclip-img',
    kind: 'image',
    file: 'media/paperclip.png',
    width: 1280,
    height: 720,
    role: 'screenshot',
    tags: ['github', 'repo', 'ai', 'agent', 'open-source', 'paperclip'],
    description: 'GitHub repo Paperclip zero-human company orchestrator',
    vision: { subject: 'Paperclip GitHub Repository' },
    sourceURL: 'https://github.com/paperclipai/paperclip',
  };

  // Generic shared words ('github', 'repo', 'agent', 'ai', 'open source') must NOT attach a random repo asset
  const genericOnly = chooseRepresentation(
    { contentType: 'ui', visibleEvent: 'Tổng quan top repo GitHub AI Agent open source năm 2026' },
    { text: 'Tổng quan top repo GitHub AI Agent open source năm 2026', assets: [hermesShot, paperclipShot], aspect: 16 / 9 }
  );
  assert.notEqual(genericOnly.kind, 'image', 'Generic shared repo/ai words must not attach wrong repo asset');
  assert.equal(genericOnly.assetId, undefined);

  // Scene specifically naming Paperclip must pick paperclipShot and reject a wrong hint pointing to hermesShot
  const fixedCrossSubject = chooseRepresentation(
    {
      contentType: 'ui',
      focalEntity: 'Paperclip orchestrator',
      representation: { kind: 'image', assetId: 'research-hermes-img' },
    },
    {
      text: 'Paperclip zero-human company orchestrator trên GitHub',
      assets: [hermesShot, paperclipShot],
      aspect: 16 / 9,
    }
  );
  assert.notEqual(fixedCrossSubject.assetId, 'research-hermes-img', 'Conflicting cross-subject hint.assetId must be blocked');
  assert.equal(fixedCrossSubject.assetId, 'research-paperclip-img', 'Must match the true scene subject asset instead');
}

/* ---- C. Pure 2D drawn / cartoon media guard & sensible auto-search policy ---- */
const autoWebShot = {
  id: 'research-abc123-image',
  kind: 'image',
  file: 'media/research-abc123.png',
  width: 1280,
  height: 720,
  role: 'screenshot',
  tags: ['screenshot', 'website', 'example.com', 'landscape', 'auto-search'],
  description: 'Ảnh chụp Wikipedia Lich su Dai Viet Tran Hung Dao Bach Dang',
};
const autoWebVideo = {
  id: 'research-abc123-video',
  kind: 'video',
  file: 'media/research-abc123.mp4',
  width: 1280,
  height: 720,
  duration: 6,
  role: 'screen-recording',
  tags: ['screen recording', 'website', 'example.com', 'landscape', 'auto-search'],
  description: 'Quay cuộn trang Wikipedia Lich su Dai Viet Tran Hung Dao Bach Dang',
};
assert.equal(isAutoSearchAsset(autoWebShot), true);
assert.equal(isAutoSearchAsset(blog), false);
assert.equal(isPure2DStyle({ style_guides: ['cartoon_2d'] }), true);
assert.equal(is2DIllustratedBrief('Làm video hoạt hình 2D giải thích lịch sử'), true);
assert.equal(is2DIllustratedBrief('Review ứng dụng SaaS https://delyai.site'), false);

// 1) Pure 2D cartoon video must NEVER embed auto-captured web screenshots or demo videos (even if hinted)
const cartoonPlan = planRepresentations({
  style_guides: ['cartoon_2d'],
  scenes: [
    { name: 'Tran Hung Dao', beat: 'reveal', visual: 'Wikipedia Lich su Dai Viet Tran Hung Dao Bach Dang', dur: 5,
      render_plan: { contentType: 'ui', engines: ['canvas2d', 'video'], representation: { kind: 'video', assetId: 'research-abc123-video' } }, lines: [] },
    { name: 'Minh hoa upload', beat: 'payoff', visual: 'confer blog connectors', dur: 5,
      render_plan: { contentType: 'illustration', engines: ['canvas2d', 'image'], representation: { kind: 'image', assetId: 'confer-blog' } }, lines: [] },
  ],
}, { brief: 'Video hoạt hình 2D kể chuyện Hào Khí Đông A', assets: [autoWebShot, autoWebVideo, blog], aspect: 9 / 16, durations: [5, 5] });
assert.equal(cartoonPlan.scenes[0].render_plan.representation.assetId, undefined, '2D cartoon video must strip auto-captured research demo video');
assert.equal(cartoonPlan.scenes[0].render_plan.representation.kind, 'svg', '2D cartoon scene falls back cleanly to svg');
assert.equal(cartoonPlan.scenes[1].render_plan.representation.assetId, 'confer-blog', 'user-uploaded asset explicitly requested still works');
assert.deepEqual(cartoonPlan.visualAssets.map(a => a.id), ['confer-blog'], 'auto-search research demos filtered out of 2D cartoon visualAssets');

// 2) Non-2D video uses auto-search captures sensibly: skip hook/cta beats, require >= 3 keyword hits, cap at 1 scene
const docPlan = planRepresentations({
  style_guides: ['sticker_explainer'],
  scenes: [
    { name: 'Hook', beat: 'hook', visual: 'giao dien wikipedia lich su dai viet tran hung dao bach dang', dur: 4, render_plan: { contentType: 'ui' }, lines: [] },
    { name: 'Loose match', beat: 'problem', visual: 'giao dien wikipedia tran', dur: 4, render_plan: { contentType: 'ui' }, lines: [] },
    { name: 'Direct evidence 1', beat: 'reveal', visual: 'giao dien wikipedia lich su dai viet tran hung dao bach dang', dur: 5, render_plan: { contentType: 'ui' }, lines: [] },
    { name: 'Direct evidence 2', beat: 'payoff', visual: 'giao dien wikipedia lich su dai viet tran hung dao bach dang', dur: 5, render_plan: { contentType: 'ui' }, lines: [] },
  ],
}, { brief: 'Phân tích lịch sử Đại Việt', assets: [autoWebShot], aspect: 16 / 9, durations: [4, 4, 5, 5] });
assert.equal(docPlan.scenes[0].render_plan.representation.assetId, undefined, 'auto-search capture must not be auto-attached to hook beat');
assert.equal(docPlan.scenes[1].render_plan.representation.assetId, undefined, 'auto-search capture requires strong relevance (>= 3 hits)');
assert.equal(docPlan.scenes[2].render_plan.representation.assetId, 'research-abc123-image', 'strong evidence scene uses auto-search screenshot sensibly');
assert.equal(docPlan.scenes[3].render_plan.representation.assetId, undefined, 'auto-search capture capped at 1 scene max');

// 3) collectResearch keeps Exa facts for 2D cartoon brief, but skips auto-capturing random web pages
const fakeFetch = async () => ({
  ok: true,
  json: async () => ({
    results: [
      { url: 'https://example.com/wiki', title: 'Bach Dang', highlights: ['Tran Hung Dao led three historic victories against the Mongol invasions.'] },
    ],
  }),
});
const cartoonResearch = await collectResearch('Làm video hoạt hình 2D kể chuyện Hào Khí Đông A', {
  exaEnabled: true,
  exaKey: 'test-key',
  fetchImpl: fakeFetch,
});
assert.ok(cartoonResearch.facts.length >= 1, '2D cartoon brief still keeps verified Exa facts');
assert.equal(cartoonResearch.targets.length, 0, '2D cartoon brief with no explicit URL must not auto-capture random webpages');

/* ---- D. Creative / satirical / 3D concept guard (no random web search or screen-recording pollution) ---- */
const satirical3DPrompt = 'video 3D nói về viễn cảnh sau này các designer , Coder , ... sẽ trở thành các nghệ nhân thủ công như kiểu làng gốm làng chiếu ví dụ vậy , 1 cách châm biếm hài hước nói về việc sau này các ngành nghề đó sẽ do AI làm';
assert.equal(shouldSkipWebSearch(satirical3DPrompt), true, 'satirical/speculative 3D concept without URL or stats ask must skip broad web search');
assert.equal(shouldSkipAutoWebCapture(satirical3DPrompt), true, '3D satirical brief must skip auto web capture');

let satireFetchCalls = 0;
const satireResearch = await collectResearch(satirical3DPrompt, {
  exaEnabled: true,
  exaKey: 'test-key',
  braveEnabled: true,
  braveKey: 'brave-key',
  fetchImpl: async () => { satireFetchCalls++; throw new Error('must not call web search'); },
});
assert.equal(satireFetchCalls, 0, 'satirical 3D concept must not invoke Exa/Brave');
assert.equal(satireResearch.searchUsed, false);
assert.equal(satireResearch.skippedReason, 'creative_concept');
assert.equal(satireResearch.targets.length, 0);
assert.equal(satireResearch.sources.length, 0);
assert.equal(satireResearch.facts.length, 0);

// Even if stale auto-search research assets exist on disk, 3D creative plan strips them while preserving user uploads
const satirePlan = planRepresentations({
  style_guides: ['3d_stylized'],
  scenes: [
    { name: 'Lang nghe Coder', beat: 'reveal', visual: 'xuong thu cong coder va designer', dur: 5,
      render_plan: { contentType: 'illustration', engines: ['three'], representation: { kind: 'three' } }, lines: [] },
  ],
}, { brief: satirical3DPrompt, assets: [autoWebShot, autoWebVideo, blog], aspect: 16 / 9, durations: [5] });
assert.deepEqual(satirePlan.visualAssets.map(a => a.id), ['confer-blog'], '3D creative brief strips auto-search captures but preserves user uploads');

// Factual 3D explainer with explicit stats still runs Exa text search (with cleaned topic query + spam filter) but NEVER auto-captures web pages
const factual3DBrief = 'Video 3D giải thích công nghệ Wi-Fi 7 kèm số liệu tốc độ 2026';
assert.equal(shouldSkipWebSearch(factual3DBrief), false, 'factual 3D explainer with stats keeps text research');
assert.equal(shouldSkipAutoWebCapture(factual3DBrief), true, 'factual 3D explainer without URL still skips random web captures');
const cleanedQueries = exaQueriesFromBrief(factual3DBrief);
assert.ok(cleanedQueries[0].startsWith('công nghệ Wi-Fi 7'), 'meta prefix stripped from Exa query: ' + cleanedQueries[0]);

const filteredFetch = async () => ({
  ok: true,
  json: async () => ({
    results: [
      { url: 'https://youmind.com/skills/craft-video', title: 'Tạo video thủ công cổ truyền bằng AI', highlights: ['Skill hướng dẫn tạo video bằng AI siêu nhanh cho mọi người.'] },
      { url: 'https://example.com/wifi7', title: 'Wi-Fi 7 Throughput Benchmark 2026', highlights: ['Wi-Fi 7 delivers up to 46 Gbps theoretical peak throughput using 320 MHz channels.'] },
    ],
  }),
});
const factual3DResearch = await collectResearch(factual3DBrief, {
  exaEnabled: true,
  exaKey: 'test-key',
  fetchImpl: filteredFetch,
});
assert.equal(factual3DResearch.searchUsed, true);
assert.equal(factual3DResearch.targets.length, 0, '3D explainer must not auto-capture random Exa webpages');
assert.deepEqual(factual3DResearch.sources.map(s => s.url), ['https://example.com/wifi7'], 'generic AI video-maker spam pages are filtered out');

// Explicit URL always overrides creative/3D skip
const urlBrief = 'Làm video 3D châm biếm giới thiệu https://example.com/product';
assert.equal(shouldSkipWebSearch(urlBrief), false);
assert.equal(shouldSkipAutoWebCapture(urlBrief), false);

// Flat minimalist 2D explainer skips browser web-capture & Vision while keeping Exa text search; explicit screenshot ask still captures
const flatMinimalBrief = 'Tạo video giải thích 15 giây ngang 16:9 về cách HTTPS mã hóa dữ liệu, phong cách đồ họa phẳng tối giản trên nền sáng';
assert.equal(shouldSkipAutoWebCapture(flatMinimalBrief), true, 'flat minimalist 2D explainer without URL must skip web capture');
assert.equal(shouldSkipAutoWebCapture('...trực quan hóa bằng hình phẳng.'), true, 'rewritten hình phẳng brief must skip web capture');
assert.equal(shouldSkipWebSearch(flatMinimalBrief), false, 'flat minimalist explainer keeps text-only web search');
assert.equal(shouldSkipAutoWebCapture('Video đồ họa phẳng tối giản có chụp màn hình giao diện thực tế'), false, 'explicit screenshot request overrides 2D skip');

/* ---- F. Regression tests for post-cutoff product intro, rhetorical words, URL queries, PDF dedup & brief reconciliation ---- */
{
  // 1) Exact user prompt from Gemini 4 Carbon build (with 2D hand-drawn UI preset + typo "với thiệu")
  const geminiPrompt = 'video với thiệu gemini 4 carbon\nPhong cách hình ảnh: hoạt hình 2D phong cách vẽ tay hữu cơ (style_guides: ["frame_by_frame"], engine ưu tiên: canvas2d + svg), nét vẽ có sắc thái tự nhiên, tiết tấu pose theo nhịp (on twos) và cảm xúc kể chuyện gần gũi.';
  assert.equal(shouldSkipWebSearch(geminiPrompt), false, 'product intro with 2D style preset must run web search');
  assert.equal(shouldSkipAutoWebCapture(geminiPrompt), true, '2D hand-drawn style still skips random webpage capture');
  assert.equal(exaQueriesFromBrief(geminiPrompt)[0], 'gemini 4 carbon', 'Exa query must strip UI style suffix and intro prefix');

  // 2) Factual explainers using rhetorical/tone words ("ẩn dụ", "hài hước") must NOT be skipped
  assert.equal(shouldSkipWebSearch('Video 3D giải mã máy tính lượng tử là gì qua ẩn dụ đồng xu'), false);
  assert.equal(shouldSkipWebSearch('Giải thích tại sao DeepSeek lại giá rẻ một cách hài hước'), false);

  // 3) Thin URL-only brief derives query from URL domain instead of generic intro words
  assert.equal(exaQueriesFromBrief('tạo video giới thiệu https://delyai.site/')[0], 'delyai.site');
  assert.equal(exaQueriesFromBrief('Giới thiệu website https://example.com cho người mới')[0], 'example.com');

  // 4) PDF trailing-dot URL dedup & non-HTML exclusion from auto-capture targets
  const pdfAndHtmlFetch = async () => ({
    ok: true,
    json: async () => ({
      results: [
        { url: 'https://cdn.openai.com/papers/gpt-4.pdf.', title: 'GPT-4 Technical Report', highlights: ['GPT-4 accepts image and text inputs and improves reasoning benchmarks.'] },
        { url: 'https://cdn.openai.com/papers/gpt-4.pdf', title: 'GPT-4 Technical Report', highlights: ['GPT-4 technical report details evaluation results across benchmarks.'] },
        { url: 'https://openai.com/index/gpt-4/', title: 'GPT-4 | OpenAI', highlights: ['GPT-4 is OpenAI most advanced system, producing safer and more useful responses.'] },
      ],
    }),
  });
  const pdfDedupRes = await collectResearch('Giới thiệu GPT-4', {
    exaEnabled: true,
    exaKey: 'test-key',
    fetchImpl: pdfAndHtmlFetch,
  });
  assert.deepEqual(
    pdfDedupRes.sources.map(s => s.url),
    ['https://cdn.openai.com/papers/gpt-4.pdf', 'https://openai.com/index/gpt-4/'],
    'trailing punctuation on Exa URLs must normalize and deduplicate'
  );
  assert.deepEqual(
    pdfDedupRes.targets.map(t => t.url),
    ['https://openai.com/index/gpt-4/'],
    '.pdf URLs must be excluded from HTML browser auto-capture targets'
  );

  // 5) Agent.stageResearch uses originalBrief even when Orchestrator rewrote meta.brief with "ẩn dụ" / "không có dữ liệu chính thức"
  const exaQueriesSeen = [];
  const mockExaSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try { exaQueriesSeen.push(JSON.parse(body || '{}').query); } catch {}
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        results: [{
          url: 'https://blog.google/gemini-4-carbon',
          title: 'Gemini 4 Carbon | Google Blog',
          highlights: ['Gemini 4 Carbon delivers 1,048,576-token context and native interactive Canvas/SVG/3D code generation.'],
        }],
      }));
    });
  });
  await new Promise(ok => mockExaSrv.listen(0, '127.0.0.1', ok));
  const tmpProjDir = fs.mkdtempSync(path.join(os.tmpdir(), 'research-regression-'));
  try {
    const cfg = loadConfig({ projectsDir: tmpProjDir });
    cfg.research = { ...cfg.research, exaEnabled: true, exaKey: 'test-key', exaBase: `http://127.0.0.1:${mockExaSrv.address().port}` };
    const agent = new Agent(cfg);
    const pid = agent.create(geminiPrompt, { duration: 30, noTts: true, autoPilot: true });
    assert.equal(agent.meta(pid).originalBrief, geminiPrompt);
    const rewrittenBrief = 'Video ~30s trên YouTube giới thiệu "Gemini 4 Carbon" cho người xem trẻ yêu công nghệ/AI. Góc kể: teaser khám phá — mở bằng hình ảnh ẩn dụ nét vẽ tay về một thế hệ AI mới, dẫn qua 2–3 ý niệm trừu tượng (tư duy, sáng tạo, kết nối) KHÔNG bịa thông số kỹ thuật vì không có dữ liệu chính thức, kết bằng lời mời tìm hiểu/theo dõi.';
    agent.saveMeta(pid, { brief: rewrittenBrief });
    const staged = await agent.stageResearch(pid);
    assert.equal(staged?.status, 'complete', 'stageResearch must not skip Exa when Orchestrator added "ẩn dụ"');
    assert.equal(staged?.searchUsed, true);
    assert.equal(exaQueriesSeen[0], 'gemini 4 carbon');
    const reconciled = reconcileBriefWithResearch(rewrittenBrief, agent.meta(pid).originalBrief, staged);
    assert.ok(!/không có dữ liệu chính thức/i.test(reconciled), 'reconcileBriefWithResearch must remove pre-research disclaimer');
    assert.ok(!/ý niệm trừu tượng/i.test(reconciled), 'reconcileBriefWithResearch must remove abstract fallback clause');
    assert.ok(/nguồn research đã thu thập/i.test(reconciled));
  } finally {
    await new Promise(ok => mockExaSrv.close(ok));
    fs.rmSync(tmpProjDir, { recursive: true, force: true });
  }
}

/* ---- F. ensureUploadedAssetsAssigned guarantees uploaded photos/videos are placed even in bauhaus/3D plans ---- */
{
  const upVideo = { id: 'upload-demo-video', kind: 'video', file: 'media/upload-demo.mp4', duration: 8, width: 1920, height: 1080, role: 'screen-recording', tags: ['uploaded', 'studio', 'timeline'], description: 'Delyai Studio timeline demo' };
  const upPhoto = uploaded('upload-product-photo', { role: 'photo', description: 'Product dashboard screenshot' });
  const upLogo = uploaded('upload-brand-logo', { role: 'logo', description: 'Brand logo SVG' });
  const sbPromptWithUpload = storyboardPrompt({ brief: 'test', assets: [upVideo, upLogo] });
  assert.ok(/TƯ LIỆU NGƯỜI DÙNG TẢI LÊN[\s\S]*upload-demo-video/i.test(sbPromptWithUpload), 'storyboardPrompt must list uploaded assets as required');
  const bauhausSb = {
    style_id: 'motion_foundry_cut',
    style_guides: ['bauhaus'],
    scenes: [
      { name: 'Hook', beat: 'hook', dur: 3, visual: 'Title intro', render_plan: { engines: ['canvas2d', 'svg'], representation: { kind: 'svg' } }, lines: [] },
      { name: 'Workflow', beat: 'breakdown', dur: 5, visual: 'Delyai Studio timeline demo workflow', render_plan: { engines: ['canvas2d', 'svg'], representation: { kind: 'svg' } }, lines: [] },
      { name: 'Dashboard', beat: 'reveal', dur: 5, visual: 'Product overview', render_plan: { engines: ['three', 'canvas2d'], representation: { kind: 'three' } }, lines: [] },
      { name: 'Outro', beat: 'cta', dur: 3, visual: 'Call to action', render_plan: { engines: ['canvas2d', 'svg'], representation: { kind: 'svg' } }, lines: [] },
    ],
    visualAssets: [upVideo, upPhoto, upLogo],
  };
  const { sb: enforcedSb, assigned } = ensureUploadedAssetsAssigned(bauhausSb, { assets: [upVideo, upPhoto, upLogo], aspect: 16 / 9 });
  assert.equal(assigned.length, 2, 'Both uploaded video and uploaded photo must be assigned (logo excluded)');
  assert.equal(enforcedSb.scenes[1].render_plan.representation.assetId, 'upload-demo-video', 'Uploaded demo video routes to matching timeline scene');
  assert.ok(enforcedSb.scenes[1].render_plan.engines.includes('video'));
  assert.equal(enforcedSb.scenes[2].render_plan.representation.assetId, 'upload-product-photo', 'Unassigned uploaded photo routes to remaining body scene');
  assert.ok(enforcedSb.scenes[2].render_plan.engines.includes('image'));
}

console.log('Media relevance gate, 2D/3D creative protection and sensible auto-search policy checks passed');
