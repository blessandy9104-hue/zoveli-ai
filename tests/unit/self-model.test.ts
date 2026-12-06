import { describe, expect, it } from 'vitest';
import {
  buildSelfModel,
  renderSelfModel,
  type SelfModelSnapshot,
} from '@zoveli/capability/src/self-model';
import { zoveliCapability } from '@zoveli/capability/src/index';
import { createMockContext } from '../setup';

const MOUNTED = ['mathcore_compute', 'memory_search', 'self_model'];

function liveContext(overrides: Record<string, any> = {}) {
  const services: Record<string, any> = {
    'tool-inventory': { list: () => MOUNTED },
    capability: {
      getCapabilities: () => [
        {
          name: 'mathcore.verified-compute',
          displayName: 'Verified Mathematical Computation',
          category: 'computation',
          priority: 'critical',
          status: 'available',
          requires: [
            { name: 'mathcore_compute' },
            { name: 'mathcore_check_answer' },
          ],
        },
        {
          name: 'agent.loop',
          displayName: 'Agent Loop',
          category: 'agents',
          priority: 'critical',
          status: 'available',
          requires: [],
        },
      ],
    },
    'memory-store': {
      count: () => 3,
      listTags: () => ({ tags: ['math', 'notes'] }),
      schemaVersion: () => 2,
      embeddingStats: () => ({
        count: 2,
        bytes: 144,
        models: [{ model: 'all-MiniLM', dim: 384, count: 2, bytes: 144 }],
      }),
      dbPath: 'C:\\secret\\memory.db',
    },
    'math-intelligence': {
      stats: () => ({
        verified: 5,
        withheld: 1,
        mismatches: 1,
        recalls: 2,
        memorizeEnabled: true,
      }),
    },
    persona: {
      current: () => 'engineer',
      list: () => [
        { id: 'friend', name: 'Friend' },
        { id: 'engineer', name: 'Engineer' },
      ],
    },
    'host-efficiency': {
      snapshot: () => ({
        calls: 4,
        failures: 1,
        totalMs: 400,
        recent: [{ tool: 'mathcore_compute', durationMs: 100, ok: true }],
      }),
    },
  };
  return createMockContext({
    get: (key: string) => (key in services ? services[key] : undefined),
    ...overrides,
  });
}

function allCanText(snapshot: SelfModelSnapshot): string {
  return snapshot.metacognition.can.join('\n');
}

