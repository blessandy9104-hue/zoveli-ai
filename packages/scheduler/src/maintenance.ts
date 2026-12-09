/**
 * Scheduled maintenance across body, mind, and skin.
 *
 * The orchestrator is a clock-injected coordinator, not an always-on daemon.
 * `maintenance_tick` runs the read-only jobs that are due; mutating jobs are
 * never run automatically. A mutating job can only execute through
 * `maintenance_run` with a live `__approval` id for the underlying gated tool,
 * and the host consumes that approval at dispatch as usual.
 *
 * Jobs are in-memory by design. A restart returns to the default catalog and
 * default schedules; nothing here can silently persist a self-change.
 */

export type MaintenanceDomain = 'body' | 'mind' | 'skin';
export type MaintenanceCadence = 'hourly' | 'daily' | 'weekly';
export type MaintenanceMode = 'read-only' | 'mutating';

export interface MaintenanceJob {
  id: string;
  domain: MaintenanceDomain;
  /** Tool invoked through the host tool runner. */
  tool: string;
  args: Record<string, unknown>;
  cadence: MaintenanceCadence;
  /** Whether the job only observes or changes state. */
  mode: MaintenanceMode;
  /** One plain sentence describing the check. */
  summary: string;
  /** Defaults to true. */
  enabled?: boolean;
}

export interface MaintenanceToolRule {
  tool: string;
  kind: string;
  reason: string;
}

/** The subset of the host tool runner maintenance needs. */
export interface MaintenanceToolRunner {
  run: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
  rule?: (name: string) => MaintenanceToolRule | null;
}

export interface MaintenanceOutcome {
  at: string;
  ok: boolean;
  durationMs: number;
  summary: string;
  error?: string;
}

export interface MaintenanceJobStatus {
  id: string;
  domain: MaintenanceDomain;
  tool: string;
  args: Record<string, unknown>;
  cadence: MaintenanceCadence;
  mode: MaintenanceMode;
  summary: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextDueAt: string;
  lastOutcome: MaintenanceOutcome | null;
}

export interface MaintenanceRunReport {
  job: string;
  domain: MaintenanceDomain;
  tool: string;
  mode: MaintenanceMode;
  ok: boolean;
  durationMs: number;
  summary: string;
  result?: unknown;
  error?: string;
}

export interface MaintenanceTickReport {
  at: string;
  ran: MaintenanceRunReport[];
  skipped: { job: string; mode: MaintenanceMode; reason: string }[];
}

/** Default interval for a host-driven maintenance loop. */
export const DEFAULT_MAINTENANCE_INTERVAL_MS = 60_000;
/** The loop refuses intervals below one second. */
export const MIN_MAINTENANCE_INTERVAL_MS = 1_000;

export interface MaintenanceLoopStatus {
  running: boolean;
  intervalMs: number | null;
  inFlight: boolean;
  /** Completed loop invocations. */
  checks: number;
  /** Invocations skipped because the previous one was still running. */
  skipped: number;
  lastCheckAt: string | null;
  lastCheckOk: boolean | null;
  lastError: string | null;
}

export interface MaintenanceLoopStartOptions {
  intervalMs?: number;
  runImmediately?: boolean;
}

