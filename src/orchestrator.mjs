/* Orchestrator: một turn = streamText (AI SDK v7) tự loop tool-calling qua 9router.
   Chữ ký v7 đã verify bằng scratch qua mock (scratch-m2*: Object.keys(result), res.modelId, onStepEnd).
   Spec: docs/archive/specs/2026-10-10-ai-sdk-orchestrator-design.md §3.3 */
import fs from 'node:fs';
import path from 'node:path';
import { streamText, isStepCount } from 'ai';
import { aiModel } from './ai.mjs';
import { resolveModelFor } from './llm.mjs';
import { buildTools, styleOptions, askWait, choicesFromText } from './ai-tools.mjs';
import { ORCHESTRATOR_SYSTEM, orchestratorPrompt, chatPrompt } from './prompts.mjs';
import { productionSummary } from './production.mjs';
import { readVisualAssets } from './representation.mjs';
import { readProjectDocuments, documentsContextBlock } from './documents.mjs';

export const MAX_STEPS = 20, MAX_CHAT_STEPS = 8;

/* Một lượt model KẾT THÚC BẰNG CÂU HỎI là ý định, không phải sự cố. Signal chọn deliberately thô:
   dấu `?` ở cuối text (chịu tối đa 3 ký tự không chữ, vì model hay đóng marker markdown sau dấu hỏi).
   Không ngửi nội dung ("Xin lỗi…", "mình chưa hiểu…") — câu xin lỗi KHÔNG phải câu hỏi và phải rơi
   xuống fallback như cũ; đó chính là control hai chiều mà check 'rác 3 lượt' đang giữ. */
export const looksLikeQuestion = t => /\?[^a-zA-Z0-9]{0,3}$/.test(String(t || '').trim());

// A production promise is not a completed chat answer. Keep ordinary questions/answers text-only.
export const promisesProduction = t => !looksLikeQuestion(t) && /(?:tôi|mình|chúng ta|i|we)\s+(?:(?:sẽ|đang|sắp|will|am|are)\s+)?(?:bắt đầu|khởi động|tiếp tục|dựng|tạo|render|xuất|sửa|start|build|create|render|export|continue|fix)\b/iu.test(String(t || ''));

const has = (d, f) => fs.existsSync(path.join(d, f));
const rj = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

const voiceDone = (agent, id) => { const sb = rj(path.join(agent.dir(id), 'storyboard.json')); return !!(sb && sb.scenes.every(s => s.lines.every(l => l.d > 0))); };

/** Tóm tắt artifact của project — orchestrator đọc để quyết bước tiếp. */
export function projectState(agent, id) {
  const d = agent.dir(id), m = rj(agent.metaPath(id)) || {};
  const sb = rj(path.join(d, 'storyboard.json'));
  const val = m.validation ? (m.validation.ok ? 'PASS' : `lỗi (${m.validation.errors.length})`) : 'chưa';
  const ren = productionSummary(agent.productionState(id));
  const assets = readVisualAssets(d).assets;
  const mediaNote = assets.length
    ? ` · Tư liệu ảnh/video (${assets.length}): ` + assets.slice(0, 8).map(a => `${a.id} [${a.kind}: ${a.file}, ${a.width || '?'}x${a.height || '?'}${a.duration ? `, ${a.duration}s` : ''}]`).join('; ')
    : '';
  const docs = readProjectDocuments(d).documents;
  const docsNote = docs.length
    ? ` · Tài liệu đính kèm (${docs.length}): ` + docs.slice(0, 6).map(doc => {
        const metaParts = [doc.format ? String(doc.format).toUpperCase() : null, doc.pages ? `${doc.pages} trang` : null, doc.wordCount ? `${doc.wordCount} từ` : null].filter(Boolean);
        return `${doc.name}${metaParts.length ? ` (${metaParts.join(', ')})` : ''}`;
      }).join('; ')
    : '';
  return `Kịch bản: ${sb ? sb.scenes.length + ' cảnh' : 'chưa'} · Giọng đọc: ${voiceDone(agent, id) ? 'đủ' : 'chưa'} · Timeline: ${has(d, 'timeline.json') && has(d, 'header.js') ? 'có' : 'chưa'} · Code: ${has(d, 'project.js') ? 'có' : 'chưa'} · Validate: ${val} · Render: ${ren}${mediaNote}${docsNote}`;
}

