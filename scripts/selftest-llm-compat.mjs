#!/usr/bin/env node
import assert from 'node:assert/strict';
import http from 'node:http';
import { streamText, stepCountIs, tool, jsonSchema } from 'ai';
import { aiModel } from '../src/ai.mjs';
import { chat, extractCode, extractJson } from '../src/llm.mjs';
import { clearModelQuirks, looksLikeTruncatedJson, stitchCodeContinuation, stitchJsonContinuation, stripThinkingTags } from '../src/llm-compat.mjs';
import { parseProposal } from '../src/editor/ai-proposals.mjs';
import { extractVisionJson } from '../src/media-vision.mjs';
import { parseCritique } from '../src/critique.mjs';

const requests = [];
let handler = null;

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  let body = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
  const entry = { url: req.url, method: req.method, headers: req.headers, body };
  requests.push(entry);
  if (!handler) {
    res.writeHead(500);
    res.end('no handler');
    return;
  }
  await handler(entry, res);
});

await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const makeCfg = (overrides = {}) => ({
  router: {
    url: baseUrl,
    key: 'test-key',
    model: 'test-model',
    maxTokens: 16000,
    temperature: 0.7,
    idleTimeoutMs: 5000,
    callTimeoutMs: 10000,
    ...overrides,
  },
});

