// These are measurable layout warnings, not a substitute for a visual critic.
const RULES = ['nằm ngoài khung', 'CẮT CỤT', 'ĐÈ NHAU', 'bị dải phụ đề che', 'HỞ NỀN', 'KHUNG TRỐNG', 'ĐÈ ĐỒ HOẠ', 'CHỮ BỊ UI CHE'];

function summarizeWarnings(warnings) {
  const countsByKey = new Map();
  const ruleTotals = new Map();
  const sceneTotals = new Map();
  let total = 0;
  for (const warning of warnings) {
    if (typeof warning !== 'string') continue;
    const scene = /\bcảnh\s+(\d+)/i.exec(warning)?.[1];
    if (!scene) continue;
    const rule = RULES.find(item => warning.includes(item));
    if (!rule) continue;
    const scNum = Number(scene);
    const key = `${scNum}:${rule}`;
    const prior = countsByKey.get(key) || { scene: scNum, rule, count: 0, example: warning };
    prior.count++;
    countsByKey.set(key, prior);
    ruleTotals.set(rule, (ruleTotals.get(rule) || 0) + 1);
    sceneTotals.set(scNum, (sceneTotals.get(scNum) || 0) + 1);
    total++;
  }
  return { countsByKey, ruleTotals, sceneTotals, total };
}

export function compareEditVisualWarnings(before, after, { editedScenes = null } = {}) {
  if (!Array.isArray(before) || !Array.isArray(after)) return { checked: false, regressions: [] };
  const prev = summarizeWarnings(before);
  const curr = summarizeWarnings(after);
  const editedSet = Array.isArray(editedScenes) && editedScenes.length
    ? new Set(editedScenes.map(Number).filter(Number.isInteger))
    : null;
  const regressions = [];
  for (const [key, item] of curr.countsByKey) {
    const baseline = prev.countsByKey.get(key)?.count || 0;
    if (item.count <= baseline) continue;

    const prevRuleTotal = prev.ruleTotals.get(item.rule) || 0;
    const currRuleTotal = curr.ruleTotals.get(item.rule) || 0;

    // 1. Unmodified scene unmasked after 3-warning per-rule saturation
    if (editedSet && !editedSet.has(item.scene) && prevRuleTotal >= 3) continue;

    // 2. Global cap-unmasking when total measurable warnings strictly dropped
    if (curr.total < prev.total && prevRuleTotal >= 3 && currRuleTotal <= prevRuleTotal) continue;

    // 3. Severity downgrade inside an edited scene (`nằm ngoài khung` moved inside canvas to `CHỮ BỊ UI CHE`)
    if (item.rule === 'CHỮ BỊ UI CHE') {
      const prevOff = prev.countsByKey.get(`${item.scene}:nằm ngoài khung`)?.count || 0;
      const currOff = curr.countsByKey.get(`${item.scene}:nằm ngoài khung`)?.count || 0;
      const prevScTotal = prev.sceneTotals.get(item.scene) || 0;
      const currScTotal = curr.sceneTotals.get(item.scene) || 0;
      if (prevOff > currOff && currScTotal <= prevScTotal && curr.total <= prev.total) continue;
    }

    regressions.push({ ...item, baseline });
  }
  return { checked: true, regressions };
}
