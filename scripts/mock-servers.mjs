#!/usr/bin/env node
/* Server giả để chạy thử pipeline khi chưa/không kết nối được 9router + TTS thật.
     node scripts/mock-servers.mjs            → 9router giả :20128, TTS giả :8080, STT giả :8081
   Biến môi trường: MOCK_KEY (mặc định sk-mock), MOCK_TTS_KEY (mặc định tts-mock), MOCK_BREAK=1 (lần sinh code đầu cố ý có lỗi → thử vòng tự sửa)
   Chạy pipeline với: NINEROUTER_URL=http://127.0.0.1:20128 NINEROUTER_KEY=sk-mock TTS_URL=http://127.0.0.1:8080 TTS_KEY=tts-mock
   Bật đồng hồ vần giả: DEEPGRAM_URL=http://127.0.0.1:8081 DEEPGRAM_KEY=stt-mock (POST /v1/listen,
   trả đúng hình Deepgram và CỐ Ý rơi vần đầu câu — lỗi thật của nova-2/vi, để test alignSyllables) */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { encodeWav, parseWav, processVoice } from '../src/wav.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = fs.readFileSync(path.join(ROOT, 'examples', 'claude_intro_project.js'), 'utf8');
const KEY = process.env.MOCK_KEY || 'sk-mock', TKEY = process.env.MOCK_TTS_KEY || 'tts-mock';
const VO = JSON.parse(/const VO=(\[.*\]);/.exec(EXAMPLE)[1]), SS = JSON.parse(/const SS=(\[.*?\]);/.exec(EXAMPLE)[1]);
const BARS = [2, 3, 3, 3, 3, 2], NAMES = ['Xin chào', 'Trò chuyện', 'Viết · Phân tích · Lập trình', 'Hữu ích · Trung thực · An toàn', 'Mọi nơi bạn cần', 'Finale'];
const GROUPS = [[0, 1], [2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12, 13], [14]];
const VISUALS = ['Nền tối, chữ CLAUDE rơi vào từng chữ, tia sao cam, vòng sóng lan.', 'Nền tím: bong bóng chat người dùng và trả lời gõ từng chữ, các chip chủ đề.', 'Nền kem: ba thẻ Viết lách / Phân tích / Lập trình với hoạt ảnh riêng.', 'Nền tối: ba vòng tiến độ với icon tick, cán cân, khiên.', 'Nền cam sọc chéo: bốn thẻ thiết bị Web, Điện thoại, Máy tính, API.', 'Nền tối: hạt hội tụ, CLAUDE phóng to, pill claude.ai.'];
let breakNext = !!process.env.MOCK_BREAK;
let patchBreakUsed = false;
let patchMissUsed = false;
let proseUsed = false;
let callSeq = 0;

/* Bảng màu mẫu cũ (giờ là "bộ màu dễ trùng" để test cổng đa dạng). 7 bộ KHÔNG chia sẻ mã nào với nó:
   selftest dựng hàng loạt project liên tiếp, cửa sổ so sánh là 3 project gần nhất nên xoay 7 là đủ
   để cổng trùng màu chỉ fires khi test cố tình kích hoạt (MOCK_PALETTE=clash). */
const PAL_DEFAULT = { ink: '#14101F', paper: '#F4EBDD', accent1: '#FF7F57', accent2: '#7A5CFF', accent3: '#37E0B0' };
const PALETTES = [
  { ink: '#0B2F4A', paper: '#F2FFF9', accent1: '#00C48C', accent2: '#FFD166', accent3: '#EF476F' },
  { ink: '#2B1B45', paper: '#FFF3E4', accent1: '#F95738', accent2: '#1EE5B5', accent3: '#FFC94D' },
  { ink: '#10231F', paper: '#EAF6E6', accent1: '#8AC926', accent2: '#1982C4', accent3: '#FFCA3A' },
  { ink: '#3A0CA3', paper: '#F7F0FF', accent1: '#F72585', accent2: '#4CC9F0', accent3: '#FFD60A' },
  { ink: '#22223B', paper: '#FFF8E7', accent1: '#F2A365', accent2: '#C73E1D', accent3: '#5E648C' },
  { ink: '#04133A', paper: '#E7F0FF', accent1: '#00A6FB', accent2: '#FF7B54', accent3: '#FFCD9B' },
  { ink: '#1A1A1A', paper: '#F5F5F5', accent1: '#D90429', accent2: '#2B2D42', accent3: '#EDF2F4' },
];
let sbCalls = 0;
const PAL_FRESH = { ink: '#301934', paper: '#FFF6D3', accent1: '#7B2CBF', accent2: '#F77F00', accent3: '#00AFB9' };
/* nhãn phong cách xoay vòng — phải là id CÓ THẬT trong src/styles.mjs, nếu không normalizeStoryboard
   sẽ bác bỏ và check "style chảy tới codegen" đỏ. */
