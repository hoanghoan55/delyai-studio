/* Codegen theo cụm. Lý do bằng số: một lượt viết cả file ở video 88 s đã ngốn 66,451 output
   token (46,610 là thinking) và 952 giây; 180 s (~18 cảnh, body ~55–60k ký tự) là vượt trần
   thực dụng của MỘT lời gọi, và một lỗi cú pháp ở cảnh 15 đốt cả lượt viết lại 21k ký tự.
   Chia cụm để output mỗi lượt KHÔNG đổi theo thời lượng video.
   Hợp đồng ghép (đo từ body.js thật 20261010-223456: helper cấp file, s1…s7, rồi `const SCENES=[…]`):
   CỤM 0 viết helper + SCENES cho TOÀN BỘ cảnh + hàm cảnh của nó; cụm sau chỉ viết hàm cảnh của nó.
   Hàm khai báo kiểu `function` được JS đưa lên đầu scope nên SCENES tham chiếu s18 an toàn. */
import { parse } from 'acorn';
import { extractCode } from './llm-compat.mjs';

const PER_SCENE_CHARS = 3200;   // đo từ body.js thật: 21,299 ký tự / 7 cảnh ≈ 3.0k

/** Keep executable syntax and line offsets; prose/HTML/regex are data, template expressions are code. */
export function executableSource(source) {
  const text = String(source || ''), ranges = [];
  let ast;
  try { ast = parse(text, { ecmaVersion: 'latest', onComment: (_block, _value, start, end) => ranges.push([start, end]) }); }
  catch { return text; } // Malformed/unsupported syntax must never bypass a forbidden-code check.
  const pending = [[ast, null, '']];
  while (pending.length) {
    const [node, parent, key] = pending.pop();
    if (node.type === 'TemplateElement' || (node.type === 'Literal' && (typeof node.value === 'string' || node.regex))) {
      // Computed API names/destructuring keys still identify executable capabilities, e.g. globalThis['setTimeout'].
      const property = parent && ((parent.type === 'MemberExpression' && key === 'property') || (parent.type === 'Property' && key === 'key'));
      if (!property) ranges.push([node.start, node.end]);
    }
    for (const [name, value] of Object.entries(node)) {
      if (Array.isArray(value)) { for (const child of value) if (child?.type) pending.push([child, node, name]); }
      else if (value?.type) pending.push([value, node, name]);
    }
  }
  const chars = text.split('');
  for (const [start, end] of ranges) for (let i = start; i < end; i++) if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
  return chars.join('');
}
export const hasSceneDefinition = source => /\bSCENES\s*=/.test(executableSource(source));

export const SHARED_CONTRACT = `HỢP ĐỒNG GHÉP CỤM (lượt sau KHÔNG được định nghĩa lại):
- helper chữ đã có ở cụm đầu: txt(...), pill(...), nfc(...), fit(...) và mọi helper riêng của video — xem mục "Hàm đang có" cuối prompt lượt này (lịch sử code nguyên văn KHÔNG được gửi lại).
- easing/timing: E.out/E.in/E.back/E.io, seg(t,a,b), ramp(t,a,b,c,d); camera: cam(t,keys,draw,opts); đồng hồ vần: R.ns(i)/R.st(i,j)/R.sp(i,j).
- khuôn vẽ sẵn (runtime, KHÔNG phải helper của video — lượt nào cũng gọi được): card({...}), stat({...}), bars({...}), code({...}), wrap(chuỗi,maxW,cỡ). Dùng khuôn khi đúng nội dung; dùng M.maskText/M.hero/M.pathMorph cho thiết kế liền mạch.
- LƯỢT NÀY CHỈ XUẤT RA các hàm \`function sN(t){…}\` đúng theo danh sách cảnh được giao. KHÔNG viết \`const SCENES\` (cụm đầu đã viết cho đủ mọi cảnh), không khai báo helper cấp file trừ function setupN(V) tương ứng cảnh N để preload SVG/ảnh, không sửa header/PROJECT/SS/VO.
- Studio: V.object(key,factory), V.seek(key,t,factory), V.animate(key,t,stateFactory,(tl,state)=>...), V.render3D, V.renderShader, V.drawSVG; key có tiền tố sN. GSAP target phải nằm trong V.object/V.animate; không tạo lại literal state mỗi draw. setupN(V) chỉ đăng ký asset, không vẽ.\n- cần tiện ích riêng thì viết BÊN TRONG hàm cảnh đó, đừng khai báo cấp file.`;

/** Chia cảnh thành cụm theo ngân sách ký tự hoặc giới hạn số cảnh mỗi sub-agent.
    names = hàm cảnh 1-based (đúng quy ước s1…sN đang dạy ở prompts.mjs:216). */
