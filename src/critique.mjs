/* P1 — CRITIC THỊ GIÁC: một model nhìn KHUNG HÌNH thật và nói khung nào sai gì.
   Lý do tồn tại: mọi cổng hiện có đo HÌNH HỌC + ĐIỂM ẢNH theo luật máy viết; những lỗi mà người xem thấy
   ngay ("hộp QUICKSTART trống", "biểu đồ không phải thứ đang nói", "bốn cảnh liên tiếp cùng một bố cục")
   không nằm trong danh sách luật nào. Và "tự chấm" trong prompt codegen KHÔNG phải kiểm định độc lập:
   model tự khen chính code nó vừa viết. Ở đây model không thấy code — chỉ thấy ảnh + chữ của cảnh.

   Chế độ đầu = CHẨN ĐOÁN: kết quả vào `meta.critique` + thread chat, KHÔNG chặn ship. Bài học CR4:
   một cảnh báo dương giả mà chặn thì người dùng phải đi tắt cổng, và cổng chết từ đó. */
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser, startStaticServer, pageUrl } from './browser.mjs';
import { canvasFor } from './validate.mjs';
import { resolveModelFor } from './llm.mjs';
import { repairCommonJsonGlitches, stripThinkingTags } from './llm-compat.mjs';
import { sequenceSamples, reviewOwner } from './review-loop.mjs';
import { styleGuideReviewContext, resolveVisualPresentation } from './style-guides.mjs';

/* Sentinel nằm trong system prompt để mock (và người đọc dump) nhận ra vai này. */
export const CRITIC_SENTINEL = 'GIÁM KHẢO HÌNH ẢNH';
const SEVERITIES = ['high', 'med', 'low', 'info'];

export const CRITIC_SYSTEM = `Bạn là ${CRITIC_SENTINEL} của một video motion graphics. Bạn được phát: luận điểm của video, và theo TỪNG CẢNH một khung hình chụp lúc cảnh đang chạy + đúng những chữ mà cảnh đó nói/vẽ ra.
Bạn CHỈ chấm những gì nhìn thấy trong ảnh. Bạn KHÔNG thấy code và KHÔNG viết code — không sửa, không giải thích kỹ thuật, không khen.
Nhìn như người xem mới: trong 1 giây đầu của mỗi cảnh, họ có hiểu cảnh đó đang nói gì không, và hình có phải THỨ ĐANG ĐƯỢC NÓI không.

Bốn loại lỗi cần tìm (đọc ảnh mà thấy thì báo, không thấy thì im — đừng bịa lỗi để đủ bộ):
1. KHUNG TRỐNG / CHỖ GIỮ CHỖ: hộp có viền, có nhãn khung, nhưng bên trong không có nội dung thật (không có số liệu, không có chữ có nghĩa, chỉ là nền trơn).
2. HÌNH KHÔNG ĐÚNG THỨ ĐANG NÓI: lời nói một thứ, hình vẽ một thứ khác, hoặc hình là ví dụ trừu tượng trong khi lời nói một con số/tên cụ thể đáng ra được vẽ ra.
3. CHỮ VÔ NGHĨA HOẶC ĐÈ NHAU: nhãn trang trí không phục vụ nội dung (chữ có thể bổ sung lời); chữ nằm đè lên đồ hoạ/biểu đồ; chữ sát mép đến mức nghi bị cắt.
4. LẶP BỐ CỤC: nhiều cảnh liên tiếp trông gần như nhau (cùng một kiểu card, cùng vị trí), video không tiến.

Với hộp lớn chứa ít chữ, ưu tiên đề nghị thu nhỏ/bỏ hộp hoặc đưa chữ ra cạnh hình. Chữ có nghĩa đã là
nội dung thật; không yêu cầu thêm thông số chỉ để lấp hộp. Tuyệt đối không đề xuất bịa FLOPS, băng thông,
thời gian phản hồi, độ chính xác hoặc xác suất. Hộp nền đục che vật thể/luồng dữ liệu/nhãn là lỗi bố cục,
kể cả khi chữ trong hộp đọc được. Yêu cầu dành vùng riêng cho chữ và giữ thông tin của hình nhìn thấy rõ.

5. DỮ KIỆN BỊ BỊA: so chữ/số nhìn thấy với dữ kiện brief; giờ mở cửa, giảm giá, khoảng cách, số liệu không có trong facts là vấn đề.
6. NGÔN NGỮ THỊ GIÁC & CHẾ ĐỘ TRÌNH BÀY: concept có hợp genre/cảm xúc/chủ đề không? Nếu brief ghi chế độ \`world_action\` (diễn hoạt vật thể & môi trường khớp lời, không chữ slide): TUYỆT ĐỐI KHÔNG chê thiếu tiêu đề chữ/thẻ số liệu trên đỉnh màn; ngược lại hãy BẮT LỖI nếu cảnh vẽ banner/tiêu đề to như slide thuyết trình đè lên không gian, hoặc để vật thể trơ trọi trên nền gradient web không có bối cảnh thực tế khớp lời. Không ép abstract/music/poetry phải giải thích bằng lời.

Cách trả lời — CHỈ một khối json, không thêm lời nào:
{"problems":[{"scene":<số thứ tự cảnh, bắt đầu từ 1>,"problem":"<một câu mô tả thứ nhìn thấy, cụ thể tới mức người sửa không phải đoán>","severity":"high|med|low|info","suggestion":"<một câu nói phải đổi gì trong cảnh đó>"}]}
Không có lỗi thì trả {"problems":[]}. Đừng xin file, đừng hỏi lại, đừng mô tả bạn đang làm gì.`;