const STYLE_ROT = ['neo_brutalist', 'blueprint', 'editorial_type', 'split_compare', 'minimal_data', 'retro_terminal'];

/* Kịch bản giả theo ĐỀ BÀI (không theo biến env toàn cục) để check chạy song song không đè nhau:
   brief chứa MOCK-MAU-CU → cố tình trả bộ màu mẫu (khớp cổng trùng màu);
   lượt hỏi lại của cổng (paletteReprompt) → trả bộ màu mới. */
function storyboard(promptText = '') {
  const re = /Bảng màu vừa trả TRÙNG|Kiểm tra bảng màu có hợp brief/.test(promptText);
  /* selftest điều khiển đầu ra mock bằng KHOÁ TRONG BRIEF, không dùng biến môi trường:
     env là toàn cục trong khi các check chạy song song nên chúng đọc lẫn nhau.
       style=<nhãn> → chốt style_id;  pal=<n> → chốt bảng màu theo chỉ số.
     Lời hỏi lại (paletteReprompt/styleReprompt) không chứa hai khoá này nên vẫn xoay vòng như cũ.
     Khối "PHONG CÁCH ĐÃ CHỐT" (pin từ hội thoại) thắng mọi khoá khác: đó đúng nghĩa của pin. */
  const wStyle = /style=(\w+)/.exec(promptText), wPal = /pal=(\w+)/.exec(promptText);
  const wPin = /PHONG CÁCH ĐÃ CHỐT: `([a-z_]+)`|Hướng người dùng đã chọn: ([^;\n]+)|Giữ style_id="([^"]+)"/.exec(promptText);
  if(wPin) wPin[1] = wPin[1] || wPin[2] || wPin[3];
  /* Brief chứa NOPIN → mock CÃI pin, để selftest đi được đường "hỏi lại đúng một lần + khoá nhãn".
     Lời hỏi lại (stylePinReprompt) không chứa khoá này nên lượt sau mock lại thuận theo pin. */
  const ignorePin = /NOPIN/.test(promptText);
  const palette = re ? PAL_FRESH : (wPal ? PALETTES[(+wPal[1] || 0) % PALETTES.length]
    : (/MOCK-MAU-CU/.test(promptText) ? PAL_DEFAULT : PALETTES[(sbCalls++) % PALETTES.length]));
  if (process.env.MOCK_CREATIVE === '1') return {
    title:'Không gian và chuyển động', font:'Geist', bpm:100,
    style_id:wPin ? wPin[1] : 'spatial-organic', style_name:'Organic spatial study', palette:PAL_DEFAULT,
    creative:{genre:'spatial study',narrative:'shape then relation',narration:'sparse',ending:'resolve',direction:'physical shape and measured type'},
    motion:{version:3,captions:true,hud:'none'},
    scenes:[{name:'Shape',dur:5,lead:.1,tail:.2,visual:'A spatial knot',render_plan:{engines:['three','svg'],animation:'GSAP'},lines:[{text:'Chuyển động có chiều sâu.',on:'CHUYỂN ĐỘNG'}]},
      {name:'Relation',dur:5,lead:.1,tail:.2,visual:'A spatial knot turns',render_plan:{engines:['three','svg'],animation:'GSAP'},lines:[{text:'Hình khối có không gian.',on:'CÓ KHÔNG GIAN'}]}]
  };
  return {
    motion: { version: 1 }, // existing fixture exercises legacy renderer regressions
    title: 'Giới thiệu Claude', hud: 'Giới thiệu Claude', bpm: 128, font: 'Unbounded',
    palette,
    design_system: 'CUE-DESIGN-GIA',
    /* Luận điểm + cung: mock PHẢI trả hai trường này thì selftest mới đi hết đường
       prompt → model → normalizeStoryboard → nhật ký project → codegen. */
    thesis: 'CUE-LUAN-GIA: sau video này người xem biết chạy công cụ trong ba lệnh',
    arc: ['CUE-CUNG-1', 'CUE-CUNG-2', 'CUE-CUNG-3'],
    motif: 'CUE-MOTIF-GIA',
    /* style_id xoay vòng như palette: hai project liên tiếp phải khác NHÃN, không chỉ khác màu. */
    style_id: (wPin && !ignorePin) ? wPin[1] : (wStyle ? wStyle[1] : STYLE_ROT[sbCalls % STYLE_ROT.length]),
    visual_direction: { shape_language: 'CUE-HINH-GIA', motion_language: 'CUE-CHUYENDONG-GIA', transition_language: 'CUE-CHUYENCANH-GIA', avoid: ['CUE-CAM-GIA-1', 'CUE-CAM-GIA-2'] },
    scenes: GROUPS.map((g, k) => ({
      name: NAMES[k], bars: BARS[k], lead: +(VO[g[0]].t - SS[k]).toFixed(3), visual: VISUALS[k],
      sfx: 'CUE-SFX-GIA', bgm: 'CUE-BGM-GIA', style: 'CUE-STYLE-GIA', transition: 'CUE-TRANSITION-GIA',
      beat: ['hook-paradox', 'problem', 'obstacle', 'reveal', 'tradeoff', 'payoff'][k], number: 'CUE-SO-GIA-' + (k + 1), metaphor: 'CUE-ANDU-GIA',
      intensity: [.95, .4, .6, .8, .5, .7][k],
      /* camera: 4/6 cảnh có ĐỘNG CƠ (luật: ≥ một nửa, ≤ ba phần tư), 2 cảnh đứng yên có chủ đích */
      camera: ['push-in 1→1.12 vì câu đầu là nghịch lý dồn vào một điểm (CUE-CAM-DONG-1)', '', 'pan trái→phải vì dòng lệnh dài đọc theo hàng (CUE-CAM-DONG-2)', '', 'dutch 4° + tilt xuống cho cảnh obstacle (CUE-CAM-DONG-3)', 'pull-out 1.15→1 rồi cú đập lớn nhất video ở câu cuối (CUE-CAM-DONG-4)'][k],
      lines: g.map((vi, j) => ({ text: VO[vi].x, on: 'CUE-ON-GIA', gap: j ? +(VO[vi].t - (VO[g[j - 1]].t + VO[g[j - 1]].d)).toFixed(3) : undefined })),
    })),
  };
}

