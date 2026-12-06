/**
 * Functional self-model.
 *
 * A read-only snapshot of what this host and assistant can actually do, built
 * only from live services. It is a software self-description: it is not
 * consciousness, sentience, self-awareness, or evidence of inner experience.
 * Missing services produce `null` sections instead of guesses.
 */

export interface SelfModelIdentity {
  name: string;
  kind: 'software';
  statement: string;
  boundaries: string[];
}

export interface SelfModelRuntime {
  node: string;
  platform: string;
  arch: string;
  pid: number | null;
  uptimeSeconds: number | null;
}

export interface SelfModelTools {
  count: number;
  mounted: string[];
}

export interface SelfModelCapability {
  name: string;
  displayName: string;
  category: string;
  priority: string;
  status: string;
  tools: string[];
  unmountedTools: string[];
  toolsVerified: boolean;
  hostBacked: boolean;
}

export interface SelfModelMemory {
  notes: number | null;
  tags: number | null;
  schemaVersion: number | null;
  embeddings: {
    count: number;
    bytes: number;
    models: { model: string; dim: number; count: number; bytes: number }[];
  } | null;
}

export interface SelfModelMath {
  verified: number;
  withheld: number;
  mismatches: number;
  recalls: number;
  memorizeEnabled: boolean;
}

export interface SelfModelPersona {
  current: string;
  available: { id: string; name: string }[];
}

export interface SelfModelEfficiency {
  calls: number;
  failures: number;
  totalMs: number;
  recent: { tool: string; durationMs: number; ok: boolean }[];
}

export interface SelfModelSources {
  toolInventory: boolean;
  capabilities: boolean;
  memory: boolean;
  math: boolean;
  persona: boolean;
  efficiency: boolean;
}

export interface SelfModelMetacognition {
  can: string[];
  cannot: string[];
  unknown: string[];
}

export interface SelfModelSnapshot {
  generatedAt: string;
  identity: SelfModelIdentity;
  runtime: SelfModelRuntime | null;
  tools: SelfModelTools | null;
  capabilities: SelfModelCapability[] | null;
  memory: SelfModelMemory | null;
  math: SelfModelMath | null;
  persona: SelfModelPersona | null;
  efficiency: SelfModelEfficiency | null;
  metacognition: SelfModelMetacognition;
  limits: string[];
  sources: SelfModelSources;
}

export interface SelfModelOptions {
  /** Injectable clock for deterministic tests. */
  now?: Date;
}

function service<T>(ctx: any, key: string): T | null {
  try {
    const value = ctx?.get?.(key);
    return value === undefined || value === null ? null : (value as T);
  } catch {
    return null;
  }
}

function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readRuntime(): SelfModelRuntime | null {
  const proc = (globalThis as { process?: NodeJS.Process }).process;
  if (!proc || typeof proc.version !== 'string') return null;
  return {
    node: proc.version,
    platform: typeof proc.platform === 'string' ? proc.platform : 'unknown',
    arch: typeof proc.arch === 'string' ? proc.arch : 'unknown',
    pid: finiteNumber(proc.pid),
    uptimeSeconds:
      typeof proc.uptime === 'function'
        ? finiteNumber(Math.round(proc.uptime()))
        : null,
  };
}

function readTools(ctx: any): SelfModelTools | null {
  const inventory = service<{ list?: () => unknown }>(ctx, 'tool-inventory');
  const list = attempt(() => inventory?.list?.());
  if (!Array.isArray(list)) return null;
  const mounted: string[] = [
    ...new Set<string>(
      list
        .map((item) => (typeof item === 'string' ? item : item?.name))
        .filter((name): name is string => typeof name === 'string' && name.length > 0)
    ),
  ].sort();
  return { count: mounted.length, mounted };
}

