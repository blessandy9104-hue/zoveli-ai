import { localModelStatus, type LocalModelStatus } from '@zoveli/host/chat';
import { chatModelCheck, type HealthCheck } from '@zoveli/diagnostics';
import { parseFlags, type FlagDefinition } from './flags.js';

interface ParsedFlags {
  json: boolean;
  help: boolean;
  timeout?: string;
}

const FLAGS = [
  { key: 'json', tokens: ['--json'] },
  { key: 'help', tokens: ['--help', '-h'] },
  { key: 'timeout', tokens: ['--timeout'], takesValue: true },
] as const satisfies readonly FlagDefinition<keyof ParsedFlags>[];

function usage(): string {
  return `zoveli local model check
  zoveli local [--timeout MS] [--json]

Inspects the keyless local chat server selected by ZOVELI_PROVIDER=ollama|local
or by ZOVELI_LOCAL_URL. Reports the endpoint, the model that would be used, and
whether the server is reachable. Exit code 1 when no local chat model is ready;
the rest of Zoveli still works without one.

Ollama is the default target. Point ZOVELI_LOCAL_URL at any OpenAI-compatible
server (llama.cpp, LM Studio, vLLM, ...) to use that instead.`;
}

function parseTimeout(raw: string | undefined): number {
  if (raw === undefined) return 2000;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || String(parsed) !== raw.trim()) {
    throw new Error('--timeout requires a whole number of milliseconds');
  }
  return Math.min(30_000, Math.max(250, parsed));
}

/** Endpoints can embed credentials (e.g. a reverse proxy userinfo). */
function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      parsed.username = '***';
      parsed.password = '***';
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

function nextStep(status: LocalModelStatus): string {
  if (status.ready) return 'run zoveli (or pnpm start from a checkout)';
  if (status.provider === 'ollama') {
    return 'install Ollama (https://ollama.com), run: ollama pull qwen3:4b, then retry';
  }
  return 'start the server and check ZOVELI_LOCAL_URL / ZOVELI_LOCAL_MODEL';
}

function printStatus(status: LocalModelStatus): void {
  console.log(`zoveli local: ${status.ready ? 'ready' : 'not ready'}`);
  console.log(`provider: ${status.provider}${status.pinned ? ' (pinned)' : ''}`);
  console.log(`endpoint: ${status.baseUrl ? redactUrl(status.baseUrl) : '(not set)'}`);
  if (status.model) console.log(`model: ${status.model}`);
  if (status.models.length > 0) {
    console.log(`available: ${status.models.slice(0, 20).join(', ')}`);
  }
  console.log(`probe: ${status.elapsedMs}ms`);
  if (status.error) console.log(`error: ${status.error}`);
  console.log(`next: ${nextStep(status)}`);
}

/** Shared health row for `zoveli health` and `zoveli doctor`. */
export async function localHealthCheck(
  offline = false,
  timeoutMs = 1200
): Promise<HealthCheck> {
  if (offline) return chatModelCheck(null, { offline: true });
  const status = await localModelStatus(timeoutMs);
  return chatModelCheck(status, { pinned: status.pinned });
}

export async function runLocal(argv: string[]): Promise<number> {
  try {
    const flags = parseFlags<ParsedFlags>(argv, { json: false, help: false }, FLAGS);
    if (flags.help) {
      console.log(usage());
      return 0;
    }
    const status = await localModelStatus(parseTimeout(flags.timeout));
    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            ...status,
            baseUrl: status.baseUrl ? redactUrl(status.baseUrl) : status.baseUrl,
            checkedAt: new Date().toISOString(),
          },
          null,
          2
        )
      );
    } else {
      printStatus(status);
    }
    return status.ready ? 0 : 1;
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
