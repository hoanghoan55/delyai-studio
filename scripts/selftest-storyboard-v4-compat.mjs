#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { Agent, looksLikeCode, normalizeStoryboard, repairStoryboardV4 } from '../src/agent.mjs';
import { topLevelFunctions } from '../src/codegen.mjs';
import { buildTools } from '../src/ai-tools.mjs';
import { loadConfig } from '../src/config.mjs';
import { ingestProjectDocuments } from '../src/documents.mjs';
import { reviewStoryboardStructure } from '../src/event-plan.mjs';
import { applyNarrative, normalizeNarrative } from '../src/narrative.mjs';
import { runProjectResearch } from '../src/research.mjs';
import { updateStreamSteps } from '../web/src/state.mjs';

let passed = 0;
const ok = (msg) => {
  passed++;
  console.log('✔ ' + msg);
};

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'selftest-sb-v4-compat-'));

const makeNarrative = () => normalizeNarrative({
  audience: 'nhà sáng tạo nội dung',
  viewerQuestion: 'Delyai Studio giúp tạo video nhanh thế nào?',
  takeaway: 'Biến tài liệu thành video Motion Graphics hoàn chỉnh trong vài phút',
  narration: 'voiceover',
  voiceFraction: 0.9,
  script: 'Câu mở đầu thu hút. Ý chính thứ hai rõ ràng. Lời kêu gọi cuối video.',
  utterances: [
    { id: 'u1', text: 'Câu mở đầu thu hút.', deliveryNote: 'năng lượng', beatIds: ['b1'] },
    { id: 'u2', text: 'Ý chính thứ hai rõ ràng.', deliveryNote: 'chắc chắn', beatIds: ['b2'] },
    { id: 'u3', text: 'Lời kêu gọi cuối video.', deliveryNote: 'ấm áp', beatIds: ['b3'] },
  ],
  facts: [],
  unknowns: [],
  beats: [
    { id: 'b1', claim: 'Mở đầu', evidence: 'Hook ngắn', relation: '', contribution: 'Thu hút', utteranceIds: ['u1'] },
    { id: 'b2', claim: 'Giá trị', evidence: 'Quy trình rõ', relation: 'tiếp nối', contribution: 'Giải thích', utteranceIds: ['u2'] },
    { id: 'b3', claim: 'Kết', evidence: 'CTA', relation: 'chốt', contribution: 'Hành động', utteranceIds: ['u3'] },
  ],
  ending: { form: 'cta', reason: 'phù hợp video giới thiệu sản phẩm' },
  reviewIssues: [],
});

