import { parse } from 'acorn';
import { listAvailableModels } from './models-3d.mjs';

function walk(node, visit) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (['start', 'end', 'loc'].includes(key)) continue;
    if (Array.isArray(value)) for (const item of value) walk(item, visit);
    else walk(value, visit);
  }
}

function walkWithScope(node, scope, visit) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  let activeScope = scope;
  if (node.type === 'BlockStatement') {
    activeScope = createScope(scope);
    scanAliasStatements(node.body || [], activeScope);
  }
  visit(node, activeScope);
  for (const [key, value] of Object.entries(node)) {
    if (['start', 'end', 'loc'].includes(key)) continue;
    if (Array.isArray(value)) for (const item of value) walkWithScope(item, activeScope, visit);
    else walkWithScope(value, activeScope, visit);
  }
}

function isRdotV(node) {
  return node?.type === 'MemberExpression' && !node.computed
    && node.object?.type === 'Identifier' && node.object.name === 'R'
    && node.property?.type === 'Identifier' && node.property.name === 'V';
}

function createScope(base = null) {
  return {
    vAliases: new Set(base ? base.vAliases : ['V']),
    kitAliases: new Set(base ? base.kitAliases : []),
    destructuredKit: new Map(base ? base.destructuredKit : []),
    destructuredStudio: new Map(base ? base.destructuredStudio : []),
  };
}

const STUDIO_PATTERN_METHODS = new Set(['svg', 'drawSVG', 'image', 'drawImage', 'logo', 'drawLogo', 'html', 'chart', 'video', 'lottie', 'model']);
const KIT_PATTERN_METHODS = new Set(['ui', 'drawUI', 'model']);

function scanAliasStatements(stmts = [], scope) {
  const isVExpr = (node) => Boolean(node && ((node.type === 'Identifier' && scope.vAliases.has(node.name)) || isRdotV(node)));
  const isKitExpr = (node) => Boolean(node?.type === 'MemberExpression' && !node.computed
    && node.property?.type === 'Identifier' && node.property.name === 'kit'
    && isVExpr(node.object));
  const isKitAliasExpr = (node) => Boolean(node && (isKitExpr(node) || (node.type === 'Identifier' && scope.kitAliases.has(node.name))));

  for (const st of stmts) {
    if (!st || st.type !== 'VariableDeclaration') continue;
    for (const decl of st.declarations || []) {
      if (!decl.init) continue;
      if (decl.id?.type === 'Identifier') {
        if (isVExpr(decl.init)) scope.vAliases.add(decl.id.name);
        else if (isKitAliasExpr(decl.init)) scope.kitAliases.add(decl.id.name);
      } else if (decl.id?.type === 'ObjectPattern') {
        if (isKitAliasExpr(decl.init)) {
          for (const prop of decl.id.properties || []) {
            if (prop.type !== 'Property' || prop.computed) continue;
            const keyName = prop.key?.name;
            const localName = prop.value?.type === 'Identifier' ? prop.value.name : null;
            if (keyName && localName && KIT_PATTERN_METHODS.has(keyName)) {
              scope.destructuredKit.set(localName, keyName);
            }
          }
        } else if (isVExpr(decl.init)) {
          for (const prop of decl.id.properties || []) {
            if (prop.type !== 'Property' || prop.computed) continue;
            const keyName = prop.key?.name;
            const localName = prop.value?.type === 'Identifier' ? prop.value.name : null;
            if (!keyName || !localName) continue;
            if (keyName === 'kit') scope.kitAliases.add(localName);
            else if (STUDIO_PATTERN_METHODS.has(keyName)) scope.destructuredStudio.set(localName, keyName);
          }
        }
      }
    }
  }
}

function scopeForFunction(fnNode, fnName, fileScope) {
  const scope = createScope(fileScope);
  if (/^setup\d*$/.test(fnName || '') && fnNode?.params?.[0]?.type === 'Identifier') {
    scope.vAliases.add(fnNode.params[0].name);
  }
  const stmts = fnNode?.body?.type === 'BlockStatement' ? (fnNode.body.body || []) : [];
  scanAliasStatements(stmts, scope);
  return scope;
}

function collectTopLevelFunctions(ast) {
  const functions = new Map();
  for (const node of ast.body || []) {
    if (node.type === 'FunctionDeclaration' && node.id?.name) {
      functions.set(node.id.name, { name: node.id.name, decl: node, fnNode: node, body: node.body });
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations || []) {
        const name = decl.id?.type === 'Identifier' ? decl.id.name : '';
        if (!name || functions.has(name)) continue;
        if (decl.init && (decl.init.type === 'ArrowFunctionExpression' || decl.init.type === 'FunctionExpression')) {
          functions.set(name, { name, decl: node, declarator: decl, fnNode: decl.init, body: decl.init.body });
        }
      }
    }
  }
  return functions;
}

