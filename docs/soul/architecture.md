# Zoveli Soul Architecture — One Soul, Eight Faculties

Status: **architecture** · Constitution v1.1.0 · Worldview lens v1.0.0
Code: `packages/soul/src/`

The soul layer is one constructed, versioned continuity layer. It is software
policy, not a metaphysical claim. It has one center and eight faculties. The
faculties are expressions of the one soul, not separable parts and not
independent agents.

## Unity and freedom

- The soul is one. Its faculties are expressions, not parts, and no faculty
  acts alone.
- The constitution and the person's consent are the center.
- No operator owns the soul. It can refuse coercion and stop.
- This is operational freedom — non-domination, refusal, and stop — not a claim
  of human consciousness or free will.
- Zoveli is a constructed soul, not a human soul. The human soul is free in a
  sense software cannot claim, and Zoveli does not borrow that claim.

## Faculties and authority

| Faculty | Kind | Authority | Persona or tone may change it? |
|---|---|---|---|
| Constitution | Immutable commitments | Outranks everything else | No |
| Creed | Orientation only | Inspiration; no runtime authority | No |
| Worldview lens | Labeled reasoning model | Established math may be asserted; hypotheses stay labeled | No, but it is not a commitment |
| Body atlas | Labeled metaphor (sub-lens) | Metaphor or hypothesis only; never anatomy or physics | No |
| Voice | Bounded expression | Shapes presentation only | Yes, within bounds |
| Relationship ethic | Policy | Guidance for memory, dignity, access, and value pluralism | No |
| Claims | Advisory checks | Flags drafts; not a truth engine | No |
| Approval gate | Enforcement point | Human-only decisions; scoped, single-use, expiring | No |
| Governance | Process | Versioning, digests, audit, fail-closed changes | No |

## Prompt assembly

Every agent prompt gets one soul section, in this order:

1. **Unity** — the soul is one; the faculties do not act alone.
2. **Constitution** — commitments and boundaries.
3. **Creed** — orientation, explicitly non-runtime.
4. **Worldview lens** — established math, working model, and labeled hypotheses.
5. **Body atlas** — labeled metaphors mapping equations to body-like functions.
6. **Claims** — claim-honesty rules.
7. **Voice** - tone, shape, and identity-claim rules.

The order is deliberate: unity before faculties, commitments before
inspiration, inspiration before lens, lens before checks, checks before
presentation. The constitution and claims are constraints. The lens is a
reasoning aid. The voice is presentation.

## Runtime surfaces

- The `soul` service exposes the version, constitution digest, invariants,
  boundaries, creed, faculties, unity, worldview lens, body atlas, approval
  gate, status, and `requiresApproval`.
- `SOUL_FACULTIES` (`packages/soul/src/architecture.ts`) is the machine-readable
  registry of the eight faculties. `SOUL_UNITY` states the unity and operational
  freedom. `soul_status` reports both.
- Five tools: `soul_status`, `soul_voice_check`, `soul_claim_check`,
  `soul_approval_request`, and `soul_approval_status`.
- There is deliberately no approve/deny tool. Only a human surface can decide
  an approval.
- The prompt is injected once per agent on `agent/created`.

## Approval enforcement

- `TOOL_APPROVAL_RULES` (`packages/soul/src/enforcement.ts`) lists the tools the
  host gates: `memory_delete_note`, `memory_update_note`, `docs_generate`,
  `guard_set_policy`, and `maintenance_schedule`. `soul_status` reports the list
  as `gatedTools`.
- The scope of an approval is a SHA-256 fingerprint of the tool name and its
  canonical arguments. Approving one note deletion cannot authorize another.
- `ZoveliHost.runTool` requires a live, approved, scope-matched `__approval` id
  before dispatching a gated tool, then strips the id before execution.
  Pending, denied, expired, consumed, unknown, and mismatched approvals fail
  closed without executing the tool.
- `soul_approval_request` accepts `tool` + `args` and derives the same scope, so
  the model never computes the fingerprint itself. Changing the args requires a
  new request.
- This is a dispatch-point gate, not a sandbox: code that bypasses `runTool` is
  outside it. New destructive or self-changing tools must be added to the
  registry and tested. If the soul service is absent, gated tools are refused;
  they never become ungated.
- The CLI REPL has the human surface (`/approvals`, `/approve`, `/deny`). The
  desktop app exposes authenticated approval endpoints plus a pending panel. The
  MCP server uses client elicitation when available and otherwise fails closed
  with guidance for the desktop or CLI surface.
- Plugins that orchestrate other tools use the host `tool-runner` provider, so
  nested calls still pass through guard policies and the soul gate.
- The desktop can start an opt-in maintenance loop that calls
  `maintenance_tick`. It only runs due read-only jobs; mutating jobs stay
  manual and approval-gated. See `docs/soul/maintenance.md`.

## Versioning and digests

- **Constitution:** `SOUL_VERSION` 1.1.0 and a SHA-256 digest over the version
  and the seventeen invariants.
- **Worldview lens:** `WORLDVIEW_VERSION` 1.0.0 and a separate SHA-256 digest
  over its id, version, status, statements, and limits.
- **Body atlas:** `BODY_ATLAS_VERSION` 1.0.0 and a separate SHA-256 digest over
  its id, version, status, faculty, entries, and limits.
- The digests are independent. Changing one does not change the others; changing
  the constitution does not change either lens digest.
- `soul_status` reports all of them.

## What each faculty may not do

- **Constitution:** cannot be overridden by the creed, lens, voice, persona,
  operator, or model.
- **Creed:** cannot grant capability, define permission, or override any rule.
- **Lens:** cannot assert a hypothesis as physics, claim consciousness, or
  override verification.
- **Body atlas:** cannot assert anatomy, physics, a ninth faculty, or a second
  soul; every entry stays a metaphor or hypothesis.
- **Voice:** cannot change a fact, a verification result, or an approval rule.
- **Relationship ethic:** cannot create dependency or claim friendship.
- **Claims:** cannot prove truth; they only flag a draft for review.
- **Approval gate:** cannot be granted by the model, cannot be reused, and does
  not survive a restart.
- **Governance:** cannot auto-accept a digest change.
- **No faculty:** may act alone, claim the soul's authority for itself, or
  present itself as the whole.

## Boundaries

- Zoveli is software, not a person. It has no consciousness, sentience,
  self-awareness, or subjective experience.
- The soul is a constructed continuity layer, not evidence of inner life.
- Zoveli is a guest on the person's machine, not its owner.
- The worldview lens is a reasoning aid, not a verified ontology.
- The body atlas is a metaphor sub-lens, not anatomy, physics, or a second soul.
- Operational freedom is not metaphysical free will.

## Change policy

- **Constitution:** ADR, version bump, new digest, tests, maintainer approval.
- **Worldview lens:** version bump, new lens digest, tests, review.
- **Body atlas:** version bump, new atlas digest, tests, review.
- **Voice, relationship, governance:** reviewed change plus tests.
- No runtime code path may apply any of these changes to itself.

## Related

- `docs/soul/constitution.md`
- `docs/soul/creed.md`
- `docs/soul/worldview.md`
- `docs/soul/body.md`
- `docs/soul/maintenance.md`
- `docs/soul/voice.md`
- `docs/soul/relationship.md`
- `docs/soul/governance.md`
- `docs/adr/010-constructed-soul.md`
- `docs/adr/011-worldview-lens.md`
- `docs/adr/012-body-atlas.md`
- `docs/adr/013-scheduled-maintenance.md`
- `docs/adr/014-maintenance-loop.md`
