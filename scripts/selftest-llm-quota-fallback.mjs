import assert from 'node:assert/strict';
import { chat } from '../src/llm.mjs';

const originalFetch = globalThis.fetch;
try {
  const seen = [];
  const responses = [
    new Response(JSON.stringify({ error: { message: 'insufficient_quota: account credits exhausted' } }), { status: 429 }),
    new Response(JSON.stringify({ model: 'test/model', choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }),
      { status: 200, headers: { 'content-type': 'application/json' } }),
  ];
  globalThis.fetch = async (_url, options) => {
    seen.push(options.headers.authorization);
    return responses.shift();
  };
  const cfg = { router: { url: 'https://router.invalid', key: 'primary-test-key', fallbackKey: 'fallback-test-key',
    maxTokens: 20, temperature: 0, idleTimeoutMs: 1000, callTimeoutMs: 2000 } };
  const result = await chat(cfg, { messages: [{ role: 'user', content: 'test' }], model: 'test/model', retries: 0 });
  assert.equal(result.text, '{"ok":true}');
  assert.equal(result.credentialSwitched, true);
  assert.deepEqual(seen, ['Bearer primary-test-key', 'Bearer fallback-test-key']);

  cfg.router.key = 'primary-test-key';
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    assert.equal(options.headers.authorization, 'Bearer primary-test-key');
    return new Response(JSON.stringify({ error: { message: 'rate_limit_exceeded; retry later' } }), { status: 429 });
  };
  await assert.rejects(chat(cfg, { messages: [{ role: 'user', content: 'test' }], model: 'test/model', retries: 0 }), /mã 429|HTTP 429/);
  assert.equal(calls, 1, 'rate limiting without a quota signal must not switch credentials');
  console.log('✔ fallback key retries once only for explicit quota/credit errors; ordinary 429 rate limits keep the primary key');
} finally {
  globalThis.fetch = originalFetch;
}
