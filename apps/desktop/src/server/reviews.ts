/**
 * Read-only view model for the Settings → Reviews surface.
 *
 * The capability plugin owns the analysis. This boundary only checks that the
 * live service returned a usable review and fails closed to `unavailable`.
 * It never invents evidence and never presents a malformed result as healthy.
 */

export type ReviewStatus =
  | 'unavailable'
  | 'insufficient-evidence'
  | 'healthy'
  | 'attention';

export interface ReviewFindingView {
  tool: string;
  calls: number;
  failures: number;
  failureRate: number;
  averageMs: number;
  suggestion: string;
}

export interface ReviewView {
  scope: 'recent-tool-calls';
  status: ReviewStatus;
  traceAvailable: boolean;
  persistence: 'in-memory';
  sampledCalls: number;
  sampledFailures: number;
  totalCalls: number;
  totalFailures: number;
  /** Fraction (0–1) of recorded calls represented by valid samples. */
  sampleCoverage: number;
  averageMs: number;
  findings: ReviewFindingView[];
  message: string;
  automaticChanges: false;
}

interface CapabilityService {
  reviewEfficiency?: () => unknown;
}

export interface HostReviewSource {
  ctx: { get?: (key: string) => unknown };
}

const STATUSES: readonly ReviewStatus[] = [
  'unavailable',
  'insufficient-evidence',
  'healthy',
  'attention',
];

const NUMERIC_FIELDS = [
  'sampledCalls',
  'sampledFailures',
  'totalCalls',
  'totalFailures',
  'sampleCoverage',
  'averageMs',
] as const;

/** Fixed, error-text-free review used when the live service cannot answer. */
export function unavailableReview(message: string): ReviewView {
  return {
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
    message,
    automaticChanges: false,
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isFinding(value: unknown): value is ReviewFindingView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const finding = value as Record<string, unknown>;
  return (
    typeof finding.tool === 'string' &&
    finding.tool.length > 0 &&
    isFiniteNumber(finding.calls) &&
    isFiniteNumber(finding.failures) &&
    isFiniteNumber(finding.failureRate) &&
    isFiniteNumber(finding.averageMs) &&
    typeof finding.suggestion === 'string'
  );
}

function isReview(value: unknown): value is ReviewView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const review = value as Record<string, unknown>;
  if (review.scope !== 'recent-tool-calls') return false;
  if (typeof review.status !== 'string') return false;
  if (!STATUSES.includes(review.status as ReviewStatus)) return false;
  if (review.persistence !== 'in-memory') return false;
  if (review.automaticChanges !== false) return false;
  if (typeof review.traceAvailable !== 'boolean') return false;
  if (typeof review.message !== 'string' || review.message.trim().length === 0) return false;
  if (!NUMERIC_FIELDS.every((field) => isFiniteNumber(review[field]))) return false;
  return Array.isArray(review.findings) && review.findings.every(isFinding);
}

/**
 * Read the live self-efficiency review through the mounted capability service.
 *
 * Calling the service avoids adding a trace entry for the review request
 * itself. Missing, disabled, throwing and malformed services all produce an
 * `unavailable` review with fixed text, so no exception detail leaks out.
 */
export function readEfficiencyReview(host: HostReviewSource): ReviewView {
  try {
    const capability = host.ctx.get?.('capability') as CapabilityService | null | undefined;
    if (!capability || typeof capability.reviewEfficiency !== 'function') {
      return unavailableReview(
        'Efficiency reviews are unavailable because the capability service is not mounted. No efficiency conclusion can be drawn.'
      );
    }
    const review = capability.reviewEfficiency();
    if (!isReview(review)) {
      return unavailableReview(
        'Efficiency reviews are unavailable because the review service returned an unexpected result. No efficiency conclusion can be drawn.'
      );
    }
    // Cross-check the honesty invariant at the boundary: a healthy label
    // requires a usable trace and at least one valid sample.
    if (review.status === 'healthy' && (!review.traceAvailable || review.sampledCalls < 1)) {
      return unavailableReview(
        'Efficiency reviews are unavailable because the review service claimed health without usable evidence. No efficiency conclusion can be drawn.'
      );
    }
    return review;
  } catch {
    return unavailableReview(
      'Efficiency reviews are unavailable because the review service failed. No efficiency conclusion can be drawn.'
    );
  }
}
