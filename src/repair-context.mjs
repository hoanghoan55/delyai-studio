import { parse } from 'acorn';
import { createHash } from 'node:crypto';
import { executableSource, topLevelFunctions } from './codegen.mjs';
import { sceneDependencyContext, sceneEditContext } from './scene-edit.mjs';

export const REPAIR_LIMITS = Object.freeze({ maxCalls: 2, maxPromptBytes: 262144, maxTokens: 16000, maxStreamBytes: 65536, callTimeoutMs: 150000, retries: 0 });
const issueText = issue => String(issue?.message || issue?.error || issue?.problem || issue).trim();
const issueKey = issue => issueText(issue).normalize('NFC').replace(/\s+/gu, ' ').toLocaleLowerCase('vi');

export function uniqueRepairIssues(issues = []) {
  const seen = new Set(), result = [];
  for (const issue of issues || []) { const key = issueKey(issue); if (key && !seen.has(key)) { seen.add(key); result.push(issue); } }
  return result;
}

function functionLineSpans(body = '') {
  const lineAt = pos => {
    let line = 1;
    for (let i = 0; i < pos && i < body.length; i++) if (body.charCodeAt(i) === 10) line++;
    return line;
  };
  return topLevelFunctions(body).map(fn => ({
    ...fn,
    startLine: lineAt(fn.start),
    endLine: lineAt(Math.max(fn.start, fn.end - 1)),
  }));
}

export function scenesFromIssue(issue, { body, sb, header = '' } = {}) {
  const found = [];
  const push = idx => {
    if (!Number.isInteger(idx) || idx < 0) return;
    if (Array.isArray(sb?.scenes) && idx >= sb.scenes.length) return;
    if (!found.includes(idx)) found.push(idx);
  };
  if (Number.isInteger(issue?.scene) && issue.scene > 0) push(issue.scene - 1);
  const text = issueText(issue);
  for (const m of text.matchAll(/\b(?:scene|cảnh)\s*(\d+)\b/gi)) push(Number(m[1]) - 1);
  for (const m of text.matchAll(/\b(?:s|setup)(\d+)\b/gi)) push(Number(m[1]) - 1);
  for (const m of text.matchAll(/\b(?:SCENES|SS)\[(\d+)\]/g)) push(Number(m[1]));
  if (/^Frame cuối:/i.test(text) && Array.isArray(sb?.scenes) && sb.scenes.length) push(sb.scenes.length - 1);
  if (found.length || typeof body !== 'string' || !body) return found;

  const spans = functionLineSpans(body);
  const sceneFns = spans
    .map(fn => {
      const m = /^(?:s|setup)(\d+)$/.exec(fn.name);
      return m ? { ...fn, sceneIndex: Number(m[1]) - 1 } : null;
    })
    .filter(Boolean);
  if (!sceneFns.length) return found;

  const headerLineOffset = header ? header.split('\n').length : 0;
  for (const m of text.matchAll(/\bproject\.js:(\d+)\b|\bdòng\s+(\d+)\b/gi)) {
    const bodyLine = Number(m[1] || m[2]) - headerLineOffset;
    if (!Number.isInteger(bodyLine) || bodyLine < 1) continue;
    for (const fn of sceneFns) if (bodyLine >= fn.startLine && bodyLine <= fn.endLine) push(fn.sceneIndex);
  }
  if (found.length) return found;

  let outside = body;
  for (const fn of [...sceneFns].sort((a, b) => b.start - a.start)) {
    outside = outside.slice(0, fn.start) + ' '.repeat(fn.end - fn.start) + outside.slice(fn.end);
  }
  const outsideExec = executableSource(outside);

  if (/R\.U là số đơn vị/i.test(text) && !/\bR\s*\.\s*U\s*\(/.test(outsideExec)) {
    for (const fn of sceneFns) if (/\bR\s*\.\s*U\s*\(/.test(executableSource(fn.src))) push(fn.sceneIndex);
  }
  const bannedSnippet = /Cấm dùng[\s\S]*tìm thấy\s+"([^"]+)"/i.exec(text)?.[1];
  if (bannedSnippet && !outsideExec.includes(bannedSnippet)) {
    for (const fn of sceneFns) if (executableSource(fn.src).includes(bannedSnippet)) push(fn.sceneIndex);
  }
  return found;
}