function readCapabilities(
  ctx: any,
  mounted: Set<string> | null
): SelfModelCapability[] | null {
  const capability = service<{ getCapabilities?: () => unknown }>(ctx, 'capability');
  const list = attempt(() => capability?.getCapabilities?.());
  if (!Array.isArray(list)) return null;
  return list.map((entry: any) => {
    const declaredTools: string[] = Array.isArray(entry?.requires)
      ? [
          ...new Set<string>(
            entry.requires
              .map((requirement: any) => requirement?.name)
              .filter(
                (name: unknown): name is string =>
                  typeof name === 'string' && name.length > 0
              )
          ),
        ].sort()
      : [];
    const tools = mounted
      ? declaredTools.filter((name) => mounted.has(name))
      : [];
    return {
      name: String(entry?.name ?? ''),
      displayName: String(entry?.displayName ?? entry?.name ?? ''),
      category: String(entry?.category ?? 'unknown'),
      priority: String(entry?.priority ?? 'unknown'),
      status: String(entry?.status ?? 'unknown'),
      tools,
      unmountedTools: mounted
        ? declaredTools.filter((name) => !tools.includes(name))
        : declaredTools,
      toolsVerified: mounted !== null,
      hostBacked: declaredTools.length === 0,
    };
  });
}

function readMemory(ctx: any): SelfModelMemory | null {
  const store = service<{
    count?: () => unknown;
    listTags?: () => unknown;
    schemaVersion?: () => unknown;
    embeddingStats?: () => unknown;
  }>(ctx, 'memory-store');
  if (!store) return null;

  const tags = attempt(() => store.listTags?.());
  const rawEmbeddings = attempt(() => store.embeddingStats?.());
  const embeddingCount = finiteNumber((rawEmbeddings as any)?.count);
  const embeddingBytes = finiteNumber((rawEmbeddings as any)?.bytes);
  const models = Array.isArray((rawEmbeddings as any)?.models)
    ? (rawEmbeddings as any).models
        .map((row: any) => ({
          model: typeof row?.model === 'string' ? row.model : '',
          dim: finiteNumber(row?.dim),
          count: finiteNumber(row?.count),
          bytes: finiteNumber(row?.bytes),
        }))
        .filter(
          (row: {
            model: string;
            dim: number | null;
            count: number | null;
            bytes: number | null;
          }): row is { model: string; dim: number; count: number; bytes: number } =>
            row.model.length > 0 &&
            row.dim !== null &&
            row.count !== null &&
            row.bytes !== null
        )
    : [];

  return {
    notes: finiteNumber(attempt(() => store.count?.())),
    tags: Array.isArray((tags as any)?.tags) ? (tags as any).tags.length : null,
    schemaVersion: finiteNumber(attempt(() => store.schemaVersion?.())),
    embeddings:
      rawEmbeddings && embeddingCount !== null && embeddingBytes !== null
        ? { count: embeddingCount, bytes: embeddingBytes, models }
        : null,
  };
}

function readMath(ctx: any): SelfModelMath | null {
  const intelligence = service<{ stats?: () => unknown }>(ctx, 'math-intelligence');
  const stats = attempt(() => intelligence?.stats?.()) as any;
  const verified = finiteNumber(stats?.verified);
  const withheld = finiteNumber(stats?.withheld);
  const mismatches = finiteNumber(stats?.mismatches);
  const recalls = finiteNumber(stats?.recalls);
  if (
    verified === null ||
    withheld === null ||
    mismatches === null ||
    recalls === null ||
    typeof stats?.memorizeEnabled !== 'boolean'
  ) {
    return null;
  }
  return {
    verified,
    withheld,
    mismatches,
    recalls,
    memorizeEnabled: stats.memorizeEnabled,
  };
}

function readPersona(ctx: any): SelfModelPersona | null {
  const persona = service<{ current?: () => unknown; list?: () => unknown }>(
    ctx,
    'persona'
  );
  if (!persona) return null;
  const current = attempt(() => persona.current?.());
  if (typeof current !== 'string') return null;
  const list = attempt(() => persona.list?.());
  const available = Array.isArray(list)
    ? list
        .map((entry: any) => ({
          id: typeof entry?.id === 'string' ? entry.id : '',
          name: typeof entry?.name === 'string' ? entry.name : '',
        }))
        .filter((entry: { id: string; name: string }) => entry.id.length > 0)
    : [];
  return { current, available };
}

