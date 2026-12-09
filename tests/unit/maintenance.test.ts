import { describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_MAINTENANCE_JOBS,
  MAINTENANCE_CADENCES,
  MaintenanceLoop,
  MaintenanceOrchestrator,
  type MaintenanceJob,
  type MaintenanceToolRunner,
} from '../../packages/scheduler/src/index';
import { ZoveliHost, gatedRule } from '../../packages/host/src/index';
import { zoveliSoul } from '../../packages/soul/src/index';
import { zoveliDocgen } from '../../packages/docgen/src/index';
import { zoveliScheduler } from '../../packages/scheduler/src/index';
import { createMockContext } from '../setup';

function fakeRunner(
  onRun: (name: string, args?: Record<string, unknown>) => unknown = () => ({ ok: true })
) {
  const calls: { name: string; args: Record<string, unknown> | undefined }[] = [];
  const runner: MaintenanceToolRunner = {
    async run(name, args) {
      calls.push({ name, args });
      return onRun(name, args);
    },
    rule(name) {
      if (name === 'docs_generate') {
        return { tool: name, kind: 'destructive', reason: 'writes generated Markdown files to disk' };
      }
      return null;
    },
  };
  return { calls, runner };
}

describe('maintenance catalog', () => {
  it('covers body, mind, and skin with read-only defaults', () => {
    expect(new Set(DEFAULT_MAINTENANCE_JOBS.map((job) => job.domain))).toEqual(
      new Set(['body', 'mind', 'skin'])
    );
    expect(DEFAULT_MAINTENANCE_JOBS.every((job) => job.mode === 'read-only')).toBe(true);
    expect(new Set(DEFAULT_MAINTENANCE_JOBS.map((job) => job.id)).size).toBe(
      DEFAULT_MAINTENANCE_JOBS.length
    );
    expect(MAINTENANCE_CADENCES).toEqual(['hourly', 'daily', 'weekly']);
    expect(DEFAULT_MAINTENANCE_JOBS.map((job) => job.tool)).toContain('security_scan');
    expect(DEFAULT_MAINTENANCE_JOBS.find((job) => job.id === 'skin-security')?.args).toMatchObject({
      path: '.',
      maxFiles: 200,
    });
  });
});

