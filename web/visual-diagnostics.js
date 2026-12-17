export function makeVisualDiagnostic({code,key,rect,message}) {
  if (rect && !['x','y','w','h'].every(k=>Number.isFinite(rect[k]))) throw new Error('Non-finite visual diagnostic rectangle');
  return {code,key,rect:rect||null,message,severity:'warning'};
}
export function recordVisualDiagnostics(V, items) {
  V.frameVisualDiagnostics ||= [];
  for (const item of items) V.frameVisualDiagnostics.push(makeVisualDiagnostic(item));
}
