import { describe, expect, it } from 'vitest';
import {
  readEfficiencyReview,
  unavailableReview,
  type ReviewView,
} from '../../apps/desktop/src/server/reviews';

function review(overrides: Partial<ReviewView> = {}): ReviewView {
  return {
    scope: 'recent-tool-calls',
    status: 'healthy',
    traceAvailable: true,
    persistence: 'in-memory',
    sampledCalls: 4,
    sampledFailures: 0,
    totalCalls: 4,
    totalFailures: 0,
    sampleCoverage: 1,
    averageMs: 12.5,
    findings: [],
    message: 'No sampled failures or repeated slow tools. Samples cover 4 of 4 recorded calls (100%).',
    automaticChanges: false,
    ...overrides,
  };
}

function hostWith(service: unknown) {
  return {
    ctx: {
      get: (key: string) => (key === 'capability' ? service : undefined),
    },
  };
}

describe('desktop reviews view model', () => {
  it('returns the live capability review without adding a tool call', () => {
    const live = review();
    let calls = 0;
    const result = readEfficiencyReview(
      hostWith({
        reviewEfficiency: () => {
          calls += 1;
          return live;
        },
      })
    );

    expect(calls).toBe(1);
    expect(result).toEqual(live);
    expect(result.status).toBe('healthy');
    expect(result.automaticChanges).toBe(false);
  });

  it('reports unavailable when the capability service is missing', () => {
    const result = readEfficiencyReview(hostWith(undefined));

    expect(result.status).toBe('unavailable');
    expect(result.traceAvailable).toBe(false);
    expect(result.automaticChanges).toBe(false);
    expect(result.message).toContain('not mounted');
  });

  it('reports unavailable when the service has no review function', () => {
    const result = readEfficiencyReview(hostWith({ scanner: {} }));

    expect(result.status).toBe('unavailable');
    expect(result.message).toContain('not mounted');
  });

  it('fails closed without leaking exception text', () => {
    const result = readEfficiencyReview(
      hostWith({
        reviewEfficiency: () => {
          throw new Error('secret token abc123 at C:\\private\\trace.ts');
        },
      })
    );

    expect(result.status).toBe('unavailable');
    expect(result.message).not.toContain('abc123');
    expect(result.message).not.toContain('private');
    expect(result.message).toContain('review service failed');
  });

  it('rejects malformed review results instead of showing them', () => {
    for (const malformed of [
      null,
      'healthy',
      [],
      { status: 'healthy', message: 'trust me' },
      review({ automaticChanges: true as false }),
      review({ persistence: 'disk' as 'in-memory' }),
      review({ findings: [{ tool: 'x' } as never] }),
    ]) {
      const result = readEfficiencyReview(hostWith({ reviewEfficiency: () => malformed }));
      expect(result.status).toBe('unavailable');
      expect(result.traceAvailable).toBe(false);
    }
  });

  it('never accepts a healthy claim without usable evidence', () => {
    const noTrace = readEfficiencyReview(
      hostWith({ reviewEfficiency: () => review({ traceAvailable: false }) })
    );
    expect(noTrace.status).toBe('unavailable');

    const noSamples = readEfficiencyReview(
      hostWith({ reviewEfficiency: () => review({ sampledCalls: 0 }) })
    );
    expect(noSamples.status).toBe('unavailable');
  });

  it('passes attention findings through unchanged', () => {
    const finding = {
      tool: 'slow_tool',
      calls: 5,
      failures: 2,
      failureRate: 0.4,
      averageMs: 250,
      suggestion: 'Add a regression test and make this operation cheaper.',
    };
    const result = readEfficiencyReview(
      hostWith({
        reviewEfficiency: () =>
          review({
            status: 'attention',
            sampledFailures: 2,
            totalFailures: 2,
            findings: [finding],
            message: '1 tool shows repeated slow or failing work.',
          }),
      })
    );

    expect(result.status).toBe('attention');
    expect(result.findings).toEqual([finding]);
    expect(result.sampledFailures).toBe(2);
  });

  it('builds a fixed unavailable review with no stale numbers', () => {
    const result = unavailableReview('service not mounted');

    expect(result).toEqual({
      scope: 'recent-tool-calls',
      status: 'unavailable',
      traceAvailable: false,
      persistence: 'in-memory',
      sampledCalls: 0,
      sampledFailures: 0,
      totalCalls: 0,
      totalFailures: 0,
      sampleCoverage: 0,
      averageMs: 0,
      findings: [],
      message: 'service not mounted',
      automaticChanges: false,
    });
  });
});
