import { parse } from 'acorn';
import { topLevelFunctions } from './codegen.mjs';
import { replaceSceneFunction } from './patch.mjs';
import {
  assertRepairScope,
  buildRepairRequest,
  compactVisualReviewRequest,
  scenesFromIssue,
  uniqueRepairIssues,
} from './repair-context.mjs';

/**
 * Run async workers over `items` with a bounded pool while preserving result order.
 */
export async function runWithConcurrency(items = [], concurrency = 3, worker, { shouldAbort = null } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return [];
  const cap = Math.max(1, Math.min(list.length, Math.floor(Number(concurrency) || 3)));
  const results = new Array(list.length);
  let nextIdx = 0;

  const checkAbort = () => {
    if (shouldAbort?.()) {
      throw Object.assign(new Error('Đã dừng theo yêu cầu'), { name: 'AbortError', code: 'JOB_CANCELLED' });
    }
  };

  async function runner() {
    for (;;) {
      checkAbort();
      const idx = nextIdx++;
      if (idx >= list.length) return;
      results[idx] = await worker(list[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: cap }, () => runner()));
  return results;
}

/**
 * Extract complete top-level FunctionDeclarations matching `allowedFunctions`.
 */
export function extractFunctionBodies(source, allowedFunctions = []) {
  const allowed = new Set(Array.isArray(allowedFunctions) ? allowedFunctions : []);
  for (const name of [...allowed]) {
    const m = /^s(\d+)$/.exec(name);
    if (m) allowed.add(`setup${m[1]}`);
  }
  if (!allowed.size || typeof source !== 'string') return [];
  return topLevelFunctions(source)
    .filter(fn => fn.complete && allowed.has(fn.name))
    .map(fn => ({ name: fn.name, src: fn.src }));
}

/**
 * Deterministically merge non-overlapping scene repair candidates onto `baseBody`.
 * Invalid or syntax-breaking candidates are isolated and rejected per scene.
 */
export function mergeSceneCandidates(baseBody, candidates = []) {
  let merged = baseBody;
  const appliedScenes = [];
  const appliedFunctions = [];
  const rejectedScenes = [];
  const seenFunctions = new Set();

  const ordered = [...(candidates || [])]
    .filter(Boolean)
    .sort((a, b) => Number(a.sceneIndex ?? 0) - Number(b.sceneIndex ?? 0));

  for (const cand of ordered) {
    const { sceneIndex, allowedFunctions = [], patchedBody } = cand;
    try {
      if (typeof patchedBody !== 'string' || patchedBody === baseBody) {
        rejectedScenes.push({ sceneIndex, reason: 'no_change' });
        continue;
      }
      assertRepairScope({ before: baseBody, after: patchedBody, allowedFunctions });
      const fns = extractFunctionBodies(patchedBody, allowedFunctions);
      if (!fns.length) {
        rejectedScenes.push({ sceneIndex, reason: 'no_target_functions' });
        continue;
      }
      const collision = fns.find(fn => seenFunctions.has(fn.name));
      if (collision) {
        rejectedScenes.push({ sceneIndex, reason: `function_collision:${collision.name}` });
        continue;
      }
      let nextBody = merged;
      let replacedCount = 0;
      for (const fn of fns) {
        const replaced = replaceSceneFunction(nextBody, fn.name, fn.src);
        if (replaced == null) {
          throw new Error(`replace_failed:${fn.name}`);
        }
        nextBody = replaced;
        replacedCount++;
      }
      if (!replacedCount || nextBody === merged) {
        rejectedScenes.push({ sceneIndex, reason: 'no_merge_delta' });
        continue;
      }
      parse(nextBody, { ecmaVersion: 'latest', sourceType: 'script' });
      merged = nextBody;
      appliedScenes.push(sceneIndex);
      for (const fn of fns) {
        seenFunctions.add(fn.name);
        appliedFunctions.push(fn.name);
      }
    } catch (error) {
      rejectedScenes.push({ sceneIndex, reason: String(error?.message || 'merge_rejected') });
    }
  }

  return { body: merged, appliedScenes, appliedFunctions, rejectedScenes };
}

/**
 * Group deduplicated diagnostic/critic issues into 0-based scene buckets.
 */
export function groupIssuesByScene(issues = [], { body, sb, header = '' } = {}) {
  const unique = uniqueRepairIssues(issues);
  const byScene = new Map();
  const unscoped = [];
  for (const issue of unique) {
    const idxs = scenesFromIssue(issue, { body, sb, header });
    if (!idxs.length) {
      unscoped.push(issue);
      continue;
    }
    for (const idx of idxs) {
      if (!byScene.has(idx)) byScene.set(idx, []);
      byScene.get(idx).push(issue);
    }
  }
  const sceneIndexes = [...byScene.keys()].sort((a, b) => a - b);
  return { byScene, sceneIndexes, unscoped };
}

/**
 * Build isolated single-scene repair requests for parallel execution.
 */
export function buildPerSceneRepairRequests({
  body,
  header = '',
  sb,
  tl,
  format = 'youtube',
  issues = [],
  sceneIndexes = null,
  compact = false,
  maxIssuesPerScene = 6,
} = {}) {
  const unique = uniqueRepairIssues(issues);
  const grouped = groupIssuesByScene(unique, { body, sb, header });
  const explicit = Array.isArray(sceneIndexes) && sceneIndexes.length;
  const targets = explicit
    ? [...new Set(sceneIndexes.map(Number).filter(n => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b)
    : grouped.sceneIndexes;

  return targets.map(sceneIndex => {
    const matched = grouped.byScene.get(sceneIndex) || [];
    const sceneIssues = (matched.length ? matched : (explicit ? unique : [])).slice(0, maxIssuesPerScene);
    let request = buildRepairRequest({
      body,
      header,
      sb,
      tl,
      format,
      issues: sceneIssues,
      scope: { kind: 'scene', sceneIndexes: [sceneIndex] },
    });
    if (compact && request?.mode === 'scene-v1') {
      request = compactVisualReviewRequest(request);
    }
    return { sceneIndex, issues: sceneIssues, request };
  });
}