export function planChunks(sb, tl, { maxChars = 24000, maxScenes = 0 } = {}) {
  const scenes = (sb && sb.scenes) || [];
  const per = (i) => {
    const d = tl?.scenes?.[i]?.dur ?? scenes[i]?.dur ?? 5;
    return Math.min(maxChars, Math.max(PER_SCENE_CHARS, Math.max(1, Math.round(d / 8)) * PER_SCENE_CHARS));
  };
  const out = []; let cur = [], budget = 0;
  const flush = () => { if (cur.length) { out.push({ index: out.length, scenes: cur, names: cur.map(k => 's' + (k + 1)), budget }); cur = []; budget = 0; } };
  scenes.forEach((_, i) => {
    const need = per(i);
    if (cur.length && (budget + need > maxChars || (maxScenes > 0 && cur.length >= maxScenes))) flush();
    cur.push(i); budget += need;
  });
  flush();
  return out;
}

/** Tách hàm cấp file bằng AST (acorn), fallback sang đếm ngoặc cho chunk đang stream dở. */
export function topLevelFunctions(src) {
  const input = String(src || '');
  try {
    const ast = parse(input, { ecmaVersion: 'latest', sourceType: 'script' });
    return ast.body
      .filter(n => n.type === 'FunctionDeclaration' && n.id?.name)
      .map(n => ({
        name: n.id.name,
        args: input.slice(n.id.end, n.body.start).replace(/^\s*\(|\)\s*$/g, '').trim(),
        src: input.slice(n.start, n.end),
        start: n.start,
        end: n.end,
        complete: true,
      }));
  } catch {
    /* Fallback to brace-counting scanner for incomplete/streaming JS chunks (used by tryAutoClosePartialFunction). */
  }
  const out = []; const re = /function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/g; let i = 0;
  const skipStr = (j) => { const q = input[j++]; while (j < input.length) { if (input[j] === '\\') j += 2; else if (input[j] === q) return j + 1; else j++; } return j; };
  while (i < input.length) {
    re.lastIndex = i; const m = re.exec(input); if (!m) break;
    let j = m.index + m[0].length, depth = 1;
    while (j < input.length && depth > 0) {
      const c = input[j];
      if (c === '"' || c === "'" || c === '`') { j = skipStr(j); continue; }
      if (c === '/' && input[j + 1] === '/') { while (j < input.length && input[j] !== '\n') j++; continue; }
      if (c === '/' && input[j + 1] === '*') { const endC = input.indexOf('*/', j); j = endC < 0 ? input.length : endC + 2; continue; }
      if (c === '{') depth++; else if (c === '}') depth--;
      j++;
    }
    out.push({ name: m[1], args: m[2], src: input.slice(m.index, j), start: m.index, end: j, complete: depth === 0 });
    i = Math.max(j, m.index + 1);
  }
  return out;
}

export function cleanStreamingCodeChunk(raw = '') {
  const rawStr = String(raw || '');
  const extracted = /```/.test(rawStr) ? extractCode(rawStr) : rawStr;
  return extracted
    .replace(/^[ \t]*(?:const|let|var)\s+(?:PROJECT|SS|VO|lockIn)\s*=[\s\S]*?;[ \t]*(?:\/\/[^\n]*)?$/gm, '')
    .trim();
}

/** Auto-close an in-progress streamed function `function sN(t) { ...` at the latest valid statement boundary. */
export function tryAutoClosePartialFunction(fnSrc, fnName = 's1', fnArgs = 't') {
  const src = String(fnSrc || '');
  const openIdx = src.indexOf('{');
  if (openIdx < 0) return null;
  const rawBody = src.slice(openIdx + 1);
  if (rawBody.trim().length < 10) return null;

  const stack = [];
  const candidates = [];
  const skipStr = (j) => {
    const q = rawBody[j++];
    while (j < rawBody.length) {
      if (rawBody[j] === '\\') j += 2;
      else if (rawBody[j] === q) return j + 1;
      else j++;
    }
    return -1;
  };

  let j = 0;
  while (j < rawBody.length) {
    const c = rawBody[j];
    if (c === '"' || c === "'" || c === '`') {
      const nextJ = skipStr(j);
      if (nextJ < 0) break;
      j = nextJ;
      continue;
    }
    if (c === '/' && rawBody[j + 1] === '/') {
      while (j < rawBody.length && rawBody[j] !== '\n') j++;
      continue;
    }
    if (c === '/' && rawBody[j + 1] === '*') {
      const endC = rawBody.indexOf('*/', j);
      if (endC < 0) break;
      j = endC + 2;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') stack.push(c);
    else if (c === '}' || c === ')' || c === ']') {
      if (stack.length) stack.pop();
    }
    if (c === ';' || c === '}' || c === '\n') {
      const closers = stack.slice().reverse().map(ch => (ch === '{' ? '}' : ch === '(' ? ')' : ']')).join('');
      candidates.push({ offset: j + 1, closers });
    }
    j++;
  }

  const maxTries = Math.min(candidates.length, 18);
  for (let k = candidates.length - 1; k >= candidates.length - maxTries; k--) {
    const cand = candidates[k];
    const subBody = rawBody.slice(0, cand.offset).trim();
    if (subBody.length < 10) continue;
    const wrapped = [
      `function ${fnName}(${fnArgs}) {`,
      `  const __c = typeof R !== 'undefined' ? R.ctx : null;`,
      `  try {`,
      subBody,
      cand.closers,
      `  } catch (_liveErr) {`,
      `  } finally {`,
      `    if (__c) { try { __c.setTransform(1, 0, 0, 1, 0, 0); __c.globalAlpha = 1; __c.globalCompositeOperation = 'source-over'; __c.shadowBlur = 0; } catch (_) {} }`,
      `  }`,
      `}`,
    ].join('\n');
    try {
      parse(wrapped, { ecmaVersion: 'latest', sourceType: 'script' });
      return wrapped;
    } catch {
      // try earlier statement boundary
    }
  }
  return null;
}