function sceneFromIssue(issue, ctx) {
  const scenes = scenesFromIssue(issue, ctx);
  return scenes.length ? scenes[0] : null;
}

export function classifyRepair({ errors = [], body, sb, tl, header = '' } = {}) {
  if (typeof body !== 'string' || !Array.isArray(sb?.scenes) || !Array.isArray(tl?.scenes)) return { kind: 'unsupported', sceneIndexes: [], reasons: ['missing_project_context'] };
  const issues = uniqueRepairIssues(errors);
  let bodyUnparseable = false;
  try { parse(body, { ecmaVersion: 'latest', sourceType: 'script' }); } catch { bodyUnparseable = true; }
  if (bodyUnparseable) {
    return { kind: 'global', sceneIndexes: [], reasons: issues.map(issue => issueText(issue).slice(0, 240)) };
  }
  const perIssue = issues.map(issue => scenesFromIssue(issue, { body, sb, header }));
  // PROJECT.renderPlans[n], PROJECT.ui/safe, SS/R.sceneStart appear in scene-local diagnostics.
  const shared = issues.some(issue => {
    const text = issueText(issue)
      .replace(/\bproject\.js(?::\d+)?\b/gi, '')
      .replace(/\bPROJECT\.(?:renderPlans\[\d+\]|(?:ui|safe|palette|events|captions|audioPlan)\b)/gi, '')
      .replace(/\bSS\/R\.sceneStart\b/gi, '');
    return /\b(?:shared|helper|global)\b|\bscore\s*\(/i.test(text) || /\b(?:PROJECT|SCENES)\b/.test(text);
  });
  if (shared || !issues.length || perIssue.some(list => !list.length || list.some(index => index < 0 || index >= sb.scenes.length)))
    return { kind: 'global', sceneIndexes: [], reasons: issues.map(issue => issueText(issue).slice(0, 240)) };
  return { kind: 'scene', sceneIndexes: [...new Set(perIssue.flat())].sort((a,b)=>a-b), reasons: issues.map(issue => issueText(issue).slice(0, 240)) };
}

export function classifyRepairProgress({ previousErrors = [], currentErrors = [], body, sb, tl, header = '' } = {}) {
  const before = new Set(uniqueRepairIssues(previousErrors).map(issueKey)), current = new Set(uniqueRepairIssues(currentErrors).map(issueKey));
  return { ...classifyRepair({ errors: currentErrors, body, sb, tl, header }), progress: {
    resolved: [...before].filter(key => !current.has(key)).length,
    introduced: [...current].filter(key => !before.has(key)).length,
    unchanged: [...current].filter(key => before.has(key)).length, remaining: current.size,
  } };
}

export function repairProgressDecision({ previousErrors = null, currentErrors = [], callsUsed = 0,
  maxCalls = REPAIR_LIMITS.maxCalls, body, sb, tl, header = '' } = {}) {
  const current = uniqueRepairIssues(currentErrors);
  if (callsUsed >= maxCalls) return { continue: false, reason: 'call_budget', progress: null };
  if (!current.length) return { continue: false, reason: 'no_remaining_errors', progress: null };
  if (previousErrors == null) return { continue: true, reason: 'initial_attempt', progress: null, ...classifyRepair({ errors: current, body, sb, tl, header }) };
  const progress = classifyRepairProgress({ previousErrors, currentErrors: current, body, sb, tl, header });
  if (!progress.progress.resolved) return { continue: false, reason: 'no_progress', progress };
  return { continue: true, reason: 'residual_errors_after_progress', progress, kind: progress.kind,
    sceneIndexes: progress.sceneIndexes, reasons: progress.reasons };
}

export function repairPromptBytes(messages) { return Buffer.byteLength(JSON.stringify(messages || []), 'utf8'); }

export function buildRepairRequest({ body, header = '', sb, tl, format = 'youtube', issues = [], scope = null } = {}) {
  issues = uniqueRepairIssues(issues);
  let classification = scope ? { ...scope, reasons: scope.reasons || issues.map(issue => issueText(issue).slice(0, 240)) }
    : classifyRepair({ errors: issues, body, sb, tl, header });
  const sourceHash = createHash('sha256').update(body).digest('hex');
  if (classification.kind === 'unsupported') return { mode: 'blocked', sourceHash, allowedFunctions: [], messages: null, classification };
  if (classification.kind !== 'scene') return { mode: 'global', sourceHash, allowedFunctions: [], messages: null, classification };
  // Một project có nhiều cảnh lỗi có thể làm context của tất cả cảnh vượt trần trước khi có request
  // nào được gửi. Thêm từng cảnh theo thứ tự, giữ nhóm lớn nhất vừa trong ngân sách; lượt repair sau
  // chỉ nhắm các lỗi còn lại. Không bao giờ nới scope sang sửa toàn file khi một cảnh không vừa.
  const selected = [], contexts = [];
  let dependency = null, prompt = '';
  const stripDuplicateManual = (promptText, indexInBatch) => {
    if (indexInBatch === 0) return promptText;
    const headEnd = promptText.indexOf('\n');
    const infoStart = promptText.indexOf('\nThông tin cảnh: ');
    if (headEnd > 0 && infoStart > headEnd) {
      return promptText.slice(0, headEnd) + promptText.slice(infoStart);
    }
    return promptText;
  };
  const reasonsFor = indexes => classification.reasons.filter(reason => {
    const issueIndexes = scenesFromIssue(reason, { body, sb, header });
    return !issueIndexes.length || issueIndexes.some(i => indexes.includes(i));
  });
  const renderPrompt = (indexes, contextList, allowedFunctions) => {
    const selectedReasons = reasonsFor(indexes);
    const setupNames = allowedFunctions.filter(n => /^setup\d+$/.test(n));
    const setupHint = setupNames.length
      ? ` Nếu cảnh cần đăng ký V.kit.ui / V.svg / V.image / V.logo / V.html / V.chart mà hàm ${setupNames.join('/')} chưa tồn tại, ĐƯỢC PHÉP tạo mới function ${setupNames[0]}(V) { ... } bằng patch {"function":"${setupNames[0]}","code":"function ${setupNames[0]}(V) { ... }"}.`
      : '';
    return `Lỗi kiểm tra cần sửa trong phạm vi cảnh đã chỉ định:\n${selectedReasons.map((r,i)=>`${i+1}. ${r}`).join('\n')}\n\n` +
      contextList.map((context, idx) => stripDuplicateManual(context.prompt, idx)).join('\n\n') +
      `\nChỉ sửa các hàm cảnh được phép: ${allowedFunctions.join(', ')}.${setupHint} Giữ nguyên nội dung, timeline, engine, asset, âm thanh và mọi mã khác. ` +
      'Chỉ trả JSON {"patches":[{"find":"đoạn nguyên văn duy nhất","replace":"đoạn thay thế"}]} hoặc {"patches":[{"function":"setupN","code":"function setupN(V) { ... }"},{"function":"sN","code":"function sN(t) { ... }"}]}; không trả full file.';
  };
  for (const index of classification.sceneIndexes) {
    const context = sceneEditContext(body, index, sb, tl, format, header);
    if (!context) return { mode: 'blocked', sourceHash, allowedFunctions: [], messages: null,
      classification: { kind: 'scene', sceneIndexes: classification.sceneIndexes, reasons: ['scene_context_unavailable'] } };
    const candidateIndexes = [...selected, index];
    const candidateDependency = sceneDependencyContext({ body, sceneIndexes: candidateIndexes });
    if (!candidateDependency.ok) return { mode: 'blocked', sourceHash, allowedFunctions: [], messages: null,
      classification: { kind: 'scene', sceneIndexes: candidateIndexes, reasons: [candidateDependency.reason] } };
    const candidateContexts = [...contexts, context];
    const candidatePrompt = renderPrompt(candidateIndexes, candidateContexts, candidateDependency.allowedFunctions);
    const candidateMessages = [{ role:'system', content:'Sửa lỗi đúng phạm vi; chỉ trả JSON patch, không viết lại project.' }, { role:'user', content:candidatePrompt }];
    if (repairPromptBytes(candidateMessages) > REPAIR_LIMITS.maxPromptBytes) {
      if (!selected.length) {
        const compacted = compactVisualReviewRequest({
          mode: 'scene-v1', sourceHash, allowedFunctions: candidateDependency.allowedFunctions,
          messages: candidateMessages, classification: { ...classification, sceneIndexes: candidateIndexes },
        });
        if (compacted.mode === 'scene-v1' && repairPromptBytes(compacted.messages) <= REPAIR_LIMITS.maxPromptBytes) {
          selected.push(index); dependency = candidateDependency; prompt = compacted.messages[1].content;
          break;
        }
        return { mode: 'blocked', sourceHash, allowedFunctions: [], messages: null,
          classification: { kind: 'scene', sceneIndexes: [index], reasons: ['single_scene_context_exceeds_prompt_budget'] } };
      }
      break;
    }
    selected.push(index); contexts.push(context); dependency = candidateDependency; prompt = candidatePrompt;
  }
  const selectedReasons = reasonsFor(selected);
  classification = { ...classification, sceneIndexes: selected, reasons: selectedReasons };
  const messages = [{ role:'system', content:'Sửa lỗi đúng phạm vi; chỉ trả JSON patch, không viết lại project.' }, { role:'user', content:prompt }];
  return { mode: 'scene-v1', sourceHash, allowedFunctions: dependency.allowedFunctions, messages, classification };
}

/** Keep visual review patches focused on the target draw/setup code and scene facts.
    The full renderer manual and shared helper implementations dominate repair prompts but are
    already present in the project; visual patches should reuse them, never redefine them. */
export function compactVisualReviewRequest(request) {
  if (request?.mode !== 'scene-v1' || !Array.isArray(request.messages) || request.messages.length < 2) return request;
  const prompt = request.messages[1]?.content || '', headingEnd = prompt.indexOf('\n');
  const formatStart = prompt.indexOf('\nĐịnh dạng '), helperStart = prompt.indexOf('Helper dùng chung (chỉ đọc, không sửa):');
  const targetStart = prompt.indexOf('Chỉ được sửa các hàm sau:', helperStart);
  if (headingEnd < 0 || formatStart < 0 || helperStart < 0 || targetStart < 0) return { ...request, mode: 'blocked', reason: 'visual_context_sections_unavailable' };
  const sceneHeading = prompt.lastIndexOf('\n# Sửa riêng cảnh ', formatStart);
  const prefix = sceneHeading >= 0 ? prompt.slice(0, sceneHeading + 1) : prompt.slice(0, headingEnd) + '\n';
  const compact = prefix + prompt.slice(formatStart + 1, helperStart)
    + 'Shared helpers already defined in this project are read-only; reuse them and do not redefine them.\n'
    + prompt.slice(targetStart);
  const messages = [...request.messages]; messages[1] = { ...messages[1], content: compact };
  return { ...request, messages, promptBytes: repairPromptBytes(messages) };
}

export function assertRepairScope({ before, after, allowedFunctions = [] } = {}) {
  if (typeof before !== 'string' || typeof after !== 'string') throw new Error('repair_scope_invalid_source');
  let a,b;
  try { a=parse(before,{ecmaVersion:'latest',sourceType:'script'}); b=parse(after,{ecmaVersion:'latest',sourceType:'script'}); }
  catch { throw new Error('repair_scope_unparseable_candidate'); }
  const allowed = new Set(allowedFunctions);
  const beforeFns = new Set(a.body.filter(node => node.type === 'FunctionDeclaration' && node.id?.name).map(node => node.id.name));
  const optionalSetups = new Set();
  for (const name of allowed) {
    const m = /^(?:s|setup)(\d+)$/.exec(name);
    if (m) optionalSetups.add(`setup${m[1]}`);
  }
  const seenAfterSetups = new Set();
  const stable = (source, ast, isAfter = false) => ast.body
    .filter(node => {
      if (!isAfter || node.type !== 'FunctionDeclaration' || !node.id?.name) return true;
      const name = node.id.name;
      if (!beforeFns.has(name) && optionalSetups.has(name)) {
        if (seenAfterSetups.has(name)) return true;
        seenAfterSetups.add(name);
        return false;
      }
      return true;
    })
    .map(node => node.type === 'FunctionDeclaration' && (allowed.has(node.id?.name) || optionalSetups.has(node.id?.name))
      ? `/*allowed:${node.id.name}*/` : source.slice(node.start, node.end))
    .join('\n');
  if (stable(before, a, false) !== stable(after, b, true)) throw new Error('repair_scope_changed_shared_or_unselected_code');
  for (const name of allowed) {
    if ((/^s\d+$/.test(name) || beforeFns.has(name)) && !b.body.some(node => node.type === 'FunctionDeclaration' && node.id?.name === name)) {
      throw new Error(`repair_scope_missing:${name}`);
    }
  }
  return true;
}
