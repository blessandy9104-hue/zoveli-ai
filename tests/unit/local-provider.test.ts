import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  configuredLocalModel,
  isLocalProvider,
  localModelStatus,
  localProviderId,
  normalizeLocalBaseUrl,
  probeLocalOpenAI,
  resolveChatConfig,
} from '../../packages/host/src/chat';
import { chatModelCheck } from '../../packages/diagnostics/src/checks';

const KEYS = [
  'ZOVELI_API_KEY',
  'ZOVELI_API_BASE',
  'ZOVELI_MODEL',
  'ZOVELI_PROVIDER',
  'ZOVELI_LOCAL_URL',
  'ZOVELI_LOCAL_MODEL',
  'ZOVELI_LOCAL_API_KEY',
  'ZOVELI_OLLAMA_URL',
  'ZOVELI_OLLAMA_MODEL',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'DEEPSEEK_API_KEY',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'TOGETHER_API_KEY',
];

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const key of KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key] as string;
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface RecordedRequest {
  url?: string;
  authorization?: string;
}

interface FakeServer {
  baseUrl: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

async function startServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<FakeServer> {
  const requests: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, authorization: req.headers.authorization });
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

describe('generic local endpoint normalization', () => {
  it('adds /v1 to a bare origin and strips a chat-completions suffix', () => {
    expect(normalizeLocalBaseUrl('http://127.0.0.1:1234')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeLocalBaseUrl('http://127.0.0.1:1234/')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeLocalBaseUrl(' http://127.0.0.1:1234/v1/ ')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeLocalBaseUrl('http://127.0.0.1:1234/v1/chat/completions')).toBe(
      'http://127.0.0.1:1234/v1'
    );
  });

  it('preserves explicit non-root paths and empty input', () => {
    expect(normalizeLocalBaseUrl('http://127.0.0.1:8000/api')).toBe('http://127.0.0.1:8000/api');
    expect(normalizeLocalBaseUrl('   ')).toBe('');
  });
});

describe('local provider selection', () => {
  it('defaults to Ollama, and ZOVELI_LOCAL_URL selects the generic provider', () => {
    expect(localProviderId()).toBe('ollama');
    process.env.ZOVELI_LOCAL_URL = 'http://127.0.0.1:1234';
    expect(localProviderId()).toBe('local');
  });

  it('lets an explicit provider pin beat ZOVELI_LOCAL_URL', () => {
    process.env.ZOVELI_LOCAL_URL = 'http://127.0.0.1:1234';
    process.env.ZOVELI_PROVIDER = 'ollama';
    expect(localProviderId()).toBe('ollama');
    process.env.ZOVELI_PROVIDER = 'local';
    expect(localProviderId()).toBe('local');
  });

  it('lets ZOVELI_MODEL override the local-specific model', () => {
    process.env.ZOVELI_LOCAL_MODEL = 'local-small';
    expect(configuredLocalModel()).toBe('local-small');
    process.env.ZOVELI_MODEL = 'global-model';
    expect(configuredLocalModel()).toBe('global-model');
  });
});

describe('local model probing', () => {
  it('discovers an OpenAI-compatible chat model and sends the default local key', async () => {
    const server = await startServer((req, res) => {
      expect(req.url).toBe('/v1/models');
      sendJson(res, 200, {
        data: [{ id: 'nomic-embed-text' }, { id: 'llama-3.2-3b-instruct' }],
      });
    });
    try {
      process.env.ZOVELI_LOCAL_URL = server.baseUrl;
      const status = await localModelStatus(1000);
      expect(status).toMatchObject({
        provider: 'local',
        ready: true,
        model: 'llama-3.2-3b-instruct',
        baseUrl: `${server.baseUrl}/v1`,
      });
      expect(status.models).toEqual(['nomic-embed-text', 'llama-3.2-3b-instruct']);
      expect(server.requests[0]?.authorization).toBe('Bearer local');
    } finally {
      await server.close();
    }
  });

  it('honors ZOVELI_LOCAL_MODEL and explains a missing pinned model', async () => {
    const server = await startServer((_req, res) => {
      sendJson(res, 200, { data: [{ id: 'qwen2.5-7b-instruct' }] });
    });
    try {
      process.env.ZOVELI_LOCAL_URL = server.baseUrl;
      process.env.ZOVELI_LOCAL_MODEL = 'qwen2.5-7b-instruct';
      expect((await localModelStatus(1000)).model).toBe('qwen2.5-7b-instruct');

      process.env.ZOVELI_LOCAL_MODEL = 'missing-model';
      const status = await localModelStatus(1000);
      expect(status.ready).toBe(false);
      expect(status.error).toContain('"missing-model" is not available');
      expect(status.error).toContain('qwen2.5-7b-instruct');
    } finally {
      await server.close();
    }
  });

  it('hints at ZOVELI_LOCAL_API_KEY on an auth failure', async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(401);
      res.end('unauthorized');
    });
    try {
      process.env.ZOVELI_LOCAL_URL = server.baseUrl;
      const status = await localModelStatus(1000);
      expect(status.ready).toBe(false);
      expect(status.error).toContain('HTTP 401');
      expect(status.error).toContain('ZOVELI_LOCAL_API_KEY');
    } finally {
      await server.close();
    }
  });

  it('reports reachable servers that expose only embedding models', async () => {
    const server = await startServer((_req, res) => {
      sendJson(res, 200, { data: [{ id: 'text-embedding-bge-m3' }] });
    });
    try {
      process.env.ZOVELI_LOCAL_URL = server.baseUrl;
      const status = await localModelStatus(1000);
      expect(status.ready).toBe(false);
      expect(status.error).toContain('no chat models');
    } finally {
      await server.close();
    }
  });

  it('retries a 5xx model list once', async () => {
    const server = await startServer((_req, res) => {
      res.writeHead(503);
      res.end('starting');
    });
    try {
      process.env.ZOVELI_LOCAL_URL = server.baseUrl;
      expect(await probeLocalOpenAI(1000, 1)).toBeNull();
      expect(server.requests).toHaveLength(2);
    } finally {
      await server.close();
    }
  });

  it('uses the Ollama tags endpoint when provider=ollama', async () => {
    const server = await startServer((req, res) => {
      expect(req.url).toBe('/api/tags');
      sendJson(res, 200, { models: [{ name: 'qwen3:4b' }] });
    });
    try {
      process.env.ZOVELI_PROVIDER = 'ollama';
      process.env.ZOVELI_OLLAMA_URL = server.baseUrl;
      const status = await localModelStatus(1000);
      expect(status).toMatchObject({ provider: 'ollama', ready: true, model: 'qwen3:4b' });
      expect(server.requests[0]?.authorization).toBeUndefined();
    } finally {
      await server.close();
    }
  });

  it('does not probe anything when ZOVELI_PROVIDER=local has no URL', async () => {
    process.env.ZOVELI_PROVIDER = 'local';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const status = await localModelStatus(1000);
    expect(status.ready).toBe(false);
    expect(status.error).toContain('ZOVELI_LOCAL_URL is not set');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await probeLocalOpenAI(1000, 0)).toBeNull();
  });
});

