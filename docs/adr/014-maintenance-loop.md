# ADR 014: Opt-In Desktop Maintenance Loop

## Status

Accepted

## Context

ADR 013 added a clock-injected maintenance coordinator, but deliberately did not
create a timer. Scheduled jobs only ran when a person or model called
`maintenance_tick`. A coordinator that nothing ticks does not deliver scheduled
security and maintenance automation.

A timer adds risk: background execution can surprise the person and could
become a path around approval if it were allowed to run mutating jobs.

## Decision

Add an opt-in loop in the desktop server
(`apps/desktop/src/server/maintenance-loop.ts`) over the scheduler's
`maintenance` service:

- `ZOVELI_MAINTENANCE_LOOP=1` enables it. The default is off.
- `ZOVELI_MAINTENANCE_INTERVAL_MS` sets the interval. The default is `60000`;
  the desktop enforces a `10000` ms minimum.
- The loop calls `maintenance_tick`, so it can only run due read-only jobs.
  Mutating jobs stay due and visible, but never run automatically.
- The first check runs at startup. Overlapping checks are skipped. A failed
  check records a bounded error and does not stop the timer.
- The timer is unref'd and is cleared on desktop shutdown.
- No model-callable tool starts or stops the loop. Enabling background work is
  a host configuration decision.
- `maintenance_status.loop` reports the loop state, counters, and last error.

The reusable timer lives in `packages/scheduler/src/maintenance.ts`
(`MaintenanceLoop`), so the scheduler remains host-agnostic and the desktop only
decides whether to start it.

## Consequences

### Positive

- The scheduled body, mind, and skin checks now run without a manual call.
- The automatic path is strictly read-only, so it cannot mutate data or
  self-improve without approval.
- The loop is observable, testable, and off unless a person enables it.
- A slow check cannot stack work because overlapping ticks are skipped.

### Negative

- The loop is desktop-only; CLI and MCP sessions remain manual.
- It runs for the lifetime of the process and does not persist across restarts.
- A person who wants no background work must keep the default (off).

### Mitigation

- Default off and documented alongside the tool behavior.
- Tests cover immediate execution, interval firing, overlap, errors, stop,
  configuration parsing, and the missing-service path.
- The mutating path remains behind `maintenance_run` plus the host approval
  gate.

## Verification

- `tests/unit/maintenance-loop.test.ts` covers the timer, immediate check,
  overlap skipping, error recording, idempotent start/stop, and interval limits.
- `tests/unit/desktop-maintenance-loop.test.ts` covers enable/disable parsing,
  interval bounds, missing service, start failure, and stop wiring.
- `tests/unit/maintenance.test.ts` covers the service surface and proves a due
  mutating job is never run by the loop.
- Full build, typecheck, lint, unit suite, and `plugin:check` run before commit.

## Related

- ADR 013 — scheduled read-only maintenance
- `docs/soul/maintenance.md`
- `docs/guides/desktop.md`
