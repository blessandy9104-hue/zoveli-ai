import { assertPlugins, type ZoveliContext, type ZoveliPlugin, type Tool } from '@deepseek-ai/dsh-core';
import { checkToolCall, defaultPolicy } from '@zoveli/guard';
import { redactSecrets } from '@zoveli/secscan';
import { APPROVAL_ARG, approvalRuleFor, approvalScope, stripApprovalArg } from '@zoveli/soul';
import {
  StructuredLogSink,
  resolveStructuredLog,
  type StructuredLogStats,
} from './structured-log.js';

export interface HostTool extends Tool {
  plugin: string;
}

export interface ToolCallTrace {
  at: string;
  tool: string;
  registration: string;
  durationMs: number;
  ok: boolean;
  error?: string;
}

export interface ToolCallStats {
  calls: number;
  failures: number;
  totalMs: number;
  lastError: string | null;
  recent: ToolCallTrace[];
}

const MAX_TRACE_ENTRIES = 200;

function redactErrorMessage(error: unknown): string {
  try {
    const raw =
      error === undefined
        ? 'unknown error (undefined thrown)'
        : error instanceof Error
          ? error.message
          : String(error);
    return redactSecrets(raw);
  } catch {
    return '[unavailable error text]';
  }
}

export interface HostOptions {
  /** Inject a sink for tests; `undefined` reads ZOVELI_TRACE_LOG from env. */
  eventLog?: StructuredLogSink | null;
}

interface AgentLike {
  inject: (msg: { type: string; content: string }) => void;
  systemSections: string[];
}

/**
 * Minimal real host for Zoveli plugins. It implements just enough of the
 * plugin context (register/provide/on/emit) to boot the tool-bearing
 * plugins, collect their tools, and dispatch calls. It is NOT a Cordis
 * runtime — see docs/adr/001 for the full-host roadmap.
 */
export class ZoveliHost {
  private registrations = new Map<string, any[]>();
  private provided = new Map<string, any>();
  private handlers = new Map<string, Function[]>();
  readonly systemSections: string[] = [];
  // Cached tool list + name map. Registrations are append-only during
  // mount; any register() call invalidates the cache. Tools are static
  // post-boot, so /health, /api/tools and every chat turn reuse it
  // instead of rebuilding + sorting ~65 tools per call.
  private toolsCache: HostTool[] | null = null;
  private toolMap = new Map<string, HostTool>();
  private trace: ToolCallTrace[] = [];
  private callCount = 0;
  private failureCount = 0;
  private totalMs = 0;
  private lastError: string | null = null;
  private eventLog: StructuredLogSink | null;

  readonly ctx: ZoveliContext;

  constructor(options: HostOptions = {}) {
    this.eventLog =
      options.eventLog === undefined
        ? (() => {
            const config = resolveStructuredLog();
            return config ? new StructuredLogSink(config) : null;
          })()
        : options.eventLog;
    this.ctx = {
      register: (key: string, value?: any) => {
        const arr = this.registrations.get(key) ?? [];
        arr.push(value);
        this.registrations.set(key, arr);
        // Tools derive from registrations — invalidate the cached list.
        this.toolsCache = null;
        return value;
      },
      provide: (key: string, value?: any) => {
        this.provided.set(key, value);
        return value;
      },
      on: (event: string, handler: (...args: any[]) => any) => {
        const arr = this.handlers.get(event) ?? [];
        arr.push(handler);
        this.handlers.set(event, arr);
        return handler;
      },
      emit: (event: string, ...args: any[]) => {
        const results: any[] = [];
        for (const h of this.handlers.get(event) ?? []) {
          results.push(h(...args));
        }
        return results;
      },
      get: (key: string) => {
        // Provided services come first (Cordis semantics); registrations are
        // the back-compat fallback for config-style keys.
        if (this.provided.has(key)) return this.provided.get(key);
        const arr = this.registrations.get(key);
        return arr?.[0];
      },
      log: {
        info: (...a: any[]) => console.error('[zoveli]', ...a),
        warn: (...a: any[]) => console.error('[zoveli:warn]', ...a),
        error: (...a: any[]) => console.error('[zoveli:error]', ...a),
        debug: () => {},
      },
      config: {},
      plugins: [],
    };
    this.ctx.provide('tool-inventory', {
      list: () => this.tools(),
    });
    // Plugins that orchestrate other tools (maintenance, scheduling) go through
    // this runner so host enforcement — guard policies and the soul approval
    // gate — still applies to every nested call.
    this.ctx.provide('tool-runner', {
      run: (name: string, args: Record<string, unknown> = {}) => this.runTool(name, args),
      rule: (name: string) => approvalRuleFor(name),
    });
    // Bounded, in-process evidence for the self-efficiency review. Strip the
    // redacted error strings so capability code only sees latency/outcome data.
    this.ctx.provide('host-efficiency', {
      snapshot: () => {
        const stats = this.toolStats(MAX_TRACE_ENTRIES);
        return {
          calls: stats.calls,
          failures: stats.failures,
          totalMs: stats.totalMs,
          recent: stats.recent.map(({ tool, durationMs, ok }) => ({
            tool,
            durationMs,
            ok,
          })),
        };
      },
    });
  }