export interface MaintenanceLoopOptions {
  /** Injected clock for status timestamps; defaults to `Date.now`. */
  now?: () => number;
  /** Run one check as soon as the loop starts. Defaults to true. */
  runImmediately?: boolean;
  /** Injected timer, mostly for tests. */
  setInterval?: (callback: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  onError?: (error: unknown) => void;
}

export const MAINTENANCE_DOMAINS: Readonly<Record<MaintenanceDomain, string>> = {
  body: 'Machine and runtime resources: memory, disk, CPU, and overall runtime health.',
  mind: 'Memory and knowledge: note index, knowledge graph, and note hygiene.',
  skin: 'Boundary and security: exposed secrets, capability surface, and policy.',
};

export const CADENCE_MS: Readonly<Record<MaintenanceCadence, number>> = {
  hourly: 60 * 60 * 1_000,
  daily: 24 * 60 * 60 * 1_000,
  weekly: 7 * 24 * 60 * 60 * 1_000,
};

export const MAINTENANCE_CADENCES = Object.keys(CADENCE_MS) as MaintenanceCadence[];

/**
 * Default catalog. Every default job is read-only. A mutating job must be
 * added programmatically and is disabled from automatic execution until a
 * person approves its underlying tool call.
 */
export const DEFAULT_MAINTENANCE_JOBS: readonly MaintenanceJob[] = [
  {
    id: 'body-budget',
    domain: 'body',
    tool: 'sysinfo_check',
    args: {},
    cadence: 'hourly',
    mode: 'read-only',
    summary: 'Check memory, disk, and CPU budgets before heavier work.',
  },
  {
    id: 'body-health',
    domain: 'body',
    tool: 'health_report',
    args: {},
    cadence: 'daily',
    mode: 'read-only',
    summary: 'Collect a one-shot runtime health report.',
  },
  {
    id: 'mind-index',
    domain: 'mind',
    tool: 'memory_list_tags',
    args: {},
    cadence: 'daily',
    mode: 'read-only',
    summary: 'Review the memory index tags for drift.',
  },
  {
    id: 'mind-graph',
    domain: 'mind',
    tool: 'vault_graph',
    args: {},
    cadence: 'weekly',
    mode: 'read-only',
    summary: 'Check knowledge-graph links, orphans, and hubs.',
  },
  {
    id: 'skin-security',
    domain: 'skin',
    tool: 'security_scan',
    args: { path: '.', maxFiles: 200 },
    cadence: 'daily',
    mode: 'read-only',
    summary: 'Scan the working tree for exposed secrets and risky patterns.',
  },
  {
    id: 'skin-capabilities',
    domain: 'skin',
    tool: 'capability_list',
    args: {},
    cadence: 'weekly',
    mode: 'read-only',
    summary: 'Review the available capability surface.',
  },
];

interface JobState extends MaintenanceJob {
  enabled: boolean;
  lastRunAt: number | null;
  nextDueAt: number;
  lastOutcome: MaintenanceOutcome | null;
}

export interface MaintenanceOptions {
  /** Injected clock; defaults to `Date.now`. */
  now?: () => number;
  /** Catalog override, mostly for tests and embedding. */
  jobs?: readonly MaintenanceJob[];
}

function iso(at: number): string {
  return new Date(at).toISOString();
}

function summarize(value: unknown, limit = 300): string {
  let text: string;
  if (typeof value === 'string') {
    text = value;
  } else {
    try {
      text = JSON.stringify(value ?? null);
    } catch {
      text = String(value);
    }
  }
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

function errorText(error: unknown, limit = 300): string {
  const text = summarize(error instanceof Error ? error.message : String(error), limit);
  return text || 'unknown error';
}

/**
 * In-memory maintenance coordinator with an injected clock. The runner is
 * resolved lazily so the plugin can be mounted before other plugins register
 * their tools.
 */
export class MaintenanceOrchestrator {
  private readonly states = new Map<string, JobState>();
  private readonly now: () => number;
  private readonly runner: () => MaintenanceToolRunner | undefined;
  private lastTickAt: number | null = null;

  constructor(runner: () => MaintenanceToolRunner | undefined, options: MaintenanceOptions = {}) {
    this.runner = runner;
    this.now = options.now ?? (() => Date.now());
    const jobs = options.jobs ?? DEFAULT_MAINTENANCE_JOBS;
    for (const job of jobs) {
      if (!job.id || this.states.has(job.id)) {
        throw new Error(`duplicate or empty maintenance job id: ${job.id || '(empty)'}`);
      }
      if (!(job.cadence in CADENCE_MS)) {
        throw new Error(`maintenance job "${job.id}" has unknown cadence: ${job.cadence}`);
      }
      if (job.mode !== 'read-only' && job.mode !== 'mutating') {
        throw new Error(`maintenance job "${job.id}" has unknown mode: ${job.mode}`);
      }
      this.states.set(job.id, {
        ...job,
        args: { ...job.args },
        enabled: job.enabled ?? true,
        lastRunAt: null,
        nextDueAt: 0,
        lastOutcome: null,
      });
    }
  }

  /** Clock value used for the next scheduling decision. */
  nowMs(): number {
    return this.now();
  }

  status(at = this.now()): {
    at: string;
    lastTickAt: string | null;
    domains: Readonly<Record<MaintenanceDomain, string>>;
    cadences: Readonly<Record<MaintenanceCadence, number>>;
    jobs: MaintenanceJobStatus[];
    due: string[];
  } {
    const jobs = this.view();
    return {
      at: iso(at),
      lastTickAt: this.lastTickAt === null ? null : iso(this.lastTickAt),
      domains: MAINTENANCE_DOMAINS,
      cadences: CADENCE_MS,
      jobs,
      due: jobs.filter((job) => job.enabled && at >= Date.parse(job.nextDueAt)).map((job) => job.id),
    };
  }

  /** Run every due read-only job; report due mutating jobs without running them. */
  async tick(): Promise<MaintenanceTickReport> {
    const now = this.now();
    const ran: MaintenanceRunReport[] = [];
    const skipped: MaintenanceTickReport['skipped'] = [];

    for (const job of this.states.values()) {
      if (!job.enabled) continue;
      if (now < job.nextDueAt) continue;
      if (job.mode === 'mutating') {
        skipped.push({
          job: job.id,
          mode: job.mode,
          reason: 'mutating maintenance requires explicit approval; call maintenance_run with "__approval"',
        });
        continue;
      }
      ran.push(await this.execute(job, job.args));
    }

    this.lastTickAt = now;
    return { at: iso(now), ran, skipped };
  }

  /**
   * Run one job on demand. Mutating jobs require a live approval id for the
   * underlying gated tool; the host validates and consumes it at dispatch.
   */
  async run(jobId: string, approval?: string): Promise<MaintenanceRunReport> {
    const job = this.states.get(jobId);
    if (!job) throw new Error(`unknown maintenance job: ${jobId}`);
    if (!job.enabled) {
      throw new Error(
        `maintenance job "${jobId}" is disabled; enable it with maintenance_schedule (which itself requires approval)`
      );
    }

    const runner = this.requireRunner();
    let args = job.args;

    if (job.mode === 'mutating') {
      const rule = runner.rule?.(job.tool) ?? null;
      if (!rule) {
        throw new Error(
          `maintenance job "${jobId}" is marked mutating but its tool "${job.tool}" is not gated. ` +
            'Refusing to run it automatically; add the tool to the approval registry first.'
        );
      }
      const id = typeof approval === 'string' ? approval.trim() : '';
      if (!id) {
        throw new Error(
          `maintenance job "${jobId}" ${rule.reason} and requires approval. ` +
            `Call soul_approval_request with tool "${job.tool}" and the exact args, ` +
            'then retry maintenance_run with "__approval": "<id>" after the person approves.'
        );
      }
      args = { ...job.args, __approval: id };
    }

    return this.execute(job, args);
  }

  /** Change a job's enabled flag or cadence. The tool that calls this is gated. */
  schedule(input: { job: string; enabled?: boolean; cadence?: MaintenanceCadence }): MaintenanceJobStatus {
    const job = this.states.get(input.job);
    if (!job) throw new Error(`unknown maintenance job: ${input.job}`);
    if (input.enabled === undefined && input.cadence === undefined) {
      throw new Error('maintenance_schedule needs enabled and/or cadence');
    }
    if (input.cadence !== undefined && !(input.cadence in CADENCE_MS)) {
      throw new Error(`unknown maintenance cadence: ${input.cadence}`);
    }
    if (input.enabled !== undefined) job.enabled = Boolean(input.enabled);
    if (input.cadence !== undefined) {
      job.cadence = input.cadence;
      this.recomputeDue(job);
    }
    return this.statusFor(job);
  }

  private requireRunner(): MaintenanceToolRunner {
    const runner = this.runner();
    if (!runner) {
      throw new Error(
        'maintenance requires the host tool runner, but none is mounted. ' +
          'Run maintenance through ZoveliHost (desktop, CLI, or MCP) instead.'
      );
    }
    return runner;
  }

  private async execute(
    job: JobState,
    args: Record<string, unknown>,
    at = this.now()
  ): Promise<MaintenanceRunReport> {
    const runner = this.requireRunner();
    const startedAt = at;
    try {
      const result = await runner.run(job.tool, args);
      const durationMs = Math.max(0, this.now() - startedAt);
      job.lastRunAt = at;
      this.recomputeDue(job);
      job.lastOutcome = {
        at: iso(at),
        ok: true,
        durationMs,
        summary: summarize(result),
      };
      return {
        job: job.id,
        domain: job.domain,
        tool: job.tool,
        mode: job.mode,
        ok: true,
        durationMs,
        summary: job.lastOutcome.summary,
        result,
      };
    } catch (error) {
      const durationMs = Math.max(0, this.now() - startedAt);
      const message = errorText(error);
      job.lastRunAt = at;
      this.recomputeDue(job);
      job.lastOutcome = {
        at: iso(at),
        ok: false,
        durationMs,
        summary: `failed: ${message}`,
        error: message,
      };
      return {
        job: job.id,
        domain: job.domain,
        tool: job.tool,
        mode: job.mode,
        ok: false,
        durationMs,
        summary: job.lastOutcome.summary,
        error: message,
      };
    }
  }

  private recomputeDue(job: JobState): void {
    job.nextDueAt = job.lastRunAt === null ? 0 : job.lastRunAt + CADENCE_MS[job.cadence];
  }

  private statusFor(job: JobState): MaintenanceJobStatus {
    return {
      id: job.id,
      domain: job.domain,
      tool: job.tool,
      args: { ...job.args },
      cadence: job.cadence,
      mode: job.mode,
      summary: job.summary,
      enabled: job.enabled,
      lastRunAt: job.lastRunAt === null ? null : iso(job.lastRunAt),
      nextDueAt: iso(job.nextDueAt),
      lastOutcome: job.lastOutcome,
    };
  }

  private view(): MaintenanceJobStatus[] {
    return [...this.states.values()].map((job) => this.statusFor(job));
  }
}

/**
 * Opt-in timer around `MaintenanceOrchestrator.tick()`. The orchestrator stays
 * timer-free; a host (currently the desktop server) decides whether to start
 * this loop. The loop can only trigger the same read-only tick path, so it
 * cannot run a mutating job or bypass approval.
 */
export class MaintenanceLoop {
  private readonly tick: () => Promise<unknown>;
  private readonly now: () => number;
  private readonly setIntervalFn: (callback: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (handle: unknown) => void;
  private readonly defaultRunImmediately: boolean;
  private readonly onError?: (error: unknown) => void;
  private handle: unknown = null;
  private running = false;
  private inFlight = false;
  private intervalMs: number | null = null;
  private lastCheckAt: number | null = null;
  private lastCheckOk: boolean | null = null;
  private lastError: string | null = null;
  private checks = 0;
  private skipped = 0;

  constructor(tick: () => Promise<unknown>, options: MaintenanceLoopOptions = {}) {
    this.tick = tick;
    this.now = options.now ?? (() => Date.now());
    this.setIntervalFn = options.setInterval ?? ((callback, ms) => setInterval(callback, ms));
    this.clearIntervalFn =
      options.clearInterval ??
      ((handle) => clearInterval(handle as ReturnType<typeof setInterval>));
    this.defaultRunImmediately = options.runImmediately ?? true;
    this.onError = options.onError;
  }

  /** Start the timer. Calling start while running is a no-op. */
  start(options: MaintenanceLoopStartOptions = {}): MaintenanceLoopStatus {
    if (this.running) return this.status();
    const intervalMs = maintenanceLoopInterval(
      options.intervalMs ?? DEFAULT_MAINTENANCE_INTERVAL_MS
    );
    this.intervalMs = intervalMs;
    this.running = true;
    try {
      this.handle = this.setIntervalFn(() => {
        void this.runTick();
      }, intervalMs);
    } catch (error) {
      this.running = false;
      this.intervalMs = null;
      throw error;
    }
    // A host loop should never keep the process alive by itself.
    const unref = (this.handle as { unref?: () => void } | null)?.unref;
    if (typeof unref === 'function') {
      try {
        unref.call(this.handle);
      } catch {
        // An unusual timer handle must not prevent the loop from starting.
      }
    }
    if (options.runImmediately ?? this.defaultRunImmediately) {
      void this.runTick();
    }
    return this.status();
  }

  /** Stop the timer. An in-flight check is allowed to finish. */
  stop(): MaintenanceLoopStatus {
    if (this.handle !== null) {
      this.clearIntervalFn(this.handle);
      this.handle = null;
    }
    this.running = false;
    return this.status();
  }

  status(): MaintenanceLoopStatus {
    return {
      running: this.running,
      intervalMs: this.intervalMs,
      inFlight: this.inFlight,
      checks: this.checks,
      skipped: this.skipped,
      lastCheckAt: this.lastCheckAt === null ? null : iso(this.lastCheckAt),
      lastCheckOk: this.lastCheckOk,
      lastError: this.lastError,
    };
  }

  private async runTick(): Promise<void> {
    if (this.inFlight) {
      this.skipped += 1;
      return;
    }
    this.inFlight = true;
    try {
      await this.tick();
      this.lastCheckOk = true;
      this.lastError = null;
    } catch (error) {
      this.lastCheckOk = false;
      this.lastError = errorText(error, 200);
      try {
        this.onError?.(error);
      } catch {
        // A logging callback must never break the timer.
      }
    } finally {
      this.inFlight = false;
      this.checks += 1;
      this.lastCheckAt = this.now();
    }
  }
}

function maintenanceLoopInterval(intervalMs: number): number {
  if (!Number.isFinite(intervalMs) || intervalMs < MIN_MAINTENANCE_INTERVAL_MS) {
    throw new Error(
      `maintenance loop interval must be at least ${MIN_MAINTENANCE_INTERVAL_MS} ms`
    );
  }
  return Math.floor(intervalMs);
}