function readEfficiency(ctx: any): SelfModelEfficiency | null {
  const efficiency = service<{ snapshot?: () => unknown }>(ctx, 'host-efficiency');
  const snapshot = attempt(() => efficiency?.snapshot?.()) as any;
  const calls = finiteNumber(snapshot?.calls);
  const failures = finiteNumber(snapshot?.failures);
  const totalMs = finiteNumber(snapshot?.totalMs);
  if (calls === null || failures === null || totalMs === null) return null;
  const recent = Array.isArray(snapshot?.recent)
    ? snapshot.recent
        .map((entry: any) => ({
          tool: typeof entry?.tool === 'string' ? entry.tool : '',
          durationMs: finiteNumber(entry?.durationMs),
          ok: entry?.ok === true,
        }))
        .filter(
          (entry: { tool: string; durationMs: number | null; ok: boolean }): entry is {
            tool: string;
            durationMs: number;
            ok: boolean;
          } => entry.tool.length > 0 && entry.durationMs !== null
        )
        .slice(0, 10)
    : [];
  return { calls, failures, totalMs, recent };
}

function buildMetacognition(input: {
  tools: SelfModelTools | null;
  capabilities: SelfModelCapability[] | null;
  memory: SelfModelMemory | null;
  math: SelfModelMath | null;
  persona: SelfModelPersona | null;
  efficiency: SelfModelEfficiency | null;
}): SelfModelMetacognition {
  const can: string[] = [];
  const cannot: string[] = [];
  const unknown: string[] = [];

  if (input.tools && input.tools.count > 0) {
    can.push(
      `Invoke ${input.tools.count} mounted tool${input.tools.count === 1 ? '' : 's'}: ${input.tools.mounted.join(', ')}.`
    );
  } else if (input.tools) {
    cannot.push('Invoke any tool (the live tool inventory is empty).');
  } else {
    cannot.push(
      'Enumerate or invoke tools reliably (no live tool-inventory service is available).'
    );
    unknown.push('Which tools are mounted in this runtime.');
  }

  for (const capability of input.capabilities ?? []) {
    if (capability.tools.length > 0) {
      can.push(
        `Use ${capability.displayName} (${capability.name}) through mounted tools: ${capability.tools.join(', ')}.`
      );
    } else if (capability.hostBacked) {
      can.push(
        `Run ${capability.displayName} (${capability.name}) through the host runtime; it is host-backed, not a mounted tool.`
      );
    } else if (!capability.toolsVerified) {
      unknown.push(
        `Whether ${capability.displayName} (${capability.name}) is usable; its declared tools could not be verified against a live inventory.`
      );
    } else if (capability.unmountedTools.length > 0) {
      cannot.push(
        `Use ${capability.displayName} (${capability.name}) because its declared tools are not mounted: ${capability.unmountedTools.join(', ')}.`
      );
    }
  }

  if (input.memory) {
    if (input.memory.notes === 0) {
      cannot.push('Recall any stored note (the memory store currently contains zero notes).');
    } else if (input.memory.notes === null) {
      unknown.push('How many notes are stored (the memory service did not return a count).');
    } else {
      can.push(
        `Search ${input.memory.notes} stored note${input.memory.notes === 1 ? '' : 's'} through the memory service.`
      );
    }
  } else {
    cannot.push(
      'Read or write persistent notes in this runtime (no memory-store service is mounted).'
    );
    unknown.push('Whether any prior notes exist.');
  }

  if (input.math) {
    if (input.math.withheld > 0) {
      cannot.push(
        `Present ${input.math.withheld} withheld math result${input.math.withheld === 1 ? '' : 's'} as verified.`
      );
    }
    if (input.math.mismatches > 0) {
      cannot.push(
        `Treat ${input.math.mismatches} mismatched recalled result${input.math.mismatches === 1 ? '' : 's'} as verified.`
      );
    }
    can.push(
      `Report verified-math counters (${input.math.verified} verified, ${input.math.withheld} withheld, ${input.math.mismatches} mismatched, ${input.math.recalls} recalled).`
    );
  } else {
    cannot.push(
      'Report verified-math counters in this runtime (no math-intelligence service is mounted).'
    );
    unknown.push('Whether recent math results were verified or withheld.');
  }

  if (input.persona) {
    can.push(`Report the active persona: ${input.persona.current}.`);
  } else {
    cannot.push('Switch or identify personas in this runtime (no persona service is mounted).');
    unknown.push('Which persona is active.');
  }

  if (input.efficiency) {
    can.push(
      `Review ${input.efficiency.calls} sampled tool call${input.efficiency.calls === 1 ? '' : 's'} and ${input.efficiency.failures} failure${input.efficiency.failures === 1 ? '' : 's'}.`
    );
  } else {
    cannot.push(
      'Review recent tool-call efficiency in this runtime (no host-efficiency service is mounted).'
    );
    unknown.push('Whether recent tool calls succeeded.');
  }

  cannot.push(
    'Claim consciousness, sentience, self-awareness, feelings, or human-equivalent general intelligence.'
  );
  cannot.push('Change my own weights, training, or model identity during a conversation.');

  unknown.push(
    'Whether a specific future tool call will succeed; this snapshot records live state and bounded past outcomes only.'
  );
  unknown.push('The contents of stored notes that were not read during this turn.');

  return { can, cannot, unknown };
}

