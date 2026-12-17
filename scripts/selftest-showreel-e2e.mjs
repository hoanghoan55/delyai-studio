#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { ingestProjectMedia } from '../src/research.mjs';
import { staticCheck } from '../src/validate.mjs';

const png1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'showreel-e2e-'));
try {
  for (const k of ['R2_ACCOUNT_ID', 'R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'TELEGRAM_BOT_TOKEN', 'RESEND_API_KEY']) {
    delete process.env[k];
  }
  const cfg = { ...loadConfig(), projectsDir: tmpDir };
  const agent = new Agent(cfg);

  for (const duration of [15, 30]) {
    for (const format of ['youtube', 'tiktok']) {
      for (const withMedia of [false, true]) {
        const id = agent.create(`Showreel ${duration}s ${format}`, { duration, format, noTts: true });
        if (withMedia) {
          ingestProjectMedia(agent.dir(id), [{ name: 'product-screen.png', role: 'screenshot', width: 1280, height: 800, buffer: png1x1 }]);
        }
        const res = await agent.stageReelBuild(id, {
          callLlm: async () => ({ text: '{}' }), // deterministic fallback path
        });
        assert.equal(res.timeline.duration, duration);
        assert.equal(res.timeline.bpm, 128);
        assert.equal(res.plan.bars, duration === 15 ? 8 : 16);
        const prodCount = res.plan.blocks.filter(b => b.skill === 'productHero' || b.skill === 'productFlow').length;
        if (withMedia) assert.ok(prodCount >= 1 && prodCount <= 2, `Expected 1..2 product blocks with media, got ${prodCount}`);
        else assert.equal(prodCount, 0, 'Expected 0 product blocks without media');
        const projectJs = fs.readFileSync(path.join(agent.dir(id), 'project.js'), 'utf8');
        assert.ok(projectJs.includes('function customScene1(ctx,st,V,R)'), 'project.js must include per-scene custom animation functions');
        assert.ok(projectJs.includes('customDraw:customScene1'), 'project.js must wire customScene1 into drawReelBlock');
        assert.deepEqual(staticCheck(projectJs), []);
      }
    }
  }

  // Verify AI custom scene codegen from scratch WITHOUT forcing st.renderSkill()
  const idCustom = agent.create('Showreel AI Custom Code 15s', { duration: 15, format: 'youtube', noTts: true });
  const customRes = await agent.stageReelBuild(idCustom, {
    callLlm: async () => ({ text: '{}' }),
    callCodeLlm: async () => ({
      text: [
        '```javascript',
        'function customScene1(ctx, st, V, R) {',
        '  const r = st.S * (0.2 + 0.15 * st.easeOutExpo(st.p)) * (1 + 0.05 * st.kick);',
        '  ctx.strokeStyle = st.withAlpha(st.accentHex, 0.45);',
        '  ctx.lineWidth = 3;',
        '  ctx.beginPath(); ctx.arc(st.cx, st.cy, r, 0, Math.PI * 2); ctx.stroke();',
        '  st.fitFont(st.block.text || "CUSTOM", st.S * 0.11, st.W * 0.8, 700, true);',
        '  ctx.fillStyle = st.inkHex; ctx.textAlign = "center"; ctx.textBaseline = "middle";',
        '  ctx.fillText(st.block.text || "CUSTOM", st.cx, st.cy);',
        '}',
        '```',
      ].join('\n'),
    }),
  });
  assert.equal(customRes.codeSource, 'llm');
  const customProjJs = fs.readFileSync(path.join(agent.dir(idCustom), 'project.js'), 'utf8');
  assert.ok(customProjJs.includes('st.fitFont(st.block.text || "CUSTOM"'));
  assert.ok(!/function customScene1[\s\S]*?st\.renderSkill/.test(customProjJs.split('function customScene2')[0]), 'customScene1 must NOT have st.renderSkill() injected over AI custom code');
  assert.deepEqual(staticCheck(customProjJs), []);

  console.log('✔ selftest-showreel-e2e passed (8 configurations + AI custom codegen verified)');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
