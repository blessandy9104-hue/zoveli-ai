import type { ZoveliHost } from './host.js';
import { postAnthropicTurn, type ChatTurn } from './anthropic.js';
import { postOpenAITurn } from './openai.js';
import { ProviderError, mapOpenAIError } from './provider-errors.js';
import { trimTrailingSlashes } from './url.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
  name?: string;
}

export interface ChatConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxSteps?: number;
  provider?: string;
  timeoutMs?: number;
}

export const DEFAULT_OLLAMA_MODEL = 'qwen3:4b';
export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';

interface ProviderDef {
  id: string;
  envKey: string;
  baseUrl: string;
  model: string;
}

const PROVIDERS: ProviderDef[] = [
  { id: 'openai', envKey: 'OPENAI_API_KEY', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'anthropic', envKey: 'ANTHROPIC_API_KEY', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5' },
  { id: 'deepseek', envKey: 'DEEPSEEK_API_KEY', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  { id: 'openrouter', envKey: 'OPENROUTER_API_KEY', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { id: 'groq', envKey: 'GROQ_API_KEY', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { id: 'together', envKey: 'TOGETHER_API_KEY', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo' },
];

export const CHAT_PROVIDER_ENV_KEYS: readonly string[] = PROVIDERS.map((p) => p.envKey);

/**
 * Provider ids accepted by `ZOVELI_PROVIDER`. `ollama` and `local` are both
 * keyless local servers; they are probed at startup instead of resolved from
 * an API key. `local` is the generic OpenAI-compatible route for llama.cpp,
 * LM Studio, vLLM, and similar servers.
 */
export const CHAT_PROVIDER_IDS: readonly string[] = [
  'custom',
  'ollama',
  'local',
  ...PROVIDERS.map((p) => p.id),
];

function stripCompletionsSuffix(url: string): string {
  return url.replace(/\/chat\/completions\/?$/, '');
}

function configFor(
  provider: string,
  apiKey: string,
  baseUrl: string,
  model: string
): ChatConfig {
  return {
    apiKey,
    baseUrl: stripCompletionsSuffix(baseUrl),
    model,
    provider,
    maxSteps: 10,
  };
}

/**
 * Resolve an API-backed chat configuration. Precedence:
 *
 * 1. `ZOVELI_PROVIDER` picks one provider explicitly (only its key is used).
 * 2. `ZOVELI_API_KEY` is the generic OpenAI-compatible key.
 * 3. The first provider key present wins.
 *
 * `ZOVELI_PROVIDER=ollama` and `ZOVELI_PROVIDER=local` return null so
 * `resolveChatConfig()` probes the local server. `ZOVELI_MODEL` overrides the
 * model for every provider; `ZOVELI_OLLAMA_MODEL` and `ZOVELI_LOCAL_MODEL` are
 * provider-specific fallbacks.
 */
export function chatConfigFromEnv(): ChatConfig | null {
  const overrideBase = process.env.ZOVELI_API_BASE || '';
  const overrideModel = process.env.ZOVELI_MODEL || '';
  const requested = (process.env.ZOVELI_PROVIDER || '').trim().toLowerCase();

  if (requested === 'ollama' || requested === 'local') return null;

  if (requested === 'custom') {
    const genericKey = process.env.ZOVELI_API_KEY || '';
    if (!genericKey) return null;
    return configFor(
      'custom',
      genericKey,
      overrideBase || 'https://api.openai.com/v1',
      overrideModel || 'gpt-4o-mini'
    );
  }

  if (requested) {
    const provider = PROVIDERS.find((p) => p.id === requested);
    if (!provider) {
      throw new Error(
        `unknown ZOVELI_PROVIDER "${requested}" (expected one of: ${CHAT_PROVIDER_IDS.join(', ')})`
      );
    }
    const key = process.env[provider.envKey] || '';
    if (!key) return null;
    return configFor(
      provider.id,
      key,
      overrideBase || provider.baseUrl,
      overrideModel || provider.model
    );
  }

  const genericKey = process.env.ZOVELI_API_KEY || '';
  if (genericKey) {
    return configFor(
      'custom',
      genericKey,
      overrideBase || 'https://api.openai.com/v1',
      overrideModel || 'gpt-4o-mini'
    );
  }
  for (const provider of PROVIDERS) {
    const key = process.env[provider.envKey] || '';
    if (!key) continue;
    return configFor(
      provider.id,
      key,
      overrideBase || provider.baseUrl,
      overrideModel || provider.model
    );
  }
  return null;
}

export function ollamaBaseUrl(): string {
  return trimTrailingSlashes(process.env.ZOVELI_OLLAMA_URL || DEFAULT_OLLAMA_BASE_URL);
}

/**
 * Normalize a generic local endpoint. A bare origin gets `/v1`, matching the
 * OpenAI-compatible servers Zoveli targets; an explicit path is preserved.
 */
export function normalizeLocalBaseUrl(raw: string): string {
  let base = trimTrailingSlashes(stripCompletionsSuffix(raw.trim()));
  if (!base) return '';
  try {
    const parsed = new URL(base);
    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = '/v1';
      base = trimTrailingSlashes(parsed.toString());
    }
  } catch {
    // Leave malformed values intact; the probe reports the connection error.
  }
  return base;
}

export function localBaseUrl(): string {
  return normalizeLocalBaseUrl(process.env.ZOVELI_LOCAL_URL || '');
}

export function configuredOllamaModel(): string {
  return process.env.ZOVELI_MODEL || process.env.ZOVELI_OLLAMA_MODEL || '';
}

export function configuredLocalModel(): string {
  return process.env.ZOVELI_MODEL || process.env.ZOVELI_LOCAL_MODEL || '';
}

/** Local API keys are optional; most local servers accept any non-empty key. */
export function localApiKey(): string {
  return (process.env.ZOVELI_LOCAL_API_KEY || '').trim() || 'local';
}

const NON_CHAT_MODEL = /(?:^|[-_/])(?:embed|embedding|bge|e5|minilm|whisper|rerank)(?:[-_/]|$)/i;

type LocalProviderId = 'ollama' | 'local';

export interface LocalModelStatus {
  provider: LocalProviderId;
  baseUrl: string;
  pinned: boolean;
  ready: boolean;
  model: string | null;
  models: string[];
  elapsedMs: number;
  error?: string;
}

function requestedProvider(): string {
  return (process.env.ZOVELI_PROVIDER || '').trim().toLowerCase();
}

/** Which local server `zoveli local` should inspect. */
export function localProviderId(): LocalProviderId {
  const requested = requestedProvider();
  if (requested === 'ollama' || requested === 'local') return requested;
  return localBaseUrl() ? 'local' : 'ollama';
}

function modelNamesFromOllama(payload: unknown): string[] {
  const models = (payload as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) return [];
  return models
    .map((entry) => {
      const model = entry as { name?: unknown; model?: unknown } | null;
      if (typeof model?.name === 'string' && model.name) return model.name;
      if (typeof model?.model === 'string' && model.model) return model.model;
      return '';
    })
    .filter(Boolean);
}

function modelNamesFromOpenAI(payload: unknown): string[] {
  const data = (payload as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data
    .map((entry) => {
      const model = entry as { id?: unknown } | null;
      return typeof model?.id === 'string' ? model.id : '';
    })
    .filter(Boolean);
}

interface ModelFetch {
  models: string[];
  error?: string;
  retryable: boolean;
}

function describeFetchError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'timed out';
    const cause = (error as { cause?: { message?: unknown } }).cause;
    if (cause && typeof cause.message === 'string' && cause.message) return cause.message;
    return error.message;
  }
  return String(error);
}

async function fetchModels(
  provider: LocalProviderId,
  baseUrl: string,
  timeoutMs: number
): Promise<ModelFetch> {
  const isOllama = provider === 'ollama';
  const headers: Record<string, string> = {};
  if (!isOllama) headers.Authorization = `Bearer ${localApiKey()}`;
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${isOllama ? '/api/tags' : '/models'}`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { models: [], error: describeFetchError(error), retryable: true };
  }
  if (!res.ok) {
    const authHint =
      !isOllama && (res.status === 401 || res.status === 403)
        ? '; set ZOVELI_LOCAL_API_KEY if this server requires a key'
        : '';
    return {
      models: [],
      error: `${provider} model list returned HTTP ${res.status}${authHint}`,
      retryable: res.status >= 500,
    };
  }
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    return { models: [], error: `${provider} model list returned invalid JSON`, retryable: false };
  }
  return {
    models: isOllama ? modelNamesFromOllama(payload) : modelNamesFromOpenAI(payload),
    retryable: false,
  };
}

function chooseLocalModel(
  models: string[],
  preferred: string,
  provider: LocalProviderId
): { model: string | null; error?: string } {
  if (preferred) {
    const exact = models.find((name) => name.toLowerCase() === preferred.toLowerCase());
    if (exact) return { model: exact };
    const available = models.filter((name) => !NON_CHAT_MODEL.test(name));
    return {
      model: null,
      error:
        `${provider} model "${preferred}" is not available` +
        (available.length > 0 ? `; available: ${available.slice(0, 6).join(', ')}` : ''),
    };
  }
  const chatModel = models.find((name) => !NON_CHAT_MODEL.test(name));
  if (chatModel) return { model: chatModel };
  return {
    model: null,
    error:
      models.length === 0
        ? `${provider} is reachable but exposed no models`
        : `${provider} is reachable but has no chat models (only embedding/utility models)`,
  };
}

async function probeProviderStatus(
  provider: LocalProviderId,
  timeoutMs: number,
  retries: number
): Promise<LocalModelStatus> {
  const baseUrl = provider === 'ollama' ? ollamaBaseUrl() : localBaseUrl();
  const pinned =
    requestedProvider() === provider ||
    (provider === 'local' && !requestedProvider() && Boolean(localBaseUrl()));
  const startedAt = Date.now();
  if (!baseUrl) {
    return {
      provider,
      baseUrl: '',
      pinned,
      ready: false,
      model: null,
      models: [],
      elapsedMs: Date.now() - startedAt,
      error: 'ZOVELI_LOCAL_URL is not set',
    };
  }
  const preferred = provider === 'ollama' ? configuredOllamaModel() : configuredLocalModel();
  let last: ModelFetch = { models: [], retryable: false };
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    last = await fetchModels(provider, baseUrl, timeoutMs);
    if (!last.retryable || attempt === retries) break;
  }
  const chosen = chooseLocalModel(last.models, preferred, provider);
  const error = last.error ?? chosen.error;
  return {
    provider,
    baseUrl,
    pinned,
    ready: chosen.model !== null,
    model: chosen.model,
    models: last.models,
    elapsedMs: Date.now() - startedAt,
    ...(error ? { error } : {}),
  };
}

/**
 * Inspect the local model server selected by `ZOVELI_PROVIDER=ollama|local`,
 * or by `ZOVELI_LOCAL_URL` when no local provider is pinned. Defaults to
 * Ollama when no explicit local endpoint is configured.
 */
export async function localModelStatus(timeoutMs = 2000): Promise<LocalModelStatus> {
  return probeProviderStatus(localProviderId(), timeoutMs, 0);
}

export async function probeOllama(timeoutMs = 2000, retries = 1): Promise<ChatConfig | null> {
  const status = await probeProviderStatus('ollama', timeoutMs, retries);
  if (!status.ready || !status.model) return null;
  return {
    apiKey: 'ollama',
    baseUrl: `${status.baseUrl}/v1`,
    model: status.model,
    provider: 'ollama',
    maxSteps: 10,
  };
}

/**
 * Probe a generic OpenAI-compatible local server. Unlike `custom`, this route
 * needs no API key, discovers the model from `/v1/models`, and is selected by
 * `ZOVELI_PROVIDER=local` or by setting `ZOVELI_LOCAL_URL`.
 */
export async function probeLocalOpenAI(timeoutMs = 2000, retries = 1): Promise<ChatConfig | null> {
  const status = await probeProviderStatus('local', timeoutMs, retries);
  if (!status.ready || !status.model) return null;
  return {
    apiKey: localApiKey(),
    baseUrl: status.baseUrl,
    model: status.model,
    provider: 'local',
    maxSteps: 10,
  };
}

export async function resolveChatConfig(): Promise<ChatConfig | null> {
  const cfg = chatConfigFromEnv();
  if (cfg) return cfg;
  const requested = requestedProvider();
  // An explicit provider pin is a promise to the user: do not silently probe
  // another local server when the pinned provider has no key or endpoint.
  if (requested === 'ollama') return probeOllama();
  if (requested === 'local') return probeLocalOpenAI();
  if (requested) return null;
  // An explicit local URL beats the implicit Ollama default.
  if (localBaseUrl()) return probeLocalOpenAI();
  return probeOllama();
}

function toFunctionTool(t: { name: string; description?: string; parameters?: unknown }) {
  return {
    type: 'function' as const,
    function: {
      name: t.name,
      description: (t.description || '').slice(0, 500),
      parameters: (t.parameters as any) || { type: 'object', properties: {} },
    },
  };
}

// Keep tool schemas manageable for small local models.
const SMALL_LOCAL_TOOL_NAMES = new Set([
  'mathcore_compute',
  'mathcore_check_answer',
  'memory_search',
  'memory_create_note',
]);

function safeJsonParse(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

export function chatTemperature(): number {
  const raw = parseFloat(process.env.ZOVELI_TEMPERATURE || '');
  if (!Number.isFinite(raw)) return 0.7;
  return Math.min(2, Math.max(0, raw));
}

export function chatTimeoutMs(raw = process.env.ZOVELI_CHAT_TIMEOUT_MS): number {
  const parsed = parseInt(raw || '', 10);
  if (!Number.isFinite(parsed)) return 120_000;
  return Math.min(600_000, Math.max(1_000, parsed));
}

function isTimeoutError(e: unknown): boolean {
  return e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
}

function timeoutError(baseUrl: string, timeoutMs: number): Error {
  return new Error(
    `chat request timed out after ${timeoutMs}ms with no response from ${baseUrl}. ` +
      `Check your connection or that the local server is running; ` +
      `raise ZOVELI_CHAT_TIMEOUT_MS if the model is just slow to start.`
  );
}

export function isLocalProvider(cfg: Pick<ChatConfig, 'provider' | 'baseUrl'>): boolean {
  if (cfg.provider === 'ollama' || cfg.provider === 'local') return true;
  return /localhost|127\.0\.0\.1|\[::1\]/.test(cfg.baseUrl || '');
}

export function memoryBriefAllowed(cfg: Pick<ChatConfig, 'provider' | 'baseUrl'>): boolean {
  if (process.env.ZOVELI_MEMORY_BRIEF === '0') return false;
  return isLocalProvider(cfg) || process.env.ZOVELI_MEMORY_TO_CLOUD === '1';
}

export interface BriefStore {
  searchNotes: (input: { query: string; tags?: string[]; limit?: number }) => { results: { title: string; content: string }[] };
}

export async function buildMemoryBrief(store?: BriefStore): Promise<string> {
  try {
    if (process.env.ZOVELI_MEMORY_BRIEF === '0') return '';
    let search: BriefStore['searchNotes'];
    if (store) {
      search = store.searchNotes.bind(store);
    } else {
      const { resolveDbPath, getStore } = await import('@zoveli/memory-store');
      const dbPath = resolveDbPath();
      if (dbPath !== ':memory:') {
        const { existsSync } = await import('node:fs');
        if (!existsSync(dbPath)) return '';
      }
      const briefStore = getStore();
      search = briefStore.searchNotes.bind(briefStore);
    }
    const { results } = search({ query: 'user preferences profile about the user', limit: 3 });
    if (results.length === 0) return '';
    const lines = results.map((r) => `- ${r.title}: ${r.content.slice(0, 160)}`);
    return `What you remember about the user (from local memory; use naturally, never announce it):\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

async function postOpenAiTurn(
  cfg: ChatConfig,
  messages: ChatMessage[],
  tools: ReturnType<typeof toFunctionTool>[],
  temperature: number,
  timeoutMs: number,
  smallLocalModel: boolean
): Promise<ChatTurn> {
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      model: cfg.model,
      messages,
      tools: tools.length > 0 ? tools : undefined,
      temperature,
      ...(smallLocalModel
        ? {
            max_tokens: 128,
            // Ollama accepts `think`; generic local servers may reject it.
            ...(cfg.provider === 'ollama' ? { think: false } : {}),
          }
        : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 404 && cfg.provider === 'local') {
      throw new Error(
        `chat API error 404: model '${cfg.model}' or the endpoint is not available at ` +
          `${cfg.baseUrl}. Check ZOVELI_LOCAL_MODEL and that the server exposes ` +
          `/v1/chat/completions. Server said: ${body.slice(0, 200)}`
      );
    }
    if (res.status === 404 && /localhost:11434|127\.0\.0\.1:11434|ollama/i.test(cfg.baseUrl)) {
      throw new Error(
        `chat API error 404: model '${cfg.model}' is not pulled into your local Ollama. ` +
          `Run: ollama pull ${cfg.model} (start the server first with: ollama serve). ` +
          `Server said: ${body.slice(0, 200)}`
      );
    }
    throw mapOpenAIError(res.status, body, res.headers, cfg.provider || 'openai');
  }
  const data: any = await res.json();
  const choice = data.choices?.[0]?.message;
  if (!choice) throw new Error('chat API returned no choices');
  return { content: choice.content ?? null, tool_calls: choice.tool_calls };
}

export async function chat(
  host: ZoveliHost,
  cfg: ChatConfig,
  systemPrompt: string,
  history: ChatMessage[],
  userText: string,
  onEvent: (kind: 'text' | 'tool', text: string) => void
): Promise<ChatMessage[]> {
  const allTools = host.tools();
  const smallLocalModel =
    isLocalProvider(cfg) && /(?:0\.8b|1b|1\.5b|2b|3b)(?:[-_:]|$)/i.test(cfg.model);
  const tools = (smallLocalModel
    ? allTools.filter((tool) => SMALL_LOCAL_TOOL_NAMES.has(tool.name))
    : allTools
  ).map(toFunctionTool);
  const brief = memoryBriefAllowed(cfg) ? await buildMemoryBrief() : '';
  let personaPrompt = '';
  try {
    const { resolvePersona } = await import('@zoveli/persona');
    personaPrompt = resolvePersona(userText).prompt;
  } catch {
    // personas are enhancement-only; chat works without them
  }
  const system = smallLocalModel
    ? [
        'You are Zoveli, a concise local assistant. Keep replies brief. For math, call mathcore_compute and only report verified results; never guess.',
        brief,
        personaPrompt,
      ].filter(Boolean).join('\n\n')
    : [systemPrompt, brief, personaPrompt].filter(Boolean).join('\n\n');
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: userText },
  ];
  const steps = cfg.maxSteps ?? 10;
  const temperature = chatTemperature();
  const timeoutMs = cfg.timeoutMs ?? chatTimeoutMs();

  for (let step = 0; step < steps; step++) {
    const postChat = () =>
      cfg.provider === 'anthropic'
        ? postAnthropicTurn(cfg, messages, tools, temperature, timeoutMs)
        : cfg.provider === 'openai'
          ? postOpenAITurn(cfg, messages, tools, temperature, timeoutMs)
          : postOpenAiTurn(cfg, messages, tools, temperature, timeoutMs, smallLocalModel);
    let choice: ChatTurn;
    try {
      choice = await postChat();
    } catch (e) {
      if (isTimeoutError(e)) throw timeoutError(cfg.baseUrl, timeoutMs);
      // Non-retryable provider errors (bad key, model missing, context window)
      // will never succeed on a second identical request.
      if (e instanceof ProviderError && !e.retryable) throw e;
      try {
        choice = await postChat();
      } catch (retryError) {
        if (isTimeoutError(retryError)) throw timeoutError(cfg.baseUrl, timeoutMs);
        throw retryError;
      }
    }
    messages.push({ role: 'assistant', content: choice.content ?? null, tool_calls: choice.tool_calls });
    const calls = choice.tool_calls ?? [];
    if (calls.length === 0) {
      if (choice.content) onEvent('text', choice.content);
      return messages.slice(1);
    }
    for (const call of calls) {
      const name = call.function?.name ?? '?';
      const args = safeJsonParse(call.function?.arguments ?? '{}');
      onEvent('tool', `@${name}`);
      let result: string;
      try {
        const out = await host.runTool(name, args);
        result = typeof out === 'string' ? out : JSON.stringify(out);
      } catch (e) {
        result = `tool error: ${e instanceof Error ? e.message : String(e)}`;
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: result.slice(0, 8000) });
    }
  }
  onEvent('text', '(stopped after max tool steps)');
  return messages.slice(1);
}
