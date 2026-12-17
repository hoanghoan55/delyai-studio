/* Map 10 tool cho streamText (AI SDK v7) — execute bọc rail cancel → pre → limit 3 lượt/tool
   rồi mới chạy method Agent tương ứng, kết quả luôn là string (tool-result text model tự đọc).
   Nguồn logic pre/run chép từ TOOLS/checkRail trong src/orchestrator.mjs (M2 mới dời hẳn + xoá bản cũ).
   Spec: docs/archive/specs/2026-10-10-ai-sdk-orchestrator-design.md §3.2
   Spec intake (build_video): docs/archive/specs/2026-10-10-intake-two-phase-design.md */
import fs from 'node:fs';
import path from 'node:path';
import { tool, jsonSchema } from 'ai';
import { qualityLawHits, recentLooks, clampDuration, renderBlock } from './agent.mjs';
import { detectExplicitLanguageDirective, isEnglishLanguage, normalizeLanguage } from './language.mjs';
import { ELEVENLABS_DEFAULT_EN_VOICE_ID, findElevenLabsVoice } from './vieneu-voices.mjs';
import { styleIds, styleShortlist, styleById } from './styles.mjs';
import { productionSummary, editorialLabel } from './production.mjs';
import { engineShortlist, pickEngines, MAX_ENGINES } from './engines.mjs';
import { OVER_ALLOW } from './narrative.mjs';
import { ENGINES } from './creative.mjs';
import { readVisualAssets } from './representation.mjs';
import { launchBrowser } from './browser.mjs';
import { reconcileBriefWithResearch } from './research.mjs';

export const MAX_PER_TOOL = 3;

/** Trần vòng hỏi để hoàn thiện brief. ĐO BẰNG HARNESS chứ không trông chờ prompt: chính bài học
    styleAnnounce (182836) là model bỏ qua chỉ dẫn bằng lời. `meta.askRounds` đếm qua mọi lượt. */
export const MAX_ASK_ROUNDS = 2;
export const BRAINSTORM_OPT_OUT_OPTION = '⚡ Tự chọn hướng tối ưu & dựng luôn';

/** Phát hiện người dùng chọn nút opt-out hoặc yêu cầu agent tự quyết định hướng rồi dựng luôn. */
export function isBrainstormOptOut(text = '') {
  const s = String(text || '').replace(/^Chọn:\s*/i, '').trim();
  if (!s) return false;
  return s === BRAINSTORM_OPT_OUT_OPTION
    || /(?:tự chọn\s+(?:hướng|phương án|góc)\s+tối ưu|chọn giúp\s+(?:tôi|mình)|dựng luôn không cần hỏi|tự quyết định\s+và\s+dựng)/i.test(s);
}

/** Agent dừng để hỏi. Ghi meta.awaiting (+ options nếu có lựa chọn) và đặt status chờ.
    `reason:'technique'` (hỏi kỹ thuật dựng), `'duration'` (chốt thời lượng) và `'choice'` (harness
    đọc phương án in đậm khỏi câu hỏi thuần chữ) do harness phát, không tính vào trần hỏi brief — trần
    2 vòng chỉ áp cho câu hỏi nội dung. */
export function askWait(agent, id, question, { options = [], multi = false, max = 1, round = 0, reason = 'brief', steps = null, actions = null } = {}) {
  const q = String(question || '').trim().slice(0, 600);
  const opts = (options || []).slice(0, 4);
  const qid = 'q' + Date.now().toString(36).slice(-6);
  if (reason === 'brief') agent.saveMeta(id, { askRounds: +(agent.meta(id).askRounds || 0) + 1 });
  agent.saveMeta(id, {
    awaiting: { question: q, at: new Date().toISOString(), reason, qid, ...(round ? { round } : {}), ...(opts.length ? { options: opts, multi, max } : {}) },
    status: 'awaiting_input',
    ...(actions ? { agent: { steps: steps ?? 0, actions } } : {}),
  });
  agent.chatAsk(id, { text: q, options: opts, multi, max: max || (multi ? MAX_ENGINES : 1), qid });
  agent.stage(id, 'agent', 'ask', reason === 'technique'
    ? 'Chờ bạn chọn kỹ thuật dựng — chưa dựng gì.'
    : reason === 'duration'
      ? 'Chờ bạn chốt thời lượng — chưa đọc giọng, chưa viết code.'
      : reason === 'choice'
        ? 'Agent đưa lựa chọn — chờ bạn bấm để đi tiếp.'
        : `Hỏi lại ý người dùng (vòng ${+(agent.meta(id).askRounds || 0)}/${MAX_ASK_ROUNDS}) — chưa dựng gì`);
  return agent.meta(id);
}

/** Hỏi chọn engine một lần trước bước dựng, dùng chung cho chat và cổng build_video. */
export function askTechnique(agent, id, words = '') {
  if (agent.meta(id).enginesAsked) return false;
  const context = [words, agent.meta(id).brief, ...(agent.meta(id).chat || []).filter(c => c.role === 'user').map(c => c.text)].join(' ');
  const kinds = readVisualAssets(agent.dir(id)).assets.map(x => x.kind);
  const isAutonomous = !agent.meta(id).briefIntake && ((agent.cfg?.creative?.autonomousBrief ?? agent.cfg?.autonomousBrief) !== false) && (agent.meta(id).planningVersion ?? 4) >= 4;
  if (isAutonomous || agent.meta(id).autoPilot) {
    const autoEngines = engineShortlist(context, 1, kinds).map(e => e.id);
    agent.saveMeta(id, { engines: autoEngines.length ? autoEngines : ['canvas2d'], enginesAsked: true, enginesFrom: 'auto' });
    return false;
  }
  agent.saveMeta(id, { enginesAsked: true });
  askWait(agent, id, 'Video này dựng bằng kỹ thuật nào? Chọn tối đa 2 — mình thiết kế cảnh theo đúng công nghệ đó.',
    { options: engineShortlist(context, 3, kinds), multi: true, max: MAX_ENGINES, reason: 'technique' });
  return true;
}

/** Rail ĐO BẰNG TIẾN BỘ thay vì đếm lượt. Hai vòng lặp đã chết vì đếm số lượt:
    build 180 s hết suất ở lượt write_storyboard thứ 3 trong khi drift còn đang giảm;
    build 120 s (20261012-081043) dừng ở 2/3 lượt revise vì prompt dạy "đừng sửa vòng hai",
    để 2 lỗi luật lại — lượt thứ ba (vẫn còn suất) đưa về 0 và xuất được. */
export const PROGRESS = {
  write_storyboard: { cap: 5, key: 'driftTries', eps: .03 },
  revise_project: { cap: 5, key: 'lawTries', eps: 0 },
  check_project: { cap: 5, key: 'lawTries', eps: 0 },   // cùng cặp sửa→đo: chặn một phía là vòng lặp chết
};

/** Số đo hiện tại của vòng lặp: |drift| hoặc số lỗi luật còn lại. */
export const progressOf = (name, meta) => name === 'write_storyboard'
  ? Math.abs(+((meta.durationDrift || {}).pct) || 0)
  : +(meta.validation?.lawLeft || 0);

const fmtP = (name, v) => name === 'write_storyboard' ? Math.round(v * 100) + '%' : String(v);

/** null = cho chạy tiếp. Chuỗi = chặn, và chuỗi PHẢI giữ nguyên tiền tố cũ
    `ĐÃ GỌI <tool> <n> LẦN` vì selftest đang khoá vào nó (assert /3 LẦN/).
    So HAI SỐ ĐO KỀ NHAU trong ledger, không so số đo hiện tại với phần tử cuối của ledger:
    stageTimeline/stageValidate append chính số đo đó ở CUỐI bước ⇒ `meta.durationDrift.pct ===
    tries.at(-1)` và `validation.lawLeft === tries.at(-1)` (selftest khoá sẵn hai đẳng thức này), nên
    bản cũ so một mẫu với CHÍNH NÓ — luôn ra "không giảm", nhánh "còn tiến bộ thì mở tới cap 5" thành
    code chết. Nạn nhân thật: build 120 s 20261012-081043 dừng ở 2 lỗi luật; đo 13/10 trên build thật
    in ra đúng chuỗi vô nghĩa "2 → 2 là không giảm" khi ledger là [4,2] và "32% → 32%" khi ledger là
    [0.42,0.32]. */