/** Pha pipeline đầu tiên còn thiếu; null = mọi artifact pipeline đã đủ. */
export function determineResume(agent, id) {
  const d = agent.dir(id), m = rj(agent.metaPath(id)) || {};
  if (!has(d, 'storyboard.json')) return 'storyboard';
  if (!voiceDone(agent, id)) return 'tts';
  if (!has(d, 'timeline.json') || !has(d, 'header.js') || !has(d, 'project.js')) return 'code';
  return m.validation?.ok ? null : 'code';
}

/* Dừng khi finish ĐÃ CHẠY và trả 'HOÀN TẤT' — không phải chỉ khi model gọi finish:
   hasToolCall('finish') sẽ dừng ngay cả khi finish gate trả 'CHƯA XONG...' → mất ngữ nghĩa
   "chưa xong thì model đọc tool-result và đổi hướng" của finish gate cũ (deviation từ plan, đã verify scratch-m2c). */
const finishOk = ({ steps }) => {
  const last = steps[steps.length - 1];
  return !!last?.toolResults?.some(tr => tr.toolName === 'finish' && String(tr.output).includes('HOÀN TẤT'));
};

/** Một turn streamText: SDK tự loop tool-calling, mỗi tool execute bọc rail (ai-tools.mjs).
    Text đi kèm tool-call chính là lời nói — onStepEnd chatSay; token stream qua onTextDelta.
    Ngoại lệ (18/10): bước nào vừa mở câu hỏi (`meta.awaiting`) thì lời dẫn của bước đó bị bỏ — in ra
    là agent tự trả lời hộ người dùng trước khi họ bấm. */