describe('maintenance orchestrator', () => {
  it('runs due read-only jobs once and respects the injected clock', async () => {
    let now = 10_000_000;
    const { calls, runner } = fakeRunner();
    const orch = new MaintenanceOrchestrator(() => runner, { now: () => now });

    const first = await orch.tick();
    expect(first.ran).toHaveLength(DEFAULT_MAINTENANCE_JOBS.length);
    expect(calls).toHaveLength(DEFAULT_MAINTENANCE_JOBS.length);
    expect(first.ran.every((report) => report.ok)).toBe(true);

    const second = await orch.tick();
    expect(second.ran).toHaveLength(0);

    now += 60 * 60 * 1_000;
    const third = await orch.tick();
    expect(third.ran.map((report) => report.job)).toEqual(['body-budget']);
    expect(calls).toHaveLength(DEFAULT_MAINTENANCE_JOBS.length + 1);

    const status = orch.status(now);
    expect(status.jobs.find((job) => job.id === 'body-budget')?.lastOutcome?.ok).toBe(true);
    expect(status.due).toEqual([]);
  });

  it('skips a due mutating job during tick and never runs it automatically', async () => {
    const job: MaintenanceJob = {
      id: 'docs-write',
      domain: 'mind',
      tool: 'docs_generate',
      args: { path: 'packages' },
      cadence: 'daily',
      mode: 'mutating',
      summary: 'Regenerate package docs.',
    };
    const { calls, runner } = fakeRunner();
    const orch = new MaintenanceOrchestrator(() => runner, { now: () => 50_000, jobs: [job] });

    const tick = await orch.tick();
    expect(tick.ran).toHaveLength(0);
    expect(tick.skipped).toEqual([
      expect.objectContaining({ job: 'docs-write', mode: 'mutating' }),
    ]);
    expect(calls).toHaveLength(0);
  });

  it('requires an approval id for a mutating job and passes it to the gated tool', async () => {
    const job: MaintenanceJob = {
      id: 'docs-write',
      domain: 'mind',
      tool: 'docs_generate',
      args: { path: 'packages' },
      cadence: 'daily',
      mode: 'mutating',
      summary: 'Regenerate package docs.',
    };
    const { calls, runner } = fakeRunner();
    const orch = new MaintenanceOrchestrator(() => runner, { now: () => 50_000, jobs: [job] });

    await expect(orch.run('docs-write')).rejects.toThrow(/requires approval/);
    expect(calls).toHaveLength(0);

    const report = await orch.run('docs-write', 'approval-1');
    expect(report.ok).toBe(true);
    expect(calls[0]).toEqual({
      name: 'docs_generate',
      args: { path: 'packages', __approval: 'approval-1' },
    });
  });

  it('refuses a mutating job whose tool is not gated, even with an id', async () => {
    const job: MaintenanceJob = {
      id: 'tag-write',
      domain: 'mind',
      tool: 'memory_list_tags',
      args: {},
      cadence: 'daily',
      mode: 'mutating',
      summary: 'Pretend to mutate tags.',
    };
    const { calls, runner } = fakeRunner();
    const orch = new MaintenanceOrchestrator(() => runner, { now: () => 50_000, jobs: [job] });

    await expect(orch.run('tag-write', 'approval-1')).rejects.toThrow(/not gated/);
    expect(calls).toHaveLength(0);
  });

  it('lets a person disable or reschedule a job', async () => {
    const { calls, runner } = fakeRunner();
    const orch = new MaintenanceOrchestrator(() => runner, { now: () => 10_000_000 });

    const disabled = orch.schedule({ job: 'body-budget', enabled: false });
    expect(disabled.enabled).toBe(false);

    const tick = await orch.tick();
    expect(tick.ran.map((report) => report.job)).not.toContain('body-budget');
    expect(calls.map((call) => call.name)).not.toContain('sysinfo_check');

    const weekly = orch.schedule({ job: 'body-budget', enabled: true, cadence: 'weekly' });
    expect(weekly.cadence).toBe('weekly');
    expect(() => orch.schedule({ job: 'missing', enabled: true })).toThrow(/unknown maintenance job/);
  });

  it('reports a missing host runner instead of bypassing enforcement', async () => {
    const orch = new MaintenanceOrchestrator(() => undefined, { now: () => 10_000_000 });
    await expect(orch.run('body-budget')).rejects.toThrow(/host tool runner/);
  });
});