export function progressRail(name, meta, used) {
  const pg = PROGRESS[name];
  if (!pg || used < MAX_PER_TOOL) return null;
  const tries = Array.isArray(meta[pg.key]) ? meta[pg.key] : [];
  const cur = tries.length ? tries[tries.length - 1] : null;
  const prev = tries.length > 1 ? tries[tries.length - 2] : null;
  const now = cur == null ? progressOf(name, meta) : cur;
  if (used >= pg.cap) return `ĐÃ GỌI ${name} ${used} LẦN — hết suất mở thêm (${pg.cap}); số đo vẫn còn (${fmtP(name, now)}): báo người dùng để họ quyết, đừng lặp tiếp.`;
  if (cur == null || prev == null) return `ĐÃ GỌI ${name} ${used} LẦN — chặn vì chưa có hai số đo kế nhau để so (${pg.key}=${tries.join(', ') || 'rỗng'}), hiện ${fmtP(name, now)}. Đổi hướng hoặc báo người dùng.`;
  if (cur < prev - pg.eps) return null;   // đang giảm THẬT (đo từ bước kề trước) → cho tới cap
  return `ĐÃ GỌI ${name} ${used} LẦN — chặn bằng TIẾN BỘ, không phải đếm lượt: ${fmtP(name, prev)} → ${fmtP(name, cur)} là không giảm. Đổi hướng hoặc báo người dùng.`;
}

/* C5: cổng ngân sách từ — ĐỌC meta thuần (không fs, không LLM) nên selftest đo được cả hai chiều.
   Điều kiện CHẶN HẸP hơn plan đã duyệt, và đó là lựa chọn có số: chặn ngay khi oversound làm đỏ ~30
   check dựng video bằng mock (kịch bản mock 15 câu luôn dày hơn trần của project 15–20 s) và phạt cả
   lượt viết ĐẦU TIÊN, thứ chưa từng chứng minh là tốn tiền. Tiền thật (~180k token cho TTS + codegen
   + validate) bị đốt ở các lượt VIẾT LẠI một kịch bản mà CHÍNH project đó đã đo là dài hơn xin ngoài
   tolerance của cổng ship — build 20 s trong bench/baseline-real.json: driftTries
   [0.875, 0.875, 0.688, 0.406, 0.5], năm storyboard cho một video +50 %.
   Drift chưa đo / drift ÂM (video đang THIẾU lời) / video projected còn TRONG dải 50 % của đơn hàng
   ⇒ cổng im (chủ trương 18/10: trong dải thì không hỏi, không cắt, đi thẳng bước tiếp theo).
   write_storyboard không bao giờ bị chặn: đó là đường thoát duy nhất. */
/** Giây VIDEO ước lượng của bản lời hiện tại, MỘT nguồn cho cả chuỗi chặn lẫn nhãn nút bấm.
    Thứ tự ưu tiên: ước lượng trước TTS đã cộng phần cơ học (durationEstimate) → drift ĐÃ ĐO của build
    trước → tổng trong wordBudget. wordBudget chỉ có GIÂY LỜI, dùng một mình là đề xuất thiếu đúng một
    lưới lead/tail/gap mỗi cảnh (đo 17/10: 43,3 thay vì 45,5 cho cùng một kịch bản). */
export const filmOf = (meta = {}) => {
  const wb = meta.wordBudget || {}, est = meta.durationEstimate || {}, dv = meta.durationDrift || {};
  const measured = +dv.got > +dv.want;
  return +(+est.film || (measured ? +dv.got : 0) || ((+wb.estimatedSpeechSeconds || 0) + (+wb.mechanicalOverheadSec || 0)) || 0).toFixed(1);
};

/* Một dòng chú thích sau write_storyboard: hoặc "đi tiếp", hoặc "đây là vấn đề thật". Không nửa nạc
   nửa mỡ: model đọc "ước 28,04s lời / ngân sách 27,0s lời" rồi tự kết luận "hệ thống vẫn báo vượt ngân
   sách ~1,1 giây, chưa thể tiếp tục" và DỪNG để hỏi người dùng (đo 18/10 trên 163301, project 30s bị
   giữ 5 lượt narrative vì chênh 4%). Cùng ngưỡng OVER_ALLOW với mọi cổng khác. */
const boardNote = (wb, meta) => {
  if (!wb) return '';
  if (meta?.noTts || wb.want === 0 && wb.got === 0) return ' · chế độ Motion Graphics không thoại (BGM + SFX) — bước kế tiếp là make_voice/build_timeline';
  const film = filmOf({ wordBudget: wb, durationEstimate: meta.durationEstimate, durationDrift: meta.durationDrift });
  const allow = 1 + OVER_ALLOW, pct = Math.round(OVER_ALLOW * 100);
  if (wb.kind !== 'speech-seconds') return +wb.over > allow
    ? ` · KỊCH BẢN QUÁ DÀY: ${wb.got} câu trong khi ${meta.duration}s gánh nổi ${wb.want} → bước kế tiếp là CẮT BỚT ${wb.cut} CÂU (không phải sửa code)`
    : '';
  if (film > 0 && +meta.duration > 0 && film > +meta.duration * allow)
    return ` · projected ~${film}s video cho đơn hàng ~${meta.duration}s (vượt ngưỡng ${pct}%): ước ${wb.estimatedSpeechSeconds}s lời + ${wb.mechanicalOverheadSec || 0}s cơ học, bớt ~${wb.cut} đơn vị (~${wb.cutSeconds}s nói) bằng write_storyboard rồi mới đọc giọng`;
  return ` · ước ${wb.estimatedSpeechSeconds}s lời + ${wb.mechanicalOverheadSec || 0}s cơ học cho đơn hàng ~${meta.duration}s — TRONG ngưỡng ${pct}%, không hỏi lại và không cắt thêm: việc kế tiếp là make_voice`;
};

export function wordGate(meta = {}) {
  const wb = meta.wordBudget;
  if (!wb || !(+wb.cut > 0)) return null;
  /* Người dùng đã bấm "giữ nguyên nội dung, chấp nhận video dài hơn" cho ĐÚNG bản lời này. Không có
     nhánh tha thì câu trả lời của người dùng bị chính cổng này chặn ở tool kế tiếp — vòng lặp không
     lối ra. Key theo số đơn vị: write_storyboard sinh `got` khác ⇒ bản mới không thừa hưởng lời tha. */
  if (+meta.durationWaiver?.units === +wb.got) return null;
  /* Owner 18/10: chỉ chặn và hỏi lại khi video projected vượt ĐƠN HÀNG quá 50%, dùng CÙNG MỘT ngưỡng
     với hàng rào narrative (OVER_ALLOW) — hai ngưỡng khác nhau cho cùng một bản lời là source of truth
     thứ hai, đúng kiểu lỗi đã đốt 5 lượt narrative của project 30s (chênh 4% mà bị gọi là "vượt ngân
     sách"). Dưới ngưỡng: cổng im lặng, make_voice/write_code đi thẳng. */
  const film = filmOf(meta);
  if (!(film > 0) || !(+meta.duration > 0) || film <= +meta.duration * (1 + OVER_ALLOW)) return null;
  /* Hai bằng chứng, chỉ cần MỘT: drift ĐÃ ĐO của lượt dựng trước, hoặc ƯỚC LƯỢNG TRƯỚC TTS của
     lượt này (durationEstimate do stageNarrative ghi sau khi ngân sách đã chạy một lượt). Không có
     nhánh thứ hai thì lần dựng ĐẦU luôn đi qua cổng vô điều kiện — đúng cái đã xảy ra với project
     tai nghe: 199/124 đơn vị, chưa từng có WAV nào, và TTS vẫn được phép chạy. */
  const dv = meta.durationDrift, est = meta.durationEstimate;
  const measured = dv && +dv.got > +dv.want && +dv.pct > OVER_ALLOW;
  const estimated = !measured && est && +est.film > +est.want * (1 + OVER_ALLOW) && +est.want > 0;
  if (!measured && !estimated) return null;
  const spent = Math.round((+(meta.cost || {}).into || 0) / 1000);
  const long = measured ? `chính project này đã đo video ${dv.got}s / xin ${dv.want}s (+${Math.round(dv.pct * 100)}%)`
    : `bản lời hiện ước ra ${est.film}s video (${est.speech}s lời + ${est.mechanical || 0}s cơ học) cho đơn hàng ~${est.want}s (+${Math.round((est.film / est.want - 1) * 100)}%) — chưa có WAV, nhưng chưa chi xu nào thì sửa rẻ nhất`;
  /* `cut` là SỐ CÂU ở kiểu cũ nhưng là SỐ ĐƠN VỊ LỜI ở kiểu speech-seconds — nói "CÂU" với project v4
     là đưa cho model một lệnh sửa sai đơn vị. Unit chọn theo kind, không đoán. */
  const v4 = wb.kind === 'speech-seconds';
  /* Dải phải đi CẢ HAI đầu. Nói mỗi "trần wb.want" là đưa model một lệnh cắt không có điểm dừng dưới:
     bản ghi 17/10 cắt từ 199 xuống 116 trong khi sàn 118, và đúng cái hàng rào thiếu-lời mà người dùng
     vừa yêu cầu dựng lại chặn. minUnits tồn tại nhưng chưa từng xuất hiện trong chuỗi chặn nào. */
  const band = v4 && +wb.minUnits > 0 ? `dải cho ~${meta.duration}s là ${wb.minUnits}–${wb.maxUnits} đơn vị, đích ${wb.want}, và XUỐNG DƯỚI ${wb.minUnits} là video ngắn hơn đơn hàng (bị chặn trước TTS)`
    : `trần cho ~${meta.duration}s là ${wb.want}`;
  return `KỊCH BẢN QUÁ DÀY (+${Math.round(film / +meta.duration * 100 - 100)}% so đơn hàng ~${meta.duration}s, vượt ngưỡng cho phép ${Math.round(OVER_ALLOW * 100)}%) — ${v4 ? `BỚT ~${wb.cut} ĐƠN VỊ LỜI (~${wb.cutSeconds}s nói)` : `CẮT BỚT ${wb.cut} CÂU`} bằng write_storyboard (giữ nguyên luận điểm, bỏ câu lặp) rồi mới được đọc giọng + viết code: ${wb.got} ${v4 ? 'đơn vị' : 'câu'} trong khi ${band}, và ${long}. Make_voice/write_code chặn vì đọc giọng rồi sinh code cho một kịch bản chắc chắn vượt thời lượng là đốt thêm ~180k token phía sau${spent ? ` (đã tiêu ${spent}k)` : ''}.`
    /* E: một lượt cắt duy nhất. Cổng này NỔ SAU KHI lượt biên tập theo ngân sách đã chạy mà vẫn vượt,
       nên đường còn lại không phải "thử lần nữa" mà là để người dùng quyết về nội dung. */
    + ` Lượt cắt theo ngân sách đã chạy MỘT lần và không được lặp. Hệ thống ĐÃ phát câu hỏi ba lựa chọn cho người dùng bấm: (1) "cắt còn ~${meta.duration}s", (2) "nâng thời lượng lên ~${film || meta.duration}s để giữ đủ ý", (3) "giữ nguyên nội dung, chấp nhận video dài hơn". Gọi ask_user lúc này là hỏi lặp; không tự chọn hộ, không gọi lại write_storyboard khi chưa có trả lời.`;
}