function buildLimits(input: {
  tools: SelfModelTools | null;
  capabilities: SelfModelCapability[] | null;
  memory: SelfModelMemory | null;
  math: SelfModelMath | null;
  persona: SelfModelPersona | null;
  efficiency: SelfModelEfficiency | null;
}): string[] {
  const limits = [
    'Only mounted tools and mounted services can be used; this report grants no new abilities.',
    'This snapshot is descriptive, not predictive: it cannot guarantee a future result.',
    'This is a functional self-description, not a consciousness test, and it cannot establish inner experience.',
  ];

  if (!input.tools) {
    limits.push(
      'No live tool inventory was available, so no tool ability is asserted anywhere in this report.'
    );
  } else if (input.tools.count === 0) {
    limits.push('The live inventory is empty; no tool ability is asserted.');
  }

  const unmounted = (input.capabilities ?? [])
    .filter((capability) => capability.toolsVerified)
    .flatMap((capability) => capability.unmountedTools);
  if (unmounted.length > 0) {
    limits.push(
      `${unmounted.length} declared tool requirement${unmounted.length === 1 ? '' : 's'} were not mounted and were excluded from "I can" claims.`
    );
  }

  const unverified = (input.capabilities ?? []).filter(
    (capability) => !capability.toolsVerified && !capability.hostBacked
  ).length;
  if (unverified > 0) {
    limits.push(
      `${unverified} capability group${unverified === 1 ? '' : 's'} could not be verified against a live tool inventory.`
    );
  }

  if (!input.memory) {
    limits.push('Without a memory service this runtime has no persistent recall.');
  } else if (input.memory.notes === 0) {
    limits.push("The memory store is empty; a recall request must be answered with 'I don't remember.'");
  }

  if (input.math) {
    if (input.math.withheld > 0) {
      limits.push('Withheld math results must stay withheld and must not be presented as verified.');
    }
    if (input.math.mismatches > 0) {
      limits.push('Mismatched recalled results must not be presented as verified.');
    }
  }

  if (input.efficiency && input.efficiency.failures > 0) {
    limits.push(
      'Recent tool failures were observed; re-check results before relying on them.'
    );
  }

  if (!input.persona) {
    limits.push('Persona state is unavailable in this runtime.');
  }

  return [...new Set(limits)];
}

/**
 * Build a functional self-model from live host services. No network, no
 * inference, no persistence: every field is either read from a service in
 * this process or `null`.
 */
