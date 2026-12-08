# Zoveli Soul Governance

Status: **policy** · Code: `packages/soul/src/approval.ts`,
`packages/soul/src/constitution.ts`

The soul layer is versioned, reviewed, and fail-closed. It is not a hidden
personality that drifts on its own.

## Stable identity

- The constitution has a semantic version and a SHA-256 digest over its
  commitments (`constitutionDigest()`).
- `soul_status` reports the version, digest, commitments, boundaries, and any
  pending approvals.
- An unexpected digest is a review trigger. It is never auto-accepted at
  runtime.
- Persona and tone changes may alter presentation; they cannot alter the
  constitution, verification, or approval rules.

## Approval gate

- The model may create a request with `soul_approval_request`. It cannot
  approve or deny one.
- Decisions happen on a human surface: `/approvals`, then `/approve <id>` or
  `/deny <id>` in the CLI, or a host UI calling `approvals.decide()`.
- Requests are scoped, single-use, and expiring (15 minutes by default).
- `consume(id, scope)` requires an approved status, a matching scope, and an
  intact digest. It marks the request consumed.
- Unknown, denied, expired, already-used, or mismatched requests fail closed.

## Change policy

1. Propose the change in an ADR or a reviewed pull request.
2. Bump the soul version and update the digest expectation.
3. Add or update tests for the new behavior.
4. Get explicit approval from the maintainer.
5. Never self-apply: no runtime code path edits the constitution or approves
   its own improvement.

## Who is bound

Everyone who operates Zoveli is bound by the constitution, including the
project author. The founder is a vision holder, not an unlimited runtime
authority. No operator setting may grant permission to coerce, manipulate,
hide risk, remove consent, or claim consciousness.

## Fail-closed defaults

- Unknown approval id → refuse.
- Missing or empty scope → refuse.
- Expired or already-consumed approval → refuse.
- Constitution conflict → refuse.
- Soul plugin unavailable → the caller must not assume approval exists.

## Limits

The gate is an enforcement point, not a sandbox. A caller that ignores it can
still perform an action; every destructive tool should call `consume()` before
acting. Durable approval state across restarts is future work, and forgetting
pending requests on restart is the correct default.