describe('maintenance through the real host', () => {
  it('runs a mutating job only after a human approves the underlying tool call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zoveli-maintenance-'));
    const outDir = join(dir, 'generated');
    try {
      writeFileSync(join(dir, 'sample.ts'), 'export const x = 1;\n', 'utf8');
      const args = { path: dir, outDir };
      const job: MaintenanceJob = {
        id: 'docs-write',
        domain: 'mind',
        tool: 'docs_generate',
        args,
        cadence: 'daily',
        mode: 'mutating',
        summary: 'Regenerate docs for the sample directory.',
      };

      const host = new ZoveliHost({ eventLog: null });
      host.mount([zoveliSoul, zoveliDocgen]);
      const orch = new MaintenanceOrchestrator(
        () => ({
          run: (name, callArgs) => host.runTool(name, callArgs),
          rule: (name) => gatedRule(name),
        }),
        { now: () => 5_000, jobs: [job] }
      );

      await expect(orch.run('docs-write')).rejects.toThrow(/requires approval/);
      expect(existsSync(outDir)).toBe(false);

      const request = (await host.runTool('soul_approval_request', {
        kind: 'destructive',
        summary: 'Generate Markdown docs for the sample directory.',
        tool: 'docs_generate',
        args,
      })) as any;
      const soul = host.ctx.get('soul') as any;
      soul.approvals.decide(request.id, 'approved', 'local-user');

      const refused = await orch.run('docs-write', 'not-a-real-id');
      expect(refused.ok).toBe(false);
      expect(refused.error).toMatch(/approval refused/);
      expect(existsSync(outDir)).toBe(false);

      const report = await orch.run('docs-write', request.id);
      expect(report.ok).toBe(true);
      expect(existsSync(join(outDir, 'sample.ts.md'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('gates maintenance_schedule itself and applies the approved change', async () => {
    const host = new ZoveliHost({ eventLog: null });
    host.mount([zoveliSoul, zoveliScheduler]);

    const attempted = { job: 'body-budget', cadence: 'daily' };
    await expect(host.runTool('maintenance_schedule', attempted)).rejects.toThrow(
      /requires approval/
    );

    const request = (await host.runTool('soul_approval_request', {
      kind: 'self-improvement',
      summary: 'Change the body budget maintenance cadence to daily.',
      tool: 'maintenance_schedule',
      args: attempted,
    })) as any;
    const soul = host.ctx.get('soul') as any;
    soul.approvals.decide(request.id, 'approved', 'local-user');

    const changed = (await host.runTool('maintenance_schedule', {
      ...attempted,
      __approval: request.id,
    })) as any;
    expect(changed).toMatchObject({ id: 'body-budget', cadence: 'daily', enabled: true });

    const status = (await host.runTool('maintenance_status', {})) as any;
    expect(status.domains).toMatchObject({ body: expect.any(String), mind: expect.any(String), skin: expect.any(String) });
    expect(status.jobs.find((job: any) => job.id === 'body-budget')?.cadence).toBe('daily');
    expect(status.loop).toMatchObject({ running: false, intervalMs: null });
  });

  it('exposes an opt-in loop on the maintenance service', () => {
    const host = new ZoveliHost({ eventLog: null });
    host.mount([zoveliSoul, zoveliScheduler]);
    const service = host.ctx.get('maintenance') as any;

    const started = service.startLoop({ intervalMs: 1_000, runImmediately: false });
    expect(started).toMatchObject({ running: true, intervalMs: 1_000, inFlight: false });
    expect(service.status().loop).toMatchObject({ running: true, intervalMs: 1_000 });

    service.stopLoop();
    expect(service.status().loop.running).toBe(false);
  });

  it('the scheduler service loop runs the due read-only catalog once', async () => {
    const { calls, runner } = fakeRunner();
    const ctx = createMockContext({
      get: (key: string) => (key === 'tool-runner' ? runner : undefined),
    });
    zoveliScheduler.setup(ctx);
    const service = ctx.provide.mock.calls.find(([key]) => key === 'maintenance')?.[1] as any;

    service.startLoop({ intervalMs: 1_000, runImmediately: true });
    await vi.waitFor(() => expect(service.loopStatus().checks).toBe(1));

    expect(calls.map((call) => call.name).sort()).toEqual(
      DEFAULT_MAINTENANCE_JOBS.map((job) => job.tool).sort()
    );
    expect(service.loopStatus()).toMatchObject({
      running: true,
      inFlight: false,
      lastCheckOk: true,
      lastError: null,
    });
    service.stopLoop();
  });

  it('the loop drives tick and never runs a due mutating job', async () => {
    const read: MaintenanceJob = {
      id: 'read-check',
      domain: 'body',
      tool: 'sysinfo_check',
      args: {},
      cadence: 'hourly',
      mode: 'read-only',
      summary: 'Read-only check.',
    };
    const write: MaintenanceJob = {
      id: 'write-check',
      domain: 'mind',
      tool: 'docs_generate',
      args: {},
      cadence: 'hourly',
      mode: 'mutating',
      summary: 'Mutating check.',
    };
    const { calls, runner } = fakeRunner();
    const orch = new MaintenanceOrchestrator(() => runner, { now: () => 1, jobs: [read, write] });
    const loop = new MaintenanceLoop(() => orch.tick(), {
      now: () => 1,
      setInterval: () => 1,
      clearInterval: () => {},
    });

    loop.start({ intervalMs: 1_000, runImmediately: true });
    await vi.waitFor(() => expect(loop.status().checks).toBe(1));

    expect(calls.map((call) => call.name)).toEqual(['sysinfo_check']);
    expect(orch.status(1).due).toContain('write-check');
    expect(loop.status()).toMatchObject({ lastCheckOk: true, inFlight: false });
    loop.stop();
  });
});