async function turn(agent, id, system, prompt, { maxSteps, from = '', allowTextEnd = false, askOk = false, editOwner = 'automatic', targetScene = null } = {}) {
  /* Lượt mới = hết chờ. Xoá meta.awaiting NGAY khi bắt đầu, để câu trả lời (chat/CLI) không để lại
     trạng thái treo nếu lượt này kết thúc bằng lỗi. */
  agent._cancel.delete(id);
  agent.saveMeta(id, { mode: 'agent', agent: { steps: 0, actions: [] }, status: 'running', awaiting: null });
  const counts = {}, actions = [], steps = { n: 0 };
  const tools = buildTools(agent, id, { counts, actions, getSteps: () => steps.n, maxSteps, editOwner, targetScene });
  const ac = new AbortController(); agent._abort.set(id, ac);
  const stop = () => {   // dừng cooperative tại ranh giới bước — giống nhánh cancel của loop cũ
    agent._cancel.delete(id);
    agent.chatSay(id, '⏹ Đã dừng theo yêu cầu.', 'status');
    agent.stage(id, 'agent', 'done', 'Đã dừng theo yêu cầu');
    const saved = agent.saveMeta(id, { status: agent.meta(id).validation?.ok ? 'ready' : 'needs_fix', error: null });
    return { ...saved, cancelled: true };
  };
  const said = { yes: false }; let chars = 0, lastTok = 0, thinkChars = 0, lastText = '', tokAcc = '';
  let stepThinking = '';
  try {
    let messages;
    let asked = false;   // kết quả của cả vòng attempt — khai báo ngoài for để nhánh trả lời đọc được
    const autoModel = (!agent.cfg.router?.chatModel && !agent.cfg.router?.model)
      ? await resolveModelFor(agent.cfg, 'chat').catch(() => null)
      : null;
    for (let attempt = 0; attempt < 2; attempt++) {
    const r = streamText({
      model: aiModel(agent.cfg, 'chat', autoModel), system, ...(messages ? { messages } : { prompt }), tools,
      stopWhen: [isStepCount(Math.max(1, maxSteps - steps.n)), finishOk, () => !!agent.meta(id).awaiting, () => agent.cancelled(id)],
      abortSignal: ac.signal,
      onChunk: ({ chunk }) => {
        if (chunk.type === 'start-step') {
          steps.n++;
          stepThinking = '';
        }
        if ((chunk.type === 'reasoning' || chunk.type === 'reasoning-delta') && (chunk.text || chunk.delta)) {
          const rt = chunk.text || chunk.delta;
          thinkChars += rt.length;
          stepThinking += rt;
          agent._emit({ id, type: 'thinking', stage: 'orchestrator', text: rt });
        }
        if (chunk.type === 'text-delta' && (chunk.text || chunk.delta)) {
          const d = chunk.text || chunk.delta;
          chars += d.length;
          tokAcc += d;
          if (chars - lastTok >= 20 || d.includes('\n')) {
            lastTok = chars;
            agent._emit({ id, type: 'tokens', stage: 'orchestrator', chars, delta: tokAcc, text: tokAcc });
            tokAcc = '';
          }
        }
      },
      /* Bước nào vừa MỞ câu hỏi (askWait trong build_video/ask_user chạy ngay trong bước đó) thì
         KHÔNG in lời dẫn của model: bản đo project 20261017-182336, bong bóng question kỹ thuật lúc
         18:23:55.680 và "Mình sẽ làm video khoảng 60 giây…" lúc 18:23:55.690 — 10 ms sau, người dùng
         chưa bấm gì mà đã thấy agent trả lời hộ và liệt kê kế hoạch theo ý nó. Câu hỏi là kết quả
         của bước đó, lời dẫn thì chưa có dữ kiện của đáp án ⇒ bỏ hẳn, không đẩy xuống cuối thread. */
      onStepEnd: ({ text, toolCalls }) => {
        if (tokAcc) {
          agent._emit({ id, type: 'tokens', stage: 'orchestrator', chars, delta: tokAcc, text: tokAcc });
          tokAcc = '';
        }
        const trimmed = String(text || '').trim();
        const curThink = stepThinking || undefined;
        stepThinking = '';
        delete agent._lastThinking;
        if (!trimmed) return;
        if (agent.meta(id).awaiting) return;
        const ranLongPipelineTool = Array.isArray(toolCalls) && toolCalls.some(tc => ['build_video', 'write_storyboard', 'write_code', 'revise_project', 'make_voice', 'build_timeline'].includes(tc?.toolName));
        if (ranLongPipelineTool && promisesProduction(trimmed)) {
          said.yes = true; lastText = trimmed;
          return;
        }
        said.yes = true; lastText = trimmed;
        agent.chatSay(id, trimmed, 'say', curThink);
      },
    });
    const res = await r.response;   // đợi hết turn
    /* audit trail như _llm cũ: check 'model:' đọc dump này — model điều phối vs model pha heavy */
    const uO = await r.totalUsage ?? null;
    agent.addCost(id, 'orchestrator', uO);
    fs.mkdirSync(path.join(agent.dir(id), 'llm'), { recursive: true });
    fs.writeFileSync(path.join(agent.dir(id), 'llm', `${Date.now()}-orchestrator.json`),
      JSON.stringify({ model: res.modelId ?? null, usage: uO, steps: steps.n, thinkChars, messages: [{ role: 'system', content: system }, ...(messages || [{ role: 'user', content: prompt }])] }, null, 2));
    /* Kết thúc bằng CÂU HỎI là một KẾT QUẢ hợp lệ, ở cả hai đường. Tính TRƯỚC nhịp `unfinished`:
       "Mình sẽ dựng nhé — bạn muốn video chiếu cho ai?" vừa hứa dựng vừa hỏi; để unfinished thắng thì
       harness mở thêm lượt và dựng thật khi câu hỏi chưa có trả lời (nạn nhân: build 20261013-203317,
       12 cảnh, 199.161 token cho một kịch bản không ai trả lời câu hỏi). */
    const produced = actions.some(a => a.ok && a.tool !== 'finish');
    asked = askOk && !agent.meta(id).awaiting && said.yes && !produced
      && !actions.some(a => a.tool === 'finish' && a.ok) && looksLikeQuestion(lastText);
    const unfinished = !asked && allowTextEnd && !agent.meta(id).awaiting
      && !actions.some(a => a.tool === 'finish' && a.ok) && promisesProduction(lastText);
    if (!unfinished || agent.cancelled(id)) break;
    if (attempt || steps.n >= maxSteps) throw new Error('Agent đã nói sẽ dựng nhưng chưa hoàn tất hành động. Đã thử tiếp tục một lần; video chưa hoàn thành.');
    agent.stage(id, 'agent', 'progress', 'Agent dừng trước khi làm xong; đang tiếp tục bước còn thiếu.');
    messages = [{ role: 'user', content: prompt }, ...res.messages, { role: 'user', content:
      'Lượt vừa rồi đã nói sẽ thực hiện nhưng chưa hoàn tất. Hãy gọi tool hành động phù hợp với yêu cầu và lịch sử ở trên, rồi tiếp tục tới finish. Nếu còn thiếu dữ kiện hoặc người dùng chỉ hỏi, hãy trả lời rõ hoặc hỏi một câu; không hứa bắt đầu rồi kết thúc bằng text. Không tự điền thông tin còn thiếu, không dựng lại các bước đã xong. Trạng thái thực tế: ' + projectState(agent, id) }];
    }
    if (agent.cancelled(id)) return stop();
    if (agent.meta(id).awaiting) {
      agent.chatAttachTools(id, actions);
      agent.stage(id, 'agent', 'ask', 'Dừng theo kết quả biên tập; chờ phản hồi trước bước tốn phí tiếp theo.');
      return agent.meta(id);
    }
    const ok = actions.some(a => a.tool === 'finish' && a.ok);
    /* lượt chat kết thúc bằng text (model chỉ trò chuyện, không gọi tool) là lượt HỢP LỆ —
       model thật làm vậy thường xuyên; coi là lỗi sẽ biến mọi câu trả lời thuần text thành thất bại */
    const answered = allowTextEnd && (said.yes || actions.length);
    /* ĐƯỜNG generate() TRƯỚC ĐÂY ném lỗi ở đây, và generate() bắt được là bulldozer xuống pipeline:
       model hỏi "video này chiếu cho ai, họ làm gì sau khi xem?" rồi harness dựng cả video KHÔNG CÓ
       CÂU TRẢ LỜI (build thật 20261013-203317: 12 cảnh, 199.161 token, +21,7 %, cuối cùng vẫn bị cổng
       xuất chặn). Hỏi là một kết quả hợp lệ ⇒ ghi câu hỏi vào meta.awaiting, đặt status chờ, DỪNG. */
    /* Câu hỏi hoặc-khác hay xuất hiện SAU khi model đã gọi tool (viết xong kịch bản rồi mới hỏi "rút
       gọn một câu hay giữ nguyên") — khi đó `asked` = false vì có `produced`, nên câu hỏi chỉ là một
       bong bóng 'say': không awaiting, không phương án, người dùng phải tự gõ. Chính cái đó được báo
       17/10 ("sao không có ô chọn như trước nữa"). Harness đọc HÌNH THỨC của câu hỏi (phương án in
       đậm hoặc trích ngoặc kép) và mở nút bấm; không ra hình thức nào thì giữ đường cũ. */
    const choices = askOk && !agent.meta(id).awaiting && looksLikeQuestion(lastText)
      && !actions.some(a => a.tool === 'finish' && a.ok) ? choicesFromText(lastText) : [];
    if (choices.length >= 2) return askWait(agent, id, lastText, { options: choices, reason: 'choice', steps: steps.n, actions });
    if (asked) return askWait(agent, id, lastText, { steps: steps.n, actions });
    if (!ok && !answered) throw new Error('Orchestrator kết thúc mà chưa hoàn tất');
    if (!ok && !said.yes) { agent.chatSay(id, 'Xong.', 'say'); delete agent._lastThinking; }
    agent.chatAttachTools(id, actions);
    const st = agent.meta(id).awaiting ? 'awaiting_input' : ok || agent.meta(id).validation?.ok || agent.meta(id).render ? 'ready' : has(agent.dir(id), 'storyboard.json') ? 'storyboard' : 'created';
    agent.saveMeta(id, { agent: { steps: steps.n, actions }, status: st });
    if (ok && has(agent.dir(id), 'project.js') && !agent.meta(id).render && !agent.meta(id).awaiting) {
      agent.stage(id, 'render_ready', 'done', 'Đã tạo xong các cảnh — mời bạn xem Preview và bấm nút Xuất MP4 để render.');
    }
    const hasSuccessfulProgress = actions.some(a => a.ok && ['revise_project', 'write_code', 'build_video', 'check_project'].includes(a.tool));
    const failedTurn = !ok && actions.some(a => !a.ok) && !hasSuccessfulProgress;
    agent.stage(id, 'agent', failedTurn ? 'error' : 'done', failedTurn
      ? `Chưa áp dụng được chỉnh sửa sau ${steps.n} bước (đã giữ nguyên bản cũ)`
      : `${ok ? 'Hoàn tất' : 'Kết thúc lượt'} sau ${steps.n} bước`);
    return agent.meta(id);
  } catch (e) {
    if (agent.cancelled(id) || ac.signal.aborted || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') return stop();
    throw e;
  } finally { agent._abort.delete(id); }
}

/** Vòng agent loop cho generate(): seed prompt điều phối rồi giao cho streamText tự loop tool. */
export async function runAgentLoop(agent, id, { from } = {}) {
  const m0 = agent.meta(id);
  const documentsContext = documentsContextBlock(agent.dir(id), { maxChars: 4500 });
  const prompt = orchestratorPrompt({ brief: m0.brief, language: m0.language, duration: m0.duration, state: projectState(agent, id), hint: from ? `Người dùng yêu cầu tiếp tục từ pha "${from}" — coi các pha trước đã xong.` : '', styles: styleOptions(agent, id), sharedDesign: m0.sharedDesign || null, documentsContext });
  return turn(agent, id, ORCHESTRATOR_SYSTEM, prompt, { maxSteps: MAX_STEPS, from, askOk: true });
}

/** Một lượt hội thoại: câu vừa nói + lịch sử chat làm seed, ngân sách 8 bước (thay vì 20). */
export async function runChatTurn(agent, id, message, { maxSteps = MAX_CHAT_STEPS, targetScene = null } = {}) {
  const m0 = agent.meta(id);
  const sb = targetScene ? JSON.parse(fs.readFileSync(path.join(agent.dir(id), 'storyboard.json'), 'utf8')) : null;
  const scene = targetScene ? sb?.scenes?.[targetScene.index] : null;
  if (targetScene && (!scene || !/^[a-f0-9]{64}$/.test(targetScene.hash || ''))) throw Object.assign(new Error('Cảnh được chọn không còn hợp lệ; hãy chọn lại.'), { status: 409 });
  const scope = scene ? `Chỉ áp dụng yêu cầu hiện tại cho Cảnh ${targetScene.index + 1} (${scene.name}). Hình ảnh hiện tại: ${scene.visual}. Không sửa các cảnh khác. Nếu yêu cầu cần đổi toàn video, hỏi người dùng trước.` : '';
  const documentsContext = documentsContextBlock(agent.dir(id), { maxChars: 4500 });
  const prompt = chatPrompt({ message, history: agent.chatTranscript(id), brief: m0.brief, language: m0.language, duration: m0.duration, format: m0.format, state: projectState(agent, id), styles: styleOptions(agent, id), scope, sharedDesign: m0.sharedDesign || null, documentsContext });
  return turn(agent, id, ORCHESTRATOR_SYSTEM, prompt, { maxSteps, allowTextEnd: true, askOk: true, editOwner: 'userEdit', targetScene });
}
