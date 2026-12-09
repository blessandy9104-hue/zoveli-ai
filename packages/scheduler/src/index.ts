import { definePlugin } from '@deepseek-ai/dsh-core';
import {
  MAINTENANCE_CADENCES,
  MaintenanceLoop,
  MaintenanceOrchestrator,
  type MaintenanceCadence,
  type MaintenanceLoopStartOptions,
  type MaintenanceToolRunner,
} from './maintenance.js';

interface TaskInput {
  title: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  effortMin?: number;
  energy?: 'low' | 'medium' | 'high';
  deadline?: string;
  tags?: string[];
}

interface ScheduledTask extends TaskInput {
  score: number;
  suggestedBlock: 'deep-work' | 'admin' | 'quick-wins' | 'low-energy';
  reason: string;
}

const PRIORITY_W = { low: 1, medium: 2, high: 3, urgent: 5 } as const;
const ENERGY_W = { low: 1, medium: 2, high: 3 } as const;

export const zoveliScheduler = definePlugin({
  name: 'zoveli-scheduler',
  description:
    'Energy-aware task prioritization, time-blocking, and scheduled read-only maintenance',

  setup(ctx) {
    function schedule(tasks: TaskInput[], now = new Date()): ScheduledTask[] {
      return tasks
        .map((t) => {
          const p = PRIORITY_W[t.priority ?? 'medium'];
          const e = ENERGY_W[t.energy ?? 'medium'];
          const effort = t.effortMin ?? 30;
          let urgency = 0;
          if (t.deadline) {
            const ms = new Date(t.deadline).getTime() - now.getTime();
            const days = ms / 86400000;
            if (days < 0) urgency = 5;
            else if (days < 1) urgency = 4;
            else if (days < 3) urgency = 3;
            else if (days < 7) urgency = 1;
          }
          const score = p * 3 + urgency * 2 + (effort <= 15 ? 1.5 : 0) + e * 0.5;

          let block: ScheduledTask['suggestedBlock'] = 'admin';
          let reason = '';
          if ((t.energy ?? 'medium') === 'high' && effort >= 45) {
            block = 'deep-work'; reason = 'High energy + long effort → 9–11am deep-work block';
          } else if (effort <= 15) {
            block = 'quick-wins'; reason = 'Short task → batch in quick-wins window';
          } else if ((t.energy ?? 'medium') === 'low') {
            block = 'low-energy'; reason = 'Low energy → after-lunch low-energy slot';
          } else {
            block = 'admin'; reason = 'Default communication/admin window';
          }
          return { ...t, score: Math.round(score * 10) / 10, suggestedBlock: block, reason };
        })
        .sort((a, b) => b.score - a.score);
    }

    // The runner is resolved lazily: the host provides it before mounting, and
    // tests can supply a fake. Nested calls still pass through host enforcement.
    const maintenance = new MaintenanceOrchestrator(
      () => ctx.get?.('tool-runner') as MaintenanceToolRunner | undefined
    );
    // The loop is opt-in and host-driven. It never runs a mutating job: it only
    // calls tick(), which skips them and reports them as due.
    const loop = new MaintenanceLoop(() => maintenance.tick());
    const status = () => ({ ...maintenance.status(), loop: loop.status() });

    ctx.provide('scheduler', { schedule });
    ctx.provide('maintenance', {
      status,
      tick: () => maintenance.tick(),
      run: (job: string, approval?: string) => maintenance.run(job, approval),
      schedule: (input: { job: string; enabled?: boolean; cadence?: MaintenanceCadence }) =>
        maintenance.schedule(input),
      jobs: () => maintenance.status().jobs,
      startLoop: (options?: MaintenanceLoopStartOptions) => loop.start(options),
      stopLoop: () => loop.stop(),
      loopStatus: () => loop.status(),
    });

    ctx.register('scheduler-tools', [
      {
        name: 'tasks_schedule',
        description: 'Prioritize tasks with energy-aware time-blocking',
        parameters: {
          type: 'object',
          properties: {
            tasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
                  effortMin: { type: 'number' },
                  energy: { type: 'string', enum: ['low', 'medium', 'high'] },
                  deadline: { type: 'string' },
                  tags: { type: 'array', items: { type: 'string' } },
                },
                required: ['title'],
              },
            },
          },
          required: ['tasks'],
        },
        async execute({ tasks }: { tasks: TaskInput[] }) {
          return { scheduled: schedule(tasks) };
        },
      },
      {
        name: 'maintenance_status',
        description:
          'Show the body, mind, and skin maintenance catalog: cadence, enabled state, due jobs, last outcomes, and automatic loop state. Read-only.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        async execute() {
          return status();
        },
      },
      {
        name: 'maintenance_tick',
        description:
          'Run every due read-only maintenance job and report due mutating jobs without running them. Mutating jobs need maintenance_run with an approval id.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        async execute() {
          return maintenance.tick();
        },
      },
      {
        name: 'maintenance_run',
        description:
          'Run one maintenance job on demand. Read-only jobs run directly. Mutating jobs require "__approval": "<id>" for the underlying gated tool call.',
        parameters: {
          type: 'object',
          properties: {
            job: { type: 'string' },
            __approval: { type: 'string' },
          },
          required: ['job'],
        },
        async execute({ job, __approval }: { job: string; __approval?: string }) {
          return maintenance.run(job, __approval);
        },
      },
      {
        name: 'maintenance_schedule',
        description:
          'Enable, disable, or change the cadence of a maintenance job. Gated: requires approval because it changes what runs automatically.',
        parameters: {
          type: 'object',
          properties: {
            job: { type: 'string' },
            enabled: { type: 'boolean' },
            cadence: { type: 'string', enum: MAINTENANCE_CADENCES },
            __approval: { type: 'string' },
          },
          required: ['job'],
        },
        async execute({
          job,
          enabled,
          cadence,
        }: {
          job: string;
          enabled?: boolean;
          cadence?: MaintenanceCadence;
        }) {
          return maintenance.schedule({ job, enabled, cadence });
        },
      },
    ]);
  },
});

export default zoveliScheduler;
export {
  CADENCE_MS,
  DEFAULT_MAINTENANCE_INTERVAL_MS,
  DEFAULT_MAINTENANCE_JOBS,
  MAINTENANCE_CADENCES,
  MAINTENANCE_DOMAINS,
  MIN_MAINTENANCE_INTERVAL_MS,
  MaintenanceLoop,
  MaintenanceOrchestrator,
} from './maintenance.js';
export type {
  MaintenanceCadence,
  MaintenanceDomain,
  MaintenanceJob,
  MaintenanceJobStatus,
  MaintenanceLoopOptions,
  MaintenanceLoopStartOptions,
  MaintenanceLoopStatus,
  MaintenanceMode,
  MaintenanceOptions,
  MaintenanceOutcome,
  MaintenanceRunReport,
  MaintenanceTickReport,
  MaintenanceToolRule,
  MaintenanceToolRunner,
} from './maintenance.js';
