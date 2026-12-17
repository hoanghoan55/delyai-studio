#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent } from '../src/agent.mjs';
import { listModels, chat, resolveModel } from '../src/llm.mjs';
import * as tts from '../src/tts.mjs';
import { validateProject } from '../src/validate.mjs';
import { renderAudioOnly } from '../src/render.mjs';
import { runChatTurn } from '../src/orchestrator.mjs';
import { launchBrowser } from '../src/browser.mjs';
import { spawnSync } from 'node:child_process';

const HELP = `motion-agent — prompt → kịch bản → TTS → motion graphics + SFX + nhạc → MP4

Dùng:
  motion-agent make "<yêu cầu>" [--duration 30] [--lang vi] [--title ...] [--render] [--size 1920x1080]
      (thiếu một trong ba mảnh ghép — chủ đề / người xem / mục đích — model sẽ HỎI lại và make dừng, chưa tốn tiền dựng)
  motion-agent chat <id> "<trả lời>"                          trả lời câu hỏi / nói tiếp với project, rồi dựng
  motion-agent edit <id> "<yêu cầu chỉnh sửa>" [--render]
  motion-agent rebuild <id> [--resume | --from tts|code] [--render]   --resume: tự nối theo artefact đã có trên đĩa (rẻ nhất), --from: dựng lại từ một pha
  motion-agent render <id | file.js> [--size 1920x1080] [--fps 60] [--samples 4] [--shutter 0.5] [--crf 18] [--png] [--no-loudnorm] [--force]
  motion-agent check <id | file.js>                        kiểm tra cú pháp + vẽ thử + chạy thử nhạc
  motion-agent audio <id> [--mute-music] [--mute-vo]       chỉ render mix.wav và đo độ to
  motion-agent serve [--port 3210]                         mở giao diện web (chat + xem trước + xuất MP4)
  motion-agent list | rm <id>… | models | voices | doctor

Cấu hình trong .env (xem .env.example). Tuỳ chọn chung: --model <id>  (ghi đè LLM_MODEL).`;

function parse(argv) {
  const a = { _: [], f: {} };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x.startsWith('--')) { const k = x.slice(2), nxt = argv[i + 1]; if (nxt === undefined || nxt.startsWith('--')) a.f[k] = true; else { a.f[k] = nxt; i++; } }
    else a._.push(x);
  }
  return a;
}
const size = (s = '1920x1080') => { const m = /^(\d{3,4})x(\d{3,4})$/.exec(s); if (!m) throw new Error('--size phải dạng 1920x1080'); return { width: +m[1], height: +m[2] }; };
const ok = s => console.log('\x1b[32m✔\x1b[0m ' + s), bad = s => console.log('\x1b[31m✘\x1b[0m ' + s), info = s => console.log('  ' + s);

