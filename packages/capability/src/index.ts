import { definePlugin } from '@deepseek-ai/dsh-core';
import { CapabilityScanner } from './scanner';
import { CapabilityRegistry } from './registry';
import { CapabilityAdaptation } from './adaptation';
import {
  reviewEfficiency,
  type EfficiencyOptions,
  type EfficiencySnapshot,
} from './efficiency';
import {
  buildSelfModel,
  renderSelfModel,
  type SelfModelSnapshot,
} from './self-model';

export const zoveliCapability = definePlugin({
  name: 'zoveli-capability',
  description: 'Zoveli capability awareness - Dynamic discovery, introspection, and adaptation',

  setup(ctx) {
    const scanner = new CapabilityScanner(ctx);
    const registry = new CapabilityRegistry(ctx);
    const adaptation = new CapabilityAdaptation(ctx, scanner, registry);
    // Scans feed the registry: without this, capability_check/list (and any
    // consumer of the provided API) never see what capability_scan found.
    const runScan = async (options: { deep?: boolean; forceRefresh?: boolean } = {}) => {
      const caps = await scanner.scanAll(options);
      for (const cap of caps) registry.register(cap);
      return caps;
    };
    // The host owns the bounded in-memory tool trace. A missing or broken
    // service returns null so the review reports `unavailable` instead of
    // pretending it observed zero calls.
    const efficiencySnapshot = (): EfficiencySnapshot | null => {
      try {
        return ctx.get?.('host-efficiency')?.snapshot?.() ?? null;
      } catch {
        return null;
      }
    };

    ctx.provide('capability', {
      scanner,
      registry,
      adaptation,
      scan: () => runScan(),
      getCapabilities: () => registry.getAll(),
      getCapability: (name: string) => registry.get(name),
      can: (capability: string) => registry.has(capability),
      adapt: (task: any) => adaptation.adapt(task),
      reviewEfficiency: (
        snapshot?: EfficiencySnapshot,
        options?: EfficiencyOptions
      ) => reviewEfficiency(snapshot ?? efficiencySnapshot(), options),
    });

    // Read-only self-description over live services. It deliberately has no
    // write path and never claims consciousness, sentience, or AGI.
    ctx.provide('self-model', {
      build: () => buildSelfModel(ctx),
      render: (snapshot?: SelfModelSnapshot) =>
        renderSelfModel(snapshot ?? buildSelfModel(ctx)),
    });

    ctx.register('capability-config', {
      autoScan: true,
      scanInterval: 300000,
      deepScan: true,
      includeHidden: false,
      categories: [
        'computation', 'memory', 'tools', 'agents', 'workflows',
        'communication', 'perception', 'action', 'reasoning', 'learning'
      ]
    });

    ctx.register('capability-tools', [
      {
        name: 'efficiency_review',
        description: 'Review bounded in-memory tool-call latency and failures, returning status unavailable, insufficient-evidence, healthy, or attention, plus advisory, user-approved optimization suggestions. Never edits code or settings and never enables persistent telemetry.',
        parameters: {
          type: 'object',
          properties: {
            slowMs: { type: 'number', default: 100 },
            minCalls: { type: 'number', default: 3 }
          }
        },
        async execute(args: { slowMs?: number; minCalls?: number } | null = {}) {
          const { slowMs, minCalls } = args ?? {};
          return reviewEfficiency(efficiencySnapshot(), { slowMs, minCalls });
        }
      },
      {
        name: 'capability_scan',
        description: 'Scan and discover all available capabilities',
        parameters: {
          type: 'object',
          properties: {
            deep: { type: 'boolean', default: true },
            category: { type: 'string' }
          }
        },
        async execute({ deep, category }: any) {
          const caps = await runScan({ deep: Boolean(deep) });
          return category ? caps.filter(c => c.category === category) : caps;
        }
      },
      {
        name: 'capability_check',
        description: 'Check if a specific capability is available',
        parameters: {
          type: 'object',
          properties: {
            capability: { type: 'string' },
            details: { type: 'boolean', default: false }
          },
          required: ['capability']
        },
        async execute({ capability, details }: any) {
          let cap = registry.get(capability);
          if (!cap) {
            await runScan();
            cap = registry.get(capability);
          }
          if (!cap) return { available: false, capability };
          return details ? cap : { available: true, capability, version: cap.version };
        }
      },
      {
        name: 'capability_list',
        description: 'List all registered capabilities',
        parameters: {
          type: 'object',
          properties: {
            category: { type: 'string' },
            status: { type: 'string', enum: ['available', 'degraded', 'unavailable', 'unknown'] }
          }
        },
        async execute({ category, status }: any) {
          if (registry.getAll().length === 0) await runScan();
          return registry.list({ category, status });
        }
      },
      {
        name: 'capability_adapt',
        description: 'Adapt task execution based on available capabilities',
        parameters: {
          type: 'object',
          properties: {
            task: { type: 'object' },
            preferences: { type: 'object' }
          },
          required: ['task']
        },
        async execute({ task, preferences }: any) {
          if (registry.getAll().length === 0) await runScan();
          return adaptation.adapt(task, preferences);
        }
      },
      {
        name: 'self_model',
        description:
          'Report a read-only functional self-model from live host data: runtime, mounted tools, capabilities, memory, math verification, persona, and efficiency. Zoveli is software, not a person; this is not a consciousness test.',
        parameters: {
          type: 'object',
          properties: {
            format: {
              type: 'string',
              enum: ['json', 'markdown'],
              default: 'markdown'
            }
          }
        },
        async execute({ format }: { format?: string } = {}) {
          if (registry.getAll().length === 0) await runScan();
          const snapshot = buildSelfModel(ctx);
          return format === 'json' ? snapshot : renderSelfModel(snapshot);
        }
      },
      {
        name: 'capability_report',
        description: 'Generate capability awareness report',
        parameters: {
          type: 'object',
          properties: {
            format: { type: 'string', enum: ['json', 'markdown', 'html'], default: 'markdown' },
            includeRecommendations: { type: 'boolean', default: true }
          }
        },
        async execute({ format, includeRecommendations }: any) {
          if (registry.getAll().length === 0) await runScan();
          return adaptation.generateReport(format, includeRecommendations);
        }
      }
    ]);

    ctx.on('agent/created', (agent) => {
      const caps = scanner.scanSync();
      for (const cap of caps) registry.register(cap);
      const available = caps.filter((cap) => cap.status === 'available');
      if (available.length === 0) return;
      agent.inject({
        type: 'system',
        content: `CAPABILITY AWARENESS: This host exposes ${available.length} capability groups backed by mounted tools: ${available.map((cap) => cap.name).join(', ')}. These come from the live tool registry. Use capability_check before assuming an ability exists, and capability_adapt to choose among the mounted tools.`
      });
    });

    ctx.on('turn/start', async () => {
      if (ctx.config.capabilityConfig?.autoScan !== false) {
        await runScan({ forceRefresh: true });
      }
    });
  }
});

export { CapabilityScanner } from './scanner';
export { CapabilityRegistry } from './registry';
export { CapabilityAdaptation } from './adaptation';
export type { Capability, CapabilityCategory, CapabilityStatus } from './types';
export { reviewEfficiency } from './efficiency';
export type {
  EfficiencyReview,
  EfficiencyFinding,
  EfficiencyOptions,
  EfficiencySnapshot,
  EfficiencyTrace,
} from './efficiency';
export { buildSelfModel, renderSelfModel } from './self-model';
export type {
  SelfModelSnapshot,
  SelfModelIdentity,
  SelfModelRuntime,
  SelfModelTools,
  SelfModelCapability,
  SelfModelMemory,
  SelfModelMath,
  SelfModelPersona,
  SelfModelEfficiency,
  SelfModelSources,
  SelfModelMetacognition,
  SelfModelOptions,
} from './self-model';


