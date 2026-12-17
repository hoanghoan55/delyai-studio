function errorChain(root) {
  const queue = root ? [root] : [], seen = new Set(), items = [];
  while (queue.length) {
    const error = queue.shift();
    if (!error || (typeof error !== 'object' && typeof error !== 'function') || seen.has(error)) continue;
    seen.add(error); items.push(error);
    if (error.cause) queue.push(error.cause);
    if (error.lastError) queue.push(error.lastError);
    if (Array.isArray(error.errors)) queue.push(...error.errors);
  }
  return items;
}

/** Find the provider/API failure hidden inside AI SDK RetryError/NoOutputGeneratedError wrappers. */
export function findProviderCallFailure(error) {
  return errorChain(error).find(item => /(?:AI_)?APICallError/i.test(String(item.name || ''))
    || (typeof item.url === 'string' && ('statusCode' in item || 'responseBody' in item))) || null;
}

/** Return a safe actionable message without surfacing request bodies, headers, or credentials. */
export function providerCallFailureMessage(error) {
  const provider = findProviderCallFailure(error);
  if (!provider) return null;
  const network = errorChain(provider).find(item => /^(?:EACCES|ECONN[A-Z_]*|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR_[A-Z_]+)$/.test(String(item.code || '')));
  if (network) return `Không kết nối được dịch vụ AI (${network.code}${network.address ? ` ${network.address}:${network.port || ''}` : ''}). Tiến trình đã tạm dừng, vui lòng thử lại sau.`;
  if (Number.isFinite(provider.statusCode)) return `Dịch vụ AI tạm thời gián đoạn (mã ${provider.statusCode}); vui lòng thử lại sau.`;
  return 'Kết nối tới dịch vụ AI tạm thời bị gián đoạn; vui lòng thử lại sau.';
}

export function shouldFallbackAfterEmptyOutput({ eligible, emptyOutput, noActions, noArtifacts, error }) {
  return !!(eligible && emptyOutput && noActions && noArtifacts && !findProviderCallFailure(error));
}