async function main() {
  const { _: [cmd, ...rest], f } = parse(process.argv.slice(2));
  if (!cmd || cmd === 'help' || f.help) return console.log(HELP);
  const cfg = loadConfig(); if (f.model) cfg.router.model = String(f.model);
  const agent = new Agent(cfg, { log: m => console.log('  ' + m) });
  const resolveId = x => {
    if (x && fs.existsSync(x) && x.endsWith('.js')) { const id = agent.ingest(x); console.log(`Nhập ${x} → projects/${id}`); return id; }
    if (!x || !fs.existsSync(agent.metaPath(x))) throw new Error(`Không thấy project "${x}" — chạy "motion-agent list"`); return x;
  };
  const doRender = async id => {
    const dims = f.size ? size(f.size) : {};
    /* --force là lời của NGƯỜI DÙNG rằng chấp nhận video còn lỗi bố cục; Agent.render là cổng một nguồn
       nên CLI không tự ý đặt. Trôi thời lượng thì force cũng không vượt được (lỗi nội dung). */
    let last = -1; const r = await agent.render(id, { ...dims, force: !!f.force, fps: f.fps ? +f.fps : undefined, crf: f.crf ? +f.crf : 18, png: !!f.png, samples: f.samples ? +f.samples : 1, shutter: f.shutter != null ? +f.shutter : .5, loudnorm: !f['no-loudnorm'],
      onProgress: p => {
        const pct = Number.isFinite(p.pct) ? p.pct : 0;
        const pc = Math.floor(pct * 10);
        if (pc !== last) {
          last = pc;
          const etaTxt = Number.isFinite(p.eta) ? `còn ~${p.eta.toFixed(0)}s` : (p.message || 'đang xử lý…');
          process.stdout.write(`\r  render ${(pct * 100).toFixed(0)}%  ${etaTxt}   `);
        }
      } });
    process.stdout.write('\n'); console.log(`\n🎬 ${r.out}\n   ${r.width}×${r.height} @${r.fps}fps · ${r.seconds}s · ${(r.size / 1e6).toFixed(1)} MB · ${r.finalLoudness ? r.finalLoudness.lufs + ' LUFS' : ''}`);
    if (r.errors?.length) console.log('   console:', r.errors.slice(0, 3).join(' | ')); return r;
  };
  const summary = (id, rep) => {
    console.log(`\nProject: projects/${id}`); console.log(rep.ok ? '✔ Hợp lệ' : `✘ Còn ${rep.errors.length} lỗi:\n  - ${rep.errors.join('\n  - ')}`);
    rep.warns?.forEach(w => console.log('  ⚠ ' + w)); console.log(`Xem trước: projects/${id}/preview.jpg`);
  };

  switch (cmd) {
    case 'make': {
      const brief = rest.join(' ').trim(); if (!brief) throw new Error('Thiếu yêu cầu. Ví dụ: motion-agent make "Video 30 giây giới thiệu app học tiếng Anh"');
      const id = agent.create(brief, { duration: +f.duration || 30, language: String(f.lang || cfg.tts.language), title: f.title && String(f.title), format: f.format && String(f.format) });
      console.log(`Project: ${id}`); if (f.lang) cfg.tts.language = String(f.lang);
      await agent.generate(id); const m = agent.meta(id);
      /* Lượt hỏi là KẾT QUẢ, không phải lỗi. Không in ra thì người dùng CLI chỉ thấy một project rỗng —
         trong khi chính câu hỏi đó đã bị vứt suốt một build 199k token (đo 13/10, 20261013-203317). */
      if (m.awaiting) { console.log(`\n❓ Model hỏi trước khi dựng:\n   ${m.awaiting.question}\n   Trả lời: motion-agent chat ${id} "<nội dung>"`); break; }
      const rep = m.validation; summary(id, rep);
      if (f.render) { if (!rep.ok) console.log('Bỏ qua render vì project còn lỗi.'); else await doRender(id); } else console.log(`Xuất video: motion-agent render ${id}`);
      break;
    }
    case 'chat': {
      const id = resolveId(rest[0]); const text = rest.slice(1).join(' ').trim();
      if (!text) throw new Error('Thiếu nội dung. Ví dụ: motion-agent chat <id> "mục đích là để họ tự quyết định có lắp hay không"');
      console.log(`Project: ${id}\nBạn: ${text}`);
      await runChatTurn(agent, id, text); const m = agent.meta(id);
      const last = (m.chat || []).filter(x => x.role === 'agent').pop();
      console.log('\nAgent: ' + (last ? last.text : '(model không nói gì)'));
      if (m.awaiting) console.log(`\n❓ Còn hỏi tiếp:\n   ${m.awaiting.question}\n   Trả lời: motion-agent chat ${id} "<nội dung>"`);
      else if (m.validation) console.log(m.validation.ok ? '✔ Project hợp lệ' : `✘ Còn ${m.validation.errors.length} lỗi`);
      break;
    }
    case 'edit': {
      const id = resolveId(rest[0]), ins = rest.slice(1).join(' ').trim(); if (!ins) throw new Error('Thiếu yêu cầu chỉnh sửa');
      const rep = await agent.edit(id, ins); summary(id, rep); if (f.render && rep.ok) await doRender(id); break;
    }
    case 'rebuild': {
      const id = resolveId(rest[0]);
      /* --resume = nối theo ARTEFACT (resumeFrom), người dùng không cần biết project chết ở pha nào và
         pipeline có mấy bước. Điểm nối được in TRƯỚC khi chạy vì nó quyết định số tiền sắp đốt:
         'validate' là bỏ qua TTS + codegen, 'storyboard' là dựng lại tất cả. */
      if (f.resume) {
        const from = agent.resumeFrom(id);
        console.log('Nối từ: ' + from);
        await agent.generatePipeline(id, { from });
        summary(id, agent.meta(id).validation); if (f.render) await doRender(id); break;
      }
      await agent.generate(id, { from: f.from === 'code' ? 'code' : 'tts' }); summary(id, agent.meta(id).validation); if (f.render) await doRender(id); break;
    }
    case 'rm': {
      if (!rest.length) return console.log('rm cần id. Xem: motion-agent list');
      for (const raw of rest) {
        const id = resolveId(raw);
        agent.remove(id);
        console.log('Đã xóa ' + id);
      }
      break;
    }
    case 'render': { const id = resolveId(rest[0]); await doRender(id); break; }
    case 'check': { const id = resolveId(rest[0]); summary(id, await agent.stageValidate(id, { repairs: 0, lawRound: false })); break; }
    case 'audio': {
      const id = resolveId(rest[0]); const r = await renderAudioOnly(cfg, id, { mute: { music: !!f['mute-music'], vo: !!f['mute-vo'] }, noTimeline: !!agent.meta(id).standalone });
      console.log(`${r.file}\n${r.loudness ? `${r.loudness.lufs} LUFS · peak ${r.loudness.peak} dBFS` : ''} · ${r.events} sự kiện nhạc/SFX`); if (r.issues?.length) console.log('⚠ ' + r.issues.join('; ')); break;
    }
    case 'serve': {
      process.on('unhandledRejection', err => console.error('[server] unhandledRejection:', err?.stack || err));
      process.on('uncaughtException', err => console.error('[server] uncaughtException:', err?.stack || err));
      const { startServer } = await import('../src/server.mjs');
      if (f.port) cfg.port = +f.port;
      await startServer(cfg);
      break;
    }
    case 'list': agent.list().forEach(m => console.log(`${m.id.padEnd(48)} ${(m.status || '').padEnd(10)} ${m.title || m.brief?.slice(0, 40) || ''}`)); break;
    case 'models': { const ms = await listModels(cfg); ms.forEach(m => console.log(`${m.id}${m.owned_by ? '  (' + m.owned_by + ')' : ''}`)); console.log(`\nSẽ dùng: ${await resolveModel(cfg)}  (đặt LLM_MODEL trong .env để chọn model khác)`); break; }
    case 'voices': { const vs = await tts.listVoices(cfg); if (!vs.length) console.log('Thư viện giọng trống — sẽ tự tạo giọng bằng voice-design khi chạy make.'); vs.forEach(v => console.log(`${v.voice_id}  ${v.name || ''}  ${v.description || ''}`)); break; }
    case 'doctor': {
      console.log('Kiểm tra môi trường…\n'); let fail = 0; const step = async (name, fn) => { try { ok(`${name}: ${await fn()}`); } catch (e) { fail++; bad(`${name}: ${e.message}`); } };
      await step('Node', () => { if (+process.versions.node.split('.')[0] < 20) throw new Error('cần Node ≥ 20'); return process.version; });
      await step('ffmpeg', () => { const r = spawnSync(cfg.ffmpeg, ['-version'], { windowsHide: true }); if (r.error) throw new Error('không tìm thấy ffmpeg'); return String(r.stdout).split('\n')[0]; });
      await step('Chromium (playwright)', async () => { const b = await launchBrowser(cfg); const v = b.version(); await b.close(); return v; });
      await step('Font', () => { const fs2 = path.join(cfg.root, 'assets', 'fonts', 'fonts.json'); const k = fs.existsSync(fs2) ? Object.keys(JSON.parse(fs.readFileSync(fs2, 'utf8'))) : []; if (!k.length) throw new Error('chưa có font — chạy: npm run fonts'); return k.join(', '); });
      console.log(`\n9router: ${cfg.router.url}  (key ${cfg.router.key ? 'có' : 'THIẾU'})`);
      let model; await step('Danh sách model', async () => { const ms = await listModels(cfg); model = cfg.router.model || (await resolveModel(cfg)); return `${ms.length} model, sẽ dùng "${model}"`; });
      if (model) await step('Chat thử', async () => { const r = await chat(cfg, { model, stream: true, maxTokens: 20, messages: [{ role: 'user', content: 'Trả lời đúng một từ: OK' }] }); return `"${r.text.trim().slice(0, 30)}"`; });
      console.log(`\nTTS: ${cfg.tts.url}  (key ${cfg.tts.key ? 'có' : 'THIẾU'}) · provider=${tts.wireOf(cfg)}${cfg.ttsProviders ? ' · có ' + Object.keys(cfg.ttsProviders).length + ' nhóm trong registry' : ''}`);
      await step('Sức khoẻ TTS', async () => { const h = await tts.health(cfg); if (!h) throw new Error('/health không phản hồi — nếu định dùng VieNeu local thì chạy "npm run tts:vieneu" rồi thử lại (adapter lắng nghe ở 127.0.0.1:8123)'); return JSON.stringify(h).slice(0, 80); });
      let voice; await step('Giọng đọc', async () => { voice = await tts.ensureVoice(cfg); return voice; });
      if (voice) await step('Đọc thử', async () => { const { wav } = await tts.synthesize(cfg, voice, 'Xin chào, đây là bản thử giọng đọc.'); return `${(wav.length / 1024).toFixed(0)} KB audio`; });
      console.log(fail ? `\n${fail} mục lỗi — sửa theo thông báo ở trên.` : '\nMọi thứ sẵn sàng: motion-agent make "..."'); process.exitCode = fail ? 1 : 0; break;
    }
    default: console.log(`Lệnh không hợp lệ: ${cmd}\n\n${HELP}`); process.exitCode = 1;
  }
}
main().catch(e => { console.error('\n\x1b[31mLỗi:\x1b[0m ' + e.message); process.exitCode = 1; });
