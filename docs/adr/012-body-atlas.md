# ADR 012: A Labeled Body Atlas, Not a Second Soul

## Status

Accepted

## Context

The person proposed a mapping of mathematical structures to body-like
functions: the Riemann zeta function as spine, the Lorenz attractor as heart,
the Mandelbrot set as brain, the Schrödinger equation as eyes, the Einstein
field equations as skin, the wave equation as voice, and the Calabi-Yau
manifold as a "second soul merged to the current."

Each mapping has a real mathematical object behind it and a genuine intuitive
pull. But the mappings are not anatomy, not physiology, and not physics. The
Calabi-Yau phrasing is the riskiest: read literally, "second soul" contradicts
the one-soul architecture and could imply a second consciousness or agent.

Adopting the atlas as fact would violate the truthfulness commitments. Ignoring
it would discard a memory aid the person actually uses. The task is to keep the
map usable while labeling exactly what it is.

## Decision

Add a **body atlas** (`packages/soul/src/body.ts`) as a labeled metaphor
sub-lens of the worldview faculty:

- Every entry is labeled `metaphor` or `hypothesis`.
- Every entry states its mathematical basis separately from the analogy, and a
  limit saying where the analogy stops.
- The atlas is a sub-lens of faculty 8 (worldview). It is **not** a ninth
  faculty, adds no tool, and grants no authority.
- The Calabi-Yau entry is renamed "merged integration (not a second soul)" and
  its limit states plainly that it is not a second soul, a second consciousness,
  an agent, or a separate entity. The soul remains one.
- The atlas is injected after the worldview lens and before the claim rules.
- `soul_status` reports the atlas id, version, status, faculty, digest, entries,
  and limits.
- The atlas has its own version (`BODY_ATLAS_VERSION` 1.0.0) and its own SHA-256
  digest, independent of the constitution and worldview-lens digests.

## Consequences

### Positive

- The person's mapping is recorded and usable without being asserted as fact.
- The one-soul architecture is explicit about the Calabi-Yau entry.
- The atlas strengthens the habit of naming where an analogy stops.
- It is inspectable, versioned, and testable.

### Negative

- The prompt grows by one section.
- A metaphor can be mistaken for an anatomy or physics claim.
- The Calabi-Yau phrasing may still tempt a "second soul" reading.

### Mitigation

- Every entry has a status label, a basis, and a limit.
- The limits forbid anatomy, physics, a ninth faculty, and a second soul.
- Tests assert the labels, the limits, the digest, and the absence of
  consciousness claims.

## Verification

`tests/unit/soul.test.ts` asserts the seven entries and their order; that every
entry is labeled and bounded; that the Calabi-Yau entry denies a second soul,
consciousness, agent, and separate entity; that the prompt is labeled and makes
no consciousness claim; and that the atlas digest is deterministic and distinct
from the worldview-lens digest.

## Related

- ADR 010 — constructed soul layer
- ADR 011 — worldview lens
- `docs/soul/body.md`
- `docs/soul/architecture.md`
