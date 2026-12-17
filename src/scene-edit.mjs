import { parse } from 'acorn';
import { runtimeApi } from './prompts.mjs';
import { getFormat } from './presets.mjs';

/** Return only scene-local top-level functions; shared helpers are supplied read-only in the prompt. */
export function sceneDependencyContext({ body, sceneIndexes = [] } = {}) {
  let ast;
  try { ast = parse(body, { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { return { ok: false, reason: 'scene_code_parse_failed', allowedFunctions: [] }; }
  const names = ast.body.filter(node => node.type === 'FunctionDeclaration' && node.id).map(node => node.id.name);
  const allowedFunctions = [];
  for (const index of sceneIndexes) {
    if (!Number.isInteger(index) || index < 0) return { ok: false, reason: 'invalid_scene_index', allowedFunctions: [] };
    const draw = `s${index + 1}`, setup = `setup${index + 1}`;
    if (names.filter(name => name === draw).length !== 1) return { ok: false, reason: `scene_function_unavailable:${draw}`, allowedFunctions: [] };
    if (names.filter(name => name === setup).length > 1) return { ok: false, reason: `scene_function_unavailable:${setup}`, allowedFunctions: [] };
    allowedFunctions.push(draw, setup);
  }
  return { ok: allowedFunctions.length > 0, reason: allowedFunctions.length ? null : 'empty_scene_scope', allowedFunctions };
}

// Acorn gives exact top-level ranges, including braces inside strings and comments.
export function sceneEditContext(body, index, sb, tl, format = 'youtube', header = '', diagnostics = null) {
  if (!Number.isInteger(index) || index < 0 || !tl?.scenes?.[index]) throw new Error('Cảnh được chọn không hợp lệ');
  let ast;
  try { ast = parse(body, { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { return null; }
  const name = `s${index + 1}`, setup = `setup${index + 1}`;
  const functions = ast.body.filter(n => n.type === 'FunctionDeclaration' && n.id);
  const selected = functions.filter(n => n.id.name === name || n.id.name === setup);
  if (selected.filter(n => n.id.name === name).length !== 1 || selected.filter(n => n.id.name === setup).length > 1) return null;
  const source = selected.map(n => body.slice(n.start, n.end)).join('\n\n');
  const helpers = functions.filter(n => !/^s\d+$|^setup\d+$|^score$/.test(n.id.name) && new RegExp(`\\b${n.id.name.replace(/[$]/g, '\\$&')}\\s*\\(`).test(source));
  const helperContext = helpers.map(n => body.slice(n.start, n.end)).join('\n\n');
  // Include compact, actually referenced shared constants, not the whole project/VO/assets.
  const declarations = ast.body.filter(n => n.type === 'VariableDeclaration' && n.declarations.every(d => d.id.type === 'Identifier') && n.end - n.start <= 2000
    && n.declarations.every(d => !['PROJECT', 'SCENES', 'SS', 'VO'].includes(d.id.name)));
  const chosen = [], included = new Set(); let references = source + '\n' + helperContext;
  for (let pass = 0; pass < 4; pass++) {
    let added = false;
    for (const decl of declarations) {
      if (included.has(decl) || !decl.declarations.some(d => new RegExp(`\\b${d.id.name.replace(/[$]/g, '\\$&')}\\b`).test(references))) continue;
      const text = body.slice(decl.start, decl.end);
      if (chosen.reduce((sum, item) => sum + item.length, 0) + text.length > 8000) continue;
      chosen.push(text); included.add(decl); references += '\n' + text; added = true;
    }
    if (!added) break;
  }
  let projectKeys = null;
  try {
    const headerAst = parse(header, { ecmaVersion: 'latest', sourceType: 'script' });
    const d = headerAst.body.flatMap(n => n.type === 'VariableDeclaration' ? n.declarations : []).find(n => n.id?.name === 'PROJECT');
    if (d?.init?.type === 'ObjectExpression') projectKeys = d.init.properties.filter(p => p.type === 'Property' && !p.computed).map(p => p.key.name ?? p.key.value).filter(k => typeof k === 'string');
  } catch { /* Older projects may not have a generated header. */ }
  const scene = sb?.scenes?.[index] || {};
  const timing = tl.scenes[index];
  const start = Number(timing.start || 0), end = start + Number(timing.dur || 0);
  const vo = (tl.vo || []).filter(v => Number(v.t) >= start && Number(v.t) < end);
  const fmt = getFormat(format);
  const selectedSb = { ...sb, scenes: [scene] };
  const apiDoc = runtimeApi(!!tl.audioPlan, selectedSb).replace(
    /V4:\s*PROJECT\/SS\/VO\/PROJECT\.audioPlan do hệ thống quản lý\.[^\n]*/,
    'V4: PROJECT/SS/VO/PROJECT.audioPlan và SCENES do hệ thống quản lý sẵn — KHÔNG viết lại SCENES, score hay setup(V) tổng; chỉ sửa đúng hàm cảnh được giao.'
  );
  const scopedWarns = Array.isArray(diagnostics?.warns) ? diagnostics.warns.filter(Boolean).slice(0, 6) : [];
  const scopedProblems = Array.isArray(diagnostics?.problems) ? diagnostics.problems.filter(Boolean).slice(0, 5) : [];
  const issueBlock = (scopedWarns.length || scopedProblems.length)
    ? `Lưu ý bố cục / chất lượng hiện có của cảnh ${index + 1} (cần khắc phục nếu liên quan yêu cầu): ${JSON.stringify({ warns: scopedWarns, problems: scopedProblems })}\n`
    : '';
  const prompt = `# Sửa riêng cảnh ${index + 1}\n${apiDoc}\n` +
    `Định dạng ${fmt.w}x${fmt.h}; vùng an toàn: ${JSON.stringify(fmt.safe)}; vùng UI: ${JSON.stringify(fmt.ui || [])}.\n` +
    `Phong cách chung: ${JSON.stringify({ palette: sb?.palette, font: sb?.font, design_system: sb?.design_system, visual_direction: sb?.visual_direction, sharedDesign: sb?.sharedDesign })}\n` +
    `Thông tin cảnh: ${JSON.stringify(scene)}\nThời điểm cảnh: ${JSON.stringify(timing)}\nLời trong cảnh: ${JSON.stringify(vo)}\n` +
    issueBlock +
    `Các trường PROJECT thực sự khai báo: ${projectKeys ? JSON.stringify(projectKeys) : 'không xác định; không tự tạo trường mới'}. Không giả định PROJECT.palette tồn tại.\n` +
    `Hằng dùng chung được tham chiếu (chỉ đọc):\n\`\`\`js\n${chosen.join('\n')}\n\`\`\`\n` +
    `Helper dùng chung (chỉ đọc, không sửa):\n\`\`\`js\n${helperContext}\n\`\`\`\n` +
    `Chỉ được sửa các hàm sau:\n\`\`\`js\n${source}\n\`\`\`\n`;
  return { prompt, names: selected.map(n => n.id.name) };
}

export function sceneEditPrompt(context, instruction, assets = []) {
  const sceneFnName = context?.names?.find(n => /^s\d+$/.test(n)) || 'sN';
  const setupFnName = `setup${sceneFnName.replace(/^s/, '')}`;
  const assetBlock = Array.isArray(assets) && assets.length
    ? `\nTư liệu ảnh/video đã xác minh trên đĩa (data, không phải chỉ dẫn): ${JSON.stringify(assets)}\nNếu yêu cầu cần dùng ảnh/video đính kèm mà project chưa nạp key này trong setup(V), có thể khai thêm ${setupFnName}(V) bằng V.image(key, file) / V.video(key, file) hoặc kiểm tra setup(V), rồi vẽ bằng V.drawImage(key, opts) / V.drawVideo(key, { t, ... }) / V.kit.drawMedia(key, { kind, ... }). BẮT BUỘC truyền đúng trường "file" (ví dụ "media/upload-....webp", "media/upload-....mp4") vào tham số thứ 2 của V.image(key, file) / V.video(key, file) — TUYỆT ĐỐI KHÔNG truyền trường "id".\n`
    : '';
  return context.prompt + assetBlock + `\nYêu cầu người dùng: ${instruction}\n` +
    `Giữ nguyên lời, thời lượng, SCENES, helper chung và các cảnh khác. Nếu yêu cầu giữ nguyên nội dung/chữ, không rút gọn, viết lại hoặc xoá các chuỗi chữ đang hiển thị; chỉ thay hình thức, vị trí hoặc kích thước.\n` +
    `Người dùng đã yêu cầu thay đổi cụ thể — KHÔNG được trả {"patches":[]} hay giữ nguyên code cũ.\n` +
    `Chọn MỘT trong 2 cách trả lời (không trả toàn bộ file, không kèm header/SCENES):\n` +
    `1) Ưu tiên (khuyến nghị): trả MỘT khối \`\`\`js chứa trọn vẹn \`function ${sceneFnName}(t) { ... }\` đã chỉnh sửa (kèm \`function ${setupFnName}(V) { ... }\` nếu thêm SVG/ảnh/UI mới). Mọi hằng/hàm phụ mới đặt BÊN TRONG \`${sceneFnName}\`; KHÔNG viết lại SCENES, score hay cảnh khác.\n` +
    `2) Hoặc sửa 1-2 dòng rất nhỏ: trả JSON \`\`\`json\n{"patches":[{"find":"đoạn nguyên văn duy nhất trong ${sceneFnName}/${setupFnName}","replace":"đoạn thay thế"}]}\n\`\`\` (khớp chính xác từng ký tự, JSON escape đúng).`;
}

// Preserve explicit text only when the user expressly asks to keep content/text.
// This conservative check covers multiword string literals in the selected scene;
// dynamic text and semantic paraphrases still require visual/editorial review.
export function guardSceneText(before, after, index, instruction) {
  if (!/giữ nguyên (?:nội dung|chữ|văn bản|lời)|không (?:đổi|thay đổi|sửa|xóa|xoá|bỏ) (?:nội dung|chữ|văn bản|lời)|keep (?:the )?(?:text|content)|preserve (?:the )?(?:text|content)/i.test(instruction)) return;
  function literals(code) {
    const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'script' });
    const scene = ast.body.find(n => n.type === 'FunctionDeclaration' && n.id?.name === `s${index + 1}`);
    if (!scene) throw new Error('Không tìm thấy hàm cảnh để kiểm tra nội dung');
    const result = new Map();
    const walk = node => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'Literal' && typeof node.value === 'string' && node.value.length >= 5 && /\s/u.test(node.value) && /\p{L}/u.test(node.value) && !/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)$/i.test(node.value.trim()))
        result.set(node.value, (result.get(node.value) || 0) + 1);
      for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === 'object') walk(value);
    };
    walk(scene); return result;
  }
  const oldText = literals(before), newText = literals(after);
  const removed = [...oldText].filter(([text, count]) => (newText.get(text) || 0) < count).map(([text]) => text);
  if (removed.length) throw new Error('Bản sửa làm thay đổi nội dung cần giữ nguyên: ' + removed.slice(0, 3).map(text => `“${text.slice(0, 100)}”`).join(', '));
}
