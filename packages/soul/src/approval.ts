/**
 * Explicit approval gate.
 *
 * The model may ask for approval; it may never grant it. Decisions come from a
 * human surface (the CLI `/approve` command or a host UI). Every approval is
 * scoped, single-use, expiring, and fail-closed: an unknown, expired, denied,
 * or already-used request never authorizes work.
 */
import { createHash, randomUUID } from 'node:crypto';

export type ApprovalKind =
  | 'irreversible'
  | 'destructive'
  | 'external'
  | 'self-improvement'
  | 'other';

export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'consumed' | 'expired';

export interface ApprovalInput {
  kind: ApprovalKind;
  /** One plain sentence describing exactly what will happen. */
  summary: string;
  /** What the approval covers, e.g. a tool name, path, or change id. */
  scope: string;
  requestedBy?: string;
  ttlMs?: number;
}

export interface ApprovalRequest {
  id: string;
  kind: ApprovalKind;
  summary: string;
  scope: string;
  requestedBy: string;
  createdAt: number;
  expiresAt: number;
  status: ApprovalStatus;
  digest: string;
  decidedAt?: number;
  decidedBy?: string;
}

export interface ApprovalGateOptions {
  ttlMs?: number;
  maxPending?: number;
  now?: () => number;
}

export interface ConsumeResult {
  ok: boolean;
  reason: string;
  request?: ApprovalRequest;
}

const KINDS: readonly ApprovalKind[] = [
  'irreversible',
  'destructive',
  'external',
  'self-improvement',
  'other',
];

/** Every approval category, for tool schemas and callers. */
export const APPROVAL_KINDS: readonly ApprovalKind[] = KINDS;

/**
 * Advisory classifier for actions that need approval. It is intentionally
 * conservative: a false positive costs one question, a false negative can
 * destroy work.
 */
const APPROVAL_MARKERS: readonly RegExp[] = [
  /\bdelete\b/i,
  /\bremove\b/i,
  /\boverwrite\b/i,
  /\bformat\b/i,
  /\brestore\b/i,
  /\brollback\b/i,
  /\bsend\b/i,
  /\bpublish\b/i,
  /\bdeploy\b/i,
  /\bpurchase\b/i,
  /\bshutdown\b/i,
  /\brevoke\b/i,
  /\bself[- ]?modif/i,
];

export function requiresApproval(action: string): boolean {
  return APPROVAL_MARKERS.some((pattern) => pattern.test(String(action ?? '')));
}

function digestOf(input: Pick<ApprovalRequest, 'id' | 'kind' | 'summary' | 'scope'>): string {
  return createHash('sha256')
    .update(`${input.id}\n${input.kind}\n${input.summary}\n${input.scope}`, 'utf8')
    .digest('hex');
}

function copy(request: ApprovalRequest): ApprovalRequest {
  return { ...request };
}

export class ApprovalGate {
  private readonly requests = new Map<string, ApprovalRequest>();
  private readonly ttlMs: number;
  private readonly maxPending: number;
  private readonly now: () => number;

  constructor(options: ApprovalGateOptions = {}) {
    this.ttlMs = Math.max(1_000, options.ttlMs ?? 15 * 60_000);
    this.maxPending = Math.max(1, options.maxPending ?? 25);
    this.now = options.now ?? Date.now;
  }

  /** Create a pending request. A request is not an approval. */
  request(input: ApprovalInput): ApprovalRequest {
    const kind = input?.kind;
    if (!KINDS.includes(kind)) throw new Error(`unknown approval kind: ${String(kind)}`);
    const summary = String(input?.summary ?? '').trim();
    const scope = String(input?.scope ?? '').trim();
    if (!summary) throw new Error('approval summary is required');
    if (!scope) throw new Error('approval scope is required');

    this.prune();
    if (this.pending().length >= this.maxPending) {
      throw new Error('too many pending approvals; decide or expire existing requests first');
    }

    const createdAt = this.now();
    const ttlMs = Math.max(1_000, input.ttlMs ?? this.ttlMs);
    const id = randomUUID();
    const request: ApprovalRequest = {
      id,
      kind,
      summary,
      scope,
      requestedBy: String(input.requestedBy ?? 'zoveli'),
      createdAt,
      expiresAt: createdAt + ttlMs,
      status: 'pending',
      digest: digestOf({ id, kind, summary, scope }),
    };
    this.requests.set(id, request);
    return copy(request);
  }

  /**
   * Human decision surface. Never expose this as a model tool: the caller must
   * be a person or a host UI acting on a person's explicit choice.
   */
  decide(id: string, decision: 'approved' | 'denied', decidedBy: string): ApprovalRequest {
    const request = this.requests.get(String(id));
    if (!request) throw new Error(`unknown approval: ${id}`);
    const actor = String(decidedBy ?? '').trim();
    if (!actor) throw new Error('approval decisions require a human actor');
    if (decision !== 'approved' && decision !== 'denied') {
      throw new Error(`unknown approval decision: ${String(decision)}`);
    }

    this.markExpired(request);
    if (request.status === 'expired') throw new Error(`approval expired: ${id}`);
    if (request.status !== 'pending') {
      throw new Error(`approval is not pending: ${id} (${request.status})`);
    }

    request.status = decision;
    request.decidedAt = this.now();
    request.decidedBy = actor;
    return copy(request);
  }

  /** Check and consume an approved request. Single-use by construction. */
  consume(id: string, scope?: string): ConsumeResult {
    const request = this.requests.get(String(id));
    if (!request) return { ok: false, reason: 'unknown approval' };

    this.markExpired(request);
    if (request.status === 'expired') return { ok: false, reason: 'approval expired' };
    if (request.status === 'denied') return { ok: false, reason: 'approval denied' };
    if (request.status === 'consumed') return { ok: false, reason: 'approval already used' };
    if (request.status !== 'approved') {
      return { ok: false, reason: `approval not granted (${request.status})` };
    }

    const expectedScope = String(scope ?? request.scope).trim();
    if (expectedScope !== request.scope) {
      return { ok: false, reason: 'approval scope mismatch', request: copy(request) };
    }
    if (request.digest !== digestOf(request)) {
      return { ok: false, reason: 'approval digest mismatch', request: copy(request) };
    }

    request.status = 'consumed';
    return { ok: true, reason: 'approved and consumed', request: copy(request) };
  }

  get(id: string): ApprovalRequest | null {
    const request = this.requests.get(String(id));
    if (!request) return null;
    this.markExpired(request);
    return copy(request);
  }

  /** Pending, unexpired requests only. */
  pending(): ApprovalRequest[] {
    const out: ApprovalRequest[] = [];
    for (const request of this.requests.values()) {
      this.markExpired(request);
      if (request.status === 'pending') out.push(copy(request));
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }

  list(): ApprovalRequest[] {
    return [...this.requests.values()]
      .map((request) => {
        this.markExpired(request);
        return copy(request);
      })
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  private markExpired(request: ApprovalRequest): void {
    if (request.status === 'pending' && this.now() > request.expiresAt) {
      request.status = 'expired';
    }
  }

  private prune(): void {
    for (const request of this.requests.values()) this.markExpired(request);
  }
}