export function critiquePrompt({ title = '', thesis = '', arc = [], scenes = [], creative = null, brief = '', style_guides, style_id, onlyScenes = null } = {}) {
  const onlySet = Array.isArray(onlyScenes) && onlyScenes.length
    ? new Set(onlyScenes.map(Number).filter(Number.isFinite))
    : null;
  const presentationMode = resolveVisualPresentation({
    visualPresentation: creative?.visualPresentation || '',
    style_guides,
    style_id,
    scriptGenre: creative?.scriptGenre || '',
    archetype: creative?.archetype || '',
    brief: brief || title,
    noTts: creative?.narration === 'none',
  });
  const body = scenes.map((s, i) => {
    if (onlySet && !onlySet.has(i + 1)) return null;
    const lines = s.lines || [];
    const say = (s.say && s.say.length ? s.say : lines.map(l => (typeof l === 'string' ? l : (l && (l.text || l.say))) || ''))
      .filter(Boolean);
    const on = (s.on && s.on.length ? s.on : lines.map(l => (typeof l === 'string' ? '' : l && l.on) || '').filter(Boolean));
    /* Chỉ đưa chữ CÓ THẬT của cảnh (lời + nhãn trên màn). Không đưa code, không đưa "kỳ vọng" của người viết
       prompt — critic phải phán từ ảnh, nếu đọc được mô tả thì nó sẽ mô tả lại mô tả. */
    return `CẢNH ${i + 1} — "${s.name || ''}"
  Lời đang nói: ${say.length ? say.map(x => `"${x}"`).join(' · ') : '(không có lời)'}
  Chữ phải hiện trên màn: ${on.length ? on.map(x => `"${x}"`).join(' · ') : '(không khai chữ nào)'}
  Mô tả của người viết kịch bản: ${s.visual || '(không có)'}`;
  }).filter(Boolean).join('\n\n');
  const scopeNote = onlySet
    ? `Chỉ kiểm tra lại ${onlySet.size} cảnh (${[...onlySet].join(', ')}) trong tổng ${scenes.length} cảnh. Ảnh được gửi theo đúng số cảnh gốc dưới đây — khi báo lỗi, trường "scene" PHẢI giữ đúng số cảnh gốc.`
    : `Tổng ${scenes.length} cảnh. Ảnh được gửi theo đúng thứ tự đánh số dưới đây — khi báo lỗi, trường "scene" PHẢI là số cảnh ở đây (1..${scenes.length}).`;
  const presentationNote = presentationMode === 'world_action'
    ? 'Chế độ trình bày: world_action (vật thể & môi trường diễn hoạt khớp lời — KHÔNG đòi tiêu đề slide/card chữ trên màn; chỉ bắt lỗi nếu lén chèn banner tiêu đề slide hoặc thiếu bối cảnh/hành động vật lý khớp lời).\n'
    : '';
  return `${creative ? 'Creative brief: ' + JSON.stringify(creative) + '\nDữ kiện người dùng: ' + brief + '\n' : ''}${presentationNote}${title ? `Dự án: ${title}\n` : ''}${thesis ? `LUẬN ĐIỂM của cả video: ${thesis}\n` : ''}${arc && arc.length ? `CUNG dự kiến: ${arc.join(' → ')}\n` : ''}${scopeNote}

${body}

${styleGuideReviewContext({ style_guides, style_id })}`;
}