describe('functional self-model', () => {
  it('builds every section from live services and labels itself software', () => {
    const snapshot = buildSelfModel(liveContext(), {
      now: new Date('2026-01-02T03:04:05.000Z'),
    });

    expect(snapshot.generatedAt).toBe('2026-01-02T03:04:05.000Z');
    expect(snapshot.identity.name).toBe('Zoveli');
    expect(snapshot.identity.kind).toBe('software');
    expect(snapshot.identity.statement).toMatch(/software assistant/i);
    expect(snapshot.identity.statement).toMatch(/no consciousness/i);
    expect(snapshot.identity.boundaries).toContain('I am software, not a person.');

    expect(snapshot.runtime?.node).toBe(process.version);
    expect(snapshot.tools).toEqual({ count: 3, mounted: MOUNTED });
    expect(snapshot.capabilities?.map((capability) => capability.name)).toEqual([
      'mathcore.verified-compute',
      'agent.loop',
    ]);
    expect(snapshot.memory).toMatchObject({
      notes: 3,
      tags: 2,
      schemaVersion: 2,
      embeddings: { count: 2, bytes: 144 },
    });
    expect(snapshot.math).toEqual({
      verified: 5,
      withheld: 1,
      mismatches: 1,
      recalls: 2,
      memorizeEnabled: true,
    });
    expect(snapshot.persona?.current).toBe('engineer');
    expect(snapshot.efficiency).toMatchObject({ calls: 4, failures: 1, totalMs: 400 });
    expect(snapshot.sources).toEqual({
      toolInventory: true,
      capabilities: true,
      memory: true,
      math: true,
      persona: true,
      efficiency: true,
    });
  });

  it('asserts only abilities backed by mounted tools', () => {
    const snapshot = buildSelfModel(liveContext());
    const mounted = new Set(snapshot.tools?.mounted ?? []);

    for (const capability of snapshot.capabilities ?? []) {
      for (const tool of capability.tools) {
        expect(mounted.has(tool)).toBe(true);
      }
    }

    const can = allCanText(snapshot);
    expect(can).toContain('mathcore_compute');
    expect(can).not.toContain('web_search');
    expect(can).not.toContain('shell_run');

    for (const match of can.matchAll(/through mounted tools: ([^.]+)\./g)) {
      for (const tool of match[1].split(',').map((name) => name.trim())) {
        expect(mounted.has(tool)).toBe(true);
      }
    }
  });

  it('marks host-backed capabilities without pretending they are tools', () => {
    const snapshot = buildSelfModel(liveContext());
    const agentLoop = snapshot.capabilities?.find((capability) => capability.name === 'agent.loop');

    expect(agentLoop?.tools).toEqual([]);
    expect(agentLoop?.hostBacked).toBe(true);
    expect(allCanText(snapshot)).toContain('host-backed, not a mounted tool');
  });

  it('does not treat declared tools as mounted without a live inventory', () => {
    const ctx = createMockContext({
      get: (key: string) =>
        key === 'capability'
          ? {
              getCapabilities: () => [
                {
                  name: 'mathcore.verified-compute',
                  displayName: 'Verified Mathematical Computation',
                  category: 'computation',
                  priority: 'critical',
                  status: 'available',
                  requires: [{ name: 'mathcore_compute' }],
                },
              ],
            }
          : undefined,
    });

    const snapshot = buildSelfModel(ctx);
    const capability = snapshot.capabilities?.[0];

    expect(snapshot.tools).toBeNull();
    expect(capability).toMatchObject({
      tools: [],
      unmountedTools: ['mathcore_compute'],
      toolsVerified: false,
      hostBacked: false,
    });
    expect(snapshot.metacognition.can.join('\n')).not.toContain('mathcore_compute');
    expect(snapshot.metacognition.unknown.join('\n')).toMatch(/could not be verified/i);
    expect(snapshot.limits.join('\n')).toMatch(/could not be verified against a live tool inventory/i);
  });

  it('keeps withheld and mismatched math out of verified claims', () => {
    const snapshot = buildSelfModel(liveContext());
    const cannot = snapshot.metacognition.cannot.join('\n');

    expect(cannot).toMatch(/1 withheld math result as verified/i);
    expect(cannot).toMatch(/1 mismatched recalled result/i);
    expect(snapshot.limits.join('\n')).toMatch(/withheld math results must stay withheld/i);
    expect(snapshot.limits.join('\n')).toMatch(/mismatched recalled results/i);
  });

  it('turns empty memory into an explicit "I do not remember" limit', () => {
    const ctx = liveContext();
    const services = {
      'tool-inventory': { list: () => MOUNTED },
      'memory-store': {
        count: () => 0,
        listTags: () => ({ tags: [] }),
        schemaVersion: () => 2,
        embeddingStats: () => ({ count: 0, bytes: 0, models: [] }),
      },
    };
    ctx.get = (key: string) => (key in services ? (services as any)[key] : undefined);

    const snapshot = buildSelfModel(ctx);

    expect(snapshot.memory?.notes).toBe(0);
    expect(snapshot.metacognition.cannot.join('\n')).toMatch(/zero notes/i);
    expect(snapshot.limits.join('\n')).toMatch(/I don't remember/i);
  });

  it('returns null sections and asserts nothing when services are missing', () => {
    const snapshot = buildSelfModel(createMockContext());

    expect(snapshot.runtime).not.toBeNull();
    expect(snapshot.tools).toBeNull();
    expect(snapshot.capabilities).toBeNull();
    expect(snapshot.memory).toBeNull();
    expect(snapshot.math).toBeNull();
    expect(snapshot.persona).toBeNull();
    expect(snapshot.efficiency).toBeNull();
    expect(snapshot.sources).toEqual({
      toolInventory: false,
      capabilities: false,
      memory: false,
      math: false,
      persona: false,
      efficiency: false,
    });
    expect(snapshot.metacognition.can).toEqual([]);
    expect(snapshot.metacognition.cannot.join('\n')).toMatch(/no memory-store service/i);
    expect(snapshot.metacognition.unknown.join('\n')).toMatch(/Which tools are mounted/i);
    expect(snapshot.metacognition.unknown.join('\n')).toMatch(/future tool call/i);
  });

  it('marks an empty live inventory as a real empty state, not an absent service', () => {
    const snapshot = buildSelfModel(
      createMockContext({
        get: (key: string) =>
          key === 'tool-inventory' ? { list: () => [] } : undefined,
      })
    );

    expect(snapshot.tools).toEqual({ count: 0, mounted: [] });
    expect(snapshot.sources.toolInventory).toBe(true);
    expect(snapshot.limits.join('\n')).toMatch(/inventory is empty/i);
    expect(snapshot.metacognition.can).toEqual([]);
  });

  it('renders Markdown without note contents, paths, or secrets', () => {
    const snapshot = buildSelfModel(liveContext());
    const markdown = renderSelfModel(snapshot);

    expect(markdown).toContain('# Functional Self-Model');
    expect(markdown).toContain('software, not a person');
    expect(markdown).toContain('not a consciousness test');
    expect(markdown).toContain('## Tools');
    expect(markdown).toContain('## Capabilities');
    expect(markdown).toContain('## Memory');
    expect(markdown).toContain('## Math verification');
    expect(markdown).toContain('## Metacognition');
    expect(markdown).toContain('### I can');
    expect(markdown).toContain('### I cannot');
    expect(markdown).toContain('### Unknown');
    expect(markdown).toContain('## Data sources');
    expect(markdown).toContain('- memory-store: live');

    expect(markdown).not.toContain('C:\\secret');
    expect(markdown).not.toContain('memory.db');
    expect(JSON.stringify(snapshot)).not.toContain('C:\\secret');
  });

  it('wires the self_model tool and self-model service', async () => {
    const ctx = createMockContext({
      get: (key: string) =>
        key === 'tool-inventory' ? { list: () => ['self_model', 'mathcore_compute'] } : undefined,
    });

    zoveliCapability.setup(ctx as any);

    const tools = ctx.register.mock.calls.find(
      (call: any[]) => call[0] === 'capability-tools'
    )?.[1];
    const tool = tools.find((entry: any) => entry.name === 'self_model');
    expect(tool).toBeDefined();

    const json = await tool.execute({ format: 'json' });
    expect(json.identity.kind).toBe('software');
    expect(json.tools.mounted).toEqual(['mathcore_compute', 'self_model']);

    const markdown = await tool.execute({});
    expect(markdown).toContain('# Functional Self-Model');

    const service = ctx.provide.mock.calls.find(
      (call: any[]) => call[0] === 'self-model'
    )?.[1];
    expect(service.build().identity.kind).toBe('software');
    expect(service.render()).toContain('# Functional Self-Model');
  });
});