try {
  clearModelQuirks();

  // 1a. @ai-sdk/openai streamText + gpt-5 (developer -> system), 400 rejecting stream_options (cached on 2nd call), dirty DeepSeek/Qwen/GLM SSE + tool calls
  {
    const toolCallsSeen = [];
    let turnStep = 0;
    const sampleTool = tool({
      description: 'Run action',
      inputSchema: jsonSchema({ type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'] }),
      execute: async (args) => {
        toolCallsSeen.push(args);
        return 'TOOL_OK';
      },
    });

    handler = (reqEntry, res) => {
      const b = reqEntry.body;
      // developer must already be normalized to system
      assert.equal(b.messages[0].role, 'system', 'developer role must normalize to system');
      if (b.stream_options) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Extra inputs are not permitted: stream_options' }));
        return;
      }
      turnStep++;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (turnStep === 1) {
        // Dirty OpenAI SSE: missing index, empty role "", empty tool type/id/name continuation, missing choices on usage, missing trailing newline & [DONE]
        const dirtyChunks = [
          { id: 'c1', choices: [{ delta: { role: '', content: '<think>suy nghĩ bí mật</think>', tool_calls: [{ index: 0, id: '', type: '', function: { name: 'run_action', arguments: '{"to' } }] } }] },
          { id: 'c1', choices: [{ delta: { tool_calls: [{ index: 0, id: '', type: '', function: { name: '', arguments: 'pic":"AI"}' } }] }, finish_reason: 'tool_calls' }] },
          { id: 'c1', choices: null, usage: { input_tokens: 12, output_tokens: 5 } },
        ];
        res.end(dirtyChunks.map((c) => `data: ${JSON.stringify(c)}`).join('\n\n'));
        return;
      }
      // Step 2 after tool result: verify cached quirk suppressed stream_options BEFORE hitting upstream!
      const reply = [
        { id: 'c2', choices: [{ delta: { role: 'assistant', content: 'Hoàn tất: x < 5' }, finish_reason: 'stop' }] },
      ];
      res.end(reply.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n');
    };

    const cfg = makeCfg({ model: 'openai/gpt-5' });
    const r = streamText({
      model: aiModel(cfg, 'chat'),
      system: 'System rule',
      prompt: 'Go',
      tools: { run_action: sampleTool },
      stopWhen: stepCountIs(5),
    });
    const text = await r.text;
    assert.deepEqual(toolCallsSeen, [{ topic: 'AI' }]);
    assert.equal(text, 'Hoàn tất: x < 5', 'Visible text must strip <think> and preserve x < 5');
    // Request 0 failed 400 with stream_options; Request 1 succeeded without stream_options; Request 2 never sent stream_options thanks to cache!
    assert.equal(requests.length, 3);
    assert.equal('stream_options' in requests[2].body, false, 'Cached quirk must suppress stream_options on subsequent step');
    console.log('✔ streamText: developer->system, 400 stream_options retry+cache, dirty SSE tool_calls & <think>');
  }

  // 1b. Gemini/Vertex quirks: 400 empty properties -> filled, delta.role="model", object arguments, logprobs:{}, weird annotations, finish_reason="STOP"
  {
    requests.length = 0;
    clearModelQuirks();
    let called = false;
    const emptyArgTool = tool({
      description: 'Finish',
      inputSchema: jsonSchema({ type: 'object', properties: {} }),
      execute: async () => {
        called = true;
        return 'FINISHED';
      },
    });

    let step = 0;
    handler = (reqEntry, res) => {
      const b = reqEntry.body;
      const props = b.tools?.[0]?.function?.parameters?.properties || {};
      if (Object.keys(props).length === 0) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'parameters.properties: should be non-empty for OBJECT type' } }));
        return;
      }
      step++;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (step === 1) {
        res.end(
          `data: ${JSON.stringify({
            choices: [{
              index: 0,
              delta: {
                role: 'model',
                tool_calls: [{ id: 'gem-1', function: { name: 'finish', arguments: {} } }],
                annotations: [{ type: 'grounding', foo: 'bar' }],
              },
              logprobs: {},
              finish_reason: 'STOP',
            }],
          })}\n\ndata: [DONE]\n\n`
        );
        return;
      }
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'model', content: 'Gemini xong!' }, finish_reason: 'STOP' }] })}\n\ndata: [DONE]\n\n`);
    };

    const cfg = makeCfg({ model: 'gemini/gemini-2.5-pro' });
    const r = streamText({
      model: aiModel(cfg, 'chat'),
      system: 'sys',
      prompt: 'finish it',
      tools: { finish: emptyArgTool },
      stopWhen: stepCountIs(5),
    });
    const text = await r.text;
    assert.equal(called, true);
    assert.equal(text, 'Gemini xong!');
    console.log('✔ streamText: Gemini empty tool schema adaptation, role=model, object args, logprobs:{}, annotations, STOP');
  }

  // 1c. Anthropic native SSE -> streamText tool execution
  {
    requests.length = 0;
    clearModelQuirks();
    const seenArgs = [];
    const anthTool = tool({
      description: 'Search',
      inputSchema: jsonSchema({ type: 'object', properties: { q: { type: 'string' } }, required: ['q'] }),
      execute: async (args) => {
        seenArgs.push(args);
        return 'OK_ANTH';
      },
    });
    let step = 0;
    handler = (_req, res) => {
      step++;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (step === 1) {
        const events = [
          'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","model":"claude-sonnet-4","usage":{"input_tokens":20}}}\n\n',
          'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"suy luan"}}\n\n',
          'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
          'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"search","input":{}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"q\\":\\"claude\\"}"}}\n\n',
          'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ];
        res.end(events.join(''));
        return;
      }
      res.end(
        'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n'
        + 'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Claude OK"}}\n\n'
        + 'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n'
      );
    };
    const cfg = makeCfg({ model: 'anthropic/claude-sonnet-4' });
    const text = await streamText({
      model: aiModel(cfg, 'chat'),
      system: 'sys',
      prompt: 'hi',
      tools: { search: anthTool },
      stopWhen: stepCountIs(5),
    }).text;
    assert.deepEqual(seenArgs, [{ q: 'claude' }]);
    assert.equal(text, 'Claude OK');
    console.log('✔ streamText: Anthropic native SSE (thinking + tool_use + end_turn)');
  }

  // 1d. OpenAI Responses API SSE -> streamText tool execution
  {
    requests.length = 0;
    clearModelQuirks();
    const seenArgs = [];
    const respTool = tool({
      description: 'Ping',
      inputSchema: jsonSchema({ type: 'object', properties: { n: { type: 'number' } } }),
      execute: async (args) => { seenArgs.push(args); return 'PONG'; },
    });
    let step = 0;
    handler = (_req, res) => {
      step++;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (step === 1) {
        res.end([
          'data: {"type":"response.output_item.added","output_index":0,"item":{"type":"function_call","id":"fc_1","call_id":"call_resp_1","name":"ping","arguments":""}}',
          'data: {"type":"response.function_call_arguments.delta","item_id":"fc_1","delta":"{\\"n\\":7}"}',
          'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":5,"output_tokens":3}}}',
        ].join('\n\n'));
        return;
      }
      res.end([
        'data: {"type":"response.output_text.delta","delta":"Responses API OK"}',
        'data: {"type":"response.completed","response":{"status":"completed"}}',
      ].join('\n\n'));
    };
    const cfg = makeCfg({ model: 'openai/codex-resp' });
    const text = await streamText({
      model: aiModel(cfg, 'chat'),
      prompt: 'ping',
      tools: { ping: respTool },
      stopWhen: stepCountIs(5),
    }).text;
    assert.deepEqual(seenArgs, [{ n: 7 }]);
    assert.equal(text, 'Responses API OK');
    console.log('✔ streamText: OpenAI Responses API SSE translated transparently');
  }

  // 1e & 1f. Keyless router + non-stream JSON returned despite stream:true across 4 dialects
  for (const [label, payload] of [
    ['OpenAI JSON', { model: 'oai', choices: [{ message: { role: 'assistant', content: 'JSON OAI' }, finish_reason: 'stop' }] }],
    ['Anthropic JSON', { type: 'message', role: 'assistant', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'JSON Anth' }], stop_reason: 'end_turn' }],
    ['Gemini JSON', { candidates: [{ content: { parts: [{ text: 'JSON Gem' }] }, finishReason: 'STOP' }] }],
    ['Ollama JSON', { model: 'qwen3', message: { role: 'assistant', content: '<think>abc</think>JSON Ollama' }, done: true }],
  ]) {
    requests.length = 0;
    clearModelQuirks();
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
    };
    const cfg = makeCfg({ key: '', model: 'local-keyless' });
    const text = await streamText({ model: aiModel(cfg, 'chat'), prompt: 'hi' }).text;
    assert.equal(requests[0].headers.authorization, undefined, `${label}: keyless router must not send Bearer no-key`);
    assert.ok(text.startsWith('JSON '), `${label}: got ${text}`);
  }
  console.log('✔ streamText: keyless router & non-stream JSON fallback across OpenAI/Anthropic/Gemini/Ollama');

  // 2. chat() in src/llm.mjs: multi-step 422/400 adaptation + reasoning_content + deduplication + mislabelled SSE + non-OpenAI JSON
  {
    requests.length = 0;
    clearModelQuirks();
    handler = (reqEntry, res) => {
      const b = reqEntry.body;
      if ('reasoning_effort' in b) {
        res.writeHead(422, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Unsupported parameter: reasoning_effort' } }));
      }
      if ('temperature' in b) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'temperature is unsupported; only 1 is allowed' } }));
      }
      if (b.max_tokens > 4096) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'max_tokens is too large: must be <= 4096' } }));
      }
      if ('max_tokens' in b) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Unsupported parameter max_tokens: use max_completion_tokens instead' } }));
      }
      if (b.stream === true) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'streaming is not supported for this model' } }));
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      // Even returns Gemini JSON!
      res.end(JSON.stringify({
        candidates: [{
          content: {
            parts: [
              { thought: true, text: 'Suy nghĩ A' },
              { text: '<thought>Suy nghĩ B</thought>{"ok":true}' },
            ],
          },
          finishReason: 'STOP',
        }],
        usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 6, totalTokenCount: 21 },
      }));
    };

    const cfg = makeCfg({ model: 'strict-provider/o-custom' });
    const res = await chat(cfg, {
      model: 'strict-provider/o-custom',
      messages: [{ role: 'developer', content: [{ type: 'text', text: 'sys' }] }, { role: 'user', content: 'hi' }],
      reasoningEffort: 'medium',
      maxTokens: 16000,
      retries: 1,
    });
    assert.equal(res.text, '{"ok":true}');
    assert.match(res.reasoning.text, /Suy nghĩ A/);
    assert.match(res.reasoning.text, /Suy nghĩ B/);
    assert.equal(res.usage.prompt_tokens, 15);
    assert.equal(res.finish, 'stop');
    assert.equal(requests.at(-1).body.max_completion_tokens, 4096);
    assert.equal(requests.at(-1).body.messages[0].role, 'system');

    // Mislabelled SSE (`content-type: text/plain`) + deduplicated reasoning + no trailing newline
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('data: {"choices":[{"delta":{"content":"<think>R1</think>","reasoning":"R2","reasoning_content":"R2"}}]}\n\ndata: {"choices":[{"delta":{"content":"Final"},"finish_reason":"STOP"}]}');
    };
    const sseRes = await chat(makeCfg({ model: 'sse-quirky' }), {
      model: 'sse-quirky',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false,
      retries: 0,
    });
    assert.equal(sseRes.text, 'Final');
    assert.equal(sseRes.reasoning.text, 'R2R1');

    // Mid-stream SSE transient upstream error retries when retries > 0
    requests.length = 0;
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (requests.length === 1) {
        return res.end('data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: {"error":{"message":"upstream connection lost"}}\n\n');
      }
      res.end('data: {"choices":[{"delta":{"content":"recovered"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    };
    const upstreamRetryRes = await chat(makeCfg({ model: 'sse-upstream-retry' }), {
      model: 'sse-upstream-retry',
      messages: [{ role: 'user', content: 'hi' }],
      retries: 1,
    });
    assert.equal(requests.length, 2, 'Transient mid-stream SSE error must retry once');
    assert.equal(upstreamRetryRes.text, 'recovered');

    // Empty visible content after reasoning retries with reasoning_effort='low', and rejects with EMPTY_AFTER_REASONING when retries=0
    requests.length = 0;
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (requests.length === 1) {
        return res.end('data: {"choices":[{"delta":{"reasoning_content":"deep thoughts..."},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n');
      }
      return res.end('data: {"choices":[{"delta":{"content":"concise ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    };
    const reasoningRetryRes = await chat(makeCfg({ model: 'empty-after-reasoning' }), {
      model: 'empty-after-reasoning',
      messages: [{ role: 'user', content: 'hi' }],
      retries: 1,
    });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].body.reasoning_effort, undefined);
    assert.equal(requests[1].body.reasoning_effort, 'low');
    assert.equal(reasoningRetryRes.text, 'concise ok');

    requests.length = 0;
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: {"choices":[{"delta":{"reasoning_content":"too long thinking..."},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n');
    };
    await assert.rejects(
      chat(makeCfg({ model: 'empty-after-reasoning' }), {
        model: 'empty-after-reasoning',
        messages: [{ role: 'user', content: 'hi' }],
        retries: 0,
      }),
      (err) => err?.code === 'EMPTY_AFTER_REASONING',
    );
    assert.equal(requests.length, 1);

    console.log('✔ chat(): 5-stage 422/400 param adaptation, quirk caching, mislabelled SSE, reasoning dedup & transient stream/empty retry');
  }

  // 3. Output parsers (extractJson, extractCode, parseProposal, extractVisionJson, parseCritique)
  {
    assert.equal(stripThinkingTags('\uFEFF<think>hidden</think>  clean '), 'clean');

    const j1 = extractJson('<think>planning {broken}</think>\nSure! ```json{"scenes":[{"name":"A",}], /* comment */\n"note":"line1\nline2"}``` trailing {ignored: true}');
    assert.equal(j1.scenes[0].name, 'A');
    assert.equal(j1.note, 'line1\nline2');

    const c1 = extractCode('<thought>let me code</thought>\n```mjs\nconst X = 1;\n```');
    assert.equal(c1, 'const X = 1;');

    const multiDisjoint = extractCode('```js\nfunction s3(t) { return 3; }\n```\n\n```js\nfunction s4(t) { return 4; }\n```');
    assert.ok(/function s3\(t\)/.test(multiDisjoint) && /function s4\(t\)/.test(multiDisjoint), 'extractCode must preserve disjoint multi-block functions');

    const multiOpenTail = extractCode('```js\nfunction s3(t) { return 3; }\n```\n```js\nfunction s4(t) { return 4;');
    assert.ok(/function s3\(t\)/.test(multiOpenTail) && /function s4\(t\)/.test(multiOpenTail), 'extractCode must preserve trailing unclosed code block after closed block');

    const multiSuperseded = extractCode('Bản nháp:\n```js\nfunction s1(t) { return 1; }\nconst SCENES = [{ dur: 3, draw: s1 }];\n```\nBản sửa đầy đủ:\n```js\nfunction s1(t) { return 2; }\nconst SCENES = [{ dur: 3, draw: s1 }];\n```');
    assert.equal(multiSuperseded, 'function s1(t) { return 2; }\nconst SCENES = [{ dur: 3, draw: s1 }];');

    const multiWithJson = extractCode('```json\n{"note":"ignore"}\n```\n```js\nfunction s4(t) { return 4; }\n```');
    assert.equal(multiWithJson, 'function s4(t) { return 4; }');

    const prop = parseProposal('<reasoning>ok</reasoning>\n```json\n{"commands":[{"type":"set_audio_gain","music":0.5,}]}\n```');
    assert.equal(prop.length, 1);
    assert.equal(prop[0].music, 0.5);

    const vis = extractVisionJson('<think>look</think>{"summary":"OK","usable":true,} // done');
    assert.equal(vis.usable, true);

    const crit = parseCritique('<think>{fake}</think>\n```json\n[{"scene":1,"problem":"Chữ cắt","severity":"high",}]\n```', 4, { strict: true });
    assert.equal(crit.length, 1);
    assert.equal(crit[0].scene, 1);

    assert.equal(looksLikeTruncatedJson('```json\n{"title":"A","scenes":[{"id":"s1'), true);
    assert.equal(looksLikeTruncatedJson('{"ok":true}'), false);
    assert.equal(looksLikeTruncatedJson('plain prose'), false);

    assert.throws(
      () => extractJson('```json\n{"title":"A","scenes":[{"id":"s1', { finishReason: 'length' }),
      (err) => err?.code === 'JSON_TRUNCATED',
    );
    assert.throws(
      () => extractJson('', { finishReason: 'length' }),
      (err) => err?.code === 'JSON_TRUNCATED',
    );
    assert.throws(
      () => extractJson('plain text without json', { finishReason: 'stop' }),
      (err) => err?.message === 'Không tìm thấy JSON trong câu trả lời' && err?.code === undefined,
    );

    assert.equal(JSON.parse(stitchJsonContinuation('{"title":"DelyAI","text":"1080p 60f', 'ps"}')).text, '1080p 60fps');
    assert.equal(JSON.parse(stitchJsonContinuation('{"cameraPurpose":"Máy hạ góc', 'hạ góc nhìn xuống"}')).cameraPurpose, 'Máy hạ góc nhìn xuống');
    assert.equal(extractJson(stitchJsonContinuation('```json\n{"ok":tr', '<think>cont</think>\n```json\nue}\n```')).ok, true);
    assert.equal(stitchJsonContinuation('{"a":"x"', ',"b":"y"}'), '{"a":"x","b":"y"}');
    const midObjStitched = stitchJsonContinuation(
      '{"holds":[{"start":3.9,"end":4.3',
      '{"pauseIntent":"test"}]}',
    );
    assert.equal(JSON.parse(midObjStitched).holds[0].pauseIntent, 'test');

    assert.equal(stitchCodeContinuation("type('QUY TRÌ", "NH', tx, y);"), "type('QUY TRÌNH', tx, y);");
    assert.equal(stitchCodeContinuation("type('QUY TRÌ", "QUY TRÌNH', tx, y);"), "type('QUY TRÌNH', tx, y);");
    const stitchedCode = extractCode(
      stitchCodeContinuation(
        "```js\nfunction s3(t) {\n  return type('QUY TRÌ",
        "<think>tiep</think>\n```js\nQUY TRÌNH', 10, 20);\n}\n```",
      ),
    );
    assert.equal(stitchedCode, "function s3(t) {\n  return type('QUY TRÌNH', 10, 20);\n}");
    console.log('✔ Parsers: extractJson, extractCode, parseProposal, extractVisionJson, parseCritique handle <think>, relaxed JSON & truncation/stitching');
  }

  console.log('LLM Universal Compatibility selftest PASS');
} finally {
  server.closeAllConnections();
  await new Promise((ok) => server.close(ok));
}
