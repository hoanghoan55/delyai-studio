#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, resolveOpenAIBaseUrl } from '../src/config.mjs';
import { startServer } from '../src/server.mjs';

// 1. OpenAI-compatible baseURL resolution across providers (including Gemini /v1beta/openai & Groq /openai/v1)
assert.equal(resolveOpenAIBaseUrl('https://api.openai.com'), 'https://api.openai.com/v1');
assert.equal(resolveOpenAIBaseUrl('https://api.openai.com/v1'), 'https://api.openai.com/v1');
assert.equal(resolveOpenAIBaseUrl('https://openrouter.ai/api'), 'https://openrouter.ai/api/v1');
assert.equal(resolveOpenAIBaseUrl('https://openrouter.ai/api/v1'), 'https://openrouter.ai/api/v1');
assert.equal(resolveOpenAIBaseUrl('https://generativelanguage.googleapis.com/v1beta/openai'), 'https://generativelanguage.googleapis.com/v1beta/openai');
assert.equal(resolveOpenAIBaseUrl('https://api.groq.com/openai'), 'https://api.groq.com/openai/v1');
assert.equal(resolveOpenAIBaseUrl('http://127.0.0.1:11434'), 'http://127.0.0.1:11434/v1');
console.log('✔ resolveOpenAIBaseUrl handles OpenAI, OpenRouter, Gemini, Groq, and Ollama');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'byok-settings-test-'));
const envPath = path.join(tmpDir, '.env');
const projectsDir = path.join(tmpDir, 'projects');
fs.mkdirSync(projectsDir, { recursive: true });
fs.writeFileSync(envPath, '# Keep user comment\nCUSTOM_UNTOUCHED=hello-world\nLLM_MODEL=old-model\n', 'utf8');

const envKeys = [
  'MOTION_ENV', 'LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL', 'LLM_CHAT_MODEL',
  'LLM_CODE_MODEL', 'LLM_CRITIC_MODEL', 'OPENAI_BASE_URL', 'OPENAI_API_KEY',
  'NINEROUTER_URL', 'NINEROUTER_KEY', 'TTS_ELEVEN_KEY', 'TTS_ELEVEN_MODEL',
  'TTS_VIENEU_URL', 'TTS_VIENEU_KEY', 'DEEPGRAM_KEY', 'EXA_API_KEY', 'RESEARCH_EXA_ENABLED',
];
const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

const mockLlm = http.createServer((req, res) => {
  if (req.url === '/v1/models' && req.method === 'GET') {
    if (req.headers.authorization !== 'Bearer test-api-token-9999') {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      data: [{ id: 'google/gemini-2.5-flash' }, { id: 'deepseek/deepseek-chat-v3-0324' }],
    }));
  }
  res.writeHead(404);
  res.end();
});

let srv = null;
try {
  for (const k of envKeys) delete process.env[k];
  process.env.MOTION_ENV = envPath;

  await new Promise((r) => mockLlm.listen(0, '127.0.0.1', r));
  const mockUrl = `http://127.0.0.1:${mockLlm.address().port}/v1`;

  const cfg = loadConfig({ projectsDir, host: '127.0.0.1', port: 0 });
  srv = await startServer(cfg);
  const base = `http://127.0.0.1:${srv.address().port}`;

  // 2. Non-local forwarded requests are blocked (403)
  const blockedGet = await fetch(`${base}/api/settings`, { headers: { 'x-forwarded-for': '203.0.113.5' } });
  assert.equal(blockedGet.status, 403);
  const blockedPost = await fetch(`${base}/api/settings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' },
    body: JSON.stringify({ llmModel: 'hacked' }),
  });
  assert.equal(blockedPost.status, 403);
  console.log('✔ /api/settings rejects forwarded non-local requests with 403');

  // 3. Test connection with invalid key fails cleanly, valid key succeeds
  const badTest = await fetch(`${base}/api/settings/test`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ llmBaseUrl: mockUrl, llmApiKey: 'bad-token', llmModel: 'google/gemini-2.5-flash' }),
  }).then((r) => r.json());
  assert.equal(badTest.ok, false);
  assert.equal(badTest.status, 401);

  const okTest = await fetch(`${base}/api/settings/test`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ llmBaseUrl: mockUrl, llmApiKey: 'test-api-token-9999', llmModel: 'google/gemini-2.5-flash' }),
  }).then((r) => r.json());
  assert.equal(okTest.ok, true);
  assert.equal(okTest.modelsCount, 2);
  assert.equal(okTest.modelFound, true);
  console.log('✔ POST /api/settings/test verifies connection and model availability');

  // 4. Save settings -> persists to .env (preserving comments/unrelated keys), masks secrets, hot-reloads cfg
  const saveRes = await fetch(`${base}/api/settings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      llmBaseUrl: mockUrl,
      llmApiKey: 'test-api-token-9999',
      llmModel: 'google/gemini-2.5-flash',
      llmCodeModel: 'deepseek/deepseek-chat-v3-0324',
      elevenLabsKey: 'test-eleven-token-5678',
      deepgramKey: 'dg_test_key_4321',
    }),
  });
  assert.equal(saveRes.status, 200);
  const saveJson = await saveRes.json();
  assert.equal(saveJson.ok, true);
  assert.equal(saveJson.settings.configured, true);
  assert.equal(saveJson.settings.hasLlmApiKey, true);
  assert.equal(saveJson.settings.llmApiKeyMasked, 'test••••9999');
  assert.ok(!JSON.stringify(saveJson).includes('test-api-token-9999'), 'Raw LLM API key must never be returned in API response');
  assert.ok(!JSON.stringify(saveJson).includes('test-eleven-token-5678'), 'Raw ElevenLabs key must never be returned');
  assert.equal(cfg.router.key, 'test-api-token-9999', 'Live cfg.router.key must hot-reload immediately');
  assert.equal(cfg.router.model, 'google/gemini-2.5-flash');
  assert.equal(cfg.router.codeModel, 'deepseek/deepseek-chat-v3-0324');
  assert.equal(cfg.ttsProviders.elevenlabs?.key, 'test-eleven-token-5678');
  assert.equal(cfg.deepgram.key, 'dg_test_key_4321');

  const envDisk = fs.readFileSync(envPath, 'utf8');
  assert.ok(envDisk.includes('# Keep user comment'), '.env comments preserved');
  assert.ok(envDisk.includes('CUSTOM_UNTOUCHED=hello-world'), 'Unrelated .env keys preserved');
  assert.ok(envDisk.includes('LLM_API_KEY=test-api-token-9999'));

  // 5. Updating model with blank llmApiKey preserves existing saved key
  const saveModelOnly = await fetch(`${base}/api/settings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ llmModel: 'deepseek/deepseek-chat-v3-0324', llmApiKey: '' }),
  }).then((r) => r.json());
  assert.equal(saveModelOnly.settings.hasLlmApiKey, true);
  assert.equal(cfg.router.key, 'test-api-token-9999');
  assert.equal(cfg.router.model, 'deepseek/deepseek-chat-v3-0324');

  // 6. Explicit clear removes key from live cfg and .env
  const clearRes = await fetch(`${base}/api/settings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clearLlmApiKey: true }),
  }).then((r) => r.json());
  assert.equal(clearRes.settings.hasLlmApiKey, false);
  assert.equal(cfg.router.key, '');
  console.log('✔ POST /api/settings persists, masks, hot-reloads, preserves, and clears keys safely');

  console.log('\nselftest-byok-settings: PASS');
} finally {
  if (srv) {
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
  mockLlm.close();
  for (const k of envKeys) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
