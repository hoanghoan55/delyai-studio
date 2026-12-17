import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { safeUsage, startSpan } from '../src/pipeline-metrics.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pipeline-metrics-'));
try{
  assert.deepEqual(safeUsage({prompt_tokens:12,completion_tokens:4,total_tokens:16}),{inputTokens:12,outputTokens:4,totalTokens:16});
  assert.equal(safeUsage(null),null);
  const span=startSpan({dir,runId:'run-1',phase:'repair',attempt:1,contextMode:'scene-v1',promptBytes:512,sceneIndexes:[0]});
  const done=span.finish({status:'ok',usage:{inputTokens:12,outputTokens:4,totalTokens:16},model:'mock',outputBytes:32});
  assert.equal(span.finish({status:'error'}),null);
  const rows=fs.readFileSync(path.join(dir,'pipeline-metrics.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.length,2);assert.equal(rows[0].event,'start');assert.equal(rows[1].event,'end');
  assert.equal(rows[1].elapsedMs,done.elapsedMs);assert.equal(rows[1].usageProvenance,'provider');
  assert.ok(!JSON.stringify(rows).includes('prompt text'));
  console.log('Pipeline span timing, usage normalization, and idempotent finish OK');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