/** Bớt mọi hình thức model có thể trả: ```json fenced, mảng trần, {problems:[...]}, chữ lọt xung quanh.
    Không có JSON hợp lệ ⇒ mảng rỗng (văn xuôi KHÔNG được biến thành lỗi — dương giả còn hại hơn bỏ sót). */
export function parseCritique(text, sceneCount = Infinity, { strict = false, requireOwner = false } = {}) {
  const raw = stripThinkingTags(text);
  let j = null;
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidates = [fence && fence[1], raw, (m => m && `[${m[0]}]`)((/\{[\s\S]*?\}/.exec(raw)))].filter(Boolean);
  for (const c of candidates) {
    for (const s of [c, (/\[[\s\S]*\]/.exec(c) || [])[0], (/\{[\s\S]*\}/.exec(c) || [])[0]]) {
      if (!s) continue;
      try { j = JSON.parse(s); break; } catch { /* thử kiểu tiếp */ }
      try { j = JSON.parse(repairCommonJsonGlitches(s)); break; } catch { /* thử kiểu tiếp */ }
    }
    if (j) break;
  }
  const list = Array.isArray(j) ? j : (j && Array.isArray(j.problems) ? j.problems : null);
  if (!list) {
    if (strict) throw new Error('Critic không trả JSON problems hợp lệ — chưa được review');
    return [];
  }
  const max = +sceneCount > 0 ? +sceneCount : Infinity;
  if (strict && list.some(p => (requireOwner || p?.owner) && !['script', 'timing', 'visual', 'audio'].includes(p?.owner)))
    throw new Error('Critic thiếu/sai owner — chưa được review');
  const problems = list
    .map(p => ({
      scene: Math.trunc(+(p && p.scene) || 0),
      problem: String((p && p.problem) || '').trim().slice(0, 400),
      severity: SEVERITIES.includes(String((p && p.severity) || '').toLowerCase()) ? String(p.severity).toLowerCase() : 'med',
      suggestion: String((p && p.suggestion) || '').trim().slice(0, 400),
      ...(p?.owner ? { owner: reviewOwner(p) } : {}),
    }))
    .filter(p => p.scene >= 1 && p.scene <= max && p.problem);
  if (strict && problems.length !== list.length) throw new Error('Critic trả vấn đề sai schema/cảnh — chưa được review');
  return problems;
}

/** Đọc rộng/cao ảnh JPEG từ marker SOF — selftest dùng để CHỨNG MINH khung dọc là dọc, không tin log. */
export function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

/** Chụp MỘT khung/cảnh bằng chính player của validator (hợp đồng render: window.__frame(i)).
    Hai điều bản đầu tiên làm SAI, đo trên project thật 12/10:
    1) Khung hình phải vẽ theo ĐÚNG TỈ LỆ của project (canvasFor — cùng nguồn với validator). Viewport
       vuông 640×640 bóp video dọc 9:16 thành hình méo, và mọi lời kêu "chữ cắt mép" trên TikTok là OAN
       do chính bước chụp gây ra.
    2) Số cảnh phải đánh theo HÌNH THẬT trong project.js, không theo timeline.json. Build 20261011-013617
       có timeline nói mỗi cảnh 9.38s trong khi SCENES thật dựng 7.5s — chụp theo timeline thì ảnh "cảnh 6"
       rơi vào cảnh 8 (nhân vật trên màn hình tự ghi "08/14"), và critic báo đúng mà gán sai cảnh. */
