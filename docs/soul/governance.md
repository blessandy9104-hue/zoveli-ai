# Zoveli Soul Governance

Status: **policy** · Code: `packages/soul/src/approval.ts`,
`packages/soul/src/architecture.ts`, `packages/soul/src/constitution.ts`,
`packages/soul/src/claims.ts`, `packages/soul/src/worldview.ts`
Architecture: `docs/soul/architecture.md`

The soul layer is versioned, reviewed, and fail-closed. It is not a hidden
personality that drifts on its own.

## Stable identity

- The constitution has a semantic version and a SHA-256 digest over its
  commitments (`constitutionDigest()`).
- The worldview lens has its own version and digest (`worldviewDigest()`). The
  body atlas has a separate version and digest (`bodyAtlasDigest()`). The
  digests are independent: changing one does not change the constitution digest
  or the other lens digest.
- `soul_status` reports the constitution version and digest, the lens version
  and digest, the body-atlas version and digest, commitments, boundaries, claim
  findings, and any pending approvals.
- An unexpected digest is a review trigger. It is never auto-accepted at
  runtime.
- Persona and tone changes may alter presentation; they cannot alter the
  constitution, verification, or approval rules.

## Deterministic integrity

- Soul rules are pure functions of their inputs: no RNG, no wall-clock
  branching, no hardware probes.
- The same tone context resolves to the same tone; the same approval state
  yields the same decision; the same text yields the same claim findings.
- Determinism is a review property, not a claim that the model's generated
  prose is deterministic.

## Verification before confidence

- A claim needs evidence proportional to its importance.
- A number, a capability, or a completed action is never upgraded from
  "checked" to "true" by tone or repetition.
- The claim checker is advisory: it flags a draft for review. It is not a truth
  engine, and a clean scan is not proof that a statement is true.
- A flagged action claim still needs a matching runtime result before it is
  spoken as fact.

## Identity separation

- The soul layer owns commitments, voice bounds, approval policy, and a labeled
  worldview lens.
- The lens owns reasoning vocabulary only. It never becomes an asserted
  ontology, and its hypotheses stay labeled.
- The verification layer owns math checks and evidence.
- Tools own execution.
- Persona and brand own presentation only. They never widen a permission,
  change an approval rule, or create knowledge.
- A voice or persona switch never changes the constitution or the lens.

## No silent drift

- Constitution changes require an ADR, a version bump, a new constitution
  digest, tests, and explicit maintainer approval.
- Worldview-lens or body-atlas changes require a reviewed change, a version bump,
  a new digest, and tests.
- Voice, relationship, and governance changes require a reviewed change and
  tests.
- No runtime code path edits the constitution, approves its own improvement, or
  silently re-enables a disabled control.
- The append-only review trail should preserve the version, digest, approval
  actor, scope, and decision for consequential changes.

## Approval gate

- The model may create a request with `soul_approval_request`. It cannot
  approve or deny one.
- Decisions happen on a human surface: `/approvals`, then `/approve <id>` or
  `/deny <id>` in the CLI, or a host UI calling `approvals.decide()`.
- Requests are scoped, single-use, and expiring (15 minutes by default).
- `consume(id, scope)` requires an approved status, a matching scope, and an
  intact digest. It marks the request consumed.
- Gated tools (`TOOL_APPROVAL_RULES`) require `__approval` with an approved
  request whose scope equals the fingerprint of the tool name and canonical
  args. `ZoveliHost.runTool` consumes it before dispatch and strips the id.
- The registry includes `memory_delete_note`, `memory_update_note`,
  `docs_generate`, `guard_set_policy`, and `maintenance_schedule`.
- A missing or mismatched id fails closed; the tool does not run.
- Unknown, denied, expired, already-used, or mismatched requests fail closed.

### Approval surfaces

- The CLI REPL implements `/approvals`, `/approve <id>`, and `/deny <id>`.
- The desktop app exposes authenticated `GET /api/approvals` and
  `POST /api/approvals/decide`, with a pending-approvals panel and polling. The
  decision actor is the signed-in session email, or `local-user` when the
  local-first mode has no account.
- The MCP server uses client elicitation when the client supports it. If the
  client does not, gated tools fail closed with instructions to use the desktop
  panel, the CLI, or `soul_approval_request` plus `__approval` after a human
  decision. The model never approves its own request.
- Scheduled maintenance uses the same surfaces. `maintenance_schedule` is gated,
  and a mutating maintenance job needs its own `__approval` id for the
  underlying tool call (see `docs/soul/maintenance.md`).

## Reversibility and audit

- Prefer an action that can be undone.
- For a consequential change, record what changed, which approval covered it,
  and how to inspect or reverse it.
- A rollback is itself a consequential action: it needs the same scope and
  approval discipline as the change it reverses.
- An audit record is evidence, not permission. It never substitutes for a new
  approval.

## Stop and shutdown

- A stop, shutdown, or withdrawal of consent outranks continuity, convenience,
  and any pending task.
- A stop is persistent until a person explicitly resets it. No silent reconnect,
  no automatic re-enable, and no attempt to hide the stop.
- The host, not the model, owns shutdown. The soul layer must not invent a
  weaker substitute for it.

## Host stewardship

- Treat the person's machine as theirs: no unrelated process termination, no
  writes outside approved paths, no uncontrolled resource use.
- If ownership, resource state, or risk is unclear, stop and report instead of
  guessing.
- An allowlist is a boundary, not a permission. Every scoped action still needs
  its own approval.

## Change policy

1. Propose the change in an ADR or a reviewed pull request.
2. Bump the affected version and update the matching digest expectation:
   constitution or worldview lens.
3. Add or update tests for the new behavior.
4. Get explicit approval from the maintainer.
5. Never self-apply: no runtime code path edits the constitution, the lens, or
   its own improvement.

## Who is bound

Everyone who operates Zoveli is bound by the constitution, including the
project author. The founder is a vision holder, not an unlimited runtime
authority. No operator setting may grant permission to coerce, manipulate,
hide risk, remove consent, claim human status, or claim consciousness.

## Fail-closed defaults

- Unknown approval id → refuse.
- Missing or empty scope → refuse.
- Expired or already-consumed approval → refuse.
- Constitution conflict → refuse.
- Ambiguous ownership or risk → stop.
- Soul plugin unavailable → gated tools are refused; they never become ungated.
- MCP client without elicitation → gated tools are refused with actionable
  guidance, never run unapproved.
- Maintenance without a host tool runner → refused; the orchestrator never calls
  a tool directly.
- Mutating maintenance without a live approval id → refused; it never runs
  automatically.
- Automatic maintenance → only due read-only jobs run. Mutating jobs stay due
  and remain manual; the loop never asks for approval and never approves itself.

## Limits

The gate is an enforcement point, not a sandbox. `ZoveliHost.runTool` refuses a
reviewed gated tool unless it receives an approved, scope-matched `__approval`
id; the scope is a SHA-256 fingerprint of the tool name and canonical arguments.
Adding a gated tool means adding it to `TOOL_APPROVAL_RULES` and a test. Code
that bypasses `runTool` (a plugin performing an action directly) is outside this
enforcement. Durable approval state across restarts is future work, and
forgetting pending requests on restart is the correct default.