export function buildPlaceholderSceneFn(sceneIndex, sceneMeta = {}, palette = {}) {
  const num = sceneIndex + 1;
  const label = String(sceneMeta?.name || `Cảnh ${num}`).slice(0, 56);
  const bgCol = palette?.paper || '#10141d';
  const inkCol = palette?.ink || '#f8fafc';
  const accCol = palette?.accent1 || '#d4ff3a';
  return [
    `function s${num}(t) {`,
    `  const c = R.ctx, W = R.W, H = R.H, U = R.U;`,
    `  R.bg(${JSON.stringify(bgCol)});`,
    `  c.save();`,
    `  const pulse = 0.5 + 0.5 * Math.sin(t * 4);`,
    `  c.globalAlpha = 0.14 + 0.08 * pulse;`,
    `  c.strokeStyle = ${JSON.stringify(accCol)};`,
    `  c.lineWidth = Math.max(1.5, U * 0.22);`,
    `  R.rr(W * 0.12, H * 0.24, W * 0.76, H * 0.52, U * 2.4);`,
    `  c.stroke();`,
    `  c.restore();`,
    `  R.txt(${JSON.stringify(`ĐANG DỰNG CẢNH ${String(num).padStart(2, '0')}`)}, W * 0.5, H * 0.44, U * 2.6, ${JSON.stringify(accCol)}, 0.9, 700);`,
    `  R.txt(${JSON.stringify(label)}, W * 0.5, H * 0.53, R.fit(${JSON.stringify(label)}, U * 3.8, W * 0.68, 700), ${JSON.stringify(inkCol)}, 0.85, 700);`,
    `}`,
  ].join('\n');
}

const SETUP_REG_METHODS = new Set(['svg', 'image', 'logo', 'html', 'chart', 'video', 'lottie', 'model']);
const SETUP_CHANNEL_MAP = { ui: 'ui', svg: 'svg', image: 'image', logo: 'image', html: 'html', chart: 'chart', video: 'video', lottie: 'lottie', model: 'model' };

function _staticKeyExpr(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0]?.value?.cooked ?? node.quasis[0]?.value?.raw ?? null;
  }
  return null;
}

function _isMemberChain(node, objName, propName) {
  return node?.type === 'MemberExpression' && !node.computed
    && node.property?.type === 'Identifier' && node.property.name === propName
    && node.object?.type === 'Identifier' && node.object.name === objName;
}

function _scanSetupAliases(bodyStmts = [], paramName = 'V') {
  const vAliases = new Set(['V', paramName].filter(Boolean));
  const kitAliases = new Set();
  const isVExpr = (node) => {
    if (!node) return false;
    if (node.type === 'Identifier' && vAliases.has(node.name)) return true;
    return node.type === 'MemberExpression' && !node.computed
      && node.object?.type === 'Identifier' && node.object.name === 'R'
      && node.property?.type === 'Identifier' && node.property.name === 'V';
  };
  const isKitExpr = (node) => node?.type === 'MemberExpression' && !node.computed
    && node.property?.type === 'Identifier' && node.property.name === 'kit'
    && isVExpr(node.object);
  const aliasStmtNodes = new Set();
  for (const st of bodyStmts) {
    if (st.type !== 'VariableDeclaration') continue;
    let onlyAliases = st.declarations.length > 0;
    for (const d of st.declarations) {
      if (d.id?.type !== 'Identifier' || !d.init) { onlyAliases = false; continue; }
      if (isVExpr(d.init)) { vAliases.add(d.id.name); continue; }
      if (isKitExpr(d.init)) { kitAliases.add(d.id.name); continue; }
      onlyAliases = false;
    }
    if (onlyAliases) aliasStmtNodes.add(st);
  }
  return { vAliases, kitAliases, aliasStmtNodes };
}