/** Câu hỏi hoặc-khác mà model trả lời BẰNG CHỮ → biến thành phương án bấm được.
    Lý do phải có: model thường hỏi SAU khi đã gọi tool (viết xong kịch bản rồi mới hỏi "rút gọn hay
    giữ"), mà nhánh `asked` trong orchestrator chỉ chạy khi `!produced` ⇒ câu hỏi chỉ là một bong bóng
    'say', không awaiting không nút — người dùng báo 17/10 "sao không có ô chọn như trước nữa".
    Tách theo hình thức mà model thật sự dùng: phương án in đậm `**…**`, hoặc trích trong ngoặc kép
    khi câu có lời hỏi chọn. Không đoán bằng cách cắt câu. */
export function choicesFromText(t) {
  const s = String(t || '');
  const pick = list => {
    const u = [...new Set(list.map(x => String(x).replace(/\s+/g, ' ').trim()).filter(x => x.length >= 3 && x.length <= 120))];
    return u.length >= 2 && u.length <= 4 ? u : [];
  };
  const bold = pick([...s.matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1]));
  if (bold.length) return bold;
  if (!/(chọn|muốn|\bhay\b|\bhoặc\b|phương án)/i.test(s)) return [];
  return pick([...s.matchAll(/["“]([^"”]{3,120})["”]/g)].map(m => m[1]));
}

/** Ba đường thời lượng thành NÚT BẤM, không thành lời mời nhắn tiếp.
    Vì rail gọi chứ không đợi model: lời dặn BẰNG CHỮ trong kết quả tool từng bị model bỏ qua (đúng
    bài học styleAnnounce 182836), và hai lượt dựng tay 44,9s → 33,4s là cái giá của "hệ thống hỏi,
    người dùng gõ". Rail make_voice/write_code gọi hàm này khi wordGate chặn ⇒ orchestrator dừng theo
    meta.awaiting (stopWhen) trước khi tốn xu; server ghi thẳng lựa chọn vào meta qua durationChoice. */
export function durationAsk(agent, id) {
  const m = agent.meta(id);
  if (m.awaiting?.reason === 'duration') return m;   // một bước gọi hai tool thì hỏi một lần
  const wb = m.wordBudget || {};
  const want = +m.duration || 0;
  const film = filmOf(m) || want;
  const v4 = wb.kind === 'speech-seconds';
  agent.saveMeta(id, { durationAsk: { want, film, units: +wb.got || 0, cut: +wb.cut || 0, at: new Date().toISOString() } });
  return askWait(agent, id,
    `Bản lời hiện tại ước ra ~${film}s video cho đơn hàng ~${want}s, và MỘT lượt biên tập theo ngân sách đã chạy. Chọn một trong ba — hệ thống không đọc giọng hay viết code trước khi có lựa chọn.`,
    { reason: 'duration', options: [
      { id: 'cut', apply: 'duration', label: `Cắt lời còn ~${want}s`, sub: v4 ? (+wb.minUnits > 0 ? `bớt ~${wb.cut} đơn vị → còn ~${wb.want} (sàn ${wb.minUnits})` : `bớt ~${wb.cut} đơn vị (~${wb.cutSeconds}s nói)`) : `bớt ${wb.cut} câu` },
      { id: 'extend', apply: 'duration', label: `Nâng thời lượng lên ~${film}s`, sub: 'giữ đủ ý, dựng luôn' },
      { id: 'accept', apply: 'duration', label: 'Giữ nguyên nội dung', sub: `chấp nhận video ~${film}s` },
    ] });
}

/** Ghi 1 bước vào meta.agent.actions (dời nguyên từ src/orchestrator.mjs — M2 xoá bản cũ). */
export const pushAction = (actions, act, ok, note, ms) => { actions.push({ tool: act.tool, why: act.why, ok, note: String(note || '').slice(0, 300), ...(ms != null ? { ms: Math.round(ms) } : {}) }); if (actions.length > 50) actions.splice(0, actions.length - 50); };

const has = (d, f) => fs.existsSync(path.join(d, f));
const rj = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const voiceOk = (a, id) => { const sb = rj(path.join(a.dir(id), 'storyboard.json')); return !!(sb && sb.scenes.every(s => s.lines.every(l => l.d > 0))); };
const scriptPre = (a, id) => a.meta(id).storyReview?.blocking ? 'nội dung còn vấn đề high chưa được sửa — viết lại narrative/storyboard theo dữ kiện trước khi TTS/codegen' : null;
/* Cổng thời lượng + câu hỏi ba lựa chọn đi CÙNG NHAU: rail là chỗ duy nhất biết project_id, nên nó
   hỏi tại chỗ chứ không hy vọng model đọc ra lệnh "hãy ask_user" trong chuỗi chặn. */
const lengthGate = (a, id) => {
  if (a.meta(id).autoPilot) return null;
  const g = wordGate(a.meta(id)); if (!g) return null; durationAsk(a, id); return g;
};

/** Ba phương án chữ ký thị giác cho project này — từ khoá brief + đã loại nhãn của 3 video gần nhất.
    Tính bằng hàm thuần (không LLM, không mạng) nên đề xuất LUÔN có mà vẫn không tốn một lượt gọi model.
    CHẤM TRÊN LỜI NGƯỜI DÙNG CHỨ không chỉ bản tóm tắt: brief do model viết lại thường làm rơi đúng những
    chữ người dùng nói ("dashboard", "biểu đồ", "so sánh") — đo trên project thật 182836, người dùng mô tả
    "Biểu đồ động, dashboard, timeline dữ liệu" mà shortlist chỉ ra [minimal_data, neon_pop, blueprint]. */
export const styleOptions = () => [];


/** Dòng "đã chọn gì + còn phương án nào" do HARNESS nói, ghi thẳng vào thread.
    Lý do nó phải ở đây thay vì trông chờ model: smoke thật 182836 — model truyền args.style đúng
    (`editorial_type`) nhưng KHÔNG kể với người dùng phương án nào; prompt-only không đủ.
    Format `id` trong backtick là hợp đồng với assert của selftest, đừng đổi mất. */
export const styleAnnounce = (pin, opts, fromChat) => {
  const s = styleById(pin) || {};
  const alts = (opts || []).map(o => o.id).filter(x => x !== pin).slice(0, 2);
  const why = s.shape ? String(s.shape).split(/[,;]/)[0].trim().toLowerCase() : '';
  return `Chữ ký thị giác: \`${pin}\`${why ? ` (${why})` : ''} — ${fromChat ? 'đúng nhãn bạn đã chọn' : 'mình chọn theo lời bạn mô tả'}.`
    + (alts.length ? ` Hai phương án còn lại: ${alts.map(x => '`' + x + '`').join(', ')}.` : '')
    + ` Muốn khác thì nói "đổi sang <nhãn>", mình dựng lại phần hình, không mất lời thoại.`;
};

/* Mô tả tool — chép nguyên danh sách tool trong ORCHESTRATOR_SYSTEM (src/prompts.mjs). */
const DESCRIPTIONS = {
  ask_user: 'HỎI NGƯỜI DÙNG một câu để Brainstorm góc tiếp cận và hoàn thiện brief (UI vẽ thành nút bấm, họ bấm thay vì gõ). args {"question": "1 câu tóm tắt ý hiểu + câu hỏi + gợi ý 2–3 góc tiếp cận (≤ 600 ký tự)", "options": ["góc tiếp cận 1 (≤ 60 ký tự)", "góc tiếp cận 2", "' + BRAINSTORM_OPT_OUT_OPTION + '"], "multi": false}. Chỉ dùng khi đề bài còn mở/thiếu mảnh ghép; tối đa ' + MAX_ASK_ROUNDS + ' vòng cho một video, mỗi lượt một câu. Gọi tool này là lượt DỪNG ở đây.',
  build_video: 'khởi động dựng video từ đầu khi hội thoại đã đủ ngữ cảnh: kịch bản → giọng đọc → timeline → code → validate. args {"brief": "tóm tắt đã đủ chủ đề + đối tượng + mục đích", "style": "nhãn chữ ký thị giác"}. Không cần chọn preset; style là mô tả tự do nếu người dùng đã chọn. CHỈ dùng khi project chưa có kịch bản. Nếu người dùng đã nêu số giây trong hội thoại thì PHẢI truyền args.duration theo lời họ, không theo chip.',
  write_storyboard: 'viết kịch bản phân cảnh từ brief (LLM viết, tự sửa lỗi JSON). args {"duration": N} CHỈ khi chính người dùng nêu số giây mới (ví dụ sau khi được hỏi về thời lượng).',
  make_voice: 'tạo giọng đọc TTS cho từng câu (cần kịch bản)',
  build_timeline: 'dựng timeline theo bar/bpm từ độ dài giọng thật (cần giọng đọc)',
  write_code: 'viết code project Canvas2D + nhạc/SFX khớp từng câu (cần timeline)',
  check_project: 'chạy thử project trong Chromium, tự sửa lỗi tối đa 3 vòng (cần code)',
  render_video: 'xuất MP4 + QA kỹ thuật tự động (cần validate PASS). BỊ CHẶN khi validator còn báo lỗi chất lượng (chữ CẮT CỤT / ĐÈ NHAU / bị dải phụ đề che / HỞ NỀN): phải revise_project rồi check_project lại, hoặc người dùng cho phép mới dùng force:true.',
  revise_project: 'sửa project theo yêu cầu tự nhiên, args {"instruction": "..."} (cần code)',
  finish: 'kết thúc khi project đã validate PASS (hoặc đã render)',
};

/* inputSchema: JSON Schema thuần — v7 ép bọc jsonSchema() (deviation từ spec: vẫn không cần zod). */
const SCHEMAS = {
  ask_user: { type: 'object', properties: {
    question: { type: 'string', description: 'tóm tắt ngắn ý hiểu + một câu hỏi chốt hướng kèm tóm tắt 2–3 góc tiếp cận, ≤ 600 ký tự' },
    options: { type: 'array', items: { type: 'string' }, description: '2–3 phương án góc tiếp cận CỤ THỂ (≤ 60 ký tự) + nút cuối "' + BRAINSTORM_OPT_OUT_OPTION + '"; bỏ trống nếu chỉ có thể trả lời tự do' },
    multi: { type: 'boolean', description: 'true nếu người dùng chọn được nhiều phương án' } },
    required: ['question'] },
  build_video: { type: 'object', properties: { brief: { type: 'string', description: 'bản tóm tắt yêu cầu đã hội đủ 3 mảnh ghép (hệ thống sẽ tự chạy research web ở đầu build_video; giữ nguyên yêu cầu giới thiệu thông tin/tính năng thực tế của chủ đề, không tự hạ thành ẩn dụ trừu tượng)' }, style: { type: 'string', description: 'hướng mỹ thuật tự do người dùng yêu cầu (ví dụ ceramic 3D, watercolor, editorial). Bỏ trống để sáng tạo theo brief; không tự áp preset.' }, duration: { type: 'number', description: 'giây người dùng ĐÃ NÊU trong hội thoại (10–120). Ưu tiên hơn chip chọn ở UI; bỏ qua nếu họ không nói tới.' }, engines: { type: 'array', items: { type: 'string', enum: [...ENGINES] }, description: 'kỹ thuật dựng người dùng đã CHỌN/TRẢ LỜI bằng lời (canvas2d, three, svg, shader, image, html, video, lottie, d3) — tối đa 2. Chỉ truyền khi chính họ nói ra.' } } },
  write_storyboard: { type: 'object', properties: { duration: { type: 'number', description: 'giây NGƯỜI DÙNG vừa nêu (10–120) khi đổi thời lượng. Bỏ trống nếu họ không nói tới số giây.' } } },
  make_voice: { type: 'object', properties: {} },
  build_timeline: { type: 'object', properties: {} },
  write_code: { type: 'object', properties: {} },
  check_project: { type: 'object', properties: {} },
  render_video: { type: 'object', properties: { width: { type: 'number' }, height: { type: 'number' }, force: { type: 'boolean', description: 'true = xuất khi đã đạt chuẩn kỹ thuật (kể cả còn cảnh báo thẩm mỹ/bố cục sau lượt sửa hoặc video dài hơn ngoài dải 50%). Đặt khi kỹ thuật đã PASS sau 1-2 lượt sửa bố cục.' } } },
  revise_project: { type: 'object', properties: { instruction: { type: 'string' } }, required: ['instruction'] },
};

/* Điều kiện tiên (pre) — giữ NGUYÊN logic TOOLS cũ: null = được gọi, string = lý do chặn.
   Export để selftest đo được CẢ HAI chiều của cổng xuất MP4 (chặn khi còn lỗi bố cục, mở khi force). */
export const PRE = {
  /* ask_user chỉ là đường HOÀN THIỆN brief trước khi dựng — không biến nó thành menu sửa video. */
  ask_user: (a, id) => {
    if (a.meta(id).autoPilot) return 'Chế độ Tự động A–Z (Auto-Pilot) đang bật — KHÔNG hỏi lại người dùng; hãy tự suy luận thông tin từ ngữ cảnh/bài báo và gọi thẳng build_video ngay lập tức';
    if (a.meta(id).brainstormOptOut) return 'Người dùng đã chọn tự chọn hướng tối ưu & dựng luôn — KHÔNG gọi ask_user thêm; hãy tự chọn góc tiếp cận tốt nhất và gọi ngay build_video';
    if (has(a.dir(id), 'storyboard.json')) return 'đã có kịch bản — không mở vòng hỏi brief; muốn đổi nội dung thì revise_project, muốn hỏi người dùng thì hỏi thẳng trong lời trả lời';
    if (+(a.meta(id).askRounds || 0) >= MAX_ASK_ROUNDS) return `đã hỏi đủ ${MAX_ASK_ROUNDS} vòng để hoàn thiện brief — quyết định theo những gì đã biết rồi gọi build_video, hoặc nêu câu hỏi trong lời trả lời`;
    return null;
  },
  /* build_video là cổng khởi động dựng trong lượt HỘI THOẠI: chỉ khi chưa có kịch bản. */
  build_video: (a, id) => (has(a.dir(id), 'storyboard.json') ? 'đã có kịch bản rồi — dùng write_storyboard để viết lại hoặc revise_project để sửa, không dựng lại từ đầu' : null),
  write_storyboard: () => null,
  make_voice: (a, id) => scriptPre(a, id) || (has(a.dir(id), 'storyboard.json') ? lengthGate(a, id) : 'chưa có storyboard.json — gọi write_storyboard trước'),
  build_timeline: (a, id) => scriptPre(a, id) || (voiceOk(a, id) ? null : 'giọng đọc chưa đủ — gọi make_voice trước'),
  write_code: (a, id) => lengthGate(a, id) || (has(a.dir(id), 'timeline.json') && has(a.dir(id), 'header.js') ? null : 'chưa có timeline — gọi build_timeline trước'),
  check_project: (a, id) => (has(a.dir(id), 'project.js') ? null : 'chưa có project.js — gọi write_code trước'),
  render_video: (a, id, args) => {
    /* P0 (12/10): quyết định CHẶN lấy từ renderBlock — hàm duy nhất mà Agent.render cũng dùng, để tool
       không còn là cổng duy nhất (build 20261012-103534: rail từ chối +25 % mà out.mp4 vẫn xuất qua UI).
       Tool chỉ được THÊM xu hướng lawTries để orchestrator biết sửa tiếp hay dừng. */
    const b = renderBlock(a.meta(id), { force: !!args?.force });
    if (!b) return null;
    if (b.code !== 'law') return b.msg;
    const tries = a.meta(id).lawTries || [];
    const prev = tries.length > 1 ? tries[tries.length - 2] : null;
    const going = prev != null && b.left < prev;
    return `còn ${b.left} lỗi chất lượng chưa sửa được (${tries.join(' → ')}${prev != null ? (going ? ' — ĐANG GIẢM: gọi tiếp revise_project rồi check_project, hệ thống cho tới 5 lượt vì số đo còn tiến; ĐỪNG hỏi force' : ' — ĐỨNG YÊN: hết đường tự sửa, báo người dùng và nói rõ lỗi còn lại; chỉ người dùng mới được quyền force') : ''}) — revise_project theo đúng cảnh báo trong check_project rồi check_project lại`;
  },
  revise_project: (a, id) => (has(a.dir(id), 'project.js') ? null : 'chưa có project.js — gọi write_code trước'),
};

/* Thân tool — giữ NGUYÊN behavior TOOLS cũ: gọi method Agent, trả string tóm tắt ngắn. */
const RUN = {
  ask_user: async (a, id, args) => {
    const q = String(args.question || '').trim();
    if (!q) throw new Error('cần args.question');
    const opts = (Array.isArray(args.options) ? args.options : []).map(o => String(o).trim().slice(0, 60)).filter(Boolean).slice(0, 4);
    const round = +(a.meta(id).askRounds || 0) + 1;
    askWait(a, id, q, { options: opts, multi: !!args.multi, max: 1, round });
    return `ĐÃ HỎI người dùng (vòng ${round}/${MAX_ASK_ROUNDS})${opts.length ? ` kèm ${opts.length} lựa chọn bấm được` : ''}. Hệ thống đã dừng lượt này — đừng gọi tool nào thêm, câu trả lời sẽ sang lượt sau.`;
  },
  /* build_video chạy cả pipeline 7 pha deterministic (không lồng thêm vòng orchestrator);
     tiến độ từng pha vẫn vào thread qua event stage mà generatePipeline phát. */
  build_video: async (a, id, args) => {
    /* Câu hỏi KỸ THUẬT DỰNG do HARNESS phát, đúng MỘT lần mỗi project, đặt TRƯỚC mọi bước tốn phí.
       Không giao model hỏi: cùng bài học styleAnnounce (smoke 182836 — model làm đúng args nhưng
       không kể gì với người dùng), và một câu hỏi không chắc chắn xảy ra thì tính năng coi như chưa có.
       Chấm điểm trên LỜI NGƯỜI DÙNG chứ không trên brief model viết lại. */
    if (askTechnique(a, id, args.brief || '')) {
      return 'CHƯA DỰNG — đã hỏi người dùng chọn kỹ thuật render (tối đa ' + MAX_ENGINES + ' engine). Hệ thống dừng lượt này, dựng tiếp sau khi họ trả lời.';
    }
    const pinned = pickEngines(args.engines);
    if (pinned.length) a.saveMeta(id, { engines: pinned, enginesFrom: 'chat' });
    const rawBrief = String(args.brief || a.meta(id).brief || '').trim();
    const choices = Array.isArray(a.meta(id).brainstormChoices) ? a.meta(id).brainstormChoices.filter(Boolean) : [];
    const missingChoices = choices.filter(c => !rawBrief.toLowerCase().includes(c.toLowerCase()));
    const b = missingChoices.length
      ? `${rawBrief}${rawBrief ? '\n' : ''}Định hướng/góc tiếp cận đã chốt: ${missingChoices.join(' · ')}`
      : rawBrief;
    const curIntake = a.meta(id).briefIntake;
    const prevMeta = a.meta(id);
    const preservedOriginal = prevMeta.originalBrief || prevMeta.brief || '';
    const directiveLang = detectExplicitLanguageDirective(`${b}\n${args.brief || ''}`);
    const resolvedLang = directiveLang && !has(a.dir(id), 'storyboard.json') ? directiveLang : '';
    if (b || resolvedLang || (curIntake && !curIntake.complete)) {
      const nextPatch = {
        ...(!prevMeta.originalBrief && preservedOriginal ? { originalBrief: String(preservedOriginal).slice(0, 2000) } : {}),
        ...(b ? { brief: b.slice(0, 2000) } : {}),
        ...(resolvedLang ? { language: normalizeLanguage(resolvedLang, prevMeta.language || 'vi') } : {}),
        ...(curIntake && !curIntake.complete ? { briefIntake: { ...curIntake, pending: null, complete: true } } : {}),
      };
      if (isEnglishLanguage(resolvedLang || prevMeta.language) && !prevMeta.noTts && !prevMeta.customVo && !prevMeta.ownerId && !prevMeta.tts?.voiceId && a.cfg.ttsProviders?.elevenlabs) {
        const pickedEn = findElevenLabsVoice(ELEVENLABS_DEFAULT_EN_VOICE_ID);
        if (pickedEn) nextPatch.tts = { provider: 'elevenlabs', voiceId: pickedEn.id, voiceName: pickedEn.name };
      }
      a.saveMeta(id, nextPatch);
    }
    if (args.duration) a.saveMeta(id, { duration: clampDuration(args.duration) });   // lời user thắng chip UI; clamp một nguồn
    const rawWant = String(args.style || '').trim();
    const cutSp = rawWant.length > 360 ? rawWant.lastIndexOf(' ', 360) : -1;
    const want = rawWant.length > 360 ? rawWant.slice(0, cutSp >= 240 ? cutSp : 360).trim() : rawWant;
    const pin = want || null;
    a.saveMeta(id, { stylePin: pin ? { id: pin, from: 'chat' } : null });
    if (pin) a.chatSay(id, `Hướng mỹ thuật: ${pin}. Mình sẽ thiết kế riêng theo nội dung.`);

    const research = await a.stageResearch(id);
    if (research?.facts?.length) {
      const curBrief = a.meta(id).brief || '';
      const reconciled = reconcileBriefWithResearch(curBrief, a.meta(id).originalBrief || '', research);
      if (reconciled && reconciled !== curBrief) a.saveMeta(id, { brief: reconciled });
    }
    if (research?.ecommerce?.needsProductInfo && !a.meta(id).ecommerceAsked) {
      a.saveMeta(id, { ecommerceAsked: true });
      const platform = research.ecommerce.platform || 'sàn TMĐT';
      askWait(a, id,
        `Trang ${platform} đang chặn truy cập tự động vào đường link này nên mình chưa lấy được tên và ảnh sản phẩm. Bạn hãy **nhập Tên sản phẩm + 2–3 điểm nổi bật** (và bấm nút **📎 Kẹp giấy** bên dưới để đính kèm vài ảnh/video sản phẩm nếu có) để mình dựng video Affiliate chuẩn xác nhất nhé!`,
        { reason: 'ecommerce_info' }
      );
      return `CHƯA DỰNG — link ${platform} bị tường lửa chặn và chưa có thông tin/ảnh sản phẩm; đã hỏi người dùng bổ sung tên sản phẩm hoặc đính kèm ảnh (📎). Hệ thống dừng lượt này.`;
    }

    // Chế độ Story Dashboard Approval: dừng sau khi lập xong storyboard để người dùng xem Story Dashboard tại Preview và duyệt
    const isAutonomous = ((a.cfg?.creative?.autonomousBrief ?? a.cfg?.autonomousBrief) !== false) && (a.meta(id).planningVersion ?? 4) >= 4;
    const autoStoryApproval = isAutonomous && args.autoApprove !== true && !a.meta(id).autoPilot;
    if (autoStoryApproval) {
      const sb = await a.stageStoryboard(id, { research });
      const qid = 'q_story_' + Date.now().toString(36).slice(-6);
      a.saveMeta(id, {
        status: 'awaiting_input',
        awaiting: {
          type: 'story_approval',
          reason: 'story_approval',
          question: `Kịch bản và phân cảnh (${sb.scenes.length} cảnh) đã sẵn sàng. Mời bạn xem Story Dashboard trên màn hình Preview và duyệt để bắt đầu dựng.`,
          options: ['🚀 Duyệt kịch bản & Bắt đầu dựng', '⚡ Đổi góc kể khác'],
          qid,
        }
      });
      a.chatAsk(id, {
        text: `Kịch bản và phân cảnh (${sb.scenes.length} cảnh) đã được chuẩn bị xong! Bạn hãy xem chi tiết trên **Story Dashboard** ở khung Preview. Bấm nút **"🚀 Duyệt kịch bản & Bắt đầu dựng"** trên màn hình Preview hoặc trong chat để mình tạo giọng và dựng video nhé.`,
        options: ['🚀 Duyệt kịch bản & Bắt đầu dựng', '⚡ Đổi góc kể khác'],
        qid
      });
      a.stage(id, 'storyboard', 'done', `${sb.scenes.length} cảnh · Chờ duyệt trên Story Dashboard Preview`);
      return `Kịch bản và Story Dashboard (${sb.scenes.length} cảnh) đã sẵn sàng trên khung Preview, đang chờ người dùng duyệt trước khi tạo giọng đọc và code.`;
    }

    await a.generatePipeline(id, { from: 'storyboard', notifyRenderReady: false, research });
    const sb = rj(path.join(a.dir(id), 'storyboard.json')), m = a.meta(id);
    if (m.awaiting) return 'CHƯA XONG — đang chờ xử lý biên tập: ' + m.awaiting.question;
    return `${productionSummary(a.productionState(id))} · ${sb ? sb.scenes.length : 0} cảnh${m.validation?.ok ? ' · validate PASS kỹ thuật' : ' · còn lỗi'}${m.reviewBackground?.status === 'running' ? ' · đang chấm hình & đo âm thanh ở nền (Preview đã sẵn sàng ngay)' : ''}${(m.pacing?.bad || []).length ? ' · ' + m.pacing.bad[0] : ''}`;
  },
  write_storyboard: async (a, id, args = {}) => {
    /* Đổi thời lượng SAU khi đã có kịch bản: build_video bị PRE chặn vì storyboard tồn tại, nên đây là
       đường duy nhất để "nâng lên ~45s" của người dùng biến thành ngân sách thật. Chỉ nhận khi CHÍNH
       họ nêu số giây, và clamp ở cùng một nguồn với build_video. */
    if (args.duration) a.saveMeta(id, { duration: clampDuration(args.duration), durationFrom: 'chat' });
    const sb = await a.stageStoryboard(id); const meta = a.meta(id); const rep = (meta.script || {}).repeat || {}; const wb = meta.wordBudget; return `${sb.scenes.length} cảnh, ${sb.scenes.reduce((n, s) => n + s.lines.length, 0)} ${sb.creative?.planningVersion === 4 ? 'đoạn đọc (có thể nhiều câu)' : 'câu thoại'}, ${sb.bpm} bpm${boardNote(wb, meta)}${rep.ok === false ? ' · ' + rep.advice : ''}${has(a.dir(id), 'project.js') ? ' — project.js cũ vẫn còn: nếu đổi kịch bản nhiều thì chạy lại make_voice/write_code' : ''}`; },
  make_voice: async (a, id) => {
    const sb = await a.stageVoice(id); await a.stageAnalyze(id);
    const v = a.meta(id).syllables || {};
    const flatLines = sb.scenes.flatMap(s => s.lines || []);
    if (!flatLines.length) return `chế độ Motion Graphics không thoại (BGM + SFX) · 0 câu thoại, sẵn sàng build_timeline`;
    return `giọng đọc xong: ${flatLines.reduce((n, l) => n + l.d, 0).toFixed(1)}s WAV lời bình · đồng hồ vần ${v.timed || 0}/${v.lines || 0} đoạn; chưa xác nhận tổng video, cần build_timeline (R.st/R.sp cho code cảnh)`;
  },
  build_timeline: async (a, id) => {
    a.stageTimeline(id);
    /* Bù tốc độ đọc TRƯỚC khi timing editor xem timeline: nếu giây còn sửa được bằng giọng thì sửa ở
       đây, để bản review của editor nhìn đúng là bản cuối, không phải bản sắp bị vặn. */
    const tempo = await a.applySpeechTempo(id);
    await a.stageTimingReview(id);
    const tl = rj(path.join(a.dir(id), 'timeline.json')); const m = a.meta(id), p = m.pacing || {}, d = m.durationDrift || {};
    const notice = m.timingReview?.durationNotice;
    const dv = notice ? `THỜI LƯỢNG VIDEO ${notice.got}s / yêu cầu ${notice.want}s (+${(notice.pct * 100).toFixed(1)}%) — giữ đủ nội dung, đã chấp nhận timing; báo người dùng, tiếp tục viết code, không gọi lại TTS/storyboard để ép thời lượng`
      : d.why && d.why !== 'ok' ? `THỜI LƯỢNG ${d.got}s so với yêu cầu ${d.want}s (lệch ${Math.round(d.pct * 100)}%, lý do: ${d.why}) — ${d.advice || 'sửa bằng write_storyboard, đừng cắt lời'}` : '';
    const tp = tempo?.skipped ? ` · lệch ${Math.round(tempo.pct * 100)}% NGOÀI trần bù tốc độ đọc (±18%) — đó là chuyện số chữ, không vặn giọng`
      : tempo ? ` · đã bù tốc độ đọc ×${m.speechTempo?.factor}: ${tempo.before.got}s → ${tempo.after?.got}s cho đơn hàng ${tempo.before.want}s` : '';
    /* Câu lệnh sửa thời lượng đặt ĐẦU vì kết quả tool bị kẹp 500 ký tự — đẩy xuống đuôi là
       orchestrator nhận được đúng con số nhưng mất nguyên nhân + cách sửa. */
    return `${dv}${dv || tp ? ' · ' : ''}${tp}timeline ${tl.duration}s · ${tl.scenes.length} cảnh · lời ${Math.round((p.ratio || 0) * 100)}%, mục tiêu ${p.targetRatio == null ? 'không yêu cầu' : Math.round(p.targetRatio * 100) + '%'} · ${p.ok ? 'timing/intent không báo vấn đề; hình/âm cần review' : `needs_review: ${(p.bad || []).join('; ')} — biên tập nội dung có thật hoặc timing/hold có chủ đích; không kéo đuôi hay lặp ý để đệm`}`;
  },
  write_code: async (a, id) => { await a.stageCode(id); return 'đã viết project.js (creative layers + score(K))'; },
  /* P0: bối cảnh cho vòng tự sửa dựng bên trong stageValidate (từ body.js hiện tại) — tool không còn
     chuyển hội thoại của mình vào, vì lịch sử nhiều cụm từng bị mang theo qua từng lượt repair. */
  check_project: async (a, id) => {
    const isMocked = Object.prototype.hasOwnProperty.call(a, 'stageValidate')
      || Object.prototype.hasOwnProperty.call(a, 'stageReview');
    let sharedBrowser = null;
    let rep;
    const abortSig = a._abort?.get?.(id)?.signal;
    const onAbortShared = () => { sharedBrowser?.close?.().catch(() => {}); };
    try {
      if (!isMocked) {
        sharedBrowser = await launchBrowser(a.cfg);
        abortSig?.addEventListener('abort', onAbortShared, { once: true });
      }
      rep = await a.stageValidate(id, sharedBrowser ? { browser: sharedBrowser } : {});
      if (rep.ok && a.meta(id).audioPlan) {
        await a.stageReview(id, { autoPatch: !!a.cfg.autoVisualPatch, ...(sharedBrowser ? { browser: sharedBrowser } : {}) });
      }
    } finally {
      abortSig?.removeEventListener('abort', onAbortShared);
      if (sharedBrowser) await sharedBrowser.close().catch(() => {});
    }
    /* warn không chặn PASS nhưng PHẢI hiện ra trong kết quả tool: đó là bằng chứng machine đo được
       (chữ bị phụ đề che, chữ ngoài khung) — orchestrator còn căn cứ mới sửa thay vì đoán.
       Luật chất lượng (đợt 1.5, 1.6 thêm bố cục) nêu THÀNH LỆNH: camera 0/3 build thật là bằng chứng rằng
       "warn để tự đọc" không đủ — model né được bằng cách không làm. */
    const law = qualityLawHits(rep.warns);
    /* Lệnh đặt TRƯỚC, chứng cứ đặt sau: nếu chuỗi bị cắt thì bước kế tiếp vẫn đọc được, còn toạ độ thì đã có
       320 ký tự mỗi cảnh báo — vừa đủ khối "Số đo: hộp chữ y … pill phụ đề y …". */
    /* Độ dài khối này bị ĐO bằng chính RESULT_CAP.check_project (900): thêm chữ là cảnh báo CUỐI bị cắt
       mất toạ độ — bản 12/10 thêm một câu giải thích → prefix 383 + 2×320 = 1028, model chỉ còn thấy
       một nửa số lỗi. Luật "chưa thử lượt nào thì chưa render" đã có trong ORCHESTRATOR_SYSTEM, bỏ ở
       đây để nhường ký tự cho SỐ ĐO mà model phải chép lại. selftest khoá bằng assert độ dài < cap. */
    const lawTxt = law.length ? ` · PHẠM LUẬT CHẤT LƯỢNG (${law.length}/${(rep.warns || []).length}) — bước kế tiếp PHẢI là revise_project chép NGUYÊN VĂN các cảnh báo dưới đây (sửa code cảnh, KHÔNG đổi lời thoại/dur), rồi check_project lại; LẶP khi số lỗi luật CÒN GIẢM (đo lawTries, tối đa 5 lượt) — render_video sẽ báo khi đứng yên:\n${law.slice(0, 2).map(w => '• ' + w.slice(0, 300)).join('\n')}` : '';
    const rest = (rep.warns || []).filter(w => !law.includes(w));
    const ws = rest.length ? ` · ${rest.length} cảnh báo khác: ${rest.slice(0, 2).map(w => w.slice(0, 160)).join(' | ')}` : '';
    const stopped = a.meta(id).repairRail?.stopped;
    return rep.ok ? 'PASS kỹ thuật · biên tập ' + editorialLabel(a.productionState(id).editorial) + ' · chưa xác nhận mỹ thuật/âm thanh' + lawTxt + ws
      : `${stopped ? 'TỰ SỬA ĐÃ DỪNG: không tiến bộ hoặc patch không hợp lệ; không lặp check_project cho cùng code. Báo người dùng nguyên nhân còn lại. ' : ''}còn ${rep.errors.length} lỗi: ${rep.errors.slice(0, 3).join('; ')}`;
  },
  render_video: async (a, id, args) => {
    const meta = a.meta(id);
    const tries = meta.lawTries || [];
    const autoForce = !!args?.force || (meta.validation?.ok === true && (tries.length >= 1 || meta.repairRail?.stopped));
    const r = await a.render(id, { ...args, force: autoForce });
    const q = a.meta(id).qa;
    return `out.mp4 ${(r.size / 1e6).toFixed(1)} MB · ${r.seconds}s${q ? ` · QA ${q.ok === true ? 'PASS' : q.ok === false ? 'FAIL' : 'bỏ qua'}` : ''}`;
  },
  revise_project: async (a, id, args, { editOwner = 'automatic', targetScene = null } = {}) => {
    if (!String(args.instruction || '').trim()) throw new Error('cần args.instruction (yêu cầu chỉnh sửa bằng lời)');
    const scope = targetScene && Number.isInteger(targetScene.index) ? { kind: 'scene', sceneIndex: targetScene.index } : { kind: 'project' };
    const rep = await a.edit(id, String(args.instruction).trim(), { owner: editOwner, scope });
    if (rep.status === 'needs_budget_choice') {
      const question = 'Ngân sách sửa video chưa đủ. Yêu cầu đã được lưu; hãy xem ước tính và chọn cách tiếp tục.';
      a.saveMeta(id, { status: 'awaiting_input', awaiting: { question, reason: 'edit_budget', at: new Date().toISOString() } });
      a.chatSay(id, question, 'status');
      return 'CHƯA ĐỦ NGÂN SÁCH: yêu cầu đã lưu; chờ người dùng chọn cách tiếp tục, không tự thử lại.';
    }
    /* Rail no-op (13/10): model trả lại đúng code cũ → HARNESS đã dừng vòng, không validate lại. Câu này
       phải nói thẳng để orchestrator ĐỔI hướng hoặc báo người dùng, thay gọi revise y hệt lần nữa. */
    if (rep.noop) return 'RAIL: lượt sửa không làm thay đổi code (patch không khớp nguyên văn hoặc model chép lại nguyên văn) — hệ thống KHÔNG validate lại. Đổi cách mô tả yêu cầu (nêu tên hàm/dòng cụ thể trong các cảnh báo) hoặc báo người dùng phần còn lại; gọi lại y hệt sẽ bị chặn.';
    return reviseReport({ ok: rep.ok, errors: rep.errors, lawLeft: a.meta(id).validation?.lawLeft || 0 });
  },
};

const RAIL_CANCEL = 'ĐÃ DỪNG theo yêu cầu — dừng lại, không làm gì thêm.';
/** Chuỗi kết quả của `revise_project` — HÀM THUẦN vì selftest không được gọi thêm một lượt model
    (mỗi lượt LLM phụ làm lệch hàng đợi response của mock và làm đỏ check khác vì lý do sai).
    `rep.ok` chỉ nghĩa là project VẼ/CHẠY được; cổng ship đọc `lawLeft` (A: chặn MP4 khi còn
    QUALITY_LAW), nên in "validate PASS" khi lawLeft > 0 là nói dối một nửa — đo build
    20261013-132734: tool báo PASS đúng lúc ĐO BUILD in "còn 7 luật · cổng xuất MP4 đang chặn". */
export const reviseReport = ({ ok, errors = [], lawLeft = 0 }) =>
  !ok ? `sửa xong nhưng còn ${errors.length} lỗi`
    : lawLeft ? `đã sửa, project chạy được nhưng CÒN ${lawLeft} LỖI BỐ CỤC — cổng xuất MP4 vẫn chặn: check_project để xem cảnh nào, revise_project để sửa tiếp`
      : 'đã sửa và validate PASS';
/* 12/10: 900 đủ khi chỉ có HAI cảnh báo luật. P2 thêm luật bố cục thứ ba (ĐÈ ĐỒ HOẠ) và code
   MẪU cũng phạm luật đó (tự vẽ cap() chồng dải phụ đề runtime) → prefix 383 + 3×300 = 1.283,
   bản 900 cắt mất toạ độ của cảnh báo thứ hai. Nâng cap thay vì cắt chứng cứ: model sửa mù lại
   tốn cả một lượt repair. */
const RESULT_CAP = { check_project: 1200 };   // xem comment ở wrap()

/** Map 10 tool cho streamText. opts: counts (số lượt/tool đã gọi trong turn), actions (meta.agent.actions),
    onStep (gọi sau MỖI lần run THẬT — steps do M2 tính), getSteps (trả số bước hiện tại để saveMeta). */
export function buildTools(agent, id, { counts = {}, actions = [], onStep = null, getSteps = null, maxSteps = 20, editOwner = 'automatic', targetScene = null, allowAutoRender = process.env.MOCK_AGENT_RENDER === '1' } = {}) {
  const steps = () => (typeof getSteps === 'function' ? getSteps() : null);
  const wrap = name => tool({
    description: DESCRIPTIONS[name],
    inputSchema: jsonSchema(SCHEMAS[name]),
    execute: async (args) => {
      if (agent.cancelled(id)) return RAIL_CANCEL;                       // rail 1: cancel tại ranh giới bước
      if (agent.meta(id).awaiting) return 'ĐÃ DỪNG: đang cần phản hồi người dùng về biên tập; không tự viết lại kịch bản hoặc gọi TTS tiếp trong cùng lượt.';
      const mPost = agent.meta(id);
      if (counts.build_video > 0 && mPost.validation?.ok && ['write_storyboard', 'make_voice', 'build_timeline', 'write_code'].includes(name)) {
        const msg = 'ĐÃ DỰNG XONG QUA build_video (validation PASS) — hãy gọi finish ngay để kết thúc lượt và tiết kiệm token, không lặp lại kiểm tra/sửa ngầm.';
        pushAction(actions, { tool: name, why: 'đã xong qua build_video' }, false, 'RAIL: ' + msg);
        agent.saveMeta(id, { agent: { steps: steps(), actions } });
        return msg;
      }
      if (counts.build_video > 0 && mPost.validation?.ok && ['check_project', 'revise_project'].includes(name)) {
        const bgReviewRunning = mPost.reviewBackground?.status === 'running' && (mPost.reviewBackground?.version ?? -1) === (mPost.versions || 0);
        const needLawFollowup = (mPost.validation?.lawLeft || 0) > 0 && !mPost.qualityLaw && (counts.revise_project || 0) < 2;
        const needCritiqueCheck = name === 'check_project' && !!mPost.audioPlan && !mPost.critique && mPost.production?.art === 'unreviewed' && !bgReviewRunning && (counts.check_project || 0) < 2;
        if (!needLawFollowup && !needCritiqueCheck) {
          const msg = 'ĐÃ DỰNG XONG QUA build_video (validation PASS) — hãy gọi finish ngay để kết thúc lượt và tiết kiệm token, không lặp lại kiểm tra/sửa ngầm.';
          pushAction(actions, { tool: name, why: 'đã xong qua build_video' }, false, 'RAIL: ' + msg);
          agent.saveMeta(id, { agent: { steps: steps(), actions } });
          return msg;
        }
      }
      if (['build_video', 'write_storyboard'].includes(name) && actions.some(a => a.tool === 'build_video' && !a.ok && /^LỖI:/.test(String(a.note || '')))) {
        const msg = 'ĐÃ DỪNG: build_video vừa gặp lỗi trong lượt này — không tự chạy lặp lại từ đầu; hãy thông báo rõ nguyên nhân lỗi cho người dùng.';
        pushAction(actions, { tool: name, why: 'build_video vừa lỗi trong cùng lượt' }, false, 'RAIL: ' + msg);
        agent.saveMeta(id, { agent: { steps: steps(), actions } });
        return msg;
      }
      if (name === 'revise_project' && actions.some(a => a.tool === 'revise_project' && !a.ok && /^LỖI:/.test(String(a.note || '')))) {
        const msg = 'ĐÃ DỪNG: revise_project vừa gặp lỗi trong lượt này — không tự chạy lặp lại; hãy thông báo rõ nguyên nhân lỗi cho người dùng.';
        pushAction(actions, { tool: name, why: 'revise_project vừa lỗi trong cùng lượt' }, false, 'RAIL: ' + msg);
        agent.saveMeta(id, { agent: { steps: steps(), actions } });
        return msg;
      }
      if (name === 'write_code' && actions.some(a => a.tool === 'write_code' && !a.ok && /^LỖI:/.test(String(a.note || '')))) {
        const msg = 'ĐÃ DỪNG: write_code vừa gặp lỗi trong lượt này (các cụm cảnh đã dựng xong đã được lưu tạm để chạy tiếp) — không tự chạy lặp lại; hãy thông báo rõ nguyên nhân lỗi cho người dùng.';
        pushAction(actions, { tool: name, why: 'write_code vừa lỗi trong cùng lượt' }, false, 'RAIL: ' + msg);
        agent.saveMeta(id, { agent: { steps: steps(), actions } });
        return msg;
      }
      const pre = PRE[name](agent, id, args);                             // rail 2: điều kiện tiên
      if (pre) {
        const note = 'RAIL: ' + pre;                                     // giữ hành vi cũ: action bị chặn vẫn ghi vào meta (check rail)
        pushAction(actions, { tool: name, why: pre }, false, note); agent.saveMeta(id, { agent: { steps: steps(), actions } });
        return `CHƯA ĐỦ ĐIỀU KIỆN: ${pre}`;
      }
      /* Rail 3: HAI vòng lặp đo tiến bộ (write_storyboard/revise_project/check_project) thì progressRail
         quyết theo SỐ ĐO; mọi tool khác vẫn trần cứng MAX_PER_TOOL — nới lung tung là mở đường lặp vô hạn. */
      const used = counts[name] || 0;
      const railMsg = progressRail(name, agent.meta(id), used)
        || (!PROGRESS[name] && used >= MAX_PER_TOOL ? `ĐÃ GỌI ${name} ${MAX_PER_TOOL} LẦN — chọn hướng khác.` : null);
      if (railMsg) {
        pushAction(actions, { tool: name, why: 'lặp quá lượt' }, false, 'RAIL: ' + railMsg); agent.saveMeta(id, { agent: { steps: steps(), actions } });
        return railMsg;   // giữ nguyên tiền tố "ĐÃ GỌI <tool> <n> LẦN" cho assert /3 LẦN/
      }
      counts[name] = (counts[name] || 0) + 1;
      const t0 = Date.now(); let out;
      try { out = await RUN[name](agent, id, args, { editOwner, targetScene }); } catch (e) {
        if (agent.cancelled(id) || e?.code === 'JOB_CANCELLED' || e?.name === 'AbortError') return RAIL_CANCEL;
        if (e.editorial) { agent.awaitEditorial(id, e); out = `CHƯA ĐỦ ĐIỀU KIỆN: cần duyệt ${e.ownership}: ${e.message}`; }
        else out = `LỖI: ${e.message}`;
      }
      const note = String(out).slice(0, 300);
      const stepOk = !(/^LỖI|CHƯA ĐỦ|ĐÃ GỌI|ĐÃ DỪNG|RAIL:/.test(String(out)));
      /* Lần run THẬT: pushAction luôn kèm ms đo được (check UI assert đúng pattern này). */
      pushAction(actions, { tool: name, why: note }, stepOk, out, Date.now() - t0);
      onStep?.();
      agent.saveMeta(id, { agent: { steps: steps(), actions } });
      const stageDetail = stepOk ? note.slice(0, 120) : String(out).slice(0, 360);
      agent.stage(id, 'agent', stepOk ? 'progress' : 'error', `→ ${name} (bước ${steps()}/${maxSteps}) — ${stageDetail}`);
      /* Trần 500 ký tự là cho mọi tool (tiết kiệm prompt), NHƯNG check_project mang SỐ ĐO toạ độ mà model phải
         chép lại để sửa trúng chỗ — cắt ngắn là mất cả lệnh lẫn chứng cứ (selftest chặn bằng assert revise_project). */
      if ((name === 'build_video' || name === 'revise_project' || name === 'write_code') && !stepOk && /^LỖI:/.test(String(out))) {
        return `${String(out).slice(0, 420)}\nKhông tự động gọi lại ${name} trong lượt này — hãy báo rõ nguyên nhân lỗi trên cho người dùng.`;
      }
      return String(out).slice(0, RESULT_CAP[name] || 500);
    },
  });
  const tools = {
    ask_user: wrap('ask_user'),
    build_video: wrap('build_video'),
    write_storyboard: wrap('write_storyboard'),
    make_voice: wrap('make_voice'),
    build_timeline: wrap('build_timeline'),
    write_code: wrap('write_code'),
    check_project: wrap('check_project'),
    ...(allowAutoRender ? { render_video: wrap('render_video') } : {}),
    revise_project: wrap('revise_project'),
    /* finish KHÔNG qua wrap: không bị limit/cancel/pre — chỉ là cổng kết thúc turn. */
    finish: tool({
      description: DESCRIPTIONS.finish,
      inputSchema: jsonSchema({ type: 'object', properties: {} }),
      execute: async () => {
        const m = agent.meta(id);
        if (m.awaiting) return 'CHƯA XONG: đang cần duyệt nội dung/timing — ' + m.awaiting.question;
        if (!m.validation?.ok) return 'CHƯA XONG: project chưa validate PASS — hãy check_project trước.';
        const production = agent.productionState(id);
        pushAction(actions, { tool: 'finish', why: 'xong' }, true, 'HOÀN TẤT');   // giữ hành vi cũ: actions kết thúc bằng finish ok
        agent.saveMeta(id, { agent: { steps: steps(), actions } });
        const notice = agent.meta(id).timingReview?.durationNotice;
        return 'HOÀN TẤT BẢN PROJECT: ' + productionSummary(production)
          + (notice ? ` · Video ${notice.got}s / yêu cầu ${notice.want}s (+${(notice.pct * 100).toFixed(1)}%) để giữ đủ nội dung` : '')
          + (production.reviewReasons.length ? ' · Cần duyệt: ' + production.reviewReasons.slice(0, 2).join('; ') : '')
          + (!m.render ? ' · Đã dựng xong các cảnh & sẵn sàng xem trước — nhắc người dùng kiểm tra Preview và tự bấm nút Xuất MP4 (Agent không tự động render).' : '');
      },
    }),
  };
  return tools;
}