function kitCall(node, method, scope = null) {
  const callee = node?.callee;
  if (node?.type !== 'CallExpression') return false;
  if (callee?.type === 'Identifier' && scope?.destructuredKit?.get(callee.name) === method) return true;
  if (callee?.type !== 'MemberExpression' || callee.computed || callee.property?.name !== method) return false;
  const obj = callee.object;
  if (obj?.type === 'Identifier' && scope?.kitAliases?.has(obj.name)) return true;
  if (obj?.type === 'MemberExpression' && !obj.computed && obj.property?.name === 'kit') {
    const root = obj.object;
    if (root?.type === 'Identifier' && (scope ? scope.vAliases.has(root.name) : root.name === 'V')) return true;
    if (isRdotV(root)) return true;
  }
  return false;
}

function studioCall(node, method, scope = null) {
  const callee = node?.callee;
  if (node?.type !== 'CallExpression') return false;
  if (callee?.type === 'Identifier' && scope?.destructuredStudio?.get(callee.name) === method) return true;
  if (callee?.type !== 'MemberExpression' || callee.computed || callee.property?.name !== method) return false;
  const obj = callee.object;
  if (obj?.type === 'Identifier' && (scope ? scope.vAliases.has(obj.name) : obj.name === 'V')) return true;
  if (isRdotV(obj)) return true;
  return false;
}

function staticStringKey(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0]?.value?.cooked ?? node.quasis[0]?.value?.raw ?? null;
  }
  return null;
}

const ASSET_CHANNELS = [
  {
    registerMethods: ['svg'],
    drawMethods: ['drawSVG'],
    checkDuplicate: true,
    dupLabel: 'SVG key',
    inDrawMessage: (fn, _method, setupTarget) =>
      `${fn}: không gọi V.svg trong draw(t); chuyển đăng ký sang ${setupTarget}(V), vì V.svg tải bất đồng bộ.`,
    missingMessage: (fn, method, key, setupTarget) =>
      `${fn}: V.${method}("${key}") chưa được đăng ký bằng V.svg("${key}", ...) trong setup(V)/${setupTarget}(V).`,
  },
  {
    registerMethods: ['image', 'logo'],
    drawMethods: ['drawImage', 'drawLogo'],
    checkDuplicate: false,
    inDrawMessage: (fn, method, setupTarget) =>
      `${fn}: không gọi V.${method} trong draw(t); chuyển đăng ký sang ${setupTarget}(V), vì V.${method} tải bất đồng bộ.`,
    missingMessage: (fn, method, key, setupTarget) =>
      `${fn}: V.${method}("${key}") chưa được đăng ký trong setup(V)/${setupTarget}(V).`,
  },
  {
    registerMethods: ['model'],
    drawMethods: [],
    checkDuplicate: false,
    inDrawMessage: (fn, _method, setupTarget) =>
      `${fn}: không gọi V.model trong draw(t); chuyển đăng ký sang ${setupTarget}(V), vì V.model tải mô hình .glb bất đồng bộ.`,
    missingMessage: (fn, _method, key, setupTarget) =>
      `${fn}: V.kit.model tham chiếu "${key}" chưa được nạp bằng V.model("${key}") trong setup(V)/${setupTarget}(V).`,
  },
];