export async function captureFrames(cfg, id, { tl, starts = [], dur = [], fps, base, sequence = false, onlyScenes = null, browser: sharedBrowser = null } = {}) {
  const projDir = path.join(cfg.projectsDir, id);
  const dir = path.join(projDir, 'critic');
  fs.mkdirSync(dir, { recursive: true });
  const onlySet = Array.isArray(onlyScenes) && onlyScenes.length
    ? new Set(onlyScenes.map(Number).filter(Number.isFinite))
    : null;
  const canvas = canvasFor(projDir), scale = sequence ? Math.min(1, 480 / Math.max(canvas.CW, canvas.CH)) : 1;
  const CW = Math.round(canvas.CW * scale), CH = Math.round(canvas.CH * scale);
  const srv = base ? null : await startStaticServer(cfg);
  const ownBrowser = !sharedBrowser;
  const browser = sharedBrowser || await launchBrowser(cfg);
  const files = [];
  let real = { starts, durs: dur, drift: 0 };
  let page = null;
  try {
    page = await browser.newPage({ viewport: { width: CW, height: CH }, deviceScaleFactor: 1 });
    await page.goto(pageUrl(base || srv.base, id, { w: CW, h: CH }, cfg));
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 60000 });
    const initErr = await page.evaluate(() => window.__error || null);
    if (initErr) throw new Error('Không nạp được project để chấm ảnh: ' + initErr);
    const info = await page.evaluate(() => window.__info());
    const n = +info.fps || fps || 30;
    if (Array.isArray(info.starts) && info.starts.length === starts.length && info.starts.length) {
      const durs = (Array.isArray(info.durs) && info.durs.length === starts.length ? info.durs : dur).map(Number);
      real = { starts: info.starts.map(Number), durs,
        drift: +starts.reduce((a, s, i) => Math.max(a, Math.abs(s - info.starts[i])), 0).toFixed(2) };
    }
    for (let i = 0; i < real.starts.length; i++) {
      if (onlySet && !onlySet.has(i + 1)) continue;
      const s = real.starts[i], d = real.durs[i], e = s + d;
      if (sequence) {
        const samples = sequenceSamples({ start: s, dur: d, fps: n, events: tl.events, shots: tl.shots });
        const frameIndices = samples.map(sample => Math.round(sample.at * n));
        const strip = await page.evaluate(async ({ frameIndices, width, height }) => {
          const images = [];
          for (const k of frameIndices) images.push(await window.__frame(k, false));
          const canvas = document.createElement('canvas'); canvas.width = width * images.length; canvas.height = height;
          const ctx = canvas.getContext('2d');
          for (let k = 0; k < images.length; k++) {
            const img = new Image();
            img.src = 'data:image/jpeg;base64,' + images[k];
            await img.decode();
            ctx.drawImage(img, k * width, 0, width, height);
          }
          return canvas.toDataURL('image/jpeg', .65).slice(23);
        }, { frameIndices, width: CW, height: CH });
        const file = `critic/s${i + 1}-sequence.jpg`; fs.writeFileSync(path.join(projDir, file), Buffer.from(strip, 'base64'));
        files.push({ scene: i + 1, at: samples[1].at, samples, file, bytes: fs.statSync(path.join(projDir, file)).size });
        continue;
      }
      const vo = (tl.vo || []).filter(v => v.t >= s && v.t < e);
      /* Cuối-cảnh (≥72% và muộn hơn 1.1s sau câu chót) nhưng TRƯỚC làn wipe 0.15s: chụp sớm thì thấy
         chữ còn đang reveal từng từ, critic báo "nhãn rời/cụt" — oan do thời điểm, không do hình. */
      const T = Math.min(e - .25, Math.max(s + .3, vo.length ? Math.max(vo[vo.length - 1].t + 1.1, s + d * .72) : s + d * .78));
      const frame = Math.max(0, Math.min(Math.round(T * n), Math.round(e * n) - 1));
      const b64 = await page.evaluate(k => window.__frame(k, false), frame);
      const f = path.join(dir, `s${i + 1}.jpg`);
      fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      files.push({ scene: i + 1, at: +(frame / n).toFixed(2), file: `critic/s${i + 1}.jpg`, bytes: fs.statSync(f).size });
    }
  } finally {
    if (page) await page.close().catch(() => {});
    if (ownBrowser) await browser.close().catch(() => {});
    if (srv) await srv.close?.().catch(() => {});
  }
  return { files, ...real, shape: `${CW}×${CH}` };
}