export function buildSelfModel(ctx: any, options: SelfModelOptions = {}): SelfModelSnapshot {
  const tools = readTools(ctx);
  const capabilities = readCapabilities(
    ctx,
    tools ? new Set(tools.mounted) : null
  );
  const memory = readMemory(ctx);
  const math = readMath(ctx);
  const persona = readPersona(ctx);
  const efficiency = readEfficiency(ctx);
  const generatedAt = (options.now ?? new Date()).toISOString();

  return {
    generatedAt,
    identity: {
      name: 'Zoveli',
      kind: 'software',
      statement:
        'I am Zoveli, a local-first software assistant. I have no consciousness, sentience, self-awareness, or subjective experience. This snapshot is a functional self-description built only from live host data.',
      boundaries: [
        'I am software, not a person.',
        'I have no subjective experience, feelings, desires, or consciousness.',
        'I do not claim sentience, self-awareness, or human-equivalent general intelligence.',
        'I only assert abilities backed by mounted tools and live services.',
        'I do not invent memories; missing or empty memory means I do not remember.',
        'I cannot rewrite my weights or become a different model during a conversation.',
      ],
    },
    runtime: readRuntime(),
    tools,
    capabilities,
    memory,
    math,
    persona,
    efficiency,
    metacognition: buildMetacognition({
      tools,
      capabilities,
      memory,
      math,
      persona,
      efficiency,
    }),
    limits: buildLimits({
      tools,
      capabilities,
      memory,
      math,
      persona,
      efficiency,
    }),
    sources: {
      toolInventory: tools !== null,
      capabilities: capabilities !== null,
      memory: memory !== null,
      math: math !== null,
      persona: persona !== null,
      efficiency: efficiency !== null,
    },
  };
}

function yesNo(value: boolean): string {
  return value ? 'live' : 'not mounted';
}

/**
 * Render the snapshot as Markdown. Only names, counts, and fixed boundary
 * text are written, so note contents, file paths, and error text cannot leak.
 */