describe('resolveChatConfig local precedence', () => {
  it('keeps a configured cloud key ahead of ZOVELI_LOCAL_URL', async () => {
    process.env.OPENAI_API_KEY = 'sk-openai';
    process.env.ZOVELI_LOCAL_URL = 'http://127.0.0.1:9';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const cfg = await resolveChatConfig();
    expect(cfg?.provider).toBe('openai');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses an explicit ZOVELI_LOCAL_URL instead of the implicit Ollama default', async () => {
    const server = await startServer((_req, res) => {
      sendJson(res, 200, { data: [{ id: 'local-model' }] });
    });
    try {
      process.env.ZOVELI_LOCAL_URL = server.baseUrl;
      process.env.ZOVELI_OLLAMA_URL = 'http://127.0.0.1:9';
      const cfg = await resolveChatConfig();
      expect(cfg).toMatchObject({
        provider: 'local',
        model: 'local-model',
        baseUrl: `${server.baseUrl}/v1`,
        apiKey: 'local',
      });
    } finally {
      await server.close();
    }
  });

  it('honors ZOVELI_PROVIDER=local even when Ollama would answer', async () => {
    const ollama = await startServer((_req, res) => {
      sendJson(res, 200, { models: [{ name: 'qwen3:4b' }] });
    });
    const local = await startServer((_req, res) => {
      sendJson(res, 200, { data: [{ id: 'local-model' }] });
    });
    try {
      process.env.ZOVELI_PROVIDER = 'local';
      process.env.ZOVELI_OLLAMA_URL = ollama.baseUrl;
      process.env.ZOVELI_LOCAL_URL = local.baseUrl;
      const cfg = await resolveChatConfig();
      expect(cfg?.provider).toBe('local');
      expect(ollama.requests).toHaveLength(0);
      expect(local.requests).toHaveLength(1);
    } finally {
      await ollama.close();
      await local.close();
    }
  });

  it('honors ZOVELI_PROVIDER=ollama even when ZOVELI_LOCAL_URL is set', async () => {
    const ollama = await startServer((_req, res) => {
      sendJson(res, 200, { models: [{ name: 'qwen3:4b' }] });
    });
    const local = await startServer((_req, res) => {
      sendJson(res, 200, { data: [{ id: 'local-model' }] });
    });
    try {
      process.env.ZOVELI_PROVIDER = 'ollama';
      process.env.ZOVELI_OLLAMA_URL = ollama.baseUrl;
      process.env.ZOVELI_LOCAL_URL = local.baseUrl;
      const cfg = await resolveChatConfig();
      expect(cfg?.provider).toBe('ollama');
      expect(local.requests).toHaveLength(0);
    } finally {
      await ollama.close();
      await local.close();
    }
  });
});

describe('chat model health row', () => {
  it('marks a ready local model ok and offline probes info', () => {
    const ready = chatModelCheck({
      ready: true,
      provider: 'local',
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'local-model',
      elapsedMs: 12,
    });
    expect(ready.level).toBe('ok');
    expect(ready.summary).toContain('local model local-model is ready');

    const offline = chatModelCheck(null, { offline: true });
    expect(offline.level).toBe('info');
    expect(offline.summary).toContain('skipped');
  });

  it('warns only when a local provider is pinned', () => {
    const missing = { ready: false, provider: 'local', error: 'connection refused' };
    expect(chatModelCheck(missing).level).toBe('info');
    expect(chatModelCheck(missing, { pinned: true }).level).toBe('warn');
    expect(chatModelCheck({ ready: false, provider: 'ollama', error: 'timed out' }).details).toEqual(
      expect.arrayContaining([expect.stringContaining('ollama pull qwen3:4b')])
    );
  });
});

describe('local provider privacy', () => {
  it('treats the generic local provider as local', () => {
    expect(isLocalProvider({ provider: 'local', baseUrl: 'http://127.0.0.1:1234/v1' })).toBe(true);
    expect(isLocalProvider({ provider: 'local', baseUrl: 'https://example.com/v1' })).toBe(true);
    expect(isLocalProvider({ provider: 'openai', baseUrl: 'https://api.openai.com/v1' })).toBe(false);
  });
});
