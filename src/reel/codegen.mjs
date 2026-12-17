import vm from 'node:vm';
import { topLevelFunctions, tryAutoClosePartialFunction, cleanStreamingCodeChunk } from '../codegen.mjs';

const FORBIDDEN_PATTERNS = [
  /\bDate\s*\.\s*now\s*\(|\bnew\s+Date\b|\bperformance\s*\.\s*now/,
  /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bnavigator\./,
  /\bdocument\s*\.|\bwindow\s*\.|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/,
  /\beval\s*\(|\bnew\s+Function\b|\bimport\s*\(|^\s*import\s|^\s*export\s|\brequire\s*\(/m,
  /\bsetTimeout\b|\bsetInterval\b|\brequestAnimationFrame\b/,
  /\bnew\s+Image\b|\bImage\s*\(/,
];

export const REEL_CODEGEN_SYSTEM = `Bạn là Lập trình viên Đồ họa Chuyển động (Creative Technologist & Showreel Animator) cho video Motion Graphics 60fps không thoại trên lưới 128 BPM.
Nhiệm vụ: Viết MÃ NGUỒN HOẠT HỌA CANVAS 2D TỪ ĐẦU cho từng cảnh trong kế hoạch Showreel:
\`function customScene1(ctx, st, V, R) { ... }\` cho tới \`function customSceneN(ctx, st, V, R) { ... }\` (trong đó N là số khối trong \`plan.blocks\`).

### Tham số có sẵn trong \`st\` (state của khối hiện tại):
- Thời gian & Nhịp 128 BPM:
  - \`st.t\`: giây cục bộ trong cảnh (\`0 .. st.dur\`)
  - \`st.dur\`: thời lượng cảnh (giây, bội số của \`1.875s\`)
  - \`st.p\` (hoặc \`st.progress\`): tiến độ chuẩn hóa \`0 .. 1\`
  - \`st.beat\`: pha trong phách hiện tại (\`0 .. 1\`, mỗi phách = \`0.46875s\`)
  - \`st.beatIndex\`: chỉ số phách nguyên (\`0, 1, 2, ...\`)
  - \`st.kick\`: xung lực phách (\`Math.exp(-5.5 * st.beat)\`, nảy mạnh ở đầu phách = 1 rồi tắt dần về 0)
- Khung hình & Vùng an toàn (đã tránh HUD trên/dưới):
  - \`st.W\`, \`st.H\`, \`st.S\` (\`Math.min(W, H)\`), \`st.U\` (\`S / 100\`), \`st.cx\` (\`W * 0.5\`), \`st.cy\` (\`H * 0.5\`), \`st.portrait\` (\`H > W\`)
  - \`st.safe\`: \`{ x, y, w, h, cx, cy }\` — vùng an toàn không đè lên HUD.
- Bảng màu độ tương phản cao (đã kiểm chuẩn WCAG >= 4.6:1):
  - \`st.bgHex\` (màu nền cảnh hiện tại — đã được tô sẵn toàn khung hình)
  - \`st.inkHex\` (màu chữ/nét chính tương phản cao với \`st.bgHex\`)
  - \`st.accentHex\` (màu điểm nhấn nổi bật)
  - \`st.withAlpha(colorHex, alpha)\`: trả về chuỗi \`rgba(...)\`
  - \`st.color(colorHexOrKey)\`: chuẩn hóa màu đảm bảo độ tương phản với \`st.bgHex\`
- Dữ liệu kịch bản của khối:
  - \`st.block\`: \`{ id, bar, span, skill, chapter, bg, text, sub, params, media }\`
- Hàm Toán học & Primitives Showreel:
  - \`st.clamp(v, a, b)\`, \`st.lerp(a, b, p)\`, \`st.easeOutExpo(p)\`, \`st.easeInExpo(p)\`, \`st.easeOutCubic(p)\`, \`st.easeInOutCubic(p)\`, \`st.easeOutBack(p, s)\`, \`st.easeOutElastic(p)\`
  - \`st.smear(drawFn, { vx, vy, samples })\`: vẽ hiệu ứng vệt nhòe chuyển động (motion smear) dọc theo vector vận tốc \`(vx, vy)\`
  - \`st.starburst(cx, cy, radius, angle, color, { progress })\`: vẽ khối lăng kính hình học đa giác xoay theo nhịp
  - \`st.fitFont(text, targetPx, maxW, weight, condensed)\`: tự động co cỡ chữ vào \`ctx.font\` để không bao giờ tràn ngang
  - \`st.renderSkill(skillName, overrideBlock)\`: (CHỈ dùng khi khối có ảnh/video sản phẩm \`productHero\`/\`productFlow\` cần hiển thị tư liệu thật; các cảnh khác KHÔNG cần gọi \`renderSkill\`, hãy tự vẽ hoàn toàn theo chủ đề).

### Quy tắc BẮT BUỘC để đạt chất lượng Showreel:
1. **Viết đủ hàm \`function customScene1(ctx, st, V, R)\` .. \`function customSceneN(ctx, st, V, R)\`** trong một khối mã \`\`\`javascript ... \`\`\`.
2. **Tự thiết kế và tự code hoàn toàn theo đúng chủ đề bài toán (KHÔNG dùng mẫu chung chung):**
   - Mỗi cảnh là một tác phẩm Canvas 2D riêng biệt phản ánh đúng nội dung, ngành nghề và thông điệp của \`brief\` (ví dụ: chủ đề tài chính/kinh doanh thì vẽ biểu đồ nến/cột/đường cong tăng trưởng; chủ đề công nghệ/AI thì vẽ mạng node kết nối, mạch dữ liệu, cửa sổ UI vector; chủ đề thương hiệu/sản phẩm tiêu dùng thì vẽ hình khối editorial, khung thẻ thông số, chuyển động chữ kinetic cỡ lớn...).
   - **Lớp 1 (Nền & Không gian động theo phách):** Lưới tọa độ động, đường dẫn quỹ đạo, vòng xung kích hoặc trường hạt biến thiên liên tục theo \`st.p\`, \`st.beat\`, \`st.kick\`.
   - **Lớp 2 (Tâm điểm minh họa & Typography tự vẽ):** Tự vẽ vector hình học, biểu đồ, khung thẻ, icon, biểu tượng minh họa đúng chủ đề bằng \`ctx\` kết hợp \`st.smear()\`, đồng thời vẽ tiêu đề \`st.block.text\` và phụ đề \`st.block.sub\` bằng \`st.fitFont(...)\` + \`ctx.fillText(...)\` (đặt trong vùng \`st.safe\`). Riêng với cảnh \`productHero\` / \`productFlow\` có \`media.assetId\`, hệ thống đã tự dựng khung media sản phẩm — bạn chỉ cần vẽ thêm lớp trang trí/chú thích xung quanh mà không che khuất khung sản phẩm.
   - **Lớp 3 (Điểm nhấn theo phách \`st.kick\`):** Thanh xung nhịp, vòng quét hoặc hạt sáng bùng lên đúng phách downbeat.
3. **Hàm thuần (Pure Function) theo \`st.t\` / \`st.p\`:**
   - Tuyệt đối KHÔNG dùng \`Math.random()\`, \`Date.now()\`, \`window\`, \`document\`, \`setTimeout\`.
   - Mọi vị trí, góc xoay, kích thước phải tính trực tiếp từ \`st.t\`, \`st.p\`, \`st.beat\`, \`st.kick\` (luôn chuyển động liên tục, không đứng yên quá 0.5s).
4. **Giữ trụ nội dung chính (Chống lặn sớm):** Tiêu đề \`st.block.text\`, phụ đề \`st.block.sub\` và tâm điểm minh họa phải lộ diện hoàn tất trước \`st.p <= 0.20\` và giữ rõ \`alpha = 1\` xuyên suốt tới \`st.p >= 0.94\` (khối cuối giữ nguyên \`alpha = 1\` đến \`st.p = 1.0\`) — tuyệt đối KHÔNG fade-out chữ hay hình chính từ giữa cảnh (\`st.p = 0.4..0.88\`).`;

const QUA_HD_SKILLS = new Set(['commentCard', 'speedrampCurve', 'beforeAfterSplit', 'bwTwistZoom', 'tutorialFrame']);

export function buildProceduralSceneCode(block = {}, index = 0) {
  const seed = (index + 1) * 17;
  const isProduct = (block.skill === 'productHero' || block.skill === 'productFlow') && block.media?.assetId;
  if (isProduct) {
    return [
      `const { W, H, S, cx, cy, p, kick, accentHex } = st;`,
      `st.renderSkill(${JSON.stringify(block.skill)});`,
      `ctx.save();`,
      `const barW = W * 0.14 * (0.65 + 0.35 * kick);`,
      `const barX = st.portrait ? W * 0.5 - barW * 0.5 : W * 0.86 - barW;`,
      `const barY = st.portrait ? H * 0.125 : H * 0.135;`,
      `ctx.fillStyle = st.withAlpha(accentHex, 0.42);`,
      `ctx.fillRect(barX, barY, barW, Math.max(2, S * 0.0035));`,
      `ctx.restore();`,
    ].join('\n');
  }
  if (QUA_HD_SKILLS.has(block.skill)) {
    return `st.renderSkill(${JSON.stringify(block.skill)});`;
  }
  const titleText = String(block.text || block.chapter || 'MOTION').trim();
  const subText = String(block.sub || '').trim();
  return [
    `const { W, H, S, cx, cy, p, beat, kick, inkHex, accentHex } = st;`,
    `ctx.save();`,
    `const ringR = S * (0.22 + 0.24 * st.easeOutExpo(p)) * (1 + 0.035 * kick);`,
    `ctx.strokeStyle = st.withAlpha(accentHex, 0.28 * (1 - p * 0.4));`,
    `ctx.lineWidth = Math.max(1.5, S * 0.003);`,
    `ctx.beginPath();`,
    `ctx.arc(cx, cy, ringR, p * Math.PI * 0.5, p * Math.PI * 0.5 + Math.PI * 1.4);`,
    `ctx.stroke();`,
    `for (let i = 0; i < 6; i++) {`,
    `  const ang = (i / 6) * Math.PI * 2 + st.t * (i % 2 === 0 ? 0.9 : -0.7) + ${seed};`,
    `  const rad = S * (0.33 + 0.04 * Math.sin(p * Math.PI + i));`,
    `  const ox = cx + Math.cos(ang) * rad * (st.portrait ? 0.78 : 1.12);`,
    `  const oy = cy + Math.sin(ang) * rad * (st.portrait ? 1.08 : 0.72);`,
    `  ctx.fillStyle = st.withAlpha(i % 2 === 0 ? accentHex : inkHex, 0.32);`,
    `  ctx.beginPath();`,
    `  ctx.arc(ox, oy, Math.max(2.2, S * 0.005 * (0.7 + 0.5 * kick)), 0, Math.PI * 2);`,
    `  ctx.fill();`,
    `}`,
    `const entry = st.easeOutBack(st.clamp(p * 3.2));`,
    `ctx.translate(cx, cy + (1 - entry) * S * 0.04);`,
    `ctx.scale(0.88 + 0.12 * entry + 0.015 * kick, 0.88 + 0.12 * entry + 0.015 * kick);`,
    `const titleLines = ${JSON.stringify(titleText)}.split(/\\r?\\n+/).filter(Boolean).slice(0, 2);`,
    `ctx.fillStyle = inkHex;`,
    `ctx.textAlign = 'center';`,
    `ctx.textBaseline = 'middle';`,
    `const lineGap = S * 0.11;`,
    `const startY = titleLines.length > 1 ? -lineGap * 0.5 : 0;`,
    `titleLines.forEach((ln, idx) => {`,
    `  st.fitFont(ln, S * (titleLines.length > 1 ? 0.095 : 0.12), W * 0.80, 700, true);`,
    `  ctx.fillText(ln, 0, startY + idx * lineGap);`,
    `});`,
    ...(subText ? [
      `st.fitFont(${JSON.stringify(subText)}, S * 0.036, W * 0.76, 500, false);`,
      `ctx.fillStyle = st.withAlpha(inkHex, 0.88);`,
      `ctx.fillText(${JSON.stringify(subText)}, 0, startY + (titleLines.length > 1 ? 1.25 : 0.85) * lineGap);`,
    ] : []),
    `ctx.restore();`,
  ].join('\n');
}

function sanitizeCustomBody(rawBody = '') {
  let clean = String(rawBody || '')
    .replace(/\bMath\.random\s*\(\s*\)/g, '(((Math.sin((st.t + 1) * 97.13) * 43758.5453) % 1 + 1) % 1)')
    .trim();
  for (const re of FORBIDDEN_PATTERNS) {
    if (re.test(clean)) return null;
  }
  try {
    new vm.Script(`function _testCustomScene(ctx, st, V, R) {\n${clean}\n}`);
    return clean;
  } catch {
    return null;
  }
}

export function extractCustomSceneBodies(rawText = '', blockCount = 8, { allowPartial = false } = {}) {
  const result = new Array(blockCount).fill(null);
  const ready = new Set();
  const coding = new Set();
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return allowPartial ? { bodies: result, ready, coding } : result;
  }

  const codeBlock = cleanStreamingCodeChunk(rawText);

  let fns = [];
  try {
    fns = topLevelFunctions(codeBlock);
  } catch {
    fns = [];
  }

  for (const fn of fns) {
    const m = /^(?:customScene|scene|s)(\d+)$/i.exec(fn.name || '');
    if (!m) continue;
    const idx = Number(m[1]) - 1;
    if (idx < 0 || idx >= blockCount) continue;
    if (fn.complete) {
      const openBrace = fn.src.indexOf('{');
      const closeBrace = fn.src.lastIndexOf('}');
      if (openBrace < 0 || closeBrace <= openBrace) continue;
      const inner = fn.src.slice(openBrace + 1, closeBrace);
      const valid = sanitizeCustomBody(inner);
      if (valid) {
        result[idx] = valid;
        ready.add(idx);
      }
    } else if (allowPartial) {
      coding.add(idx);
      const autoClosed = tryAutoClosePartialFunction(fn.src, fn.name, fn.args || 'ctx, st, V, R');
      if (autoClosed) {
        const openBrace = autoClosed.indexOf('{');
        const closeBrace = autoClosed.lastIndexOf('}');
        if (openBrace >= 0 && closeBrace > openBrace) {
          const inner = autoClosed.slice(openBrace + 1, closeBrace);
          const valid = sanitizeCustomBody(inner);
          if (valid) {
            result[idx] = valid;
          }
        }
      }
    }
  }

  return allowPartial ? { bodies: result, ready, coding } : result;
}

export async function generateReelCustomCode(opts = {}) {
  const {
    brief = '',
    plan,
    format = 'youtube',
    research = null,
    assets = [],
    editInstruction = '',
    prevPlan = null,
    targetIndices = null,
    callLlm = null,
    onProgress = null,
  } = opts;

  if (!plan || !Array.isArray(plan.blocks) || !plan.blocks.length) {
    return { customScenes: [], source: 'empty', warnings: [] };
  }

  const blockCount = plan.blocks.length;
  const warnings = [];
  const prevById = new Map(
    (Array.isArray(prevPlan?.blocks) ? prevPlan.blocks : [])
      .filter(b => b && b.id && typeof b.customCode === 'string')
      .map(b => [b.id, b.customCode])
  );

  const rawTargets = Array.isArray(targetIndices)
    ? targetIndices
    : (targetIndices instanceof Set ? [...targetIndices] : null);
  const validTargets = rawTargets
    ? [...new Set(rawTargets.map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < blockCount))].sort((a, b) => a - b)
    : [];
  const targetSet = validTargets.length ? new Set(validTargets) : null;

  if (typeof callLlm !== 'function') {
    const fallbackScenes = plan.blocks.map((b, i) => prevById.get(b.id) || b.customCode || buildProceduralSceneCode(b, i));
    return { customScenes: fallbackScenes, source: 'procedural', warnings };
  }

  const CHUNK_SIZE = 6;
  const chunks = [];
  if (targetSet) {
    const targetItems = plan.blocks.map((b, idx) => ({ b, idx })).filter(({ idx }) => targetSet.has(idx));
    for (let start = 0; start < targetItems.length; start += CHUNK_SIZE) {
      chunks.push(targetItems.slice(start, start + CHUNK_SIZE));
    }
  } else {
    for (let start = 0; start < blockCount; start += CHUNK_SIZE) {
      chunks.push(plan.blocks.slice(start, start + CHUNK_SIZE).map((b, offset) => ({ b, idx: start + offset })));
    }
  }

  const extracted = new Array(blockCount).fill(null);
  const chunkStreamBuffers = chunks.map(() => '');
  let lastProgressAt = 0;

  const emitReelProgress = (force = false) => {
    if (typeof onProgress !== 'function') return;
    const now = Date.now();
    if (!force && now - lastProgressAt < 380) return;
    const readyScenes = [];
    const codingScenes = [];
    const liveBodies = new Array(blockCount).fill(null);
    for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
      const parsed = extractCustomSceneBodies(chunkStreamBuffers[cIdx], blockCount, { allowPartial: true });
      for (const { idx } of chunks[cIdx]) {
        if (parsed.bodies[idx]) liveBodies[idx] = parsed.bodies[idx];
        if (parsed.ready.has(idx)) readyScenes.push(idx);
        else if (parsed.coding.has(idx)) codingScenes.push(idx);
      }
    }
    if (!readyScenes.length && !codingScenes.length) return;
    lastProgressAt = now;
    const progressiveScenes = plan.blocks.map((b, i) => {
      if (targetSet && !targetSet.has(i)) return prevById.get(b.id) || b.customCode || buildProceduralSceneCode(b, i);
      if (b.locked && prevById.has(b.id)) return prevById.get(b.id);
      if (extracted[i]) return extracted[i];
      if (liveBodies[i]) return liveBodies[i];
      return b.customCode || prevById.get(b.id) || buildProceduralSceneCode(b, i);
    });
    const activeSceneIndex = codingScenes.length
      ? codingScenes[0]
      : (readyScenes.length ? readyScenes[readyScenes.length - 1] : 0);
    try {
      onProgress({
        customScenes: progressiveScenes,
        readyScenes,
        codingScenes,
        totalScenes: blockCount,
        activeSceneIndex,
      });
    } catch { /* ignore progress callback error */ }
  };

  await Promise.all(chunks.map(async (chunk, cIdx) => {
    const firstNum = chunk[0].idx + 1;
    const lastNum = chunk[chunk.length - 1].idx + 1;
    const fnNamesList = chunk.map(({ idx }) => `function customScene${idx + 1}(ctx, st, V, R)`).join(', ');
    const userPayload = {
      brief: String(brief || '').slice(0, 1200),
      format,
      bpm: plan.bpm || 128,
      bars: plan.bars,
      palette: plan.palette,
      brand: plan.brand,
      ...(editInstruction ? { editInstruction: String(editInstruction).slice(0, 600) } : {}),
      ...(research?.summary ? { researchSummary: String(research.summary).slice(0, 600) } : {}),
      assets: (Array.isArray(assets) ? assets : []).slice(0, 6).map(a => ({
        id: a.id,
        kind: a.kind,
        role: a.role,
        summary: a.userNote || a.vision?.summary || a.title || '',
      })),
      blocks: chunk.map(({ b, idx }) => {
        const isProduct = (b.skill === 'productHero' || b.skill === 'productFlow') && Boolean(b.media?.assetId);
        const existingCode = targetSet ? String(prevById.get(b.id) || b.customCode || '').trim() : '';
        return {
          sceneNumber: idx + 1,
          fnName: `customScene${idx + 1}`,
          id: b.id,
          bar: b.bar,
          span: b.span,
          dur: +((b.span || 1) * (240 / (plan.bpm || 128))).toFixed(4),
          role: b.chapter || `Scene ${idx + 1}`,
          bg: b.bg,
          text: b.text || '',
          sub: b.sub || '',
          ...(existingCode ? { currentCode: existingCode.slice(0, 6000) } : {}),
          ...(isProduct ? { isProductMedia: true, media: b.media } : {}),
          locked: !!b.locked,
        };
      }),
      instruction: targetSet
        ? `Hãy CHỈ viết lại ${chunk.length} hàm mục tiêu (${fnNamesList}) theo đúng yêu cầu chỉnh sửa "${String(editInstruction || '').slice(0, 400)}", giữ nguyên cấu trúc và các cảnh còn lại của Showreel. Nếu khối đã có \`currentCode\`, sửa trực tiếp trên logic/thẩm mỹ đó để đạt yêu cầu tốt hơn (chữ kinetic rõ nét bằng st.fitFont, chuyển động 60fps theo st.p/st.beat/st.kick; không gọi st.renderSkill trừ khi khối có isProductMedia: true).`
        : `Hãy viết đầy đủ ${chunk.length} hàm JavaScript từ function customScene${firstNum}(ctx, st, V, R) đến function customScene${lastNum}(ctx, st, V, R). Hãy tự thiết kế và tự vẽ hoạt họa Canvas 2D mới hoàn toàn phù hợp với chủ đề "${String(brief || '').slice(0, 120)}" (chữ kinetic rõ nét bằng st.fitFont, hình minh họa vector/biểu đồ/hình học chuyển động 60fps theo st.p, st.beat, st.kick, st.smear; tuyệt đối không gọi st.renderSkill trừ khi khối có isProductMedia: true).`,
    };

    try {
      const res = await callLlm([
        { role: 'system', content: REEL_CODEGEN_SYSTEM },
        { role: 'user', content: JSON.stringify(userPayload) },
      ], (_n, delta) => {
        if (delta) {
          chunkStreamBuffers[cIdx] += delta;
          emitReelProgress(false);
        }
      });
      const text = typeof res === 'string' ? res : (res?.text || '');
      chunkStreamBuffers[cIdx] = text;
      const chunkExtracted = extractCustomSceneBodies(text, blockCount);
      for (const { idx } of chunk) {
        if (chunkExtracted[idx]) extracted[idx] = chunkExtracted[idx];
      }
      emitReelProgress(true);
    } catch (err) {
      warnings.push(`Sinh mã nhóm cảnh ${firstNum}..${lastNum} gặp lỗi (${err.message}).`);
    }
  }));

  const llmCount = extracted.filter(Boolean).length;
  const customScenes = plan.blocks.map((b, i) => {
    if (targetSet && !targetSet.has(i)) {
      return prevById.get(b.id) || b.customCode || buildProceduralSceneCode(b, i);
    }
    if (b.locked && prevById.has(b.id)) {
      return prevById.get(b.id);
    }
    if (extracted[i]) {
      return extracted[i];
    }
    return b.customCode || prevById.get(b.id) || buildProceduralSceneCode(b, i);
  });
  return {
    customScenes,
    source: llmCount > 0 ? 'llm' : 'procedural',
    warnings,
  };
}