function _matchSetupRegistrationCall(callNode, { vAliases, kitAliases }) {
  if (!callNode || callNode.type !== 'CallExpression') return null;
  const callee = callNode.callee;
  if (!callee || callee.type !== 'MemberExpression' || callee.computed) return null;
  const method = callee.property?.type === 'Identifier' ? callee.property.name : '';
  if (!method) return null;
  const obj = callee.object;
  if (method === 'ui') {
    const viaKitAlias = obj?.type === 'Identifier' && kitAliases.has(obj.name);
    const viaVKIT = obj?.type === 'MemberExpression' && !obj.computed
      && obj.property?.name === 'kit' && obj.object?.type === 'Identifier' && vAliases.has(obj.object.name);
    const viaRKIT = obj?.type === 'MemberExpression' && !obj.computed
      && obj.property?.name === 'kit' && _isMemberChain(obj.object, 'R', 'V');
    if (viaKitAlias || viaVKIT || viaRKIT) return { channel: 'ui', method, key: _staticKeyExpr(callNode.arguments?.[0]) };
    return null;
  }
  if (SETUP_REG_METHODS.has(method)) {
    const viaVAlias = obj?.type === 'Identifier' && vAliases.has(obj.name);
    const viaRV = _isMemberChain(obj, 'R', 'V');
    if (viaVAlias || viaRV) {
      return { channel: SETUP_CHANNEL_MAP[method] || method, method, key: _staticKeyExpr(callNode.arguments?.[0]) };
    }
  }
  return null;
}

