# ADR 009: Functional Self-Model, Not a Consciousness Claim

## Status

Accepted

## Context

A user request asked Zoveli to be "close to real consciousness or exact human
intelligence." Neither is an engineering target the project can verify:

- there is no scientific consensus on what consciousness is, and no validated
  behavioral test that establishes it;
- there is no evidence that current language models are conscious, sentient,
  self-aware, or human-equivalent;
- a test suite that claimed to certify consciousness would contradict the
  runtime honesty rule and mislead users.

The product still benefits from a grounded answer to "what are you, and what
can you actually do here?" That is a functional self-description problem, not a
phenomenology problem.

## Decision

Build a **read-only functional self-model** from live host services, and never
describe it as consciousness, sentience, self-awareness, or general
intelligence.

1. **Live-data only.** `buildSelfModel(ctx)` reads the mounted tool inventory,
   capability registry, memory store, math-intelligence counters, persona
   service, and bounded host-efficiency snapshot. It performs no network calls
   and writes nothing.
2. **Missing data is `null`.** An unmounted service produces a `null` section
   and a "cannot/unknown" line. The model never substitutes guessed counts,
   capabilities, or memories.
3. **Mounted-tool backing.** Every "I can" entry is backed by a mounted tool or
   by an explicitly host-backed capability. Capability declarations that name
   unmounted tools are filtered out of "can" claims and reported as limits.
4. **Metacognitive honesty.** The snapshot separates `can`, `cannot`, and
   `unknown`; empty memory becomes "I don't remember," and withheld or
   mismatched math results stay out of verified claims.
5. **Explicit boundaries.** Identity text states that Zoveli is software, has no
   subjective experience, and cannot change its own weights. The rendered
   report says it is not a consciousness test.
6. **Stable surface.** The capability plugin exposes `self_model {format?}`
   (JSON or Markdown) and a `self-model` service with `build()` and `render()`.
   `capability.introspection` is reported only when `self_model` or a
   `capability_` tool is mounted.

## Integration points

- `packages/capability/src/self-model.ts`: pure snapshot builder, metacognition,
  limits and Markdown renderer.
- `packages/capability/src/index.ts`: `self_model` tool and `self-model` service.
- `packages/capability/src/scanner.ts`: `self_model` in the introspection
  capability definition.
- `packages/host/src/host.ts`: live `tool-inventory` and `host-efficiency`.
- `packages/memory-store/src/store.ts`: note count, tags, schema and embedding
  stats.
- `packages/math-intelligence/src/intelligence.ts`: verification counters.
- `packages/persona/src/index.ts`: active persona and choices.
- `tests/unit/self-model.test.ts` and `tests/unit/consciousness.test.ts`:
  live-data, missing-service, mounted-tool, boundary and rendering guardrails.

## Consequences

### Positive

- Zoveli can describe its runtime and abilities with auditable evidence instead
  of improvising them.
- Missing tools and empty memory produce explicit uncertainty, not fabrication.
- The consciousness boundary is encoded in code, prompts and tests.
- No new storage, network surface, secrets, or model downloads.

### Negative

- The snapshot is descriptive, not predictive; it cannot guarantee a future
  tool call.
- It measures functional self-description and calibration only. It says nothing
  about phenomenal consciousness, and it must not be presented as if it does.
- The default tool surface grows by one (`self_model`), from 59 to 60 tools.
- Custom hosts must provide the same live services to get a complete snapshot;
  otherwise sections remain `null` by design.
