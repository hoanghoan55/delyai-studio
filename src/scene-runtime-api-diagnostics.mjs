import { parse } from 'acorn';

function walk(node, visit) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (['start', 'end', 'loc'].includes(key)) continue;
    if (Array.isArray(value)) for (const item of value) walk(item, visit);
    else walk(value, visit);
  }
}

function collectPatternNames(pattern, out) {
  if (!pattern || typeof pattern !== 'object') return;
  if (pattern.type === 'Identifier') { out.add(pattern.name); return; }
  if (pattern.type === 'AssignmentPattern') { collectPatternNames(pattern.left, out); return; }
  if (pattern.type === 'RestElement') { collectPatternNames(pattern.argument, out); return; }
  if (pattern.type === 'ArrayPattern') { for (const el of pattern.elements || []) collectPatternNames(el, out); return; }
  if (pattern.type === 'ObjectPattern') {
    for (const prop of pattern.properties || []) {
      collectPatternNames(prop.type === 'RestElement' ? prop.argument : prop.value, out);
    }
  }
}

function collectHoistedVars(node, out) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  if (/Function/.test(node.type)) return;
  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const d of node.declarations || []) collectPatternNames(d.id, out);
  } else if (node.type === 'FunctionDeclaration' && node.id?.name) {
    out.add(node.id.name);
  }
  for (const [key, value] of Object.entries(node)) {
    if (['start', 'end', 'loc'].includes(key)) continue;
    if (Array.isArray(value)) for (const item of value) collectHoistedVars(item, out);
    else collectHoistedVars(value, out);
  }
}

function collectBlockDecls(bodyList, out) {
  for (const st of bodyList) {
    if (!st || typeof st !== 'object') continue;
    if (st.type === 'VariableDeclaration' && st.kind !== 'var') {
      for (const d of st.declarations || []) collectPatternNames(d.id, out);
    } else if (st.type === 'FunctionDeclaration' && st.id?.name) {
      out.add(st.id.name);
    } else if (st.type === 'ClassDeclaration' && st.id?.name) {
      out.add(st.id.name);
    }
  }
}

function findUndeclaredCtxAlias(fnNode, fileScope) {
  let foundProp = null;

  function scan(node, scopes, parent, key) {
    if (!node || typeof node !== 'object' || typeof node.type !== 'string' || foundProp) return;
    let nextScopes = scopes;
    const isFn = /Function/.test(node.type);
    const isBlock = node.type === 'BlockStatement' || node.type === 'ForStatement'
      || node.type === 'ForInStatement' || node.type === 'ForOfStatement' || node.type === 'CatchClause';

    if (isFn || isBlock) {
      const scope = new Set();
      if (isFn) {
        if (node.id?.name) scope.add(node.id.name);
        for (const p of node.params || []) collectPatternNames(p, scope);
        if (node.body) {
          collectHoistedVars(node.body, scope);
          if (node.body.type === 'BlockStatement') collectBlockDecls(node.body.body || [], scope);
        }
      } else {
        if (node.type === 'CatchClause' && node.param) collectPatternNames(node.param, scope);
        if (node.init?.type === 'VariableDeclaration') for (const d of node.init.declarations || []) collectPatternNames(d.id, scope);
        if (node.left?.type === 'VariableDeclaration') for (const d of node.left.declarations || []) collectPatternNames(d.id, scope);
        if (node.type === 'BlockStatement') collectBlockDecls(node.body || [], scope);
      }
      nextScopes = [...scopes, scope];
    }

    if (node.type === 'Identifier' && node.name === 'c'
      && parent?.type === 'MemberExpression' && key === 'object'
      && !nextScopes.some(s => s.has('c'))) {
      foundProp = (!parent.computed && parent.property?.type === 'Identifier') ? parent.property.name : '...';
      return;
    }

    for (const [k, v] of Object.entries(node)) {
      if (['start', 'end', 'loc'].includes(k)) continue;
      if (node.type === 'MemberExpression' && k === 'property' && !node.computed) continue;
      if (node.type === 'Property' && k === 'key' && !node.computed) continue;
      if (node.type === 'MethodDefinition' && k === 'key' && !node.computed) continue;
      if (node.type === 'VariableDeclarator' && k === 'id') continue;
      if (node.type === 'FunctionDeclaration' && k === 'id') continue;
      if (Array.isArray(v)) for (const item of v) scan(item, nextScopes, node, k);
      else if (v && v.type) scan(v, nextScopes, node, k);
    }
  }

  scan(fnNode, [fileScope], null, '');
  return foundProp;
}

/** Catch common runtime contract errors before Chromium validation or paid repair. */
export function sceneRuntimeApiDiagnostics(source) {
  let ast;
  try { ast = parse(String(source || ''), { ecmaVersion: 'latest', sourceType: 'script' }); }
  catch { return []; } // Syntax diagnostics already own parse failures.
  let callsUnit = false;
  walk(ast, node => {
    const callee = node?.callee;
    if (node?.type === 'CallExpression' && callee?.type === 'MemberExpression'
      && !callee.computed && callee.object?.type === 'Identifier' && callee.object.name === 'R'
      && callee.property?.name === 'U') callsUnit = true;
  });
  const errors = [];
  if (callsUnit) {
    errors.push('R.U là số đơn vị theo kích thước khung hình, không phải hàm; thay R.U(...) bằng phép nhân R.U * ... hoặc dùng API đúng mục đích.');
  }

  const fileScope = new Set();
  for (const st of ast.body || []) {
    if (st.type === 'VariableDeclaration') {
      for (const d of st.declarations || []) collectPatternNames(d.id, fileScope);
    } else if (st.type === 'FunctionDeclaration' && st.id?.name) {
      fileScope.add(st.id.name);
    } else if (st.type === 'ClassDeclaration' && st.id?.name) {
      fileScope.add(st.id.name);
    }
  }
  for (const st of ast.body || []) {
    if (st.type !== 'FunctionDeclaration' || !st.id?.name || !/^(?:s|setup)\d+$/.test(st.id.name)) continue;
    const prop = findUndeclaredCtxAlias(st, fileScope);
    if (prop) {
      errors.push(`${st.id.name}: dùng biến \`c\` chưa khai báo (\`c.${prop}\`); hãy dùng \`ctx\` hoặc khai báo \`const c = ctx;\` ở đầu hàm.`);
    }
  }
  return errors;
}
