export interface EfficiencyTrace {
  tool: string;
  durationMs: number;
  ok: boolean;
}

export interface EfficiencySnapshot {
  calls: number;
  failures: number;
  totalMs: number;
  recent: EfficiencyTrace[];
}

export interface EfficiencyFinding {
  tool: string;
  calls: number;
  failures: number;
  failureRate: number;
  averageMs: number;
  suggestion: string;
}

export type EfficiencyStatus =
  | 'unavailable'
  | 'insufficient-evidence'
  | 'healthy'
  | 'attention';

export interface EfficiencyReview {
  scope: 'recent-tool-calls';
  status: EfficiencyStatus;
  traceAvailable: boolean;
  persistence: 'in-memory';
  sampledCalls: number;
  sampledFailures: number;
  totalCalls: number;
  totalFailures: number;
  /** Fraction (0–1) of recorded calls represented by valid samples. */
  sampleCoverage: number;
  averageMs: number;
  findings: EfficiencyFinding[];
  message: string;
  automaticChanges: false;
}

export interface EfficiencyOptions {
  /** Average latency, in milliseconds, that counts as slow. */
  slowMs?: number;
  /** Calls required before a healthy but slow tool is reported. */
  minCalls?: number;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function coverageLabel(sampledCalls: number, totalCalls: number): string {
  const percent = totalCalls > 0 ? Math.round((sampledCalls / totalCalls) * 100) : 0;
  return `Samples cover ${sampledCalls} of ${totalCalls} recorded calls (${percent}%).`;
}

/**
 * Turn bounded host telemetry into evidence-based, non-mutating advice.
 *
 * The review never includes error text, never mutates the snapshot, and never
 * applies a change. It exists so the assistant can notice repeated slow or
 * failing work and propose a user-approved, tested improvement.
 *
 * A missing trace, an empty trace and a trace with a failure are never reported
 * as healthy. The result stays explicit about what the bounded sample can and
 * cannot support.
 */
export function reviewEfficiency(
  snapshot: EfficiencySnapshot | null | undefined,
  options: EfficiencyOptions = {}
): EfficiencyReview {
  const slowMs = Math.max(1, finiteOr(options.slowMs, 100));
  const minCalls = Math.max(1, Math.floor(finiteOr(options.minCalls, 3)));
  const traceAvailable = Boolean(snapshot && Array.isArray(snapshot.recent));
  const traces = traceAvailable
    ? (snapshot as EfficiencySnapshot).recent.filter(
        (entry) =>
          typeof entry?.tool === 'string' &&
          entry.tool.length > 0 &&
          Number.isFinite(entry.durationMs) &&
          entry.durationMs >= 0 &&
          typeof entry.ok === 'boolean'
      )
    : [];

  const grouped = new Map<string, EfficiencyTrace[]>();
  for (const trace of traces) {
    const entries = grouped.get(trace.tool) ?? [];
    entries.push(trace);
    grouped.set(trace.tool, entries);
  }

  const findings: EfficiencyFinding[] = [];
  for (const [tool, entries] of grouped) {
    const failures = entries.filter((entry) => !entry.ok).length;
    // Repeated failures are actionable even with a small sample; a single
    // slow healthy call is not.
    if (entries.length < minCalls && failures < 2) continue;
    const averageMs =
      entries.reduce((sum, entry) => sum + entry.durationMs, 0) / entries.length;
    if (averageMs < slowMs && failures === 0) continue;
    const failureRate = failures / entries.length;
    const suggestion =
      failures > 0
        ? 'Investigate the recent failures, add a regression test, and make this operation cheaper or more reliable before increasing its use.'
        : 'Profile this operation, then propose a smaller or cached path with a test; apply it only after user approval.';
    findings.push({
      tool,
      calls: entries.length,
      failures,
      failureRate,
      averageMs: Math.round(averageMs * 100) / 100,
      suggestion,
    });
  }
  findings.sort(
    (left, right) =>
      right.averageMs - left.averageMs ||
      right.failures - left.failures ||
      left.tool.localeCompare(right.tool)
  );

  const sampledMs = traces.reduce((sum, trace) => sum + trace.durationMs, 0);
  const sampledCalls = traces.length;
  const sampledFailures = traces.filter((trace) => !trace.ok).length;
  const totalCalls = Math.max(
    sampledCalls,
    Math.floor(finiteOr(snapshot?.calls, sampledCalls))
  );
  const reportedFailures = Math.max(
    0,
    Math.floor(finiteOr(snapshot?.failures, 0))
  );
  const totalFailures = Math.min(
    totalCalls,
    Math.max(sampledFailures, reportedFailures)
  );
  const hiddenFailures = Math.max(0, totalFailures - sampledFailures);
  const averageMs = sampledCalls
    ? Math.round((sampledMs / sampledCalls) * 100) / 100
    : 0;
  const sampleCoverage = totalCalls
    ? Math.round((sampledCalls / totalCalls) * 10000) / 10000
    : 0;

  const review: EfficiencyReview = {
    scope: 'recent-tool-calls',
    status: 'unavailable',
    traceAvailable,
    persistence: 'in-memory',
    sampledCalls,
    sampledFailures,
    totalCalls,
    totalFailures,
    sampleCoverage,
    averageMs,
    findings,
    message: '',
    automaticChanges: false,
  };

  if (!traceAvailable) {
    return {
      ...review,
      message:
        'Efficiency telemetry is unavailable; the host did not provide a usable in-memory tool-call trace. No efficiency conclusion can be drawn.',
    };
  }

  if (sampledCalls === 0 && totalFailures > 0) {
    return {
      ...review,
      status: 'attention',
      message: `The current trace has no valid samples, but the host reports ${countLabel(
        totalFailures,
        'failure'
      )}. Recent trace coverage is incomplete; do not treat this as healthy.`,
    };
  }

  if (sampledCalls === 0) {
    return {
      ...review,
      status: 'insufficient-evidence',
      message:
        'No valid tool-call samples are available yet; there is insufficient evidence to judge efficiency. The trace is in memory and resets when the process restarts.',
    };
  }

  if (findings.length > 0 || sampledFailures > 0 || hiddenFailures > 0) {
    const reasons: string[] = [];
    if (findings.length > 0) {
      reasons.push(
        `${countLabel(findings.length, 'tool')} show repeated slow or failing work`
      );
    }
    if (sampledFailures > 0) {
      reasons.push(`${countLabel(sampledFailures, 'sampled call')} failed`);
    }
    if (hiddenFailures > 0) {
      reasons.push(
        `${countLabel(hiddenFailures, 'reported failure')} fall outside the current sample`
      );
    }
    return {
      ...review,
      status: 'attention',
      message: `${reasons.join('; ')}. ${coverageLabel(
        sampledCalls,
        totalCalls
      )} Investigate before changing anything.`,
    };
  }

  return {
    ...review,
    status: 'healthy',
    message: `No sampled failures or repeated slow tools. ${coverageLabel(
      sampledCalls,
      totalCalls
    )} This is a bounded in-memory window, not a guarantee.`,
  };
}