try {
  // 1. repairStoryboardV4 repairs missing v4 fields, shot spans, unordered/duplicated/missing utterances, and invalid event anchors
  {
    const narrative = makeNarrative();
    const brokenRaw = {
      title: 'Promo Delyai',
      font: 'Geist',
      creative: {
        narration: 'voiceover',
        voiceFraction: 0.9,
        // Intentionally omit planningVersion: 4
      },
      scenes: [
        {
          name: 'Mở màn sản phẩm',
          visual: 'Logo và tiêu đề chính xuất hiện sắc nét ở trung tâm',
          camera: 'Đẩy nhẹ từ toàn cảnh vào logo',
          utteranceIds: ['u2', 'u2'], // Out of order + duplicate + missing u1 & u3
          render_plan: {
            engines: ['canvas2d'],
            reason: 'Đồ họa 2D rõ chữ',
            focalEntity: 'Logo Delyai',
            // Missing 6 of the 7 required structure fields
          },
          shots: [
            { id: 'dup', from: 0.1, to: 0.6, focalEntity: 'Logo' },
            { id: 'dup', from: 0.5, to: 0.95 }, // Overlapping, duplicate id, missing fields
          ],
          events: [
            { id: 'ev1', action: 'Hiện tiêu đề', anchor: { utteranceId: 'u_missing', unit: 2, edge: 'start' } },
          ],
          lines: [],
        },
        {
          name: 'Giá trị cốt lõi',
          visual: 'Minh họa 3 bước dựng video tự động',
          utteranceIds: [],
          lines: [{ id: 'u3', text: 'Lời kêu gọi cuối video.' }],
          render_plan: {}, // Missing all 7 fields
          events: [
            { id: 'ev2', action: 'Chốt hạ CTA', anchor: { utteranceId: 'u_ghost', edge: 'end' } },
          ],
        },
        {
          name: 'Nhịp giữ cuối cảnh',
          visual: 'Logo đóng khung tĩnh cuối video',
          utteranceIds: [],
          render_plan: {},
          events: [
            { id: 'ev3', action: 'Giữ logo', anchor: { utteranceId: 'u_orphan', edge: 'end' } },
          ],
        },
      ],
    };

    const normalized = normalizeStoryboard({
      ...brokenRaw,
      creative: { ...brokenRaw.creative, planningVersion: 4 },
    }, { fonts: ['Geist'], language: 'vi' });
    const { storyboard: repaired, repairs } = repairStoryboardV4(normalized, narrative);
    assert.ok(repairs.length >= 3, `Expected multiple repairs logged, got: ${JSON.stringify(repairs)}`);

    const placed = applyNarrative(repaired, narrative);
    const errors = reviewStoryboardStructure(placed);
    assert.deepEqual(errors, [], `Expected 0 reviewStoryboardStructure errors, got: ${errors.join('; ')}`);
    assert.deepEqual(
      placed.scenes.flatMap(s => s.lines.map(l => l.text)),
      narrative.utterances.map(u => u.text),
      'Original canonical utterance texts must be preserved verbatim in exact order'
    );
    assert.equal(placed.scenes[0].shots[0].from, 0);
    assert.equal(placed.scenes[0].shots.at(-1).to, 1);
    assert.notEqual(placed.scenes[0].shots[0].id, placed.scenes[0].shots[1].id);
    assert.equal(placed.scenes[1].events[0].anchor.utteranceId, 'u3', 'Scene with recovered u3 must remap broken event anchor to u3');
    assert.equal(placed.scenes[2].events[0].anchor.progress, 0.25, 'Truly empty scene must fall back to progress anchor');
    ok('repairStoryboardV4 repairs missing v4 fields, shots spans, reordered/duplicate utterances, and bad anchors');
  }

  // 2. stageStoryboard succeeds on attempt 1 with an imperfect 9router-style JSON response
  {
    const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-sb') });
    fs.mkdirSync(cfg.projectsDir, { recursive: true });
    const agent = new Agent({ ...cfg, research: { ...cfg.research, exaEnabled: false, braveEnabled: false, creativeBrief: false } });
    const id = agent.create('Video 20 giây giới thiệu Delyai Studio', { duration: 20, language: 'vi', autoPilot: true });
    const narrative = makeNarrative();
    fs.writeFileSync(path.join(agent.dir(id), 'narrative.json'), JSON.stringify(narrative, null, 2));

    let storyboardAttempts = 0;
    agent.stageNarrative = async () => narrative;
    agent._llm = async (_id, label) => {
      assert.equal(label, 'storyboard');
      storyboardAttempts++;
      return {
        text: JSON.stringify({
          title: 'Delyai Studio 20s',
          font: 'Geist',
          creative: { narration: 'voiceover', voiceFraction: 0.9 }, // Missing planningVersion: 4
          scenes: [
            {
              name: 'Cảnh 1',
              visual: 'Hiển thị thông điệp mở đầu',
              utteranceIds: ['u3'], // Deliberately out of order & missing u1, u2
              render_plan: { engines: ['canvas2d'], focalEntity: 'Hero Title' },
              shots: [{ id: 's1', from: 0, to: 0.85, visibleEvent: 'Chữ phóng lớn' }],
            },
            {
              name: 'Cảnh 2',
              visual: 'Minh họa xuất video và CTA',
              utteranceIds: ['u1'],
              render_plan: { engines: ['canvas2d'] },
            },
          ],
        }),
      };
    };

    const sb = await agent.stageStoryboard(id, { research: { sources: [], facts: [], assets: [], warnings: [] } });
    assert.equal(storyboardAttempts, 1, 'Imperfect 9router storyboard JSON should pass on attempt 1 via repairStoryboardV4');
    assert.equal(sb.creative.planningVersion, 4);
    assert.deepEqual(sb.scenes.flatMap(s => s.lines.map(l => l.id)), ['u1', 'u2', 'u3']);
    ok('stageStoryboard succeeds on attempt 1 when model omits planningVersion=4, shot fields, or utterance ordering');
  }

  // 3. build_video passes research once into generatePipeline and blocks blind same-turn retries after LỖI:
  {
    const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-tools') });
    fs.mkdirSync(cfg.projectsDir, { recursive: true });
    const agent = new Agent({ ...cfg, research: { ...cfg.research, exaEnabled: false, braveEnabled: false } });
    const id = agent.create('Video 15s test duplicate research and crash rail', { duration: 15, language: 'vi', autoPilot: true });

    let researchCalls = 0;
    let passedResearch = null;
    const fakeResearch = { sources: [{ id: 'doc-1' }], facts: [{ id: 'f1', text: 'fact' }], assets: [], warnings: [] };
    agent.stageResearch = async () => {
      researchCalls++;
      return fakeResearch;
    };
    agent.generatePipeline = async (_id, opts) => {
      passedResearch = opts?.research;
      if (passedResearch) await agent.stageStoryboard(_id, { research: passedResearch });
      throw new Error('Không có kịch bản hợp lệ: Mô phỏng lỗi JSON');
    };
    agent.stageStoryboard = async (_id, opts) => {
      if (!opts?.research) await agent.stageResearch(_id);
      throw new Error('Không có kịch bản hợp lệ: Mô phỏng lỗi JSON');
    };

    const actions = [];
    const counts = {};
    let steps = 0;
    const tools = buildTools(agent, id, {
      counts,
      actions,
      maxSteps: 8,
      onStep: () => { steps++; },
      getSteps: () => steps,
    });

    const res1 = await tools.build_video.execute({ brief: 'Video 15s test', duration: 15 }, {});
    assert.equal(researchCalls, 1, 'build_video must forward research to generatePipeline so stageResearch runs only once');
    assert.strictEqual(passedResearch, fakeResearch);
    assert.match(res1, /^LỖI:/);
    assert.match(res1, /Không tự động gọi lại build_video/);

    const res2 = await tools.build_video.execute({ brief: 'Retry build_video', duration: 15 }, {});
    assert.match(res2, /^ĐÃ DỪNG:/, 'Second build_video attempt in same turn after crash must be blocked by fatal crash rail');
    assert.equal(researchCalls, 1, 'Blocked retry must not call stageResearch again');

    const res3 = await tools.write_storyboard.execute({}, {});
    assert.match(res3, /^ĐÃ DỪNG:/, 'write_storyboard in same turn after build_video crash must also be blocked');
    ok('build_video forwards precomputed research (1 call total) and blocks blind same-turn retries after LỖI:');
  }

  // 4. runProjectResearch reuses cache with non-fatal warnings; stageResearch skips Exa when >=6 uploaded doc facts exist
  {
    let serverHits = 0;
    const srv = http.createServer((_req, res) => {
      serverHits++;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><head><title>Loopback Site</title></head><body><h1>Demo Heading</h1><p>Sản phẩm giúp tiết kiệm 80% thời gian dựng video.</p></body></html>');
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    try {
      const port = srv.address().port;
      const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-research') });
      const projDir = path.join(cfg.projectsDir, 'cache-warn-proj');
      fs.mkdirSync(projDir, { recursive: true });
      const brief = `Video giới thiệu http://127.0.0.1:${port}/product`;

      let captureCalls = 0;
      const first = await runProjectResearch(
        { ...cfg, research: { ...cfg.research, exaEnabled: false, braveEnabled: false } },
        projDir,
        brief,
        {
          remoteCapture: async () => {
            captureCalls++;
            return {
              sources: [{ id: 'page-1', kind: 'page', title: 'Loopback Site', url: `http://127.0.0.1:${port}/product`, quotes: ['Tiết kiệm 80% thời gian dựng video'] }],
              assets: [],
              warnings: ['Cảnh báo nhẹ khi chụp animation phụ'],
            };
          },
        }
      );
      assert.equal(captureCalls, 1);
      assert.ok(first.warnings.length >= 1 && first.sources.length >= 1 && first.facts.length >= 1);

      const hitsAfterFirst = serverHits;
      const second = await runProjectResearch(
        { ...cfg, research: { ...cfg.research, exaEnabled: false, braveEnabled: false } },
        projDir,
        brief,
        {
          remoteCapture: async () => {
            throw new Error('Cache miss! Should have reused research.json despite non-fatal warnings');
          },
        }
      );
      assert.equal(second.reused, true, 'runProjectResearch must reuse cache when sources/facts exist even with warnings');
      assert.equal(serverHits, hitsAfterFirst, 'HTTP server must not be fetched again on cache hit');

      // Rich uploaded doc skips Exa when brief has no URLs
      const docAgent = new Agent({
        ...cfg,
        research: { ...cfg.research, exaEnabled: true, exaKey: 'fake-exa-key', braveEnabled: true, braveKey: 'fake-brave-key' },
      });
      const docPid = docAgent.create('Tạo video quảng bá Delyai Studio 30 giây từ tài liệu đã tải');
      const richMd = [
        '# Delyai Studio Product Overview',
        'Delyai Studio giúp biến ý tưởng hoặc tài liệu thành video Motion Graphics 2D và 3D chuyên nghiệp.',
        'Hệ thống tự động đọc nguồn tài liệu tải lên để trích xuất số liệu chính xác tuyệt đối.',
        'Quy trình gồm 4 bước rõ ràng từ kịch bản lời kể, giọng đọc, dựng Canvas đến xuất MP4 1080p sắc nét.',
        'Hỗ trợ nhiều phong cách thị giác hiện đại, bảng màu tương phản cao và chữ rõ trên mọi tỷ lệ khung hình.',
        'Chế độ Story Dashboard cho phép xem trước bố cục từng phân cảnh trước khi tạo giọng đọc và render.',
        'Nút xuất MP4 sử dụng GPU hoặc server FFmpeg để cho ra video mượt mà 60 khung hình mỗi giây.',
      ].join('\n\n');
      await ingestProjectDocuments(docAgent.dir(docPid), [{ name: 'delyai.md', buffer: Buffer.from(richMd, 'utf8') }]);

      // If Exa/web collection runs with fake key or throws, wait - our early branch returns BEFORE calling runProjectResearch
      const docRes = await docAgent.stageResearch(docPid);
      assert.equal(docRes.searchUsed, false, 'stageResearch must use uploaded docs directly when >=6 facts and no brief URLs');
      assert.ok(docRes.facts.length >= 6);
      ok('runProjectResearch reuses cache with non-fatal warnings and stageResearch prefers rich uploaded docs');
    } finally {
      await new Promise(r => srv.close(r));
    }
  }

  // 5. updateStreamSteps preserves error state & reveals full error text
  {
    let steps = [];
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'storyboard', status: 'start', message: 'Đang viết kịch bản…' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'storyboard', status: 'error', message: 'Không có kịch bản hợp lệ: thiếu trường cameraPurpose ở Cảnh 2' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'error', status: 'error', message: 'Không có kịch bản hợp lệ: thiếu trường cameraPurpose ở Cảnh 2' });
    steps = updateStreamSteps(steps, { type: 'stage', stage: 'agent', status: 'error', message: '→ build_video (bước 1/8) — LỖI: Không có kịch bản hợp lệ: thiếu trường cameraPurpose ở Cảnh 2' });

    const sbStep = steps.find(s => s.stage === 'storyboard');
    const agentStep = steps.find(s => s.stage === 'agent' && s.tool === 'build_video');
    assert.equal(sbStep.status, 'error', 'Failing storyboard step must be marked error, NOT done');
    assert.ok(sbStep.text.includes('thiếu trường cameraPurpose'), 'Failing storyboard step must keep full error in step.text');
    assert.equal(steps.filter(s => s.stage === 'error').length, 0, 'Duplicate stage:error matching tail error must not add redundant row');
    assert.equal(agentStep.status, 'error');
    assert.ok(agentStep.text.includes('thiếu trường cameraPurpose'), 'Agent crash step must store full error in step.text instead of empty string');

    // Also test when agent crash closes an active step directly without prior stage error event
    let steps2 = [];
    steps2 = updateStreamSteps(steps2, { type: 'stage', stage: 'storyboard', status: 'start', message: 'Đang thiết kế các phân cảnh…' });
    steps2 = updateStreamSteps(steps2, { type: 'stage', stage: 'agent', status: 'error', message: '→ build_video (bước 1/8) — LỖI: Timeout upstream' });
    assert.equal(steps2[0].status, 'error', 'Active step closed by tool crash must become error, not done');
    assert.ok(steps2[0].text.includes('LỖI: Timeout upstream'));
    ok('updateStreamSteps marks real failing step as error and preserves full error text');
  }

  // 6. stageStoryboard recovers from finish='length' truncation by escalating maxTokens without pushing broken partial JSON
  {
    const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-trunc') });
    cfg.router = { ...cfg.router, maxTokens: 66000 };
    cfg.research = { ...cfg.research, exaEnabled: false, braveEnabled: false, creativeBrief: false };
    fs.mkdirSync(cfg.projectsDir, { recursive: true });
    const agent = new Agent(cfg);
    const id = agent.create('Video 30 giây phục hồi sau cắt cụt JSON', { duration: 30, language: 'vi', autoPilot: true });
    const narrative = makeNarrative();
    fs.writeFileSync(path.join(agent.dir(id), 'narrative.json'), JSON.stringify(narrative, null, 2));

    const calls = [];
    agent.stageNarrative = async () => narrative;
    agent._llm = async (_id, label, messages, _onTok, _kind, opts) => {
      assert.equal(label, 'storyboard');
      calls.push({ messages: messages.map(m => ({ ...m })), opts: { ...opts } });
      if (calls.length === 1) {
        assert.equal(opts.maxTokens, 32000);
        return {
          text: '```json\n{"title":"Cut","scenes":[{"name":"S1"',
          finish: 'length',
          reasoning: { chars: 17000, text: '' },
          usage: { completion_tokens: 32000 },
        };
      }
      assert.equal(opts.maxTokens, 48000);
      assert.equal(messages.length, 2);
      assert.equal(messages[0].role, 'system');
      assert.equal(messages[1].role, 'user');
      assert.equal(messages.some(m => m.role === 'assistant'), false);
      assert.match(messages[1].content, /cắt cụt giữa chừng/i);
      return {
        finish: 'stop',
        reasoning: { chars: 1200, text: '' },
        usage: { completion_tokens: 1800 },
        text: JSON.stringify({
          title: 'Delyai Studio Truncation Recovery',
          font: 'Geist',
          creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: 0.9 },
          scenes: [
            {
              name: 'Mở đầu',
              visual: 'Hiển thị thông điệp mở đầu rõ ràng',
              utteranceIds: ['u1', 'u2'],
              render_plan: { engines: ['canvas2d'], focalEntity: 'Hero Card' },
            },
            {
              name: 'Kết thúc',
              visual: 'Hiển thị lời kêu gọi hành động cuối video',
              utteranceIds: ['u3'],
              render_plan: { engines: ['canvas2d'], focalEntity: 'CTA Card' },
            },
          ],
        }),
      };
    };

    const sb = await agent.stageStoryboard(id, { research: { sources: [], facts: [], assets: [], warnings: [] } });
    assert.equal(calls.length, 2, 'stageStoryboard should recover cleanly on attempt 2 after truncation');
    assert.deepEqual(sb.scenes.flatMap(s => s.lines.map(l => l.id)), ['u1', 'u2', 'u3']);
    ok('stageStoryboard escalates maxTokens and resets messages cleanly after finish=length truncation');
  }

  // 7. stageStoryboard stitches silent-EOF (finish: null, usage: null) truncated JSON in one continuation hop
  {
    const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-cont') });
    cfg.router = { ...cfg.router, maxTokens: 66000 };
    cfg.research = { ...cfg.research, exaEnabled: false, braveEnabled: false, creativeBrief: false };
    fs.mkdirSync(cfg.projectsDir, { recursive: true });
    const agent = new Agent(cfg);
    const id = agent.create('Video 30 giây nối tiếp JSON bị ngắt EOF', { duration: 30, language: 'vi', autoPilot: true });
    const narrative = makeNarrative();
    fs.writeFileSync(path.join(agent.dir(id), 'narrative.json'), JSON.stringify(narrative, null, 2));

    const fullJson = JSON.stringify({
      title: 'DelyAI Studio Continuation Stitch',
      font: 'Geist',
      creative: { planningVersion: 4, narration: 'voiceover', voiceFraction: 0.9 },
      scenes: [
        {
          name: 'Mở đầu rõ nét với luồng dữ liệu',
          visual: 'Logo và thanh tiến trình khởi tạo chuyển động ngay ở trung tâm khung hình để giữ sự chú ý của người xem từ giây đầu.',
          camera: 'Đẩy nhẹ trục Z vào biểu tượng trung tâm',
          utteranceIds: ['u1', 'u2'],
          render_plan: { engines: ['canvas2d'], focalEntity: 'Hero Card', purpose: 'hook' },
        },
        {
          name: 'Kết thúc với hành động',
          visual: 'Hiển thị thẻ CTA sắc nét ở cuối video kèm đường dẫn.',
          utteranceIds: ['u3'],
          render_plan: { engines: ['canvas2d'], focalEntity: 'CTA Card', purpose: 'cta' },
        },
      ],
    }, null, 2);
    const splitAt = fullJson.indexOf('trung tâm khung hình') + 9;
    assert.ok(splitAt > 250, 'Prefix must be >= 200 chars to trigger continuation');
    const part1 = fullJson.slice(0, splitAt);
    const part2 = fullJson.slice(splitAt - 8);

    const calls = [];
    agent.stageNarrative = async () => narrative;
    agent._llm = async (_id, label, messages, _onTok, _kind, opts) => {
      assert.equal(label, 'storyboard');
      calls.push({ messages: messages.map(m => ({ ...m })), opts: { ...opts } });
      if (calls.length === 1) {
        return {
          text: '```json\n' + part1,
          finish: null,
          usage: null,
          reasoning: { chars: 18000, text: '' },
        };
      }
      assert.equal(messages.length, 4);
      assert.equal(messages[2].role, 'assistant');
      assert.equal(messages[3].role, 'user');
      assert.match(messages[3].content, /VIẾT TIẾP NGAY TỪ KÝ TỰ TIẾP THEO/);
      return {
        text: '<think>tiếp tục</think>\n```json\n' + part2 + '\n```',
        finish: 'stop',
        usage: { completion_tokens: 400 },
      };
    };

    const sb = await agent.stageStoryboard(id, { research: { sources: [], facts: [], assets: [], warnings: [] } });
    assert.equal(calls.length, 2, 'Should recover in 1 continuation hop inside attempt 1');
    assert.equal(sb.title, 'DelyAI Studio Continuation Stitch');
    assert.deepEqual(sb.scenes.flatMap(s => s.lines.map(l => l.id)), ['u1', 'u2', 'u3']);
    ok('stageStoryboard stitches silent-EOF mid-JSON response in 1 continuation hop with overlap dedup');
  }

  // 8. _continueTruncatedCode stitches silent-EOF mid-string JS chunks and restores valid AST syntax
  {
    const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-code-cont') });
    fs.mkdirSync(cfg.projectsDir, { recursive: true });
    const agent = new Agent(cfg);
    const id = agent.create('Video 30s test code continuation', { duration: 30, language: 'vi', autoPilot: true });

    const truncatedPrefix = [
      '```js',
      'function s3(t) {',
      '  const alpha = Math.min(1, Math.max(0, t / 0.5));',
      '  ctx.fillStyle = "#070B16";',
      '  ctx.fillRect(0, 0, W, H);',
      '  return type("Cảnh 3 — Đường ray năm agent", 60, 120, { alpha });',
      '}',
      'function s4(t) {',
      '  const tx = W * 0.075;',
      '  const entry = E.out(clamp(t / 0.40));',
      "  type('QUY TRÌ",
    ].join('\n');
    assert.ok(truncatedPrefix.length >= 200);

    const chunk = { index: 1, scenes: [2, 3], names: ['s3', 's4'] };
    const baseMessages = [
      { role: 'system', content: 'CODEGEN_SYSTEM' },
      { role: 'user', content: 'Viết s3 và s4.' },
    ];
    const firstRes = { text: truncatedPrefix, finish: null, usage: null };
    const calls = [];
    const updates = [];

    agent._llm = async (_id, label, messages, _onTok, _kind, opts) => {
      assert.equal(label, 'code');
      calls.push({ messages: messages.map(m => ({ ...m })), opts: { ...opts } });
      assert.equal(messages.length, 4);
      assert.equal(messages[2].role, 'assistant');
      assert.equal(messages[3].role, 'user');
      assert.match(messages[3].content, /VIẾT TIẾP NGAY TỪ KÝ TỰ TIẾP THEO/);
      assert.deepEqual(opts.sceneIndexes, [2, 3]);
      return {
        text: "<think>tiep</think>\n```js\nQUY TRÌNH · NĂM AGENT', tx, 100);\n}\n```",
        finish: 'stop',
        usage: { prompt_tokens: 1200, completion_tokens: 80 },
      };
    };

    const stitchedRes = await agent._continueTruncatedCode(id, chunk, baseMessages, firstRes, {
      maxHops: 2,
      onChunkUpdate: (txt) => updates.push(txt),
    });
    assert.equal(calls.length, 1);
    assert.equal(stitchedRes.continuationHops, 1);
    assert.equal(updates.length, 1);
    const cleaned = agent._clean(stitchedRes.text);
    assert.equal(looksLikeCode(cleaned), true, 'Stitched JS must parse cleanly as valid JS');
    const completeNames = topLevelFunctions(cleaned).filter(f => f.complete !== false).map(f => f.name);
    assert.ok(completeNames.includes('s3') && completeNames.includes('s4'), 'Both s3 and s4 must be complete functions');
    assert.match(cleaned, /type\('QUY TRÌNH · NĂM AGENT', tx, 100\)/);
    ok('_continueTruncatedCode stitches silent-EOF mid-string JS into valid complete functions');
  }

  // 9. stageCode removes temporary progressive placeholder files on failure & revise_project fatal rail blocks duplicate retries
  {
    const cfg = loadConfig({ projectsDir: path.join(tmpRoot, 'proj-prog-clean'), pipelineParallelScenes: 1 });
    fs.mkdirSync(cfg.projectsDir, { recursive: true });
    const agent = new Agent(cfg);
    const id = agent.create('Cleanup placeholder code on stageCode failure', { duration: 30, language: 'vi', autoPilot: true });
    const dir = agent.dir(id);

    const sb = {
      title: 'Placeholder Cleanup Fixture',
      font: 'Geist',
      palette: { ink: '#111', paper: '#FFF', accent1: '#0F0', accent2: '#00F', accent3: '#F0F' },
      scenes: [
        { name: 'Cảnh 1', dur: 15, visual: 'Mở đầu', lines: [], render_plan: { engines: ['canvas2d'] } },
        { name: 'Cảnh 2', dur: 15, visual: 'Tiếp theo', lines: [], render_plan: { engines: ['canvas2d'] } },
      ],
    };
    const tl = {
      bpm: 120,
      bar: 2,
      fps: 30,
      duration: 30,
      vo: [],
      scenes: [
        { index: 0, name: 'Cảnh 1', start: 0, dur: 15, bars: 7.5 },
        { index: 1, name: 'Cảnh 2', start: 15, dur: 15, bars: 7.5 },
      ],
    };
    fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify(sb, null, 2));
    fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl, null, 2));
    fs.writeFileSync(path.join(dir, 'header.js'), 'const PROJECT = { title: "Fixture", fps: 30 };\n');

    agent.stageTimingReview = async () => null;
    agent.stageAudioPlan = async () => null;

    let sawProgressiveFileDuringRun = false;
    agent._llm = async (_id, label, _messages, onTok, _kind, opts = {}) => {
      assert.equal(label, 'code');
      if (opts.chunkIndex === 0) {
        const s1Code = '```js\nfunction s1(t) { R.bg("#000"); }\nconst SCENES = [{ dur: 15, draw: s1 }, { dur: 15, draw: s2 }];\n```';
        onTok?.(s1Code.length, s1Code);
        return { text: s1Code, finish: 'stop' };
      }
      await new Promise(resolve => setTimeout(resolve, 25));
      sawProgressiveFileDuringRun = fs.existsSync(path.join(dir, 'project.js')) && fs.existsSync(path.join(dir, 'body.js'));
      throw new Error('Dịch vụ AI gặp sự cố: upstream connection lost');
    };

    await assert.rejects(agent.stageCode(id), /upstream connection lost/);
    assert.equal(sawProgressiveFileDuringRun, true, 'Progressive files must have been written transiently before chunk 1 aborted');
    assert.equal(fs.existsSync(path.join(dir, 'body.js')), false, 'Temporary progressive body.js must be removed when stageCode fails');
    assert.equal(fs.existsSync(path.join(dir, 'project.js')), false, 'Temporary progressive project.js must be removed when stageCode fails');

    // Verify revise_project fatal rail blocks duplicate call in same turn
    const railId = agent.create('Revise rail fixture', { duration: 15, language: 'vi', autoPilot: true });
    fs.writeFileSync(path.join(agent.dir(railId), 'project.js'), 'const PROJECT = {};\nfunction s1(t) {}\n');
    let reviseCalls = 0;
    agent.edit = async () => {
      reviseCalls++;
      throw new Error('Trợ lý AI suy luận quá dài và chạm giới hạn trước khi trả nội dung');
    };
    const actions = [];
    const counts = {};
    let steps = 0;
    const tools = buildTools(agent, railId, {
      counts,
      actions,
      maxSteps: 8,
      onStep: () => { steps++; },
      getSteps: () => steps,
    });
    const r1 = await tools.revise_project.execute({ instruction: 'Sửa engine cảnh 1' }, {});
    assert.match(r1, /^LỖI:/);
    assert.match(r1, /Không tự động gọi lại revise_project/);
    assert.equal(reviseCalls, 1);

    const r2 = await tools.revise_project.execute({ instruction: 'Thử sửa lại lần nữa' }, {});
    assert.match(r2, /^ĐÃ DỪNG:/, 'Second revise_project call after fatal LỖI: in same turn must be blocked by rail');
    assert.equal(reviseCalls, 1, 'Blocked second revise_project must not invoke agent.edit again');

    ok('stageCode removes temporary placeholders on failure & revise_project fatal rail blocks blind retries');
  }

  // 10. Bounded parallel codegen concurrency, sequential recovery, chunk checkpoint cache reuse, & write_code fatal rail
  {
    const makeTenSceneFixture = (projRoot, name) => {
      const cfg = loadConfig({
        projectsDir: path.join(projRoot, name),
        pipelineParallelCodegen: true,
        pipelineParallelScenes: 2,
        pipelineParallelCodegenConcurrency: 2,
      });
      fs.mkdirSync(cfg.projectsDir, { recursive: true });
      const emitted = [];
      const agent = new Agent(cfg, { emit: ev => emitted.push(ev) });
      const id = agent.create('Chunk cache & recovery fixture', { duration: 30, language: 'vi', autoPilot: true });
      const dir = agent.dir(id);
      const sbScenes = Array.from({ length: 10 }, (_, i) => ({
        name: `Cảnh ${i + 1}`, dur: 3, visual: `Mô tả cảnh ${i + 1}`, lines: [], render_plan: { engines: ['canvas2d'] },
      }));
      const tlScenes = Array.from({ length: 10 }, (_, i) => ({
        index: i, name: `Cảnh ${i + 1}`, start: i * 3, dur: 3, bars: 1.5,
      }));
      fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({
        title: 'Chunk Recovery Fixture',
        font: 'Geist',
        palette: { ink: '#111', paper: '#FFF', accent1: '#0F0', accent2: '#00F', accent3: '#F0F' },
        scenes: sbScenes,
      }, null, 2));
      fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({
        bpm: 120, bar: 2, fps: 30, duration: 30, vo: [], scenes: tlScenes,
      }, null, 2));
      fs.writeFileSync(path.join(dir, 'header.js'), 'const PROJECT = { title: "Fixture", fps: 30, dur: 30 };\n');
      agent.stageTimingReview = async () => null;
      agent.stageAudioPlan = async () => null;
      return { agent, id, dir, emitted };
    };

    const chunkFnsCode = idx => {
      const a = idx * 2 + 1;
      const b = idx * 2 + 2;
      return `\`\`\`js\nfunction s${a}(t) { R.bg("#0F172A"); }\nfunction s${b}(t) { R.bg("#1E293B"); }\nconst SCENES = [{ dur: 3, draw: s${a} }, { dur: 3, draw: s${b} }];\n\`\`\``;
    };

    // 10a. Concurrency cap <= 2 and single-chunk sequential recovery with reasoningEffort='low'
    {
      const { agent, id, dir } = makeTenSceneFixture(tmpRoot, 'proj-chunk-recover');
      let inFlight = 0, maxInFlight = 0;
      const calls = [0, 0, 0, 0, 0];
      let recoveryEffort = null;
      agent._llm = async (_id, label, _messages, onTok, _kind, opts = {}) => {
        assert.equal(label, 'code');
        const idx = opts.chunkIndex;
        calls[idx]++;
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        try {
          await new Promise(r => setTimeout(r, 20));
          if (idx === 1 && calls[idx] === 1) {
            throw new Error('Dịch vụ AI không phản hồi sau 2 lần thử (idle 150s).');
          }
          if (idx === 1 && calls[idx] === 2) {
            recoveryEffort = opts.reasoningEffort;
          }
          const txt = chunkFnsCode(idx);
          onTok?.(txt.length, txt);
          return { text: txt, finish: 'stop' };
        } finally {
          inFlight--;
        }
      };

      await agent.stageCode(id);
      assert.ok(maxInFlight <= 2 && maxInFlight >= 2, `Expected bounded concurrency of 2, got maxInFlight=${maxInFlight}`);
      assert.deepEqual(calls, [1, 2, 1, 1, 1], 'Only the failed chunk should be re-run sequentially');
      assert.equal(recoveryEffort, 'low', 'Sequential recovery must request reasoningEffort=low');
      assert.ok(fs.existsSync(path.join(dir, 'project.js')), 'project.js must be written after recovery');
      assert.equal(fs.existsSync(path.join(dir, 'code-chunks-cache.json')), false, 'Chunk cache must be cleaned after completion');
    }

    // 10b. Total failure preserves completed chunks in checkpoint cache & write_code fatal rail blocks same-turn retry
    {
      const { agent, id, dir, emitted } = makeTenSceneFixture(tmpRoot, 'proj-chunk-cache-resume');
      let failChunk2 = true;
      const calls = [0, 0, 0, 0, 0];
      agent._llm = async (_id, label, _messages, onTok, _kind, opts = {}) => {
        assert.equal(label, 'code');
        const idx = opts.chunkIndex;
        calls[idx]++;
        await new Promise(r => setTimeout(r, 15));
        if (idx === 2 && failChunk2) {
          throw new Error('Dịch vụ AI không phản hồi sau 2 lần thử (idle 150s).');
        }
        const txt = chunkFnsCode(idx);
        onTok?.(txt.length, txt);
        return { text: txt, finish: 'stop' };
      };

      await assert.rejects(agent.stageCode(id), /idle 150s/);
      assert.ok(emitted.some(e => e.type === 'stage' && e.stage === 'code' && e.status === 'error'),
        'stageCode failure must emit stage code error event');
      assert.equal(fs.existsSync(path.join(dir, 'project.js')), false, 'Partial progressive project.js must be removed');
      const cacheFile = path.join(dir, 'code-chunks-cache.json');
      assert.equal(fs.existsSync(cacheFile), true, 'Completed chunks must persist in code-chunks-cache.json on failure');
      const cachedJson = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      assert.deepEqual(Object.keys(cachedJson.parts).sort(), ['0', '1', '3', '4']);

      // Resume: only missing chunk 2 runs!
      calls.fill(0);
      failChunk2 = false;
      await agent.stageCode(id);
      assert.deepEqual(calls, [0, 0, 1, 0, 0], 'Resume run must reuse all 4 cached chunks and only run chunk 2');
      assert.ok(fs.existsSync(path.join(dir, 'project.js')));
      assert.equal(fs.existsSync(cacheFile), false);

      // Verify write_code fatal rail in buildTools
      const wcId = agent.create('Write code rail fixture', { duration: 15, language: 'vi', autoPilot: true });
      const wcDir = agent.dir(wcId);
      fs.writeFileSync(path.join(wcDir, 'storyboard.json'), JSON.stringify({ scenes: [{ name: 'S1', dur: 15, lines: [] }] }));
      fs.writeFileSync(path.join(wcDir, 'timeline.json'), JSON.stringify({ duration: 15, scenes: [{ index: 0, start: 0, dur: 15 }] }));
      fs.writeFileSync(path.join(wcDir, 'header.js'), 'const PROJECT = {};\n');
      let writeCodeCalls = 0;
      agent.stageCode = async () => {
        writeCodeCalls++;
        throw new Error('Dịch vụ AI không phản hồi sau 2 lần thử (idle 150s).');
      };
      const actions = [];
      const counts = {};
      let steps = 0;
      const tools = buildTools(agent, wcId, { counts, actions, maxSteps: 8, onStep: () => { steps++; }, getSteps: () => steps });
      const r1 = await tools.write_code.execute({}, {});
      assert.match(r1, /^LỖI:/);
      assert.match(r1, /Không tự động gọi lại write_code/);
      assert.equal(writeCodeCalls, 1);

      const r2 = await tools.write_code.execute({}, {});
      assert.match(r2, /^ĐÃ DỪNG:/, 'Second write_code call after fatal LỖI: in same turn must be blocked by rail');
      assert.equal(writeCodeCalls, 1);
    }

    // 10c. Multi-fence chunk preserves s3+s4 in 1 call, and missing-function rescue recovers omitted s6
    {
      const { agent, id, dir } = makeTenSceneFixture(tmpRoot, 'proj-chunk-multifence-rescue');
      const chunkCalls = [0, 0, 0, 0, 0];
      agent._llm = async (_id, label, messages, _onTok, _kind, opts = {}) => {
        assert.equal(label, 'code');
        const idx = opts.chunkIndex;
        chunkCalls[idx]++;
        if (idx === 1) {
          // Separate ```js``` block per scene (real-world deepseek output pattern)
          return {
            text: '```js\nfunction s3(t) { R.bg("#0F172A"); }\n```\n\n```js\nfunction s4(t) { R.bg("#1E293B"); }\n```',
            finish: 'stop',
          };
        }
        if (idx === 2) {
          const lastUser = messages.at(-1)?.content || '';
          if (lastUser.includes('VIẾT TIẾP NGAY TỪ KÝ TỰ TIẾP THEO')) {
            return { text: '}', finish: 'stop' };
          }
          if (lastUser.includes('thiếu định nghĩa hoàn chỉnh cho: s6')) {
            return { text: '```js\nfunction s6(t) { R.bg("#334155"); }\n```', finish: 'stop' };
          }
          return { text: '```js\nfunction s5(t) { R.bg("#0F172A"); }\n```', finish: 'stop' };
        }
        return { text: chunkFnsCode(idx), finish: 'stop' };
      };
      await agent.stageCode(id);
      const proj = fs.readFileSync(path.join(dir, 'project.js'), 'utf8');
      assert.equal(chunkCalls[1], 1, 'Multi-fence s3+s4 chunk must resolve cleanly in a single LLM call');
      assert.match(proj, /function s3\(/);
      assert.match(proj, /function s4\(/);
      assert.match(proj, /function s6\(/);
    }

    ok('Bounded parallel codegen, sequential chunk recovery, checkpoint cache reuse, & write_code rail verified');
  }

  console.log(`\nALL ${passed} STORYBOARD V4 COMPAT CHECKS PASSED.`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