/* ---------------- 9router giả ---------------- */
/* Orchestrator giả: trả MỘT BƯỚC dạng {say?, tool?, args?} hoặc {text} — server xuất SSE OpenAI
   tool_calls nhái đúng format thật đã bắt từ 9router (SDK OpenAI provider là bên parse).
   MOCK_AGENT=happy|rail|garbage|answer|chatedit|saytest|textanswer|intake|build, MOCK_AGENT_RENDER=1 để có bước render.
   Cách biết tool nào ĐÃ chạy: SDK gửi tool-result về dạng message {role:'tool', tool_call_id, content}
   với content = đúng string execute trả về ('PASS — project hợp lệ', 'CHƯA ĐỦ ĐIỀU KIỆN: ...', ...)
   → ghép tool_call_id với tool_calls trong message assistant liền trước để lấy TÊN tool.
   Lượt hội thoại (prompt chứa "# Người dùng vừa nói" của chatPrompt) đi nhánh riêng như cũ. */
const BLOCKED = /^(CHƯA ĐỦ ĐIỀU KIỆN|ĐÃ GỌI|ĐÃ DỪNG|LỖI|CHƯA XONG)/;   // tool-result = tool KHÔNG chạy thật
function toolsRan(messages) {
  const id2name = new Map();
  for (const m of messages) if (m.role === 'assistant' && Array.isArray(m.tool_calls)) for (const c of m.tool_calls) id2name.set(c.id, c.function && c.function.name);
  const ran = new Map();
  for (const m of messages) if (m.role === 'tool') { const name = id2name.get(m.tool_call_id); if (!name) continue; const out = String(m.content || ''); if (!BLOCKED.test(out)) ran.set(name, out); }
  return ran;
}
function agentStep(messages) {
  const mode = process.env.MOCK_AGENT || 'happy';
  if (mode === 'garbage') return 'Xin lỗi, mình chưa hiểu yêu cầu của bạn.';   // text thuần → SDK kết thúc bằng text, không tool-call
  /* mode 'ask' = mô hình ĐÚNG hành vi thật đo đêm 13/10 (build 20261013-203317): bước 1 trả một CÂU HỎI
     intake hợp lệ (thiếu mảnh ghép "mục đích") rồi dừng, không gọi tool. Khác 'garbage' ở dấu `?` cuối
     text — đó là đúng tín hiệu harness phải phân biệt: hỏi thì DỪNG và chờ, rác thì mới fallback pipeline. */
  if (mode === 'ask') return 'Video này chiếu cho ai xem, và sau khi xem xong bạn muốn họ làm gì?';
  const isChatTurn = messages.some(m => m.role === 'user' && (m.content || '').includes('# Người dùng vừa nói'));
  const say = mode === 'saytest' ? 'Mình viết kịch bản trước nhé.' : '';
  if (isChatTurn) {
    if (mode === 'textanswer' || mode === 'intake') return 'Chào bạn! Mình dựng video motion graphics. Video này về chủ đề gì, chiếu cho ai xem, và bạn muốn họ làm gì sau khi xem?';
    const ran = toolsRan(messages);
    if (mode === 'chatedit' && !ran.has('revise_project')) return { say: 'Mình đổi nền cảnh 2 cho tối hơn nhé.', tool: 'revise_project', args: { instruction: 'nền cảnh 2 tối hơn' } };
    /* intake pha 2: hội thoại đủ 3 mảnh ghép -> build_video (không tự mở chuỗi write_storyboard).
       Kèm args.style như orchestrator thật phải làm: nhãn người dùng chốt trong hội thoại. */
    if (mode === 'build' && !ran.has('build_video')) return { say: 'Đủ ý rồi — mình dựng luôn nhé.', tool: 'build_video', args: { brief: 'Video 30 giây giới thiệu harness motion-agent, cho lập trình viên Việt Nam xem, mục đích để họ tự tạo video đầu tiên', style: 'retro_terminal' } };
    const done = mode === 'answer' ? 'Project có 6 cảnh, 15 câu thoại, nhạc 128 bpm.' : mode === 'chatedit' ? 'Xong rồi — nền cảnh 2 đã tối hơn.' : mode === 'build' ? 'Dựng xong rồi — 6 cảnh đã validate PASS.' : 'Xong rồi.';
    return { say: done, tool: 'finish', args: {} };
  }
  const hasStep = messages.some(m => m.role === 'assistant' && Array.isArray(m.tool_calls));
  if (mode === 'rail' && !hasStep) return { say, tool: 'render_video', args: {} };
  const ran = toolsRan(messages);
  const seq = ['write_storyboard', 'make_voice', 'build_timeline', 'write_code', 'check_project'];
  if (process.env.MOCK_AGENT_RENDER === '1') seq.push('render_video');
  seq.push('finish');
  const nxt = seq.find(t => !ran.has(t)) || 'finish';
  const args = nxt === 'render_video' && process.env.MOCK_RENDER_SIZE ? JSON.parse(process.env.MOCK_RENDER_SIZE) : {};
  /* bước đầu happy kèm 1 câu nói ngắn để test text-emit đi kèm tool-call (plan M2) */
  return { say: say || (nxt === 'write_storyboard' && !hasStep ? 'Mình bắt đầu viết kịch bản nhé.' : ''), tool: nxt, args };
}

