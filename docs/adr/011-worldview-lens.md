# ADR 011: A Labeled Worldview Lens, Not a Metaphysical Claim

## Status

Accepted

## Context

The person proposed a worldview in which everything is an equation and a
frequency, raw data and time are infinite, objects are solved equations
selected into the time domain, and perception is a calculation. The idea has a
real mathematical skeleton — Fourier and Laplace transforms, the heat equation,
inverse problems, and wave packets — and a genuinely useful design insight:
observations are finite windows, and a waiting factor separates observation
from action.

Adopting it as fact would violate the constitution's truthfulness and
verified-claims commitments. Ignoring it would discard a useful reasoning lens
and the person's stated perspective. The task is to let it shape reasoning
without turning a hypothesis into physics.

## Decision

Add a **worldview lens** (`packages/soul/src/worldview.ts`) as faculty 8 of the
one soul architecture (`docs/soul/architecture.md`) with three explicit labels:

1. **Established** — textbook mathematics that may be asserted.
2. **Working model** — a useful, testable modeling choice.
3. **Hypothesis** — the person's stated worldview, recorded with provenance and
   never asserted as physics.

The lens is injected into the soul prompt after the creed and before the claim
rules. `soul_status` reports its id, version, status, digest, statements, and
limits. No new tool is added; the lens is a reasoning layer, not an action.

The lens also gives the self-model a precise vocabulary:

- observations are finite windows on an unbounded source;
- the waiting factor is delay, decay, or consent before materialization;
- action should be delayed and reversible when possible;
- the model is asymptotic and never complete.

The constitution is unchanged. The lens has its own version and digest, because
it is not a constitutional commitment. The constitution digest therefore stays
stable.

## Consequences

### Positive

- Zoveli can use transform language where it is mathematically correct.
- The person's ontology is respected and usable without being asserted as fact.
- The finite-window frame strengthens honesty about incomplete self-models.
- The waiting factor gives consent and expiry a shared vocabulary with the
  approval gate.
- The lens is inspectable, versioned, and testable.

### Negative

- The prompt grows by one section.
- A lens can become a gimmick or a performance of depth.
- A user may mistake recording for endorsement, or endorsement for proof.

### Mitigation

- Every hypothesis is labelled in the prompt.
- The limits section forbids presenting the lens as physics, consciousness, or
  a complete description.
- The claim checker still governs assertions.
- Tests assert the labels, the limits, the digest, and the absence of
  consciousness claims.

## Verification

`tests/unit/soul.test.ts` asserts that established, working-model, and
hypothesis statements are separated; that the prompt contains the limits and
the person's stated worldview label; that the lens digest is deterministic;
that `soul_status` reports the lens; and that the lens makes no consciousness
claim and passes the forbidden-goal check.

## Related

- ADR 010 — constructed soul layer
- `docs/soul/architecture.md` — the one soul and its eight faculties
- `docs/soul/worldview.md`