async function critiqueBatch(agent, cfg, id, { sb, files, onlyScenes = null, signal = null, silentStage = false } = {}) {
  const scenes = (sb && sb.scenes) || [];
  const onlySet = Array.isArray(onlyScenes) && onlyScenes.length
    ? new Set(onlyScenes.map(Number).filter(Number.isFinite))
    : null;
  const targetFiles = onlySet ? (files || []).filter(f => onlySet.has(Number(f.scene))) : (files || []);
  if (!targetFiles.length) throw new Error('Không có ảnh bằng chứng để review');
  const content = [{ type: 'text', text: critiquePrompt({ title: sb && sb.title, thesis: sb && sb.thesis, arc: sb && sb.arc, creative: sb?.creative, brief: agent.meta(id).brief, scenes, style_guides: sb?.style_guides, style_id: sb?.style_id, onlyScenes }) }];
  for (const f of targetFiles) {
    const p = path.join(cfg.projectsDir, id, f.file);
    if (!fs.existsSync(p)) throw new Error('Thiếu ảnh bằng chứng: ' + f.file);
    content.push({ type: 'text', text: `Ảnh của CẢNH ${f.scene} ${f.samples ? '— dải trái sang phải ' + JSON.stringify(f.samples) : `(chụp lúc ${f.at}s)`}:` });
    content.push({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + fs.readFileSync(p).toString('base64') } });
  }
  const messages = [{ role: 'system', content: CRITIC_SYSTEM + "\nVisual quality: judge readable hierarchy, focal visibility, UI callouts outside content, truthful chart units/sources when supplied, and media relevance/crop/detail. These are visual-owned issues; do not request TTS regeneration, invent chart data or impose one visual style on all subjects.\n" + (sb?.creative?.planningVersion === 4 ? '\nV4: mỗi ảnh là dải before/during/after và acceptance nếu có. Chấm quan hệ/hành động nhìn thấy qua dải, không suy diễn chuyển động giữa những thời điểm chưa chụp. Không coi tiêu chí dự kiến là bằng chứng đã đạt. Thêm owner:"script|timing|visual|audio" vào từng vấn đề. Không được phán âm thanh từ ảnh; chỉ dùng audio khi có bằng chứng âm thanh riêng. Không ép quota chuyển động/camera/3D. script là sai ý/dữ kiện, timing là nhịp/lời, visual là cách dựng hình/bố cục.' : '') }, { role: 'user', content }];
  const isSelftestRun = /selftest/i.test(process.argv[1] || '');
  const cfgMax = Math.max(1, Number(cfg.router?.maxTokens) || (isSelftestRun ? 4096 : 64000));
  const criticMaxTokens = isSelftestRun
    ? (targetFiles.length <= 4 ? Math.min(cfgMax, 4096) : Math.min(cfgMax, 8192))
    : Math.min(cfgMax, 64000);
  const criticEffort = String(cfg.router?.criticReasoningEffort || '').trim();
  const r = await agent._llm(id, 'critic', messages, undefined, 'critic', {
    maxTokens: criticMaxTokens,
    ...(criticEffort && criticEffort !== 'default' ? { reasoningEffort: criticEffort } : {}),
    ...(signal ? { signal } : {}),
    ...(silentStage ? { silentStage: true } : {}),
  });
  return { problems: parseCritique(r.text, scenes.length, { strict: true, requireOwner: sb?.creative?.planningVersion === 4 }), model: r.model, raw: String(r.text).slice(0, 4000) };
}

/** Một lời gọi cho clip ngắn, hoặc tự chia từng cụm 6 cảnh chạy song song cho video dài để không chạm trần 4096 output token. */
export async function critiqueVideo(agent, cfg, id, { sb, tl, files, onlyScenes = null, signal = null, silentStage = false } = {}) {
  const onlySet = Array.isArray(onlyScenes) && onlyScenes.length
    ? new Set(onlyScenes.map(Number).filter(Number.isFinite))
    : null;
  const targetFiles = onlySet ? (files || []).filter(f => onlySet.has(Number(f.scene))) : (files || []);
  if (!targetFiles.length) throw new Error('Không có ảnh bằng chứng để review');
  if (onlySet || targetFiles.length <= 6) {
    return critiqueBatch(agent, cfg, id, { sb, files: targetFiles, onlyScenes, signal, silentStage });
  }
  const batchSize = 6;
  const batches = [];
  for (let i = 0; i < targetFiles.length; i += batchSize) {
    batches.push(targetFiles.slice(i, i + batchSize));
  }
  const results = await Promise.all(
    batches.map(batch => critiqueBatch(agent, cfg, id, {
      sb,
      files: batch,
      onlyScenes: batch.map(f => Number(f.scene)),
      signal,
      silentStage,
    })),
  );
  const problems = results
    .flatMap(r => r.problems || [])
    .sort((a, b) => (Number(a.scene) || 0) - (Number(b.scene) || 0));
  return {
    problems,
    model: results[0]?.model,
    raw: results.map(r => r.raw || '').filter(Boolean).join('\n---\n').slice(0, 4000),
  };
}
