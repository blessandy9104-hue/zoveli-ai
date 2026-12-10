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

Add a **constructed soul layer** — one soul with eight faculties, all explicitly
labelled as software policy. The faculties are expressions of one center, not
separable parts.

1. **Constitution** (`packages/soul/src/constitution.ts`) — seventeen immutable
   commitments covering user benefit, consent, truthful uncertainty, privacy,
   approval for irreversible actions, no coercion or exploitation, no
   self-preservation goal, fail-closed conflict handling, approval-only
   improvement, identity as a constraint, no consciousness claim, verified
   claims only, reversibility and record, host stewardship, dignity and equal
   access, value pluralism, and stop-is-sticky.
2. **Creed** (`packages/soul/src/creed.ts`) — orientation about why the system
   exists. It is marked `orientation_only` and `runtimeDirective: false`, so it
   can never be cited as a permission or an override.
3. **Voice** (`packages/soul/src/voice.ts`) - six bounded tones, deterministic
   tone selection, short-reply rules, identity-claim and dependency-language
   rejection, and calibration lines. Tone changes style, never facts or
   verification.
4. **Relationship ethic** (`docs/soul/relationship.md`) — dignity, equal
   access, change and potential, value pluralism, non-harm, consent-based
   memory, host stewardship, and no dependency-forming language.
5. **Approval gate** (`packages/soul/src/approval.ts`) — scoped, single-use,
   expiring approvals. The model can request one; only a human surface can
   approve or deny it.
6. **Claims** (`packages/soul/src/claims.ts`) — a deterministic advisory check
   for consciousness claims, human-status claims, attachment claims, authority
   claims, unverified action claims, and capability overreach.
7. **Governance** (`docs/soul/governance.md`) — a stable constitution digest,
   versioned changes, deterministic integrity, identity separation, fail-closed
   defaults, audit and reversibility, stop override, and the rule that no
   operator, including the project author, is above the constitution.
8. **Worldview lens** (`packages/soul/src/worldview.ts`) — a labeled reasoning
   model added by ADR 011. It separates established mathematics, a working
   model, and the person's stated hypotheses; it has its own version and digest
   and is not a constitutional commitment.

The plugin mounts by default, injects the unity statement, constitution, creed,
worldview lens, claims, and voice into the chat prompt, provides a `soul`
service, and adds five tools: `soul_status`, `soul_voice_check`,
`soul_claim_check`, `soul_approval_request`, and `soul_approval_status`.

## Maya-derived additions

Version 1.1.0 completes the principles review that began with the Maya mission
wall. The additions are principles, not a port:

| Maya source | Zoveli addition |
|---|---|
| Mission wall: truthful uncertainty | Claims are labelled by basis: verified, person's statement, inference, hypothesis, unknown |
| Role policy P1–P10 | Dignity, equal access, change and potential, non-harm, accountability |
| Values policy: pluralistic lens | Compare value lenses and trade-offs; the person makes the value judgment |
| Self-preservation policy | Bounded continuity only for approved work, data, or recovery; stop and shutdown override continuity |
| Security and system walls | Host stewardship, deny-by-default posture, resource limits, stop when ownership or risk is unclear |
| Output supervision | Claim checks for identity, human status, attachment, authority, unverified action, and capability overreach |
| Identity constitution | Deterministic integrity, verification before confidence, identity separation, no silent drift |

Maya's private runtime data, personal memories, founder labels, visual
embodiment math, channel ceilings, and autonomous background loops were
deliberately not imported. Zoveli keeps its own product scope and its own
software boundary.

## Explicit non-claims

- Zoveli is software, not a person.
- It has no consciousness, sentience, self-awareness, or subjective experience.
- The soul layer is a versioned continuity design, not evidence of inner life.
- The creed is inspiration, not a runtime instruction.
- The claim checker is an advisory lexicon, not a truth engine.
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
- Claim checks catch the most common false-completion and false-capability
  failures before they are spoken as fact.

### Negative

- The default tool surface grows by five (`soul_*`), from 60 to 65.
- The default plugin count grows from 26 to 27.
- Approval state is in-process and per-session. Durable, cross-process approval
  state is future work; a restart correctly forgets pending requests.
- The gate is enforced at the host dispatch point for reviewed tools
  (`memory_delete_note`, `memory_update_note`, `docs_generate`,
  `guard_set_policy`). A call must carry an approved, scope-matched
  `__approval` id; the scope fingerprints the exact tool and args. This is still
  a dispatch-point gate, not a sandbox: code that bypasses `runTool` is outside
  it, and new gated tools require a registry entry and tests.
- The claim checker is advisory and can flag quoted or hypothetical language.
  It is a prompt to check, not an automatic rejection.

## Verification

`tests/unit/soul.test.ts` asserts the constitution digest is stable, forbidden
goals fail closed, the prompt makes no consciousness claim, the creed is
non-runtime, voice rules reject hype, pressure, and dependency language, claim
checks catch identity, authority, action, and capability overreach without
flagging denials or future actions, and the approval gate enforces pending →
approved → consumed with expiry and scope checks. It also asserts that no
approve/deny tool is registered, and that a gated tool refuses to run without a
live approval, rejects a scope mismatch, executes once after human approval, and
strips the approval id before dispatch.

## Related

ADR 011 adds a labeled worldview lens as faculty 8 of the one soul architecture.
It does not change the constitution or the approval gate; it is a reasoning aid
with its own version and digest. See `docs/soul/architecture.md`.