/* Lời gọi vision (P1 critic) có content là MẢNG parts [{type:'text'},{type:'image_url'}] → phải gom text
   về chuỗi trước khi route, nếu không mọi test .test(content) sẽ thấy "[object Object]". */
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(p => (p && p.text) || '').join('\n') : String(c ?? ''));

function llmReply(messages) {
  const sys = textOf(messages[0]?.content), last = textOf(messages[messages.length - 1]?.content);
  if (/BIÊN KỊCH NARRATIVE V4/.test(sys)) return JSON.stringify({
    audience: 'người xem', viewerQuestion: 'Hình khối chuyển động thế nào?', takeaway: 'Chuyển động có quan hệ không gian', narration: 'sparse', voiceFraction: .5,
    facts: [], unknowns: [], script: 'Chuyển động có chiều sâu. Hình khối có không gian.',
    utterances: [{ id: 'u1', text: 'Chuyển động có chiều sâu.', beatIds: ['b1'] }, { id: 'u2', text: 'Hình khối có không gian.', beatIds: ['b2'] }],
    beats: [{ id: 'b1', claim: 'chiều sâu', evidence: 'khối xoay', contribution: 'nhận ra chiều sâu', relation: '', utteranceIds: ['u1'] },
      { id: 'b2', claim: 'quan hệ', evidence: 'khối tách ra', contribution: 'nhận ra khoảng cách', relation: 'mở rộng ý trước', utteranceIds: ['u2'] }],
    ending: { form: 'resolve', reason: 'kết lại chuyển động' }, reviewIssues: [],
  });
  /* Lượt biên tập THEO NGÂN SÁCH (NARRATIVE_BUDGET_EDIT_SYSTEM) là một lời gọi KHÁC với hệ thống
     prompt khác — từ 17/10 nó chạy cả với bản THỪA lời, nên mock phải trả đúng hình `{"utterances"}`,
     nếu không nó rơi xuống nhánh code bên dưới và trả về một khối JS. */
  if (/biên tập viên lời đọc/.test(sys)) return '```json\n{"utterances":[{"id":"u1","text":"Chuyển động có chiều sâu."},{"id":"u2","text":"Hình khối có không gian."}]}\n```';
  if (/GIÁM KHẢO HÌNH ẢNH/.test(sys)) {
    /* Sentinal CRITIC-PROBE để selftest chứng minh đường model → parseCritique → meta.critique còn thông. */
    return '```json\n{"problems":[{"scene":1,"problem":"CRITIC-PROBE: khung tiêu đề rỗng, bên trong không có số liệu nào đang được nói","severity":"high","suggestion":"vẽ đúng con số của câu đó"},{"scene":2,"problem":"CRITIC-PROBE: chữ đè lên biểu đồ","severity":"med","suggestion":"dời nhãn lên trên vùng biểu đồ"}]}\n```';
  }
  /* MOCK_PATCH=dead: MỌI lượt hỏi của vòng sửa — kể cả lần đòi viết lại sau khi patch lệch — đều trả
     đúng một patch không khớp. Mô phỏng vòng vô ích đo trên build thật 20261013-074913: không gì được
     ghi lên đĩa ⇒ disk không đổi ⇒ validate lại báo đúng lỗi cũ ⇒ repair lại mang đúng lỗi đó đi hỏi
     (63.942 / 67.148 token vào cho lượt 3 và 5). Đặt TRƯỚC khối 'Validator chạy thử' vì câu hỏi lại
     mở đầu bằng "Patch không khớp", không còn khớp guard đó nữa. */
  if (process.env.MOCK_PATCH === 'dead' && /^(Validator chạy thử|Patch không khớp|Câu trước không có code)/.test(last)) {
    return 'Sửa bằng patch:\n```json\n{"patches":[{"find":"const dong_khong_bao_gio_ton_tai = 0/0;","replace":"const ok = 1;"}]}\n```';
  }
  if (/^Validator chạy thử/.test(last)) {
    /* MOCK_PATCH=miss: model trả patch mà "find" không tồn tại — harness phải GIỮ code và hỏi lại,
       không được viết khối JSON vào project.js (lỗi thật từng phá hỏng body đang sửa dở) */
    if (process.env.MOCK_PATCH === 'miss' && !patchMissUsed) { patchMissUsed = true; return 'Sửa bằng patch:\n```json\n{"patches":[{"find":"const dong_khong_bao_gio_ton_tai = 0/0;","replace":"const ok = 1;"}]}\n```'; }
    /* MOCK_PROSE=1: model trả LỜI thay vì code (đúng câu trả lời thật của DELYAI trong vòng sửa luật trên
       build 150604) — harness phải GIỮ code cũ và hỏi lại, không được bê văn xuôi vào project.js. */
    if (process.env.MOCK_PROSE === '1' && !proseUsed) { proseUsed = true; return 'Mình sẽ kiểm tra project.js và chỉ đề xuất patch cho các lỗi được nêu, giữ nguyên thoại và thời lượng cảnh. Bạn gửi giúp nội dung project.js quanh dòng 66 (hoặc toàn bộ file) nhé. Mình cần đoạn code nguyên văn để tạo patch khớp đúng một chỗ, đồng thời chỉ dời hai nhãn và không làm thay đổi phần khác.'; }
    if (process.env.MOCK_PATCH === '1') return 'Sửa bằng patch:\n```json\n{"patches":[{"find":"const sp=E.back(seg(t,.25,0/0));ctx.arc(NaN,10,5,0,7);","replace":"const sp=E.back(seg(t,.25,.6));"}]}\n```';
    return 'Đã sửa:\n```js\n' + EXAMPLE + '\n```';
  }
  if (/ĐẠO DIỄN SẢN XUẤT/.test(sys)) return agentStep(messages);   // object {say?,tool?,args?} hoặc {text}
  if (/đạo diễn sáng tạo|biên kịch, art director/.test(sys)) return 'Đây là kịch bản:\n```json\n' + JSON.stringify(storyboard(last), null, 2) + '\n```';
  let code = process.env.MOCK_CREATIVE === '1' ? fs.readFileSync(path.join(ROOT, 'examples', 'creative_probe.js'), 'utf8') : EXAMPLE;
  if (/# Yêu cầu chỉnh sửa của người dùng/.test(last) && /Anthropic/i.test(last)) code = code.replace("'by Anthropic'", "'bản đã chỉnh sửa'");
  if (breakNext && !/# Yêu cầu chỉnh sửa/.test(last)) { breakNext = false; code = code.replace('const sp=E.back(seg(t,.25,.6));', 'const sp=E.back(seg(t,.25,0/0));ctx.arc(NaN,10,5,0,7);'); }
  if (process.env.MOCK_PATCH === '1' && !patchBreakUsed && !/# Yêu cầu chỉnh sửa/.test(last)) { patchBreakUsed = true; code = code.replace('const sp=E.back(seg(t,.25,.6));', 'const sp=E.back(seg(t,.25,0/0));ctx.arc(NaN,10,5,0,7);'); }
  return 'Mình đã viết xong, đây là code:\n```js\n' + code + '\n```\nChúc bạn thành công!';
}

const llm = http.createServer(async (req, res) => {
  const auth = req.headers.authorization || '';
  if (req.url === '/api/health') { res.end('{"ok":true}'); return; }
  if (auth !== `Bearer ${KEY}`) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Invalid API key"}}'); }
  if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock/gpt-lite', owned_by: 'mock' }, { id: 'mock/claude-sonnet', owned_by: 'mock' }] })); }
  if (req.url === '/v1/chat/completions' && req.method === 'POST') {
    let b = ''; for await (const c of req) b += c; const body = JSON.parse(b), reply = llmReply(body.messages);
    const step = reply && typeof reply === 'object';                     // bước orchestrator (tool-call) hay text thuần
    const base = { id: 'x', object: 'chat.completion.chunk', model: body.model, created: 0 };
    /* MOCK_HANG=1: mở stream rồi im lặng vĩnh viễn — mô đúng cái treo đo thật 12/10 (một lượt repair 41
       phút không trả, idle timer 120 s không bắn vì kết nối vẫn được giữ). Trần TỔNG thời gian
       (LLM_CALL_TIMEOUT_MS) là thứ duy nhất cắt được. */
    if (process.env.MOCK_HANG === '1') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }); return; }
    if (!body.stream) {
      const message = step
        ? { role: 'assistant', content: reply.say || null, ...(reply.tool ? { tool_calls: [{ id: 'call_1', type: 'function', function: { name: reply.tool, arguments: JSON.stringify(reply.args || {}) } }] } : {}) }
        : { role: 'assistant', content: reply };
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'x', model: body.model, choices: [{ index: 0, message, finish_reason: step && reply.tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 4 } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const chunk = o => res.write(`data: ${JSON.stringify(o)}\n\n`);
    const textChunk = s => chunk({ ...base, choices: [{ index: 0, delta: { content: s }, finish_reason: null }] });
    const toolChunk = (name, argsJson) => chunk({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ id: 'call_' + ++callSeq, index: 0, type: 'function', function: { name, arguments: argsJson } }] }, finish_reason: null }] });   // id duy nhất toàn hội thoại — SDK ghép tool_call_id khi gửi tool-result về
    if (step) {
      chunk({ ...base, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] });
      if (reply.say) for (let i = 0; i < reply.say.length; i += 240) textChunk(reply.say.slice(i, i + 240));
      if (reply.tool) toolChunk(reply.tool, JSON.stringify(reply.args || {}));
      chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: reply.tool ? 'tool_calls' : 'stop' }] });
    } else {
      for (let i = 0; i < reply.length; i += 240) { textChunk(reply.slice(i, i + 240)); await new Promise(r => setTimeout(r, 5)); }
      chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
    }
    /* usage: 9router thật cũng trả một chunk usage trong SSE (đo 12/10: prompt_tokens 2436 cho một
       request một tin). Không có chunk này thì mock không bao giờ nạp được meta.cost → trần ngân sách
       tự sửa (P0) thành cổng chết dưới test mà vẫn "xanh". Số đo theo độ lớn request thật để có nghĩa. */
    chunk({ ...base, choices: [], usage: { prompt_tokens: Math.max(1, Math.round(JSON.stringify(body.messages || []).length / 4)), completion_tokens: Math.max(1, Math.round(String(reply ?? '').length / 4)) } });
    res.write('data: [DONE]\n\n'); return res.end();
  }
  res.writeHead(404); res.end('not found');
});

