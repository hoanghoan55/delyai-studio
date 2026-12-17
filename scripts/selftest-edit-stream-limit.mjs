import assert from 'node:assert/strict';
import http from 'node:http';
import { chat } from '../src/llm.mjs';

let requests = 0, closed = false, interval, lastBody;
const server = http.createServer(async (req, res) => {
  requests++;
  let raw = ''; for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw); lastBody = body;
  if (body.messages[0].content === 'empty') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ choices: [{ message: { content: '' } }], usage: { prompt_tokens: 3, completion_tokens: 9 } }));
  }
  if (body.messages[0].content === 'json') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ choices: [{ message: { content: 'too long' } }], usage: { prompt_tokens: 3, completion_tokens: 9 } }));
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.on('close', () => { closed = true; clearInterval(interval); });
  let n = 0;
  interval = setInterval(() => {
    n++;
    res.write(`data: ${JSON.stringify({ choices: [{ delta: n === 1 ? { content: 'é' } : { reasoning: 'abcdefgh' } }] })}\n\n`);
    if (n === 8) { clearInterval(interval); res.end('data: [DONE]\n\n'); }
  }, 10);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const cfg = { router: { url: `http://127.0.0.1:${server.address().port}`, maxTokens: 4000, idleTimeoutMs: 2000, callTimeoutMs: 3000 } };
try {
  let seen = '';
  await assert.rejects(chat(cfg, { model: 'mock', messages: [{ role: 'user', content: 'stream' }], maxStreamBytes: 10, retries: 3, onToken: d => { seen += d; } }), error => error.code === 'EDIT_STREAM_LIMIT' && /suy luận ẩn/.test(error.message));
  assert.equal(seen, 'é');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(requests, 1, 'limit must never retry');
  assert.equal(closed, true, 'stream connection must close');
  await assert.rejects(chat(cfg, { model: 'mock', messages: [{ role: 'user', content: 'json' }], maxStreamBytes: 4, retries: 0 }), error => error.code === 'EDIT_STREAM_LIMIT' && error.usage.completion_tokens === 9);
  const result = await chat(cfg, { model: 'mock', messages: [{ role: 'user', content: 'json' }], reasoningEffort: 'low', retries: 0 });
  assert.equal(result.text, 'too long', 'other callers retain previous behavior');
  assert.equal(lastBody.reasoning_effort, 'low');
  await assert.rejects(chat(cfg, { model: 'mock', messages: [{ role: 'user', content: 'empty' }], retries: 0 }), error => error.usage?.completion_tokens === 9);
  console.log('edit stream limit OK');
} finally {
  clearInterval(interval); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
}
