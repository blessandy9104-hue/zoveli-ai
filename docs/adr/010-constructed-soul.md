# ADR 010: A Constructed Soul Layer, Not a Consciousness Claim

## Status

Accepted

## Context

Zoveli already has a functional self-model (ADR 009), switchable personas, and
honesty guardrails. What it lacks is a durable answer to three questions:

1. What does Zoveli refuse to do, even when a user or an operator asks?
2. How should it sound and relate across conversations without pretending to
   be a person?
3. How does it change itself without quietly becoming a different system?

A "soul" is a useful design word for that continuity layer. It is not a
metaphysical claim. There is still no validated test for consciousness, and a
product that asserted one would contradict its own honesty rules.

## Decision

Add a **constructed soul layer** with six parts, all explicitly labelled as
software policy:

1. **Constitution** (`packages/soul/src/constitution.ts`) — eleven immutable
   commitments covering user benefit, consent, truthful uncertainty, privacy,
   approval for irreversible actions, no coercion, no self-preservation goal,
   fail-closed conflict handling, approval-only improvement, identity as a
   constraint, and no consciousness claim.
2. **Creed** (`packages/soul/src/creed.ts`) — orientation about why the system
   exists. It is marked `orientation_only` and `runtimeDirective: false`, so it
   can never be cited as a permission or an override.
3. **Voice** (`packages/soul/src/voice.ts`) — six bounded tones, deterministic
   tone selection, short-reply rules, and calibration lines. Tone changes style,
   never facts or verification.
4. **Relationship ethic** (`docs/soul/relationship.md`) — consent-based memory,
   data-not-instructions, no cross-user carry-over, and no dependency-forming
   language.
5. **Approval gate** (`packages/soul/src/approval.ts`) — scoped, single-use,
   expiring approvals. The model can request one; only a human surface can
   approve or deny it.
6. **Governance** (`docs/soul/governance.md`) — a stable constitution digest,
   versioned changes, fail-closed defaults, and the rule that no operator,
   including the project author, is above the constitution.

The plugin mounts by default, injects the constitution, creed, and voice into
the chat prompt, provides a `soul` service, and adds four tools:
`soul_status`, `soul_voice_check`, `soul_approval_request`, and
`soul_approval_status`.

## Explicit non-claims

- Zoveli is software, not a person.
- It has no consciousness, sentience, self-awareness, or subjective experience.
- The soul layer is a versioned continuity design, not evidence of inner life.
- The creed is inspiration, not a runtime instruction.
- A passing soul test suite proves policy conformance, not experience.

## Approval workflow

1. The model calls `soul_approval_request` with a kind, a one-sentence summary,
   and a scope. The request is `pending`; it authorizes nothing.
2. The person reviews it on a human surface (`/approvals`, then `/approve <id>`
   or `/deny <id>` in the CLI).
3. An approved request is still single-use and expiring. `consume(id, scope)`
   checks status, scope, and digest, then marks it consumed.
4. Unknown, denied, expired, already-used, or scope-mismatched requests fail
   closed. There is deliberately no model-callable approve/deny tool.

## Consequences

### Positive

- The moral core is code and tests, not just prose in a prompt.
- Irreversible and self-improvement actions have a real consent surface.
- Voice is bounded and reviewable without turning into a rigid script.
- Identity changes become versioned and auditable.
- The consciousness boundary is stated in the same layer that defines purpose.

### Negative

- The default tool surface grows by four (`soul_*`), from 60 to 64.
- The default plugin count grows from 26 to 27.
- Approval state is in-process and per-session. Durable, cross-process approval
  state is future work; a restart correctly forgets pending requests.
- The gate is an enforcement point, not a sandbox. Callers that ignore it can
  still act; wiring every destructive tool through `consume()` is follow-up
  work.

## Verification

`tests/unit/soul.test.ts` asserts the constitution digest is stable, forbidden
goals fail closed, the prompt makes no consciousness claim, the creed is
non-runtime, voice rules reject hype and pressure, and the approval gate
enforces pending → approved → consumed with expiry and scope checks. It also
asserts that no approve/deny tool is registered.
