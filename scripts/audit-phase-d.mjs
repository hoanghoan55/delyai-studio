import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig, ROOT } from '../src/config.mjs';

// Real services only. No mock imports or env rewriting; originals remain unchanged.
const cfg = loadConfig(); cfg.router = { ...cfg.router, callTimeoutMs: Math.min(cfg.router.callTimeoutMs || Infinity, 300000) };
const ledgerFile = path.join(ROOT, 'bench', 'phase-d-real.json');
const sources = ['20261014-212645-tao-video-quang-cao-15-giay-cho-mot-quan', '20261014-211017-tao-video-video-60-giay-giai-thich-wi-fi'];
const ledger = { started: new Date().toISOString(), realServices: true, listening: 'unreviewed: no direct audio listening channel', price: 'unavailable; token usage only', cases: [] };
const save = () => { fs.mkdirSync(path.dirname(ledgerFile), { recursive: true }); fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2)); };
for (const source of sources) {
  const oldDir = path.join(cfg.projectsDir, source), old = JSON.parse(fs.readFileSync(path.join(oldDir, 'meta.json')));
  const row = { source, started: new Date().toISOString(), calls: [], stages: [], tts: { completed: 0, cached: 0 }, state: 'running' }; ledger.cases.push(row);
  const agent = new Agent(cfg, { log: m => { if (!/Gọi 9router/.test(m)) console.log(m); }, emit: ev => {
    if (ev.type === 'stage' && ['start', 'done', 'error'].includes(ev.status)) { row.stages.push({ stage: ev.stage, status: ev.status, at: new Date().toISOString() }); save(); }
    if (ev.stage === 'voice' && ev.status === 'progress' && /Cụm lời/.test(ev.message || '')) { row.tts.completed++; if (/cache/.test(ev.message)) row.tts.cached++; }
  } });
  const id = agent.create(old.brief, { duration: old.duration, language: old.language, format: old.format, title: `D real — ${old.title}`, tts: old.tts }); row.id = id;
  const dir = agent.dir(id);
  for (const name of ['storyboard.json', 'narrative.json', 'story-review.json', 'production-kit.json']) if (fs.existsSync(path.join(oldDir, name))) fs.copyFileSync(path.join(oldDir, name), path.join(dir, name));
  agent.saveMeta(id, { chat: old.chat || [], phaseD: { source, real: true }, title: `D real — ${old.title}` });
  const llm = agent._llm.bind(agent); let calls = 0;
  agent._llm = async (...args) => {
    const m = agent.meta(id), spent = (m.cost?.into || 0) + (m.cost?.out || 0);
    if (++calls > 14 || spent >= 400000) throw new Error('Phase D safety bound: 14 calls / 400k reported tokens per case');
    const call = { label: args[1], started: new Date().toISOString() }; row.calls.push(call); save(); const t = Date.now();
    try { const r = await llm(...args); Object.assign(call, { model: r.model, usage: r.usage, finish: r.finish }); return r; }
    catch (e) { call.error = e.message; throw e; }
    finally { call.seconds = (Date.now() - t) / 1000; save(); }
  };
  save(); const began = Date.now();
  try {
    await agent.generatePipeline(id, { from: 'tts' });
    const m = agent.meta(id); row.production = m.production; row.awaiting = m.awaiting; row.cost = m.cost;
    if (m.validation?.ok && !m.awaiting) { row.render = await agent.render(id, { width: 1280, height: 720, fps: 30, samples: 1 }); row.state = 'rendered'; }
    else row.state = m.awaiting ? 'needs_review' : 'technical_fail';
  } catch (e) { row.state = 'error'; row.error = e.message; }
  row.seconds = (Date.now() - began) / 1000; row.finished = new Date().toISOString(); row.cost = agent.meta(id).cost; save();
  console.log(JSON.stringify({ id, state: row.state, seconds: row.seconds, cost: row.cost, awaiting: row.awaiting?.question }));
}
ledger.finished = new Date().toISOString(); save();
