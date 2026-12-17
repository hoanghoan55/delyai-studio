import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig, ROOT } from '../src/config.mjs';
const cfg = loadConfig(); cfg.router = { ...cfg.router, callTimeoutMs: 300000 };
cfg.qa = { ...cfg.qa, python: process.env.PHASE_D_PYTHON || cfg.qa.python };
const file = path.join(ROOT, 'bench/phase-d-real.json'), ledger = JSON.parse(fs.readFileSync(file));
const save = () => fs.writeFileSync(file, JSON.stringify(ledger, null, 2));
for (const row of ledger.cases) {
  const trace = { started: new Date().toISOString(), calls: [], changes: [] }; (row.followups ||= []).push(trace);
  const agent = new Agent(cfg, { log: console.log }); const dir = agent.dir(row.id), baseline = agent.meta(row.id).cost || { into: 0, out: 0 };
  const invoke = agent._llm.bind(agent); let count = 0;
  agent._llm = async (...args) => {
    const cost = agent.meta(row.id).cost || {};
    if (++count > 14 || (cost.into || 0) + (cost.out || 0) >= 400000) throw new Error('Phase D followup budget reached');
    const call = { label: args[1], started: new Date().toISOString() }; trace.calls.push(call); save(); const start = Date.now();
    try { const r = await invoke(...args); Object.assign(call, { model: r.model, usage: r.usage }); return r; }
    catch (e) { call.error = e.message; throw e; }
    finally { call.seconds = (Date.now() - start) / 1000; save(); }
  };
  const start = Date.now();
  try {
    if (row.source.includes('quang-cao')) {
      let body = agent.currentBody(row.id);
      const begin = body.indexOf('  // ---- typography: shop name as quiet invitation');
      const end = body.indexOf('\n}', begin); if (begin < 0 || end < 0) throw new Error('Café typography guard mismatch');
      body = body.slice(0, begin) + body.slice(end);
      body = body.replace('const local = t - SS[1];', 'const local = t;')
        .replace('const nameSize = Math.min(W*0.056, H*0.115);', "const nameSize = fit('The Morning Cup', H*.09, W*.37, 900);")
        .replace('const addrSize = Math.min(W*0.026, H*0.052);', "const addrSize = fit('25 Lý Tự Trọng, Q.1', H*.044, W*.37, 500);");
      // Give the shop name a clear paper surface; keep geometry and semantic clock.
      body = body.replace("const baseX = W*0.56;", "const baseX = W*.57;\n  if(nameP>.001){ctx.save();ctx.globalAlpha=nameP*.94;ctx.fillStyle=PAPER;ctx.fillRect(W*.54,H*.31,W*.43,H*.34);ctx.restore();}");
      agent._writeProject(row.id, body, 'Phase D observed local-clock and typography fix'); trace.changes.push('local t; remove scene-1 overlay; fit ending labels');
      const valid = await agent.stageValidate(row.id, { repairs: 0 }); if (!valid.ok) throw new Error(valid.errors.join('; '));
      await agent.stageReview(row.id);
    } else {
      await agent.stageTimingReview(row.id); trace.changes.push('measured lead/tail reduction; no TTS content change');
      agent.saveMeta(row.id, { awaiting: null, error: null });
      await agent.stageCode(row.id); const valid = await agent.stageValidate(row.id, { repairs: 3, lawRound: true });
      if (!valid.ok) throw new Error(valid.errors.join('; ')); await agent.stageReview(row.id);
    }
    trace.productionBeforeExport = agent.productionState(row.id);
    trace.render = await agent.render(row.id, { width: 1280, height: 720, fps: 30, samples: 1 }); trace.state = 'rendered';
  } catch (e) { trace.state = 'failed'; trace.error = e.message; }
  trace.seconds = (Date.now() - start) / 1000; trace.finished = new Date().toISOString(); trace.cost = agent.meta(row.id).cost;
  trace.addedTokens = (trace.cost?.into || 0) + (trace.cost?.out || 0) - baseline.into - baseline.out;
  trace.production = agent.productionState(row.id); save(); console.log(JSON.stringify({ id: row.id, state: trace.state, seconds: trace.seconds, error: trace.error }));
}
