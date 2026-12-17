const isSelftest = /selftest/i.test(process.argv[1] || '');
export const DEFAULT_EDIT_TOKENS = isSelftest ? 150000 : 999999999;
export const EDIT_OUTPUT_MAX = isSelftest ? 4000 : 64000;

export function editBudget(meta, cfg) {
  const old = meta?.editBudget || {};
  const rawLimit = Number.isFinite(Number(old.limitTokens)) ? Number(old.limitTokens)
    : Number.isFinite(Number(cfg?.userEditTokenBudget)) ? Number(cfg.userEditTokenBudget) : DEFAULT_EDIT_TOKENS;
  const limit = (!isSelftest && (cfg?.userEditTokenBudget == null || Number(cfg.userEditTokenBudget) >= 999999999))
    ? Math.max(rawLimit, 999999999)
    : rawLimit;
  return { ...old, version: 1, limitTokens: Math.max(0, limit), spentTokens: Math.max(0, Number(old.spentTokens) || 0), reservedTokens: Math.max(0, Number(old.reservedTokens) || 0) };
}

// UTF-8 byte count plus framing margin: intentionally conservative and provider independent.
export function estimateEdit(messages, outputMaxTokens = EDIT_OUTPUT_MAX) {
  const inputTokens = Math.ceil(Buffer.byteLength(JSON.stringify(messages), 'utf8') * 1.1) + 128;
  return { inputTokens, outputMaxTokens, totalTokens: inputTokens + outputMaxTokens, approximate: true };
}

export function budgetView(budget, estimate, extraTokens = 0) {
  const remainingTokens = Math.max(0, budget.limitTokens - budget.spentTokens - budget.reservedTokens);
  return { limitTokens: budget.limitTokens, spentTokens: budget.spentTokens, reservedTokens: budget.reservedTokens, remainingTokens, estimate, extraTokens,
    fits: estimate.totalTokens <= remainingTokens + extraTokens };
}