function _collectRegKeysFromSource(src, seenKeys) {
  let ast;
  try { ast = parse(String(src || ''), { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { return; }
  const walk = (node, aliases) => {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    const hit = _matchSetupRegistrationCall(node, aliases);
    if (hit && hit.key !== null) seenKeys.add(`${hit.channel}:${hit.key}`);
    for (const [k, v] of Object.entries(node)) {
      if (['start', 'end', 'loc'].includes(k)) continue;
      if (Array.isArray(v)) for (const item of v) walk(item, aliases);
      else walk(v, aliases);
    }
  };
  for (const node of ast.body || []) {
    if (node.type === 'FunctionDeclaration' && node.body?.type === 'BlockStatement') {
      const paramName = node.params?.[0]?.type === 'Identifier' ? node.params[0].name : 'V';
      walk(node.body, _scanSetupAliases(node.body.body || [], paramName));
    }
  }
}

/**
 * Merge all top-level `setup(V)` declarations (function or const arrow/expr) across chunks
 * into a single non-duplicating `function setup(V)` and return stripped source strings.
 */
export function mergeSetupDeclarations(sources = [], { existingSceneSetups = [], claimedSceneNames = new Set() } = {}) {
  const seenKeys = new Set();
  for (const setupSrc of existingSceneSetups || []) {
    _collectRegKeysFromSource(setupSrc, seenKeys);
  }
  const blocks = [];
  const strippedSources = [];

  for (const entry of sources || []) {
    const src = String(entry?.src ?? '');
    const isHead = Boolean(entry?.isHead);
    if (!src.trim()) {
      strippedSources.push(src);
      continue;
    }
    let ast;
    try { ast = parse(src, { ecmaVersion: 'latest', sourceType: 'script' }); }
    catch {
      strippedSources.push(src);
      continue;
    }
    const removeRanges = [];
    for (const node of ast.body || []) {
      let fnNode = null;
      let range = null;
      if (node.type === 'FunctionDeclaration' && node.id?.name === 'setup' && node.body?.type === 'BlockStatement') {
        fnNode = node;
        range = [node.start, node.end];
      } else if (node.type === 'VariableDeclaration' && node.declarations?.length === 1) {
        const d = node.declarations[0];
        if (d.id?.type === 'Identifier' && d.id.name === 'setup'
          && (d.init?.type === 'ArrowFunctionExpression' || d.init?.type === 'FunctionExpression')
          && d.init.body?.type === 'BlockStatement') {
          fnNode = d.init;
          range = [node.start, node.end];
        }
      }
      if (!fnNode || !range) continue;
      removeRanges.push(range);

      const paramName = fnNode.params?.[0]?.type === 'Identifier' ? fnNode.params[0].name : 'V';
      const stmts = fnNode.body.body || [];
      const aliases = _scanSetupAliases(stmts, paramName);
      const keptSnippets = [];
      let hasMeaningfulStmt = false;

      for (const st of stmts) {
        if (st.type === 'EmptyStatement') continue;
        if (st.type === 'ExpressionStatement') {
          const hit = _matchSetupRegistrationCall(st.expression, aliases);
          if (hit && hit.key !== null) {
            const composite = `${hit.channel}:${hit.key}`;
            const ownerMatch = isHead ? /^(s\d+)[-_]/.exec(hit.key) : null;
            if (seenKeys.has(composite) || (ownerMatch && claimedSceneNames.has(ownerMatch[1]))) {
              continue;
            }
            seenKeys.add(composite);
          }
        }
        const rawStmt = src.slice(st.start, st.end).trim();
        if (rawStmt) {
          keptSnippets.push(rawStmt);
          if (!aliases.aliasStmtNodes.has(st)) hasMeaningfulStmt = true;
        }
      }

      if (hasMeaningfulStmt && keptSnippets.length) {
        blocks.push({ paramName, code: keptSnippets.join('\n') });
      }
    }

    if (!removeRanges.length) {
      strippedSources.push(src);
    } else {
      let out = src;
      for (const [start, end] of removeRanges.sort((a, b) => b[0] - a[0])) {
        out = out.slice(0, start) + out.slice(end);
      }
      strippedSources.push(out.replace(/\n{3,}/g, '\n\n').trim());
    }
  }

  let setupCode = '';
  if (blocks.length === 1 && blocks[0].paramName === 'V') {
    setupCode = `function setup(V) {\n  ${blocks[0].code.replace(/\n/g, '\n  ')}\n}`;
  } else if (blocks.length > 0) {
    const inner = blocks.map(b => {
      const prefix = b.paramName !== 'V' ? `const ${b.paramName} = V;\n  ` : '';
      return `  {\n    ${prefix}${b.code.replace(/\n/g, '\n    ')}\n  }`;
    }).join('\n');
    setupCode = `function setup(V) {\n${inner}\n}`;
  }
  return { setupCode, strippedSources };
}

/** Build a 100% syntactically valid progressive body.js from in-progress streaming chunk buffers. */
export function buildProgressiveBody({ chunkBuffers = [], chunks = [], tl, sb, lastValidSceneFns = new Map(), sharedKit = '' } = {}) {
  const totalScenes = tl?.scenes?.length || sb?.scenes?.length || 0;
  if (!totalScenes) return null;

  const rawKit = sharedKit ? sanitizeSharedKitCode(sharedKit) : '';
  const cleanedChunksRaw = chunkBuffers.map(raw => cleanStreamingCodeChunk(raw));
  const claimed = new Set();
  for (let k = 1; k < chunks.length; k++) {
    for (const nm of chunks[k]?.names || []) claimed.add(nm);
  }

  const chunkFnsRaw = cleanedChunksRaw.map(src => topLevelFunctions(src));
  const prelimSetups = new Map();
  for (let cIdx = 0; cIdx < chunkFnsRaw.length; cIdx++) {
    const ownedNames = new Set(chunks[cIdx]?.names || []);
    for (const fn of chunkFnsRaw[cIdx] || []) {
      if (!fn.complete) continue;
      const m = /^setup(\d+)$/.exec(fn.name);
      if (m && (cIdx === 0 || ownedNames.has(`s${m[1]}`) || !prelimSetups.has(fn.name))) {
        prelimSetups.set(fn.name, fn.src);
      }
    }
  }

  const { setupCode: mergedSetup, strippedSources } = mergeSetupDeclarations(
    [
      { src: rawKit, isHead: false },
      ...cleanedChunksRaw.map((src, idx) => ({ src, isHead: idx === 0 })),
    ],
    { existingSceneSetups: [...prelimSetups.values()], claimedSceneNames: claimed },
  );
  const cleanKit = strippedSources[0] || '';
  const cleanedChunks = strippedSources.slice(1);
  const kitInfo = cleanKit ? extractTopDeclInfo(cleanKit) : { fnNames: new Set(), varNames: new Set() };
  const chunkFns = cleanedChunks.map(src => topLevelFunctions(src));

  // Extract safe top-level helpers and setup functions
  const helpers = [];
  const seenHelperNames = new Set([...kitInfo.fnNames, 'setup']);
  const setupsByScene = new Map();

  // From chunk 0, also check if there are top-level const/let/var declarations before the first function
  let topDecls = '';
  if (cleanedChunks[0]) {
    const firstFnStart = chunkFns[0]?.[0]?.start ?? cleanedChunks[0].length;
    const prefix = cleanedChunks[0]
      .slice(0, firstFnStart)
      .replace(/(?:const|let|var)\s+SCENES\s*=[\s\S]*$/m, '')
      .trim();
    if (prefix) {
      const strippedPrefix = stripDuplicateTopDecls(prefix, kitInfo);
      if (strippedPrefix) {
        try {
          parse(strippedPrefix, { ecmaVersion: 'latest', sourceType: 'script' });
          topDecls = strippedPrefix;
        } catch {
          // ignore incomplete top-level declaration
        }
      }
    }
  }

  for (let cIdx = 0; cIdx < chunkFns.length; cIdx++) {
    const fns = chunkFns[cIdx] || [];
    const ownedNames = new Set(chunks[cIdx]?.names || []);
    for (const fn of fns) {
      if (!fn.complete) continue;
      const setupMatch = /^setup(\d+)$/.exec(fn.name);
      const sceneMatch = /^s(\d+)$/.exec(fn.name);
      if (setupMatch) {
        const sName = 's' + setupMatch[1];
        if (cIdx === 0 || ownedNames.has(sName) || !setupsByScene.has(fn.name)) {
          try {
            parse(fn.src, { ecmaVersion: 'latest', sourceType: 'script' });
            setupsByScene.set(fn.name, fn.src);
          } catch { /* ignore invalid setup */ }
        }
      } else if (!sceneMatch && fn.name !== 'score') {
        if (!seenHelperNames.has(fn.name)) {
          try {
            parse(fn.src, { ecmaVersion: 'latest', sourceType: 'script' });
            seenHelperNames.add(fn.name);
            helpers.push(fn.src);
          } catch { /* ignore invalid helper */ }
        }
      }
    }
  }

  const readyScenes = [];
  const codingScenes = [];
  const sceneFns = [];

  for (let i = 0; i < totalScenes; i++) {
    const fnName = `s${i + 1}`;
    // Find owning chunk (or fallback to chunk 0)
    let ownerChunkIdx = chunks.findIndex(c => Array.isArray(c.scenes) && c.scenes.includes(i));
    if (ownerChunkIdx < 0) ownerChunkIdx = 0;
    const fns = chunkFns[ownerChunkIdx] || [];
    let fn = fns.find(f => f.name === fnName);
    if (!fn && ownerChunkIdx !== 0) {
      fn = (chunkFns[0] || []).find(f => f.name === fnName);
    }

    let resolvedSrc = null;
    if (fn && fn.complete) {
      try {
        parse(fn.src, { ecmaVersion: 'latest', sourceType: 'script' });
        resolvedSrc = fn.src;
        lastValidSceneFns.set(i, resolvedSrc);
        readyScenes.push(i);
      } catch {
        // fallback below
      }
    } else if (fn && !fn.complete) {
      codingScenes.push(i);
      const autoClosed = tryAutoClosePartialFunction(fn.src, fnName, fn.args || 't');
      if (autoClosed) {
        resolvedSrc = autoClosed;
        lastValidSceneFns.set(i, resolvedSrc);
      }
    }

    if (!resolvedSrc) {
      resolvedSrc = lastValidSceneFns.get(i) || buildPlaceholderSceneFn(i, sb?.scenes?.[i] || tl?.scenes?.[i], sb?.palette);
    }
    sceneFns.push(resolvedSrc);
  }

  if (!readyScenes.length && !codingScenes.length) return null;

  const scenesArr = (tl?.scenes || sb?.scenes || []).map((s, i) => {
    const dur = Number(s?.dur ?? s?.duration) || 5;
    return `  { dur: ${dur}, draw: s${i + 1} }`;
  }).join(',\n');
  const scenesDecl = `const SCENES = [\n${scenesArr}\n];`;

  const body = [
    cleanKit,
    topDecls,
    mergedSetup,
    ...helpers,
    ...setupsByScene.values(),
    ...sceneFns,
    scenesDecl,
  ].filter(Boolean).join('\n\n');

  try {
    parse(body, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return null;
  }

  const activeSceneIndex = codingScenes.length
    ? codingScenes[0]
    : (readyScenes.length ? readyScenes[readyScenes.length - 1] : 0);

  return {
    body,
    readyScenes,
    codingScenes,
    totalScenes,
    activeSceneIndex,
  };
}

/* BỐI CẢNH RÚT GỌN cho cụm sau, thay vì nguyên văn code mọi cụm trước.
   Đo thật build 20261012-142126 (10 cảnh → 10 cụm): mỗi cụm mang theo TOÀN BỘ lịch sử, prompt
   phình 18.7k → 193.8k token và cả pha code ngốn 784.6k prompt token (+21k/cụm) chỉ để model nhìn lại
   thứ nó vừa viết. Cụm sau thật sự cần đúng ba thứ: danh sách hàm đã tồn tại (để không định nghĩa lại),
   khối SCENES (để biết dur/tên cảnh), và một mẫu văn phong ngắn. */
export function chunkContext(parts, { scenesChars = 1800, styleChars = 1400, maxNames = 90 } = {}) {
  const names = [];
  for (const p of parts) for (const f of topLevelFunctions(String(p))) if (!names.includes(f.name)) names.push(f.name);
  const head = String(parts[0] || '');
  const at = head.search(/const\s+SCENES\s*=/);
  const scenes = at < 0 ? '' : head.slice(at, Math.min(head.length, at + scenesChars));
  const sample = String(parts[parts.length - 1] || '').slice(-styleChars);
  return ['# ĐÃ VIẾT XONG ở các lượt trước (CHỈ viết tiếp — KHÔNG định nghĩa lại, KHÔNG sao chép lại cả file)',
    'Hàm đang có: ' + names.slice(0, maxNames).join(', ') + (names.length > maxNames ? ' …' : ''),
    scenes ? 'Khung cảnh đã khai báo:\n```js\n' + scenes + (scenes.length >= scenesChars ? '\n… (lược)' : '\n```') : '',
    sample ? 'Mẫu 1.400 ký tự CUỐI của lượt trước (để nối giọng, không phải để chép):\n```js\n' + sample + '\n```' : '',
  ].filter(Boolean).join('\n');
}

function extractTopDeclInfo(src = '') {
  const fnNames = new Set();
  const varNames = new Set();
  let ast = null;
  try {
    ast = parse(String(src || ''), { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return { fnNames, varNames, ast: null };
  }
  for (const node of ast.body || []) {
    if (node.type === 'FunctionDeclaration' && node.id?.name) {
      fnNames.add(node.id.name);
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations || []) {
        if (decl.id?.type === 'Identifier' && decl.id.name) varNames.add(decl.id.name);
      }
    }
  }
  return { fnNames, varNames, ast };
}

function stripDuplicateTopDecls(source = '', kitInfo = { fnNames: new Set(), varNames: new Set() }) {
  const src = String(source || '');
  if (!src || (!kitInfo.fnNames?.size && !kitInfo.varNames?.size)) return src;
  let ast;
  try {
    ast = parse(src, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return src;
  }
  const removeRanges = [];
  for (const node of ast.body || []) {
    if (node.type === 'FunctionDeclaration' && node.id?.name && kitInfo.fnNames.has(node.id.name)) {
      removeRanges.push([node.start, node.end]);
    } else if (node.type === 'VariableDeclaration' && Array.isArray(node.declarations) && node.declarations.length) {
      const names = node.declarations.map(d => (d.id?.type === 'Identifier' ? d.id.name : '')).filter(Boolean);
      if (names.length && names.every(n => kitInfo.varNames.has(n))) {
        removeRanges.push([node.start, node.end]);
      }
    }
  }
  if (!removeRanges.length) return src;
  let out = src;
  for (const [start, end] of removeRanges.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + out.slice(end);
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function sanitizeSharedKitCode(rawCode = '') {
  const src = String(rawCode || '').trim();
  if (!src || src.length > 8000) return '';
  let ast;
  try {
    ast = parse(src, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return '';
  }
  const forbiddenVars = new Set(['SCENES', 'PROJECT', 'SS', 'VO']);
  for (const node of ast.body || []) {
    if (node.type === 'FunctionDeclaration' && node.id?.name) {
      const nm = node.id.name;
      if (nm === 'score' || /^(?:s|setup)\d+$/.test(nm)) return '';
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations || []) {
        const vName = decl.id?.type === 'Identifier' ? decl.id.name : '';
        if (forbiddenVars.has(vName)) return '';
      }
    }
  }
  return src;
}

export function buildSharedKitContext(kitCode = '') {
  const clean = String(kitCode || '').trim();
  if (!clean) return '';
  const info = extractTopDeclInfo(clean);
  const regs = [];
  const regRe = /V\.(?:kit\.(svgRig|cartoonMascot|ui)|logo|image|svg|chart)\(\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = regRe.exec(clean)) !== null) {
    const kind = m[1] || 'asset';
    regs.push(`${kind}("${m[2]}")`);
  }
  const helperList = [...info.fnNames].filter(n => n !== 'setup');
  const varList = [...info.varNames];
  return [
    '# SHARED KIT ĐÃ ĐĂNG KÝ SẴN (KHÔNG ĐỊNH NGHĨA LẠI — GỌI TRỰC TIẾP)',
    regs.length ? `- Tài nguyên/rig đã nạp sẵn trong setup(V): ${[...new Set(regs)].join(', ')}` : '',
    helperList.length ? `- Helper dùng chung sẵn có: ${helperList.join(', ')}` : '',
    varList.length ? `- Hằng số dùng chung sẵn có: ${varList.join(', ')}` : '',
    '- Quy tắc: gọi trực tiếp các key rig (`V.kit.drawSvgRig(key, ...)`) và helper trên trong mọi cảnh để giữ kích thước/tỷ lệ/màu sắc đồng bộ tuyệt đối xuyên suốt video.',
    '- TUYỆT ĐỐI KHÔNG viết lại `function setup(V)` hoặc khai báo lại các biến/hàm đã có trong Shared Kit; nếu cảnh N cần SVG/ảnh riêng thì dùng `function setupN(V)` với key có tiền tố `sN-`.',
    '```js\n' + clean + '\n```',
  ].filter(Boolean).join('\n');
}

export function parallelChunkContext(chunk, sb, tl) {
  const pal = sb?.palette || {};
  const setupTargets = (chunk.scenes || []).map(idx => `setup${idx + 1}(V)`).join(', ');
  return [
    `# BỐI CẢNH DÀNH RIÊNG CHO SUB-AGENT CỤM ${chunk.index + 1}`,
    `Cụm này phụ trách viết các hàm cảnh: ${chunk.names.join(', ')}.`,
    `Các cảnh khác trong video đang được các sub-agent khác đồng thời hoàn thiện song song.`,
    `Quy tắc hợp đồng:`,
    `- KHÔNG định nghĩa lại const SCENES (cụm 0 đã khai báo danh sách cảnh).`,
    setupTargets
      ? `- Nếu cảnh cần đăng ký bất đồng bộ (V.kit.ui, V.model, V.svg, V.image, V.logo, V.html, V.chart, V.video, V.lottie), đặt trong \`function setupN(V)\` tương ứng (${setupTargets}) với key mang tiền tố \`sN-\`; TUYỆT ĐỐI KHÔNG gọi các hàm đăng ký này trong \`sN(t)\`.`
      : '',
    `- Sử dụng nhất quán bảng màu video: ink (${pal.ink || '#ffffff'}), paper (${pal.paper || '#000000'}), accent1 (${pal.accent1 || '#6366f1'}), accent2 (${pal.accent2 || '#f59e0b'}), accent3 (${pal.accent3 || '#ec4899'}).`,
    `- Viết các tiện ích hoạt họa riêng bên trong hàm cảnh của cụm này.`,
    `- Phát huy tối đa hiệu ứng hình ảnh Canvas2D/GSAP (gradient, glow, typography mượt mà) cho từng cảnh được giao.`
  ].filter(Boolean).join('\n');
}

/** Ghép: cụm 0 giữ nguyên (helper + SCENES + cảnh của nó); cụm sau CHỈ lấy hàm cảnh được giao — phần khác (kể cả SCENES trùng) bị bỏ. */
export function assembleChunks(parts, chunks, { tl, sharedKit = '' } = {}) {
  /* Hàm nào đã GIAO cho cụm sau thì không được còn định nghĩa ở cụm 0: lượt được giao là bản có thẩm quyền.
     Mô hình (và mock) thường chép cả file ở lượt đầu, nên nếu giữ nguyên head thì body có hai hàm sN trùng
     tên — đo trên selftest mock: s2..s6 nhân bản, cảnh trước bị bản sau đè. */
  const rawKit = sharedKit ? sanitizeSharedKitCode(sharedKit) : '';
  const claimed = new Set();
  for (let k = 1; k < parts.length; k++) for (const nm of (chunks[k] && chunks[k].names) || []) claimed.add(nm);
  const head = String(parts[0] || '');
  let headOut = head;
  for (const f of topLevelFunctions(head).filter(f => claimed.has(f.name) || claimed.has(f.name.replace(/^setup/, 's'))).sort((a, b) => b.start - a.start)) {
    headOut = headOut.slice(0, f.start) + headOut.slice(f.end);
  }
  const existingSceneSetups = [
    ...topLevelFunctions(headOut).filter(f => f.complete && /^setup\d+$/.test(f.name)).map(f => f.src),
    ...parts.slice(1).flatMap((p, k) => {
      const want = new Set((chunks[k + 1] && chunks[k + 1].names) || []);
      return topLevelFunctions(String(p))
        .filter(f => f.complete && /^setup\d+$/.test(f.name) && want.has(f.name.replace(/^setup/, 's')))
        .map(f => f.src);
    }),
  ];
  const { setupCode: mergedSetup, strippedSources } = mergeSetupDeclarations(
    [
      { src: rawKit, isHead: false },
      { src: headOut, isHead: true },
      ...parts.slice(1).map(p => ({ src: String(p || ''), isHead: false })),
    ],
    { existingSceneSetups, claimedSceneNames: claimed },
  );
  const cleanKit = strippedSources[0] || '';
  headOut = strippedSources[1] || '';
  const kitInfo = cleanKit ? extractTopDeclInfo(cleanKit) : { fnNames: new Set(), varNames: new Set() };
  if (cleanKit) {
    headOut = stripDuplicateTopDecls(headOut, kitInfo);
  }
  const extra = parts.slice(1).map((p, k) => {
    const want = new Set((chunks[k + 1] && chunks[k + 1].names) || []);
    return topLevelFunctions(String(p))
      .filter(f => (want.has(f.name) || want.has(f.name.replace(/^setup/, 's'))) && !kitInfo.fnNames.has(f.name))
      .map(f => f.src)
      .join('\n');
  });
  let full = [cleanKit, mergedSetup, headOut, ...extra].map(s => String(s || '').trim()).filter(Boolean).join('\n');
  if (tl?.scenes?.length && !/\bconst\s+SCENES\b|\blet\s+SCENES\b|\bvar\s+SCENES\b/.test(full)) {
    const scenesArr = tl.scenes.map((s, i) => `  { dur: ${s.dur}, draw: s${i + 1} }`).join(',\n');
    full += `\n\nconst SCENES = [\n${scenesArr}\n];\n`;
  }
  return full;
}

export function lintSceneAst(source, { format = 'tiktok' } = {}) {
  try {
    parse(String(source || ''), { ecmaVersion: 'latest', sourceType: 'script' });
    const warnings = [];
    const src = String(source || '');
    if (format === 'tiktok' || format === 'reels' || format === 'shorts') {
      const matchHardcoded = src.match(/(?:cardW|cardX|bezelW|bezelX|barW|barX)\s*=\s*([5-9]\d{2,}|1\d{3,})/);
      if (matchHardcoded) {
        warnings.push(`Cảnh báo toạ độ cứng: phát hiện hằng số pixel lớn ${matchHardcoded[0]} trong khung dọc 9:16 (540x960), nên đổi sang tỉ lệ W * ...`);
      }
    }
    return { ok: true, errors: [], warnings };
  } catch (e) {
    const line = e.loc?.line || '?', col = e.loc?.column || '?';
    return {
      ok: false,
      errors: [`Lỗi cú pháp JavaScript AST (dòng ${line}, cột ${col}): ${e.message}`],
      loc: e.loc || null,
      warnings: [],
    };
  }
}