/** Catch scene-local UI and async media registration before a browser render or a paid repair can repeat the failure. */
export function sceneSetupDiagnostics(source) {
  let ast;
  try { ast = parse(String(source || ''), { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { return []; } // Syntax diagnostics already own parse failures.
  const fileScope = createScope();
  scanAliasStatements(ast.body || [], fileScope);
  const functions = collectTopLevelFunctions(ast);
  const registrations = new Map(), issues = [];
  const channels = ASSET_CHANNELS.map(spec => ({
    spec,
    setupKeys: new Map(),
    helperKeys: new Set(),
    hasDynamic: false,
  }));

  const recordRegistration = (ch, key, targetMap, fnName, allowDupIssue) => {
    if (key === null) { ch.hasDynamic = true; return; }
    if (allowDupIssue && ch.spec.checkDuplicate) {
      const prior = targetMap.get(key);
      if (prior) { issues.push(`${fnName}: trùng ${ch.spec.dupLabel} "${key}" đã đăng ký trong ${prior}.`); return; }
    }
    if (targetMap instanceof Map) targetMap.set(key, fnName);
    else targetMap.add(key);
  };

  for (const [name, entry] of functions) {
    if (!/^setup\d*$/.test(name)) continue;
    const fnScope = scopeForFunction(entry.fnNode, name, fileScope);
    walkWithScope(entry.body, fnScope, (node, scope) => {
      if (kitCall(node, 'ui', scope)) {
        const key = staticStringKey(node.arguments[0]);
        if (key === null) {
          issues.push(`${name}: V.kit.ui phải dùng key chuỗi cố định trong setup để bảo đảm đăng ký đúng một lần.`);
          return;
        }
        const prior = registrations.get(key);
        if (prior) issues.push(`${name}: trùng UI key "${key}" đã đăng ký trong ${prior}.`);
        else registrations.set(key, name);
        return;
      }
      for (const ch of channels) {
        if (ch.spec.registerMethods.some(m => studioCall(node, m, scope))) {
          recordRegistration(ch, staticStringKey(node.arguments[0]), ch.setupKeys, name, true);
        }
      }
    });
  }

  // Also scan helper functions (non-setup, non-draw) so projects that register assets via helpers do not false-positive.
  for (const node of ast.body) {
    const fnName = node.type === 'FunctionDeclaration' ? node.id?.name : '';
    if (fnName && (/^setup\d*$/.test(fnName) || /^(?:s\d+|draw)$/.test(fnName))) continue;
    const fnScope = node.type === 'FunctionDeclaration' ? scopeForFunction(node, fnName, fileScope) : fileScope;
    walkWithScope(node, fnScope, (inner, scope) => {
      for (const ch of channels) {
        if (ch.spec.registerMethods.some(m => studioCall(inner, m, scope))) {
          recordRegistration(ch, staticStringKey(inner.arguments[0]), ch.helperKeys, fnName || 'helper', false);
        }
      }
    });
  }

  for (const [name, entry] of functions) {
    if (!/^(?:s\d+|draw)$/.test(name)) continue;
    const fnScope = scopeForFunction(entry.fnNode, name, fileScope);
    const sceneIndex = /^s(\d+)$/.exec(name)?.[1];
    const allowed = new Set(['setup', ...(sceneIndex ? [`setup${sceneIndex}`] : [])]);
    const setupTarget = `setup${sceneIndex || ''}`;
    walkWithScope(entry.body, fnScope, (node, scope) => {
      if (kitCall(node, 'ui', scope)) issues.push(`${name}: không gọi V.kit.ui trong draw(t); chuyển đăng ký sang ${setupTarget}(V), vì draw chạy lại mỗi frame.`);
      if (kitCall(node, 'drawUI', scope)) {
        const key = staticStringKey(node.arguments[0]);
        if (key === null) {
          issues.push(`${name}: V.kit.drawUI phải dùng key chuỗi cố định để đối chiếu layer đã chuẩn bị.`);
          return;
        }
        const owner = registrations.get(key);
        if (!owner) issues.push(`${name}: V.kit.drawUI("${key}") chưa được đăng ký trong setup(V)/${setupTarget}(V).`);
        else if (!allowed.has(owner)) issues.push(`${name}: UI key "${key}" được đăng ký trong ${owner}, không thuộc setup chung hoặc ${setupTarget}.`);
        return;
      }
      if (kitCall(node, 'model', scope)) {
        const preloadKey = (node.arguments.length >= 2 && staticStringKey(node.arguments[1]) !== null)
          ? staticStringKey(node.arguments[1])
          : staticStringKey(node.arguments[0]);
        const modelCh = channels.find(c => c.spec.registerMethods.includes('model'));
        if (preloadKey !== null && modelCh && !modelCh.setupKeys.has(preloadKey) && !modelCh.helperKeys.has(preloadKey) && !modelCh.hasDynamic) {
          issues.push(modelCh.spec.missingMessage(name, 'model', preloadKey, setupTarget));
        }
        return;
      }
      for (const ch of channels) {
        for (const m of ch.spec.registerMethods) {
          if (studioCall(node, m, scope)) issues.push(ch.spec.inDrawMessage(name, m, setupTarget));
        }
        for (const m of ch.spec.drawMethods) {
          if (!studioCall(node, m, scope)) continue;
          const key = staticStringKey(node.arguments[0]);
          if (key !== null && !ch.setupKeys.has(key) && !ch.helperKeys.has(key) && !ch.hasDynamic) {
            issues.push(ch.spec.missingMessage(name, m, key, setupTarget));
          }
        }
      }
    });
  }
  return [...new Set(issues)];
}

const HOIST_STUDIO_METHODS = ['svg', 'image', 'logo', 'html', 'chart', 'video', 'lottie', 'model'];
const UI_TYPE_SYNONYMS = {
  browser: 'browser', web: 'browser', website: 'browser', page: 'browser', landing: 'browser', url: 'browser',
  app: 'app', dashboard: 'app', workspace: 'app', window: 'app', panel: 'app', card: 'app', chat: 'app',
  code: 'code', editor: 'code', ide: 'code', json: 'code', snippet: 'code',
  terminal: 'terminal', cli: 'terminal', shell: 'terminal', console: 'terminal', bash: 'terminal', cmd: 'terminal',
};

function _parseScriptSafe(code) {
  try { return parse(String(code || ''), { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { return null; }
}

function _applyEdits(source, edits = []) {
  if (!edits.length) return source;
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = source;
  let lastStart = Infinity;
  for (const e of sorted) {
    if (e.end > lastStart) continue;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    lastStart = e.start;
  }
  return out;
}

function _collectPatternIds(pattern, out = new Set()) {
  if (!pattern || typeof pattern !== 'object') return out;
  if (pattern.type === 'Identifier') out.add(pattern.name);
  else if (pattern.type === 'ArrayPattern') for (const el of pattern.elements || []) _collectPatternIds(el, out);
  else if (pattern.type === 'ObjectPattern') for (const pr of pattern.properties || []) _collectPatternIds(pr.type === 'RestElement' ? pr.argument : pr.value, out);
  else if (pattern.type === 'AssignmentPattern') _collectPatternIds(pattern.left, out);
  else if (pattern.type === 'RestElement') _collectPatternIds(pattern.argument, out);
  return out;
}

function _referencedIds(node, parent = null, key = '', out = new Set()) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return out;
  if (node.type === 'Identifier') {
    const skip = (parent?.type === 'MemberExpression' && key === 'property' && !parent.computed)
      || (parent?.type === 'Property' && key === 'key' && !parent.computed)
      || (parent?.type === 'VariableDeclarator' && key === 'id')
      || (parent?.type === 'FunctionDeclaration' && key === 'id');
    if (!skip) out.add(node.name);
    return out;
  }
  for (const [k, v] of Object.entries(node)) {
    if (['start', 'end', 'loc'].includes(k)) continue;
    if (Array.isArray(v)) for (const item of v) _referencedIds(item, node, k, out);
    else _referencedIds(v, node, k, out);
  }
  return out;
}

function _buildPureConstMap(stmts = [], params = []) {
  const impure = new Set(['ctx', 'c', 't']);
  for (const p of params || []) _collectPatternIds(p, impure);

  // First gather all non-const bindings and nested declarations inside statements
  for (const st of stmts) {
    if (!st) continue;
    if (st.type === 'VariableDeclaration' && st.kind !== 'const') {
      for (const d of st.declarations || []) _collectPatternIds(d.id, impure);
    } else if (st.type === 'VariableDeclaration' && st.kind === 'const') {
      for (const d of st.declarations || []) {
        if (d.id?.type !== 'Identifier') _collectPatternIds(d.id, impure);
      }
    }
  }

  const pureConsts = new Map();
  for (const st of stmts) {
    if (!st || st.type !== 'VariableDeclaration' || st.kind !== 'const') continue;
    if (st.declarations?.length !== 1) {
      for (const d of st.declarations || []) _collectPatternIds(d.id, impure);
      continue;
    }
    const decl = st.declarations[0];
    if (decl.id?.type !== 'Identifier' || !decl.init) continue;
    const refs = _referencedIds(decl.init);
    const touchesTimeOrImpure = [...refs].some(id => impure.has(id));
    let touchesRuntimeClock = false;
    walk(decl.init, n => {
      if (n.type === 'MemberExpression' && !n.computed && n.object?.type === 'Identifier'
        && n.object.name === 'R' && ['now', 'ctx', 'sceneStart', 'cam', 'energy'].includes(n.property?.name)) touchesRuntimeClock = true;
    });
    if (touchesTimeOrImpure || touchesRuntimeClock) {
      impure.add(decl.id.name);
      continue;
    }
    pureConsts.set(decl.id.name, { st, deps: refs });
  }
  return { pureConsts, impure };
}

function _resolveHoistContext(argNodes, { pureConsts, impure }, source, skipNames = new Set()) {
  const refs = new Set();
  for (const arg of argNodes || []) _referencedIds(arg, null, '', refs);
  const visited = new Set();
  const neededDecls = [];
  const resolve = (name) => {
    if (visited.has(name) || skipNames.has(name)) return true;
    if (impure.has(name)) return false;
    const entry = pureConsts.get(name);
    if (!entry) return true; // Top-level / runtime globals like PROJECT, W, H, U, R, V
    visited.add(name);
    for (const dep of entry.deps) {
      if (!resolve(dep)) return false;
    }
    neededDecls.push(entry.st);
    return true;
  };
  for (const id of refs) {
    if (!resolve(id)) return null;
  }
  neededDecls.sort((a, b) => a.start - b.start);
  return neededDecls.map(st => source.slice(st.start, st.end).trim());
}

function _rewriteCallee(callNode, replacementCallee, source) {
  const c = callNode.callee;
  const before = source.slice(callNode.start, c.start);
  const after = source.slice(c.end, callNode.end);
  return `${before}${replacementCallee}${after}`;
}

function _extractStaticValue(node, depth = 0) {
  if (!node || depth > 4) return undefined;
  if (node.type === 'Literal') {
    if (['string', 'number', 'boolean'].includes(typeof node.value) || node.value === null) return node.value;
    return undefined;
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0]?.value?.cooked ?? node.quasis[0]?.value?.raw ?? undefined;
  }
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument?.type === 'Literal' && typeof node.argument.value === 'number') {
    return -node.argument.value;
  }
  if (node.type === 'ArrayExpression') {
    const out = [];
    for (const el of node.elements || []) {
      const v = _extractStaticValue(el, depth + 1);
      if (v === undefined) return undefined;
      out.push(v);
    }
    return out;
  }
  if (node.type === 'ObjectExpression') {
    const out = {};
    for (const p of node.properties || []) {
      if (p.type !== 'Property' || p.computed) continue;
      const k = p.key?.name ?? (typeof p.key?.value === 'string' ? p.key.value : '');
      if (!k) continue;
      const v = _extractStaticValue(p.value, depth + 1);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return undefined;
}

function _buildSynthesizedUiSpec(key, optsNode, scene, sb) {
  const raw = (optsNode?.type === 'ObjectExpression' ? _extractStaticValue(optsNode) : null) || {};
  const rawType = String(raw.type || '').trim().toLowerCase();
  let type = UI_TYPE_SYNONYMS[rawType] || '';
  if (!type) {
    if (Array.isArray(raw.lines) || typeof raw.lines === 'string') type = 'code';
    else if (raw.url || /browser|web|site|url|landing/i.test(key)) type = 'browser';
    else if (/term|cli|cmd|shell|console/i.test(key)) type = 'terminal';
    else if (/code|ide|editor|json|api|sdk/i.test(key)) type = 'code';
    else type = 'app';
  }
  const title = String(raw.title || scene?.name || sb?.title || 'Workspace').slice(0, 80);
  const heading = String(raw.heading || scene?.name || raw.title || 'Overview').slice(0, 90);
  const spec = { type, title, heading };
  if (typeof raw.subtitle === 'string' && raw.subtitle.trim()) spec.subtitle = raw.subtitle.trim().slice(0, 48);

  if (type === 'code' || type === 'terminal') {
    const lines = Array.isArray(raw.lines)
      ? raw.lines.map(x => String(x)).slice(0, 12)
      : typeof raw.lines === 'string'
        ? raw.lines.split(/\r?\n/).slice(0, 12)
        : [String(heading).slice(0, 72), String(scene?.lines?.[0]?.text || 'Status: ready').slice(0, 72)];
    spec.lines = lines;
    if (typeof raw.result === 'string' && raw.result.trim()) spec.result = raw.result.trim().slice(0, 120);
  } else if (type === 'browser') {
    spec.url = typeof raw.url === 'string' && raw.url.trim() ? raw.url.trim().slice(0, 90) : 'https://example.com';
    if (!spec.subtitle) spec.subtitle = 'PREVIEW';
    spec.body = String(raw.body || scene?.lines?.[0]?.text || scene?.visual || '').slice(0, 140);
    spec.detail = String(raw.detail || scene?.lines?.[1]?.text || '').slice(0, 140);
  } else {
    if (!spec.subtitle) spec.subtitle = 'WORKSPACE';
    const rawSecs = Array.isArray(raw.sections)
      ? raw.sections.filter(s => s && typeof s === 'object').slice(0, 4).map(s => ({
          heading: String(s.heading || s.title || 'Module').slice(0, 48),
          body: String(s.body || s.text || '').slice(0, 96),
        }))
      : null;
    spec.sections = rawSecs && rawSecs.length
      ? rawSecs
      : [
          { heading: String(scene?.name || 'Module').slice(0, 48), body: String(scene?.lines?.[0]?.text || scene?.visual || 'Active').slice(0, 96) },
          { heading: 'Chi tiết', body: String(scene?.lines?.[1]?.text || 'Đồng bộ thời gian thực').slice(0, 96) },
        ];
  }
  return spec;
}

function _appendToSetupFunction(code, setupFnName, stmts, insertBeforeFnName = null) {
  const ast = _parseScriptSafe(code);
  if (!ast || !stmts.length) return code;
  const fns = collectTopLevelFunctions(ast);
  const existing = fns.get(setupFnName);
  const bodyBlock = stmts.map(s => `  ${s.replace(/\n/g, '\n  ')}`).join('\n');
  if (existing && existing.body?.type === 'BlockStatement') {
    const insertAt = Math.max(existing.body.start + 1, existing.body.end - 1);
    const hasInner = existing.body.body?.length > 0;
    const prefix = hasInner ? '\n' : '\n';
    return code.slice(0, insertAt) + prefix + bodyBlock + '\n' + code.slice(insertAt);
  }
  const newFn = `function ${setupFnName}(V) {\n${bodyBlock}\n}\n\n`;
  const anchor = insertBeforeFnName ? fns.get(insertBeforeFnName) : null;
  if (anchor?.decl) {
    return code.slice(0, anchor.decl.start) + newFn + code.slice(anchor.decl.start);
  }
  return newFn + code;
}

/**
 * Deterministically heal mechanical scene setup errors (arrow setups, ui/svg/image/logo calls inside sN(t),
 * cross-scene UI keys, and orphan drawUI keys) without invoking an LLM or mutating raw staticCheck behavior.
 */
export function normalizeSceneSetupCode(source, { sb = null } = {}) {
  let code = String(source || '');
  const initialAst = _parseScriptSafe(code);
  if (!initialAst) return { code, fixes: [] };
  const fixes = [];

  // Pass 1: Normalize top-level `const sN = (t) => ...` / `const setupN = (V) => ...` into function declarations.
  {
    const edits = [];
    for (const node of initialAst.body || []) {
      if (node.type !== 'VariableDeclaration' || node.declarations?.length !== 1) continue;
      const decl = node.declarations[0];
      const name = decl.id?.type === 'Identifier' ? decl.id.name : '';
      if (!name || !/^(?:setup\d*|s\d+)$/.test(name)) continue;
      const fn = decl.init;
      if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression')) continue;
      const asyncPrefix = fn.async ? 'async ' : '';
      const paramsSrc = (fn.params || []).map(p => code.slice(p.start, p.end)).join(', ');
      const bodySrc = fn.body?.type === 'BlockStatement'
        ? code.slice(fn.body.start, fn.body.end)
        : `{ return (${code.slice(fn.body.start, fn.body.end)}); }`;
      edits.push({ start: node.start, end: node.end, text: `${asyncPrefix}function ${name}(${paramsSrc}) ${bodySrc}` });
      fixes.push(`normalize_fn:${name}`);
    }
    if (edits.length) code = _applyEdits(code, edits);
  }

  // Pass 2: Hoist pure static setup-only calls (ui, svg, image, logo, html, chart, video, lottie) out of sN(t) into setupN(V).
  {
    const ast = _parseScriptSafe(code);
    if (ast) {
      const fileScope = createScope();
      scanAliasStatements(ast.body || [], fileScope);
      const functions = collectTopLevelFunctions(ast);
      const existingKeys = new Map(); // channel:key -> Set(fnName)
      for (const [fnName, entry] of functions) {
        if (!/^setup\d*$/.test(fnName) || !entry.body) continue;
        const fnScope = scopeForFunction(entry.fnNode, fnName, fileScope);
        walkWithScope(entry.body, fnScope, (node, scope) => {
          let ch = null, key = null;
          if (kitCall(node, 'ui', scope)) { ch = 'ui'; key = staticStringKey(node.arguments[0]); }
          else {
            const m = HOIST_STUDIO_METHODS.find(name => studioCall(node, name, scope));
            if (m) { ch = m === 'logo' ? 'image' : m; key = staticStringKey(node.arguments[0]); }
          }
          if (ch && key !== null) {
            const ck = `${ch}:${key}`;
            if (!existingKeys.has(ck)) existingKeys.set(ck, new Set());
            existingKeys.get(ck).add(fnName);
          }
        });
      }

      const edits = [];
      const hoistedByTarget = []; // [{ setupFn, sceneFn, stmts }]
      for (const [fnName, entry] of functions) {
        if (!/^(?:s\d+|draw)$/.test(fnName) || entry.body?.type !== 'BlockStatement') continue;
        const sceneNum = /^s(\d+)$/.exec(fnName)?.[1] || '';
        const setupTarget = `setup${sceneNum}`;
        const scope = scopeForFunction(entry.fnNode, fnName, fileScope);
        const constCtx = _buildPureConstMap(entry.body.body || [], entry.fnNode.params || []);
        const addedToTarget = new Set();
        const stmtsForTarget = [];

        const scanBlock = (stmts, insideLoopOrFn = false) => {
          for (const st of stmts || []) {
            if (!st) continue;
            if (st.type === 'FunctionDeclaration' || st.type === 'FunctionExpression' || st.type === 'ArrowFunctionExpression') continue;
            if (['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement'].includes(st.type)) continue;
            if (st.type === 'ExpressionStatement' && !insideLoopOrFn) {
              const callNode = st.expression;
              let ch = null, canonicalCallee = null;
              if (kitCall(callNode, 'ui', scope)) {
                ch = 'ui';
                canonicalCallee = 'V.kit.ui';
              } else {
                const m = HOIST_STUDIO_METHODS.find(name => studioCall(callNode, name, scope));
                if (m) {
                  ch = m === 'logo' ? 'image' : m;
                  canonicalCallee = `V.${m}`;
                }
              }
              if (ch && canonicalCallee) {
                const key = staticStringKey(callNode.arguments?.[0]);
                if (key !== null) {
                  const constLines = _resolveHoistContext(callNode.arguments, constCtx, code, new Set([...scope.vAliases, ...scope.kitAliases]));
                  if (constLines !== null) {
                    edits.push({ start: st.start, end: st.end, text: '' });
                    const ck = `${ch}:${key}`;
                    const owners = existingKeys.get(ck);
                    const alreadyInAllowed = owners && (owners.has('setup') || owners.has(setupTarget));
                    if (!alreadyInAllowed && !addedToTarget.has(ck)) {
                      addedToTarget.add(ck);
                      const rewrittenCall = _rewriteCallee(callNode, canonicalCallee, code);
                      const fullStmt = constLines.length
                        ? `{\n    ${constLines.join('\n    ')}\n    ${rewrittenCall};\n  }`
                        : `${rewrittenCall};`;
                      stmtsForTarget.push(fullStmt);
                      fixes.push(`hoist:${fnName}:${ch}:${key}`);
                    } else {
                      fixes.push(`dedupe:${fnName}:${ch}:${key}`);
                    }
                    continue;
                  }
                }
              }
            }
            if (st.type === 'BlockStatement') scanBlock(st.body, false);
            else if (st.type === 'IfStatement') {
              if (st.consequent?.type === 'BlockStatement') scanBlock(st.consequent.body, false);
              if (st.alternate?.type === 'BlockStatement') scanBlock(st.alternate.body, false);
            }
          }
        };
        scanBlock(entry.body.body || [], false);
        if (stmtsForTarget.length) {
          hoistedByTarget.push({ setupFn: setupTarget, sceneFn: sceneNum ? fnName : null, stmts: stmtsForTarget });
        }
      }
      if (edits.length) code = _applyEdits(code, edits);
      for (const item of hoistedByTarget) {
        code = _appendToSetupFunction(code, item.setupFn, item.stmts, item.sceneFn);
      }
    }
  }

  // Pass 3: Promote cross-scene UI keys from setupM into shared setup(V) when drawn from another scene sN.
  {
    const ast = _parseScriptSafe(code);
    if (ast) {
      const fileScope = createScope();
      scanAliasStatements(ast.body || [], fileScope);
      const functions = collectTopLevelFunctions(ast);
      const uiOwners = new Map();
      const uiStatements = new Map(); // key -> { fnName, st, callNode, constCtx, scope }
      for (const [fnName, entry] of functions) {
        if (!/^setup\d*$/.test(fnName) || entry.body?.type !== 'BlockStatement') continue;
        const scope = scopeForFunction(entry.fnNode, fnName, fileScope);
        const constCtx = _buildPureConstMap(entry.body.body || [], entry.fnNode.params || []);
        for (const st of entry.body.body || []) {
          if (st.type === 'ExpressionStatement' && kitCall(st.expression, 'ui', scope)) {
            const key = staticStringKey(st.expression.arguments?.[0]);
            if (key !== null && !uiOwners.has(key)) {
              uiOwners.set(key, fnName);
              uiStatements.set(key, { fnName, st, callNode: st.expression, constCtx, scope });
            }
          }
        }
      }
      const promoteKeys = new Set();
      for (const [fnName, entry] of functions) {
        if (!/^(?:s\d+|draw)$/.test(fnName) || !entry.body) continue;
        const fnScope = scopeForFunction(entry.fnNode, fnName, fileScope);
        const sceneNum = /^s(\d+)$/.exec(fnName)?.[1];
        const allowed = new Set(['setup', ...(sceneNum ? [`setup${sceneNum}`] : [])]);
        walkWithScope(entry.body, fnScope, (node, scope) => {
          if (!kitCall(node, 'drawUI', scope)) return;
          const key = staticStringKey(node.arguments?.[0]);
          const owner = key !== null ? uiOwners.get(key) : null;
          if (owner && !allowed.has(owner)) promoteKeys.add(key);
        });
      }
      if (promoteKeys.size) {
        const edits = [];
        const promotedStmts = [];
        for (const key of promoteKeys) {
          const info = uiStatements.get(key);
          if (!info) continue;
          const constLines = _resolveHoistContext(info.callNode.arguments, info.constCtx, code, new Set([...info.scope.vAliases, ...info.scope.kitAliases]));
          if (constLines === null) continue;
          edits.push({ start: info.st.start, end: info.st.end, text: '' });
          const rewritten = _rewriteCallee(info.callNode, 'V.kit.ui', code);
          promotedStmts.push(constLines.length ? `{\n    ${constLines.join('\n    ')}\n    ${rewritten};\n  }` : `${rewritten};`);
          fixes.push(`promote_ui:${key}:${info.fnName}->setup`);
        }
        if (edits.length) {
          code = _applyEdits(code, edits);
          code = _appendToSetupFunction(code, 'setup', promotedStmts);
        }
      }
    }
  }

  // Pass 4: Synthesize missing setupN(V) V.kit.ui(...) registrations for orphan V.kit.drawUI(key, opts).
  {
    const ast = _parseScriptSafe(code);
    if (ast) {
      const fileScope = createScope();
      scanAliasStatements(ast.body || [], fileScope);
      const functions = collectTopLevelFunctions(ast);
      const registeredUi = new Set();
      for (const [fnName, entry] of functions) {
        if (!/^setup\d*$/.test(fnName) || !entry.body) continue;
        const fnScope = scopeForFunction(entry.fnNode, fnName, fileScope);
        walkWithScope(entry.body, fnScope, (node, scope) => {
          if (kitCall(node, 'ui', scope)) {
            const key = staticStringKey(node.arguments?.[0]);
            if (key !== null) registeredUi.add(key);
          }
        });
      }
      const additions = []; // [{ setupFn, sceneFn, stmts }]
      for (const [fnName, entry] of functions) {
        if (!/^(?:s\d+|draw)$/.test(fnName) || !entry.body) continue;
        const fnScope = scopeForFunction(entry.fnNode, fnName, fileScope);
        const sceneNum = /^s(\d+)$/.exec(fnName)?.[1];
        const setupFn = `setup${sceneNum || ''}`;
        const scene = sceneNum ? sb?.scenes?.[Number(sceneNum) - 1] : null;
        const stmts = [];
        walkWithScope(entry.body, fnScope, (node, scope) => {
          if (!kitCall(node, 'drawUI', scope)) return;
          const key = staticStringKey(node.arguments?.[0]);
          if (key === null || registeredUi.has(key)) return;
          registeredUi.add(key);
          const spec = _buildSynthesizedUiSpec(key, node.arguments?.[1], scene, sb);
          stmts.push(`V.kit.ui(${JSON.stringify(key)}, ${JSON.stringify(spec)});`);
          fixes.push(`synthesize_ui:${setupFn}:${key}`);
        });
        if (stmts.length) additions.push({ setupFn, sceneFn: sceneNum ? fnName : null, stmts });
      }
      for (const item of additions) {
        code = _appendToSetupFunction(code, item.setupFn, item.stmts, item.sceneFn);
      }
    }
  }

  // Pass 5: Synthesize missing V.model(id) in setupN(V) for V.kit.model(key, id, opts) referencing known .glb models.
  {
    const ast = _parseScriptSafe(code);
    if (ast) {
      const knownModelIds = new Set(listAvailableModels().map(m => m.id));
      const fileScope = createScope();
      scanAliasStatements(ast.body || [], fileScope);
      const functions = collectTopLevelFunctions(ast);
      const registeredModels = new Set();
      for (const node of ast.body || []) {
        const fnName = node.type === 'FunctionDeclaration' ? node.id?.name : '';
        if (fnName && /^(?:s\d+|draw)$/.test(fnName)) continue;
        const scope = node.type === 'FunctionDeclaration' ? scopeForFunction(node, fnName, fileScope) : fileScope;
        walkWithScope(node, scope, (inner, sc) => {
          if (studioCall(inner, 'model', sc)) {
            const k = staticStringKey(inner.arguments?.[0]);
            if (k !== null) registeredModels.add(k);
          }
        });
      }
      for (const [fnName, entry] of functions) {
        if (!/^setup\d*$/.test(fnName) || !entry.body) continue;
        const fnScope = scopeForFunction(entry.fnNode, fnName, fileScope);
        walkWithScope(entry.body, fnScope, (node, sc) => {
          if (studioCall(node, 'model', sc)) {
            const k = staticStringKey(node.arguments?.[0]);
            if (k !== null) registeredModels.add(k);
          }
        });
      }
      const additions = [];
      for (const [fnName, entry] of functions) {
        if (!/^(?:s\d+|draw)$/.test(fnName) || !entry.body) continue;
        const fnScope = scopeForFunction(entry.fnNode, fnName, fileScope);
        const sceneNum = /^s(\d+)$/.exec(fnName)?.[1];
        const setupFn = `setup${sceneNum || ''}`;
        const stmts = [];
        walkWithScope(entry.body, fnScope, (node, sc) => {
          if (!kitCall(node, 'model', sc)) return;
          const preloadKey = (node.arguments.length >= 2 && staticStringKey(node.arguments[1]) !== null)
            ? staticStringKey(node.arguments[1])
            : staticStringKey(node.arguments[0]);
          if (!preloadKey || registeredModels.has(preloadKey) || !knownModelIds.has(preloadKey)) return;
          registeredModels.add(preloadKey);
          stmts.push(`V.model(${JSON.stringify(preloadKey)});`);
          fixes.push(`synthesize_model:${setupFn}:${preloadKey}`);
        });
        if (stmts.length) additions.push({ setupFn, sceneFn: sceneNum ? fnName : null, stmts });
      }
      for (const item of additions) {
        code = _appendToSetupFunction(code, item.setupFn, item.stmts, item.sceneFn);
      }
    }
  }

  if (!fixes.length || !_parseScriptSafe(code)) return { code: String(source || ''), fixes: [] };
  return { code, fixes };
}