/* ---------------- TTS giả ---------------- */
const KNOWN = new Map(VO.map(v => [v.x, v.d]));
function fakeSpeech(text) {
  const sr = 24000, d = (KNOWN.get(text) ?? Math.max(.5, text.length * .062)) - .11, lead = .15, tail = .3, n = Math.round((lead + d + tail) * sr), out = new Float32Array(n);
  let ph = 0; const rate = 4.6, sylls = Math.max(1, Math.round(d * rate));
  for (let i = Math.round(lead * sr); i < Math.round((lead + d) * sr); i++) {
    const t = (i / sr) - lead, f0 = 135 + 22 * Math.sin(t * 2.1) + 14 * Math.sin(t * 6.3), env = Math.pow(Math.abs(Math.sin(Math.PI * t * sylls / d)), .6) * Math.min(1, t * 30, (d - t) * 30);
    ph += 2 * Math.PI * f0 / sr; let s = 0; for (let h = 1; h <= 14; h++) s += Math.sin(ph * h) / h * (h < 6 ? 1 : .5);
    out[i] = (s * .35 + (Math.random() - .5) * .04) * env;
  }
  return { wav: encodeWav(out, sr), dur: n / sr };
}
const WAV2TEXT = new Map();   // sha1(wav) → { text, dur }: STT giả tra lại đúng lời đã tổng hợp
const tts = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"status":"ok","mock":true}'); }
  if ((req.headers['x-api-key'] || u.searchParams.get('api_key')) !== TKEY) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"detail":"Invalid or missing API key"}'); }
  if (u.pathname === '/v1/voices') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ voices: [{ voice_id: 'mock_voice', name: 'Mock voice', description: 'giọng giả để test' }] })); }
  let m;
  if (req.method === 'POST' && (m = /^\/v1\/text-to-speech\/([^/]+)$/.exec(u.pathname))) {
    let b = ''; for await (const c of req) b += c; const j = JSON.parse(b);
    if (m[1] !== 'mock_voice') { res.writeHead(404, { 'content-type': 'application/json' }); return res.end(`{"detail":"Voice '${m[1]}' not found"}`); }
    if (!j.text) { res.writeHead(422); return res.end('{"detail":"text required"}'); }
    const { wav, dur } = fakeSpeech(j.text);
    const w0 = parseWav(wav);
    let pd = 0; try { const p = processVoice(w0.samples, w0.sr); pd = p.samples.length / w0.sr; } catch { /* im lặng */ }
    WAV2TEXT.set(crypto.createHash('sha1').update(wav).digest('hex'), { text: j.text, dur: +(dur || 0).toFixed(3), raw: wav, pd: +pd.toFixed(3) });
    res.writeHead(200, { 'content-type': 'audio/wav', 'x-audio-duration': dur.toFixed(3) }); return res.end(wav);
  }
  if (req.method === 'POST' && u.pathname === '/v1/voice-design') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"voice_id":"mock_voice"}'); }
  res.writeHead(404); res.end('not found');
});

