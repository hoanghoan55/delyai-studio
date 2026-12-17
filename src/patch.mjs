/* Patch đúng chỗ: model trả hàm cảnh JS, {"patches":[{find,replace}]}, hoặc {function,code}.
   Khớp linh hoạt: tìm nguyên văn -> chuẩn hóa CRLF -> khớp theo token khoảng trắng.
   An toàn: chỉ thay đổi đúng hàm cảnh mục tiêu, không làm lệch code chung. */
import { parse } from 'acorn';
import { topLevelFunctions } from './codegen.mjs';

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findMatchRange(content, needle) {
  if (!needle || !content) return null;
  const exactIdx = content.indexOf(needle);
  if (exactIdx >= 0) {
    if (content.indexOf(needle, exactIdx + 1) >= 0) return null;
    return [exactIdx, exactIdx + needle.length];
  }
  const nNeedle = needle.replace(/\r\n/g, '\n');
  const needleLines = nNeedle.split('\n').map(l => l.trim()).filter(Boolean);
  if (needleLines.length >= 2) {
    const linePattern = new RegExp(needleLines.map(escapeRegex).join('\\s*(?:\\r?\\n\\s*)+'), 'g');
    const matches = [...content.matchAll(linePattern)];
    if (matches.length === 1) {
      return [matches[0].index, matches[0].index + matches[0][0].length];
    }
  }
  const tokens = nNeedle.trim().split(/\s+/).filter(Boolean).map(escapeRegex);
  if (tokens.length >= 2) {
    const pattern = new RegExp(tokens.join('\\s+'), 'g');
    const matches = [...content.matchAll(pattern)];
    if (matches.length === 1) {
      return [matches[0].index, matches[0].index + matches[0][0].length];
    }
  }
  const lexTokens = (nNeedle.trim().match(/[A-Za-z0-9_$\u0080-\uFFFF]+|'[^'\\]*(?:\\.[^'\\]*)*'|"[^"\\]*(?:\\.[^"\\]*)*"|[^\s]/g) || []).map(escapeRegex);
  if (lexTokens.length >= 3 && lexTokens.length <= 240) {
    const lexPattern = new RegExp(lexTokens.join('\\s*'), 'g');
    const matches = [...content.matchAll(lexPattern)];
    if (matches.length === 1) {
      return [matches[0].index, matches[0].index + matches[0][0].length];
    }
  }
  return null;
}

export function replaceSceneFunction(body, fnName, newCode) {
  const fns = topLevelFunctions(body);
  const target = fns.find(f => f.name === fnName);
  if (target) return body.slice(0, target.start) + newCode.trim() + body.slice(target.end);
  const setupMatch = /^setup(\d+)$/.exec(String(fnName || ''));
  if (setupMatch) {
    const sceneFn = fns.find(f => f.name === `s${setupMatch[1]}`);
    if (sceneFn) return body.slice(0, sceneFn.start) + newCode.trim() + '\n\n' + body.slice(sceneFn.start);
  }
  return null;
}

function findRangeInFunctions(source, needle, fnNames) {
  const names = (Array.isArray(fnNames) ? fnNames : [fnNames]).filter(Boolean);
  if (!names.length) return null;
  const fns = topLevelFunctions(source);
  const hits = [];
  for (const name of names) {
    const tf = fns.find(f => f.name === name);
    if (!tf) continue;
    const local = findMatchRange(tf.src, needle);
    if (local) hits.push([tf.start + local[0], tf.start + local[1]]);
  }
  return hits.length === 1 ? hits[0] : null;
}

const ANY_FENCE = /```(?:json|js|javascript|jsx)?\s*\r?\n([\s\S]*?)```/gi;

function extractJsBlocks(text) {
  const raw = String(text || '');
  const blocks = [];
  for (const m of raw.matchAll(/```(?:js|javascript|jsx)?\s*\r?\n([\s\S]*?)```/gi)) {
    const inner = String(m[1] || '').trim();
    if (inner && !inner.startsWith('{') && !inner.startsWith('[')) blocks.push(inner);
  }
  if (blocks.length) return blocks.join('\n\n');
  if ((raw.match(/```/g) || []).length % 2 === 1) {
    const lastFenceIdx = raw.lastIndexOf('```');
    const unclosed = /^```(?:js|javascript|jsx)?\s*\r?\n([\s\S]+)$/i.exec(raw.slice(lastFenceIdx));
    if (unclosed) {
      const inner = String(unclosed[1] || '').trim();
      if (inner && !inner.startsWith('{') && !inner.startsWith('[')) return inner;
    }
  }
  return raw;
}

function extractScopedSceneFunctions(jsSource, targetList) {
  const completeFns = topLevelFunctions(jsSource).filter(f => f.complete);
  const candidates = [...completeFns];
  try {
    const ast = parse(jsSource, { ecmaVersion: 'latest', sourceType: 'script' });
    for (const node of ast.body) {
      if (node.type !== 'VariableDeclaration') continue;
      for (const decl of node.declarations) {
        const name = decl.id?.type === 'Identifier' ? decl.id.name : '';
        if (!name || !/^(?:s|setup)\d+(?:_[A-Za-z0-9_$]+)?$/.test(name)) continue;
        if (candidates.some(c => c.name === name)) continue;
        const init = decl.init;
        if (!init || (init.type !== 'ArrowFunctionExpression' && init.type !== 'FunctionExpression') || init.async) continue;
        const paramsSrc = init.params.map(p => jsSource.slice(p.start, p.end)).join(', ');
        const bodySrc = init.body.type === 'BlockStatement'
          ? jsSource.slice(init.body.start, init.body.end)
          : `{ return (${jsSource.slice(init.body.start, init.body.end)}); }`;
        candidates.push({
          name,
          args: paramsSrc,
          src: `function ${name}(${paramsSrc}) ${bodySrc}`,
          start: node.start,
          end: node.end,
          complete: true,
        });
      }
    }
  } catch {
    /* Fall back to complete FunctionDeclarations extracted by topLevelFunctions. */
  }

  const expandedTargets = [];
  for (const name of targetList || []) {
    if (!name) continue;
    expandedTargets.push(name);
    const m = /^s(\d+)$/.exec(name);
    if (m) expandedTargets.push(`setup${m[1]}`);
  }
  const targetSet = new Set(expandedTargets);
  const matched = candidates.filter(f => targetSet.has(f.name));
  const sceneFnsInTarget = expandedTargets.filter(n => /^s\d+$/.test(n));
  if (sceneFnsInTarget.length === 1) {
    const sceneNum = /^s(\d+)$/.exec(sceneFnsInTarget[0])[1];
    const expectedSetup = `setup${sceneNum}`;
    if (!matched.some(f => f.name === expectedSetup)) {
      const genericSetup = candidates.find(f => f.name === 'setup');
      if (genericSetup) {
        const renamedSetup = genericSetup.src.replace(/^function\s+[A-Za-z_$][\w$]*/, `function ${expectedSetup}`);
        matched.push({ ...genericSetup, name: expectedSetup, src: renamedSetup });
      }
    }
  }
  const primarySceneFn = targetList.find(n => /^s\d+$/.test(n));
  if (primarySceneFn && !matched.some(f => f.name === primarySceneFn)) {
    const slugMatches = candidates.filter(f => f.name.startsWith(`${primarySceneFn}_`));
    if (slugMatches.length === 1) {
      const renamedSrc = slugMatches[0].src.replace(/^function\s+[A-Za-z_$][\w$]*/, `function ${primarySceneFn}`);
      matched.push({ ...slugMatches[0], name: primarySceneFn, src: renamedSrc });
    }
  }
  return matched;
}

function applySceneRewrites(body, fns) {
  let out = body;
  for (const f of fns) {
    if (!f?.complete) continue;
    const rep = replaceSceneFunction(out, f.name, f.src);
    if (rep) out = rep;
  }
  return out !== body ? out : null;
}

function extractBalancedJson(raw) {
  const start = raw.search(/\{\s*"(?:patches|function|s\d+|setup\d+)"/);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return null;
}

const patchSource = text => {
  const raw = String(text || '').trim();
  for (const m of raw.matchAll(ANY_FENCE)) {
    const inner = String(m[1] || '').trim();
    if (inner.startsWith('{') || inner.startsWith('[')) return inner;
  }
  const unwrapped = raw.startsWith('`') && raw.endsWith('`') && !raw.startsWith('```') ? raw.slice(1, -1).trim() : raw;
  if (unwrapped.startsWith('{') || unwrapped.startsWith('[')) return unwrapped;
  return extractBalancedJson(raw);
};

function parseJsonLenient(source) {
  try { return JSON.parse(source); } catch { /* retry without trailing commas */ }
  try { return JSON.parse(String(source || '').replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}

export const hasPatchBlock = text => {
  const s = patchSource(text);
  if (!s) return false;
  const j = parseJsonLenient(s);
  if (!j) return false;
  return Array.isArray(j) || Array.isArray(j?.patches) || (j && typeof j === 'object' && Object.keys(j).some(k => /^s\d+$|^setup\d+$|^(?:function|code)$/.test(k)));
};

export function applyPatches(body, text, targetFnName = null) {
  const targetList = Array.isArray(targetFnName) ? targetFnName.filter(Boolean) : (targetFnName ? [targetFnName] : null);
  const jsSource = extractJsBlocks(text);
  const directFns = topLevelFunctions(jsSource);
  const sceneFns = directFns.filter(f => f.complete && /^s\d+$|^setup\d+$/.test(f.name));
  const scopedFns = targetList?.length ? extractScopedSceneFunctions(jsSource, targetList) : null;
  const isFullProject = /\bSCENES\s*=/.test(jsSource);

  if (scopedFns?.length && !hasPatchBlock(text)) {
    const applied = applySceneRewrites(body, scopedFns);
    if (applied) return applied;
  }

  if (sceneFns.length > 0 && !hasPatchBlock(text) && !isFullProject) {
    const applied = applySceneRewrites(body, sceneFns);
    if (applied) return applied;
  }

  const tryJsFallback = () => {
    if (scopedFns?.length) {
      const applied = applySceneRewrites(body, scopedFns);
      if (applied) return applied;
    }
    if (sceneFns.length > 0 && !isFullProject) {
      const applied = applySceneRewrites(body, sceneFns);
      if (applied) return applied;
    }
    return null;
  };

  const source = patchSource(text);
  if (!source) return tryJsFallback();

  const j = parseJsonLenient(source);
  if (!j) return tryJsFallback();

  if (j && typeof j === 'object' && !Array.isArray(j) && !Array.isArray(j.patches)) {
    if (j.function && (j.code || j.replace)) {
      const rep = replaceSceneFunction(body, j.function, j.code || j.replace);
      if (rep) return rep;
    }
    const fnKeys = Object.keys(j).filter(k => /^s\d+$|^setup\d+$/.test(k));
    if (fnKeys.length > 0) {
      let out = body;
      for (const k of fnKeys) {
        const rep = replaceSceneFunction(out, k, String(j[k]));
        if (rep) out = rep;
      }
      if (out !== body) return out;
    }
  }

  const ps = Array.isArray(j) ? j : j && Array.isArray(j.patches) ? j.patches : null;
  if (!ps || !ps.length || ps.length > 40) return tryJsFallback();
  let out = body, applied = 0;
  for (const p of ps) {
    if (!p) return tryJsFallback();
    if ((p.function || p.name) && (p.code || p.replace) && typeof p.find !== 'string') {
      const rep = replaceSceneFunction(out, p.function || p.name, p.code || p.replace);
      if (rep) { out = rep; applied++; continue; }
    }
    if (typeof p.find !== 'string' || typeof p.replace !== 'string' || !p.find) {
      if (ps.length === 1) return tryJsFallback();
      continue;
    }
    if (p.find === p.replace) continue;
    if (p.replaceAll === true && out.includes(p.find)) {
      out = out.split(p.find).join(p.replace);
      applied++;
      continue;
    }
    const explicitFn = p.function || p.name;
    const scopedTargets = explicitFn ? [explicitFn] : targetFnName;
    let range = scopedTargets ? findRangeInFunctions(out, p.find, scopedTargets) : null;
    if (!range) range = findMatchRange(out, p.find);
    if (!range && !explicitFn && targetFnName) range = findRangeInFunctions(out, p.find, targetFnName);
    if (!range) {
      if (ps.length === 1) return tryJsFallback();
      continue;
    }
    out = out.slice(0, range[0]) + p.replace + out.slice(range[1]);
    applied++;
  }
  return applied > 0 ? out : tryJsFallback();
}

export function explainPatchFailure(body, text, targetFnName = null) {
  const source = patchSource(text);
  if (source) {
    const j = parseJsonLenient(source);
    if (!j) return 'Model trả về JSON bản vá bị lỗi cú pháp (thiếu escape chuỗi hoặc ngoặc).';
    const ps = Array.isArray(j) ? j : Array.isArray(j.patches) ? j.patches : null;
    if (ps) {
      if (!ps.length) return 'Model trả về danh sách bản vá rỗng ({"patches":[]}) mà không chỉnh sửa cảnh.';
      if (ps.every(p => typeof p?.find === 'string' && p.find === p.replace)) {
        return 'Bản vá của model không tạo ra thay đổi nào so với mã hiện tại.';
      }
      if (ps.some(p => typeof p?.find === 'string' && p.find && !findMatchRange(body, p.find))) {
        return 'Đoạn tìm kiếm ("find") trong bản vá không khớp duy nhất với mã hiện tại.';
      }
    }
  }
  const jsSource = extractJsBlocks(text);
  const fns = topLevelFunctions(jsSource);
  if (fns.some(f => /^s\d+$|^setup\d+$/.test(f.name) && !f.complete)) {
    return 'Mã cảnh model trả về bị cắt cụt trước khi đóng ngoặc hàm.';
  }
  if (/\bSCENES\s*=/.test(jsSource) && !targetFnName) {
    return 'Model trả lại toàn bộ file thay vì chỉ trả bản vá cục bộ.';
  }
  return 'Model không trả về hàm cảnh JS hoặc khối bản vá JSON hợp lệ.';
}