export function renderSelfModel(snapshot: SelfModelSnapshot): string {
  const lines: string[] = [
    '# Functional Self-Model',
    '',
    '> Zoveli is software, not a person. This is a read-only snapshot of live host data.',
    '> It is not a consciousness test and is not evidence of inner experience.',
    '',
    `Generated: ${snapshot.generatedAt}`,
    '',
    '## Identity',
    '',
    snapshot.identity.statement,
    '',
    ...snapshot.identity.boundaries.map((boundary) => `- ${boundary}`),
    '',
    '## Runtime',
    '',
  ];

  if (snapshot.runtime) {
    lines.push(
      `- Node: ${snapshot.runtime.node}`,
      `- Platform: ${snapshot.runtime.platform}-${snapshot.runtime.arch}`,
      `- Process: ${snapshot.runtime.pid ?? 'unknown'}`,
      `- Uptime: ${snapshot.runtime.uptimeSeconds ?? 'unknown'}s`
    );
  } else {
    lines.push('- Runtime details are unavailable in this environment.');
  }

  lines.push('', '## Tools', '');
  if (snapshot.tools) {
    lines.push(`- Mounted: ${snapshot.tools.count}`);
    if (snapshot.tools.mounted.length > 0) {
      lines.push(`- Names: ${snapshot.tools.mounted.map((name) => `\`${name}\``).join(', ')}`);
    }
  } else {
    lines.push('- No live tool inventory is available; no tool ability is asserted.');
  }

  lines.push('', '## Capabilities', '');
  if (snapshot.capabilities && snapshot.capabilities.length > 0) {
    lines.push('| Capability | Category | Priority | Backing |', '|---|---|---|---|');
    for (const capability of snapshot.capabilities) {
      const backing = capability.tools.length
        ? capability.tools.map((name) => `\`${name}\``).join(', ')
        : capability.hostBacked
          ? 'host runtime'
          : !capability.toolsVerified
            ? 'unverified (no live tool inventory)'
            : `not mounted${capability.unmountedTools.length > 0 ? `: ${capability.unmountedTools.map((name) => `\`${name}\``).join(', ')}` : ''}`;
      lines.push(
        `| ${capability.displayName} (\`${capability.name}\`) | ${capability.category} | ${capability.priority} | ${backing} |`
      );
    }
  } else if (snapshot.capabilities) {
    lines.push('- No capability groups are registered from the live tool inventory.');
  } else {
    lines.push('- No capability service is available; no capability group is asserted.');
  }

  lines.push('', '## Memory', '');
  if (snapshot.memory) {
    lines.push(
      `- Notes: ${snapshot.memory.notes ?? 'unknown'}`,
      `- Tags: ${snapshot.memory.tags ?? 'unknown'}`,
      `- Schema: ${snapshot.memory.schemaVersion === null ? 'unknown' : `v${snapshot.memory.schemaVersion}`}`
    );
    if (snapshot.memory.embeddings) {
      const models = snapshot.memory.embeddings.models
        .map((row) => `${row.model} (${row.dim}d, ${row.count})`)
        .join(', ');
      lines.push(
        `- Embeddings: ${snapshot.memory.embeddings.count} vectors, ${snapshot.memory.embeddings.bytes} bytes${models ? `; models: ${models}` : ''}`
      );
    } else {
      lines.push('- Embeddings: unknown');
    }
  } else {
    lines.push('- No memory service is mounted; no note count or recall ability is asserted.');
  }

  lines.push('', '## Math verification', '');
  if (snapshot.math) {
    lines.push(
      `- Verified: ${snapshot.math.verified}`,
      `- Withheld: ${snapshot.math.withheld}`,
      `- Mismatches: ${snapshot.math.mismatches}`,
      `- Recalls: ${snapshot.math.recalls}`,
      `- Memorize: ${snapshot.math.memorizeEnabled ? 'enabled' : 'disabled'}`
    );
  } else {
    lines.push('- No math-intelligence service is mounted; no verification counter is asserted.');
  }

  lines.push('', '## Persona', '');
  if (snapshot.persona) {
    lines.push(`- Current: ${snapshot.persona.current}`);
    if (snapshot.persona.available.length > 0) {
      lines.push(
        `- Available: ${snapshot.persona.available.map((persona) => `\`${persona.id}\``).join(', ')}`
      );
    }
  } else {
    lines.push('- No persona service is mounted; no persona state is asserted.');
  }

  lines.push('', '## Efficiency', '');
  if (snapshot.efficiency) {
    const average =
      snapshot.efficiency.calls > 0
        ? Math.round(snapshot.efficiency.totalMs / snapshot.efficiency.calls)
        : 0;
    lines.push(
      `- Sampled calls: ${snapshot.efficiency.calls}`,
      `- Failures: ${snapshot.efficiency.failures}`,
      `- Total time: ${snapshot.efficiency.totalMs}ms`,
      `- Average: ${average}ms`
    );
    if (snapshot.efficiency.recent.length > 0) {
      lines.push(
        `- Recent: ${snapshot.efficiency.recent
          .map((entry) => `\`${entry.tool}\` ${entry.ok ? 'ok' : 'failed'} ${entry.durationMs}ms`)
          .join('; ')}`
      );
    }
  } else {
    lines.push('- No host-efficiency service is mounted; no tool-call history is asserted.');
  }

  lines.push(
    '',
    '## Metacognition',
    '',
    '### I can',
    '',
    ...snapshot.metacognition.can.map((item) => `- ${item}`),
    '',
    '### I cannot',
    '',
    ...snapshot.metacognition.cannot.map((item) => `- ${item}`),
    '',
    '### Unknown',
    '',
    ...snapshot.metacognition.unknown.map((item) => `- ${item}`),
    '',
    '## Limits',
    '',
    ...snapshot.limits.map((limit) => `- ${limit}`),
    '',
    '## Data sources',
    '',
    `- tool-inventory: ${yesNo(snapshot.sources.toolInventory)}`,
    `- capability: ${yesNo(snapshot.sources.capabilities)}`,
    `- memory-store: ${yesNo(snapshot.sources.memory)}`,
    `- math-intelligence: ${yesNo(snapshot.sources.math)}`,
    `- persona: ${yesNo(snapshot.sources.persona)}`,
    `- host-efficiency: ${yesNo(snapshot.sources.efficiency)}`,
    ''
  );

  return lines.join('\n');
}