/* Deepgram giả: POST /v1/listen, body = WAV thô, trả đúng shape results.channels[0].alternatives[0].words.
   Nhái cả LỖI thật đã đo trên Deepgram thật: RƠI VẦN ĐẦU câu. Nhịp không đều (vần cuối dài gấp đôi)
   để test phân biệt được "đồng hồ STT" với "nội suy đều". */
const SKEY = process.env.MOCK_STT_KEY || 'stt-mock';
const stt = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"status":"ok","mock":true}'); }
  if (req.method !== 'POST' || u.pathname !== '/v1/listen') { res.writeHead(404); return res.end('not found'); }
  if ((req.headers.authorization || '') !== 'Token ' + SKEY) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"bad key"}'); }
  const parts = []; for await (const c of req) parts.push(c); const body = Buffer.concat(parts);
  /* Harness gửi bản 16 kHz mono + cộng lặng đầu/đuôi (transcribeWav), nên hash KHÔNG khớp bản đã lưu.
     Nhận dạng theo phần tiếng nói THUẦN (processVoice cắt lặng hai đầu) — nếu so độ dài thô thì
     "1.08s + 0.45s lặng" sẽ nhầm sang câu 1.53s bên cạnh. */
  const sha = b => crypto.createHash('sha1').update(b).digest('hex');
  const pw = parseWav(body);
  let speech = 0; try { speech = processVoice(pw.samples, pw.sr).samples.length / pw.sr; } catch { /* im lặng */ }
  let e = WAV2TEXT.get(sha(body));
  if (!e) {
    let best = null;
    for (const v of WAV2TEXT.values()) {
      const w = parseWav(v.raw); if (!w) continue;
      if (sha(encodeWav(processVoice(w.samples, w.sr).samples, w.sr)) === sha(body)) { best = { v, d: 0 }; break; }
      const d = Math.abs(speech - v.pd);
      if (!best || d < best.d) best = { v, d };
    }
    if (best && best.d < .02) e = best.v;
  }
  if (!e) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end('{"error":"mock: không nhận ra WAV (chưa được tổng hợp trong phiên này)"}'); }
  /* đồng hồ trả về trên phần tiếng nói thật (đã trừ lặng cộng thêm) — như hệ thống thật */
  const dur = +(speech || e.pd || e.dur).toFixed(3);
  const syl = e.text.normalize('NFC').split(/[\s\-–—/]+/).filter(Boolean);
  const unit = dur / (syl.length + 1);   // vần cuối dài gấp đôi → đồng hồ KHÔNG đều
  const words = syl.slice(1).map((w, i) => ({ word: w, start: +(unit * (i + 1)).toFixed(3), end: +(unit * (i + 2) - unit * .15).toFixed(3) }));
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ metadata: { duration: dur }, results: { channels: [{ alternatives: [{ transcript: syl.slice(1).join(' '), words }] }] } }));
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  llm.listen(+(process.env.MOCK_LLM_PORT || 20128), '127.0.0.1', () => console.log('9router giả: http://127.0.0.1:' + (process.env.MOCK_LLM_PORT || 20128) + `  key ${KEY}`));
  tts.listen(+(process.env.MOCK_TTS_PORT || 8080), '127.0.0.1', () => console.log('TTS giả:     http://127.0.0.1:' + (process.env.MOCK_TTS_PORT || 8080) + `  key ${TKEY}`));
  stt.listen(+(process.env.MOCK_STT_PORT || 8081), '127.0.0.1', () => console.log('STT giả:     http://127.0.0.1:' + (process.env.MOCK_STT_PORT || 8081) + `  key ${SKEY}`));
}
export { llm, tts, stt };
