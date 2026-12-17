/* Provider Vercel AI SDK v7 trỏ vào 9router (endpoint OpenAI-compatible).
   Spec: docs/archive/specs/2026-10-10-ai-sdk-orchestrator-design.md §3.1
   Lưu ý: loadConfig strip() đã bỏ /v1 cuối URL (src/config.mjs) nên phải nối lại /v1. */
import { createOpenAI } from '@ai-sdk/openai';
import { resolveOpenAIBaseUrl } from './config.mjs';
import { createCompatibleFetch } from './llm-compat.mjs';

export const aiProvider = cfg => createOpenAI({
  baseURL: resolveOpenAIBaseUrl(cfg.router.url),
  apiKey: cfg.router.key || 'no-key',
  fetch: createCompatibleFetch(cfg),
});

export const aiModel = (cfg, kind = 'chat', modelOverride = null) => aiProvider(cfg).chat(
  modelOverride || (kind === 'chat' && cfg.router.chatModel ? cfg.router.chatModel : cfg.router.model || 'DELYAI')
);
