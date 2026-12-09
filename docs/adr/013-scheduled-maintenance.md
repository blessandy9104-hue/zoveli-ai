# ADR 013: Scheduled Read-Only Maintenance Through the Host Gate

## Status

Accepted

## Context

The person asked for scheduled code automation for security tasks and
maintenance orchestration across the whole body, mind, and skin. The existing
scheduler only prioritized tasks; there was no recurring maintenance catalog, no
clock-injected coordinator, and no way for a plugin to call another tool without
bypassing host enforcement.

The risk is obvious: a background automation path that calls tools directly
would bypass `ZoveliHost.runTool`, the guard policies, and the soul approval
gate. A scheduled destructive action that approves itself would violate the
constitution.

## Decision

Add a maintenance orchestrator in the scheduler plugin
(`packages/scheduler/src/maintenance.ts`):

- A catalog grouped into the labeled domains `body`, `mind`, and `skin`.
- All default jobs are read-only. Mutating jobs must be added programmatically
  and are never run by `maintenance_tick`.
- Four tools: `maintenance_status`, `maintenance_tick`, `maintenance_run`, and
  `maintenance_schedule`.
- The clock is injected (`MaintenanceOptions.now`), so cadence and due-time
  behavior is deterministic and testable.
- The orchestrator is not a daemon. It does not create timers; a host or
  interface calls `maintenance_tick`.
- `maintenance_schedule` is added to `TOOL_APPROVAL_RULES` as
  `self-improvement`. Enabling or rescheduling automation needs explicit human
  approval.
- A mutating maintenance job requires a live `__approval` id and must target a
  tool already in the approval registry. The orchestrator passes the id through
  to `ZoveliHost.runTool`, which validates and consumes it.

Add a host `tool-runner` provider so plugins can run nested tools through the
same dispatch path. Export `gatedRule` and `ToolApprovalRule` from
`@zoveli/host` so orchestrators can check the registry without importing soul
internals.

## Consequences

### Positive

- Security and maintenance checks can be scheduled without a new bypass path.
- Read-only checks are safe to run automatically.
- Mutating automation is doubly gated: changing the schedule needs approval, and
  the underlying call needs its own approval.
- The orchestrator is small, deterministic, and testable.
- The body/mind/skin grouping gives the person one understandable surface.

### Negative

- In-memory schedules reset on restart.
- The orchestrator has no built-in timer. A host must call `maintenance_tick`;
  the desktop offers an opt-in loop (ADR 014), but the coordinator stays
  timer-free.
- A mutating job adds prompt and approval complexity.

### Mitigation

- Document the non-daemon design, the opt-in desktop loop, and the reset
  behavior.
- Keep every default job read-only.
- Test the missing-runner path, the ungated-mutating-job path, and the real-host
  approval path.
- Record bounded outcomes without persisting sensitive tool output.

## Verification

- `tests/unit/maintenance.test.ts` covers the catalog, clock injection, due
  behavior, mutating-job refusal, schedule changes, and real-host approval.
- `tests/unit/soul.test.ts` asserts `maintenance_schedule` is gated.
- `tests/unit/mcp-approval.test.ts` and `tests/unit/desktop-approvals.test.ts`
  cover the human approval surfaces.
- Full build, typecheck, lint, unit suite, and `plugin:check` run before commit.

## Related

- ADR 010 — constructed soul layer
- ADR 012 — body atlas
- ADR 014 — opt-in desktop maintenance loop
- `docs/soul/maintenance.md`
- `docs/soul/governance.md`