  /** Mount plugins and fire agent/created so prompt injections apply. */
  mount(plugins: ZoveliPlugin[]): AgentLike {
    // Validate the whole list before setup so one bad plugin cannot leave a
    // half-mounted host. The contract is exported for scaffolders/tests.
    assertPlugins(plugins);
    for (const p of plugins) {
      const result = p.setup(this.ctx);
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        throw new Error(
          `plugin "${p.name}" setup() returned a Promise; plugin setup must be synchronous`
        );
      }
    }
    const agent: AgentLike = {
      systemSections: this.systemSections,
      inject: (msg: { type: string; content: string }) => {
        this.systemSections.push(msg.content);
      },
    };
    for (const h of this.handlers.get('agent/created') ?? []) {
      h(agent);
    }
    return agent;
  }

  /** Every executable tool across all mounted plugins (cached; rebuilt on register). */
  tools(): HostTool[] {
    if (this.toolsCache) return [...this.toolsCache];
    const out: HostTool[] = [];
    const seen = new Set<string>();
    const consider = (plugin: string, value: any) => {
      const items = Array.isArray(value) ? value : [value];
      for (const t of items) {
        if (
          t &&
          typeof t === 'object' &&
          typeof t.name === 'string' &&
          typeof t.execute === 'function' &&
          !seen.has(t.name)
        ) {
          seen.add(t.name);
          out.push({ ...(t as Tool), plugin });
        }
      }
    };
    for (const [key, values] of this.registrations) {
      for (const v of values) consider(key, v);
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    this.toolsCache = out;
    this.toolMap = new Map(out.map((t) => [t.name, t]));
    return [...out];
  }

  getTool(name: string): HostTool {
    const t = this.toolMap.get(name) ?? this.tools().find((x) => x.name === name);
    if (!t) throw new Error(`unknown tool: ${name}`);
    return t;
  }

  async runTool(name: string, args: any = {}): Promise<unknown> {
    const startedAt = Date.now();
    let tool: HostTool | undefined;
    try {
      // Guard enforcement: deny destructive shell commands before dispatch.
      // No guard plugin mounted → allow (back-compat for minimal profiles).
      const policies = this.registrations.get('guard-policies');
      if (policies && policies.length > 0) {
        const verdict = checkToolCall(name, args, defaultPolicy(policies[0]));
        if (!verdict.allowed) throw new Error(verdict.message);
      }
      tool = this.getTool(name);
      // Soul enforcement: a reviewed gated tool requires a live, matching,
      // single-use approval before dispatch. The gate is mandatory: if the
      // soul service is absent, gated tools are refused rather than ungated.
      const rule = approvalRuleFor(name);
      if (rule) {
        const soul = this.ctx.get?.('soul') as
          | {
              approvals?: {
                consume: (id: string, scope?: string) => { ok: boolean; reason: string };
              };
            }
          | undefined;
        if (!soul?.approvals) {
          throw new Error(
            `tool "${name}" ${rule.reason} and requires the soul approval gate, ` +
              'but the soul service is not mounted. Refusing to run.'
          );
        }
        const approvalId = (args as Record<string, unknown> | undefined)?.[APPROVAL_ARG];
        if (typeof approvalId !== 'string' || approvalId.trim() === '') {
          throw new Error(
            `tool "${name}" ${rule.reason} and requires approval. ` +
              'Call soul_approval_request with the tool name and exact args, ' +
              'then retry with "__approval": "<id>" after the person approves.'
          );
        }
        const cleanArgs = stripApprovalArg(args);
        const consumed = soul.approvals.consume(approvalId.trim(), approvalScope(name, cleanArgs));
        if (!consumed.ok) {
          throw new Error(`approval refused for tool "${name}": ${consumed.reason}`);
        }
        args = cleanArgs;
      }
      const result = await tool.execute(args);
      this.recordToolCall(tool, Date.now() - startedAt);
      return result;
    } catch (e) {
      // Rejected and unknown calls are evidence too. They carry no tool
      // registration, so attribute the synthetic trace entry to the host.
      const target = tool ?? {
        name: typeof name === 'string' && name.length > 0 ? name : 'invalid-tool-name',
        plugin: 'host',
      };
      this.recordToolCall(target, Date.now() - startedAt, true, e);
      throw e;
    }
  }

  /** Bounded in-process trace + counters (supports `/trace` and `/health`). */
  toolStats(limit = 20): ToolCallStats {
    return {
      calls: this.callCount,
      failures: this.failureCount,
      totalMs: this.totalMs,
      lastError: this.lastError,
      recent: this.trace.slice(-Math.max(1, limit)),
    };
  }

  /** Opt-in JSONL sink status; null when ZOVELI_TRACE_LOG is unset. */
  logStatus(): StructuredLogStats | null {
    return this.eventLog?.stats() ?? null;
  }

  private recordToolCall(
    tool: Pick<HostTool, 'name' | 'plugin'>,
    durationMs: number,
    failed = false,
    error?: unknown
  ): void {
    const message = failed ? redactErrorMessage(error) : undefined;
    let entry: ToolCallTrace;
    try {
      this.callCount += 1;
      this.totalMs += durationMs;
      if (message !== undefined) {
        this.failureCount += 1;
        this.lastError = message;
      }
      entry = {
        at: new Date().toISOString(),
        tool: tool.name,
        registration: tool.plugin,
        durationMs,
        ok: message === undefined,
      };
      if (message !== undefined) entry.error = message;
      this.trace.push(entry);
      if (this.trace.length > MAX_TRACE_ENTRIES) this.trace.shift();
    } catch (e) {
      // Telemetry must never change the outcome of the tool call itself.
      this.reportInternalError('tool trace update failed', e);
      return;
    }
    const event = { schema: 'zoveli.tool_call.v1', seq: this.callCount, ...entry };
    try {
      this.eventLog?.write(event);
    } catch (e) {
      this.reportInternalError('structured log write failed', e);
    }
    try {
      this.ctx.emit?.('tool/call', event);
    } catch (e) {
      // A listener must never break a tool call; surface it redacted instead.
      this.reportInternalError('tool/call listener failed', e);
    }
    try {
      if (process.env.ZOVELI_TRACE === '1') {
        const outcome = message === undefined ? 'ok' : `error: ${message}`;
        console.error(`[trace] ${tool.name} ${outcome} ${durationMs}ms`);
      }
    } catch {
      // Debug logging is best-effort too.
    }
  }

  private reportInternalError(context: string, error: unknown): void {
    try {
      console.error(`[zoveli] ${context}: ${redactErrorMessage(error)}`);
    } catch {
      // Logging is best-effort; never let it escape into dispatch.
    }
  }
}





