# Zoveli Maintenance — Body, Mind, and Skin

Status: **runtime policy** · Scheduler plugin · `packages/scheduler/src/maintenance.ts`
Architecture: `docs/soul/architecture.md`, `docs/soul/governance.md`

The maintenance orchestrator is a scheduled, read-only-first check across the
three labeled domains:

| Domain | Scope |
|---|---|
| **Body** | Machine and runtime resources: memory, disk, CPU, overall runtime health |
| **Mind** | Memory and knowledge: note index, knowledge graph, note hygiene |
| **Skin** | Boundary and security: exposed secrets, capability surface, policy |

The names are labels. They describe where a check looks, not a claim that
Zoveli has a literal body or a second soul.

## Catalog

The default catalog is entirely read-only:

| Job | Domain | Tool | Cadence |
|---|---|---|---|
| `body-budget` | body | `sysinfo_check` | hourly |
| `body-health` | body | `health_report` | daily |
| `mind-index` | mind | `memory_list_tags` | daily |
| `mind-graph` | mind | `vault_graph` | weekly |
| `skin-security` | skin | `security_scan` | daily |
| `skin-capabilities` | skin | `capability_list` | weekly |

Every tool call goes through the host `tool-runner`, so guard policies and the
soul approval gate still apply to nested calls.

## Tools

- `maintenance_status` — read-only view of the catalog, cadence, enabled state,
  due jobs, last tick, and last outcome.
- `maintenance_tick` — run every due read-only job; report due **mutating** jobs
  without running them.
- `maintenance_run` — run one job on demand. Mutating jobs require
  `"__approval": "<id>"` for the underlying gated tool call.
- `maintenance_schedule` — enable, disable, or change a cadence. Gated as
  `self-improvement`; changing what runs automatically needs human approval.

## Defaults and limits

- Read-only by default. Every default job is `read-only`.
- The orchestrator is a clock-injected coordinator, not a daemon. It never
  spawns a timer by itself; a host, CLI, or future desktop scheduler calls
  `maintenance_tick`.
- A mutating job is never run automatically. `maintenance_tick` skips it and
  reports it as due.
- A mutating job must target a gated tool. If it does not, `maintenance_run`
  refuses it even with an approval id.
- `maintenance_schedule` is in `TOOL_APPROVAL_RULES`, so enabling or
  rescheduling maintenance requires a live, scope-matched approval.
- Scheduling state is in memory. A restart returns to the default catalog and
  default cadences; no self-change silently persists.
- A failing job records a bounded failure outcome and does not stop the other
  jobs. The next tick retries it on cadence.
- The tick is not a security boundary by itself; it is a coordinator. The host
  gate remains the enforcement point for every mutating call.

## Approval flow for a mutating job

1. The person or model creates a pending request with
   `soul_approval_request({ tool: "<job tool>", args: {...} })`.
2. A human approves it in the desktop Approvals panel, the CLI (`/approve`), or
   through MCP elicitation.
3. `maintenance_run({ job: "<id>", __approval: "<id>" })` passes the id to the
   underlying tool call. The host validates the scope and consumes it once.

If approval is missing or invalid, the tool does not run.

## Related

- `docs/soul/architecture.md`
- `docs/soul/governance.md`
- `docs/adr/013-scheduled-maintenance.md`
