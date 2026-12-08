# Zoveli Architecture

> See ADRs 001–005 for decisions. This is the map; ADRs are the reasons.
> Math and memory subsystems have their own maps:
> [math-subsystem.md](math-subsystem.md), [memory-store.md](memory-store.md).
> The optional intelligence subsystem is documented in
> [packages/intelligence-plugin](../packages/intelligence-plugin/README.md).

## Product scope (MVP)

The core product is the **offline computer assistant**: CLI (Windows/macOS/Linux terminals) + Electron desktop shell. Verified math, local
memory, and local tools. Everything is judged against it — the desktop
server is internal to the Electron shell, never a standalone web platform.
[core-plugins.md](core-plugins.md) declares exactly which packages
are core (stable, semver-minded) vs experimental (opt-in, may change).

## Runtime composition

```
User (CLI / Desktop)
  → zoveli host (minimal plugin context)
    → zoveli plugins (24 packages; 27 mounted by default, 3 opt-in)
      → capabilities (live tool inventory → registry → adaptation)
      → tools (65 live by default; desktop adds 2 auth tools)
      → chat history (in-memory, bounded per session)
      → local systems (mathcore binary, SQLite store, vault FS, optional LLM API)
```

## Plugin inventory

| Area | Plugins |
|------|---------|
| Core | `core` (system prompt + version library, not mounted), `host`, `shim-dsh-core` (authoring shim, not a runtime) |
| Math | `math-intelligence` (governor: verified compute + proof memory + rules), `math-domains` (algebra/calculus/statistics/logic/units/discrete/arithmetic/geometry/trigonometry/probability/linear/number specialists) |
| Memory | `memory-store` (SQLite FTS5 + vault export mirror; owns the `memory`/`search` services and tools) |
| Capabilities | `capability`, `languages`, `docgen`, `code-analysis`, `health`, `graph`, `scheduler`, `sysinfo` |
| Safety | `secscan` by default; `guard` is opt-in for custom shell tools; `auth` is desktop-only and optional |
| Interaction | `persona` (switchable friend/tutor/engineer/coach), `soul` (constructed constitution, creed, worldview lens, voice, claim checks, and approval gate), `webresearch` (guarded fetch + search), `diagnostics` |
| Daily brief | `daily-brief` is opt-in (`ZOVELI_PLUGINS=zoveli-daily-brief`); local date/time/greeting tool, no network |
| Intelligence | `intelligence-plugin` is opt-in (`ZOVELI_PLUGINS=zoveli-intelligence`); governed documents, market interpretation, planning, preferences, and a local audit chain |

The host's `defaultPlugins` (27) are: math-intelligence, the 12 math
specialists, memory-store, languages, sysinfo, scheduler, secscan, health,
graph, docgen, code-analysis, capability, persona, soul, webresearch and
diagnostics. `core` remains a prompt/version library and is not mounted;
`guard` is available through
`ZOVELI_PLUGINS=zoveli-guard` for custom shell tools, `daily-brief` through
`ZOVELI_PLUGINS=zoveli-daily-brief` for local briefings, and `intelligence`
through `ZOVELI_PLUGINS=zoveli-intelligence` for grounded local documents and
deterministic planning. Opt-in plugins add no tools or services until mounted
and never change the default surface.

## Data flows

- **Chat turn (zoveli-host):** user text → optional math fast-path → OpenAI-compatible `chat/completions` with function tools → tool execution → follow-up turn, up to `maxSteps`. History is in-memory per session (40-message cap, 200-session LRU); durable session log is future work.
- **Verified math:** agent proposes → `math_route` (classify) → specialist solve (`math_algebra_solve`, …) or `mathcore_compute` → MCP stdio → sealed certificate → auto-memorized proof note → `OutputGuard` renders only releasable values → hash-chained audit log.
- **Memory:** agent tools → SQLite store (`~/.zoveli/memory.db`, FTS5-ranked) → Markdown export mirror (`knowledge-vault/`) → wiki-link graph (`graph`). Legacy `.md` files import once on first boot.
- **Intelligence (opt-in):** agent tools → one governor → deterministic domain (`documents`, `market`, `planning`, `preferences`) → evidence and verification level → hash-chained receipt. Document roots are allowlisted via `ZOVELI_INTEL_ROOTS`; state lives under `ZOVELI_INTEL_DATA_DIR` (default `~/.zoveli/intelligence`). The governor is created on first use, so a broken store cannot block host startup.
- **Languages:** `language_detect` → `language_analyze`/`lint` → `language_format` → `language_run_tests`; tooling guide via `language_get_tooling`.
- **Functional self-model:** `self_model` / the `self-model` service → live `tool-inventory`, `capability`, `memory-store`, `math-intelligence`, `persona`, and `host-efficiency` services → JSON or Markdown snapshot. It is read-only, asserts only mounted abilities, uses `null` for missing services, and is explicitly not a consciousness claim.
- **Soul and approvals:** the `soul` plugin injects the constitution, creed, a labeled worldview lens, claims, and voice into the agent prompt and provides a scoped approval gate. The lens separates established mathematics, a working model, and the person's stated hypotheses; it never asserts the hypotheses as physics. `soul_claim_check` flags identity, authority, unverified-action, and capability claims before they are spoken as fact. The model may call `soul_approval_request`; only a human surface (`/approve` or `/deny` in the CLI, or a host UI) can decide it. Approved requests are single-use, expiring, scope-checked, and consumed before the action. The layer is software policy, not a consciousness claim. Reviewed destructive tools (`memory_delete_note`, `memory_update_note`, `docs_generate`, `guard_set_policy`) are gated at host dispatch: the call needs an approved, scope-matched `__approval` id, and the scope fingerprints the exact tool and args. The one soul and its eight faculties are defined in [`docs/soul/architecture.md`](soul/architecture.md).

## Profiles and runtime

Apps boot through `@zoveli/host` (`ZoveliHost.mount` + REPL/HTTP), not
through a Cordis launcher. `config/*.cordis.yml` declares the intended
full-profile plugin composition for future upstream-Cordis integration;
today they are documentation, not executed code. The desktop-internal server mounts
`defaultPlugins` + `zoveli-auth`; the CLI mounts `defaultPlugins`.

## Observability

Health and inventory: `GET /health` (tool count) and `GET /api/tools`
(full live tool list). Servers log to stdout; math audit certificates go
to `MATHCORE_AUDIT`. The old telemetry/event-logger plugins were removed
as dead code — check git history if observability needs to come back.
