# Changelog

All notable changes to Zoveli are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions use
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Release tooling reads the heading for the current `package.json` version, so add
the new section **before** running `pnpm release:check --release`.

## [Unreleased]

### Added

- Answer greetings, identity questions, wellbeing checks, and thanks
  deterministically when no chat model is configured, in both the CLI and the
  desktop chat. Free-form input keeps the honest setup guidance; the model is
  never simulated.

## [0.1.8] - 2026-12-11

### Added

- Add packaged Electron desktop installers: Windows x64 NSIS, macOS arm64/Intel
  DMG, and Linux x64 AppImage. The bundle contains the local server, every
  default plugin, the PyInstaller mathcore sidecar, and the curated knowledge
  base, so it needs no Node, Python, or pnpm. The
  `desktop-installers.yml` workflow builds, smoke-tests, attests, and attaches
  the unsigned artifacts; Windows acceptance covers silent install, app startup,
  bundled math verification, uninstall, and vault preservation.
- Add an opt-in desktop maintenance loop. `ZOVELI_MAINTENANCE_LOOP=1` calls
  `maintenance_tick` every 60 seconds by default
  (`ZOVELI_MAINTENANCE_INTERVAL_MS`, minimum 10 seconds). Only due read-only
  body, mind, and skin jobs run; mutating jobs remain approval-gated. The loop
  skips overlapping checks, records the last check and error, is unref'd, and
  stops on shutdown. `maintenance_status.loop` exposes its state.
- Add three honest numeric specialists to mathcore, routed through the
  existing number, calculus and geometry domains: `zeta` (Riemann zeta at a
  numeric real or complex argument, computed twice and cross-checked against
  the reflection formula, conjugate symmetry and Dirichlet tail), `lorenz`
  (the Lorenz attractor integrated with SciPy DOP853 and a fixed-step RK4,
  capped at 25 time units, with bounded-orbit, half-step stability and
  divergence checks), and `mandelbrot` (rational-point escape
  classification with independent mpmath and complex-double orbits, capped at
  100,000 iterations). All three always carry explicit numeric caveats and
  render as `VERIFIED (with caveats)`, never a plain `VERIFIED`: zeta is a
  20-significant-digit approximation, Lorenz point values are
  tolerance-limited and chaotic, and a Mandelbrot escape is a witness
  (`|z| > 2`) while "did not escape" is never a proof of membership.
- Add a **Settings → Reviews** page and a read-only `GET /api/reviews`
  endpoint that render the live self-efficiency review, linked from the
  homepage. Opening or refreshing the view reads the existing in-memory trace
  through `capability.reviewEfficiency()` without recording an extra tool call.
  A missing, disabled or malformed review service shows `unavailable`, never
  `healthy`, and the API is sent with `Cache-Control: no-store`.
- `zoveli mcp` and the `zoveli-mcp` bin start a local stdio MCP server that
  boots the host in-process, so MCP clients no longer need the desktop server
  on `127.0.0.1:8080`. The legacy bridge remains available.
- The remote MCP server caps in-flight `tools/call` requests per credential
  (default 4). Excess calls get HTTP `429` with
  `error: "too many concurrent tool calls"`; `ping`, `tools/list`, and
  `server/discover` stay available, and slots are released when a call fails.
  Configure the cap with a credential's `maxConcurrent` or
  `ZOVELI_REMOTE_MCP_MAX_CONCURRENT_TOOL_CALLS`.
- Add `docs/PRIVACY.md`, a standalone privacy statement covering local storage,
  opt-in network flows (cloud models, web research, updater, SMTP login codes,
  remote MCP), retention, and deletion. The README and trust page link to it.
- Add a first-class `local` chat provider for generic OpenAI-compatible local
  servers such as llama.cpp, LM Studio, and vLLM. It needs no cloud key, probes
  `/v1/models`, skips embedding/rerank models, and takes an optional
  `ZOVELI_LOCAL_API_KEY`. `ZOVELI_LOCAL_URL` selects it (a bare origin gets
  `/v1`), `ZOVELI_LOCAL_MODEL` pins the model, and `ZOVELI_PROVIDER=local`
  forces it. An explicit local URL beats the implicit Ollama probe.
  `zoveli local [--json]` reports readiness, endpoint, and model;
  `zoveli health`, `zoveli doctor`, and `config-check` include the resolved
  local model.
- Cache semantic-recall document embeddings in SQLite as per-vector int8 codes
  (schema v2 `embeddings` table, 24-byte header, ~3.8x smaller than float32).
  Recall embeds only cache misses, invalidates on body/title changes, and
  stores a content hash per `(note, model)`. The benchmark's adoption gate
  found zero recall@1/MRR loss at 3.9–4.0x compression across ten regimes;
  `ZOVELI_EMBED_INDEX=0` restores the legacy float path.
- Add a read-only `self_model` tool and `self-model` service. The snapshot
  reports runtime, mounted tools, capability groups, memory and embedding
  counts, math verification counters, persona, and bounded efficiency samples
  from live services only. It states explicitly that Zoveli is software, not a
  person, and is not a consciousness test; missing services produce `null`
  sections instead of guesses.

### Changed

- Make `efficiency_review` fail honestly: it now returns an explicit
  `unavailable`, `insufficient-evidence`, `healthy`, or `attention` status,
  plus trace availability, in-memory persistence, sampled failures, sample
  coverage, and a bounded-evidence message. A missing or empty trace is never
  reported as healthy. Host tracing now includes guard-denied and unknown-tool
  attempts, and telemetry failures cannot break tool dispatch.
- The runtime system prompt and every persona now state plainly that Zoveli is
  software and must never claim to be conscious, sentient, self-aware, or a
  general intelligence. Capability reports stay limited to mounted tools.
- The default tool surface grows by one (`self_model`), from 59 to 60 tools.

- Document remote MCP tool discovery and concurrency behavior in
  `docs/guides/remote-mcp.md`, and add updater and optional SMTP rows to the
  trust data-flow table.

### Removed

- Remove the unused `openclaw-plugin/package.json` manifest. It was outside the
  pnpm workspace, referenced a missing `index.js`, and had no consumers.

### Fixed

- The Windows runtime installer extracts archives under a short-lived `%TEMP%`
  root instead of the deep state staging directory. `tar.exe` could not create
  PyInstaller's `_internal` tree when the profile path was long and Windows
  long-path support was disabled; the real-hardware acceptance run reproduced
  the failure and now covers it.
- The `@zoveli/cli` package `build` script now compiles the CLI and its
  workspace dependencies, so a subpath build works from a clean checkout.
  The previous `tsdown` invocation failed with "No input files"; `dev` now
  uses `tsc --watch`.

### Security

- Bump the `cross-spawn` override to 7.1.1 for CVE-2026-137197 /
  GHSA-w3gc-668g-rf8f (command injection on Windows when spawning batch
  files), in addition to the 7.1.0 fix for CVE-2026-137199 /
  GHSA-ghv9-86vm-4v8m.

## [0.1.7] - 2026-12-04

### Security

- Pin the transitive `cross-spawn` dependency to 7.1.0, fixing
  CVE-2026-137199 / GHSA-ghv9-86vm-4v8m (command injection on Windows when
  spawning batch files).
- Pin the dev-only transitive `ws` dependency to 8.23.1, fixing
  GHSA-37g9-w4hg-h9qr (memory-exhaustion DoS via unbounded pong responses).

### Changed

- Installer download progress tests now exercise the interactive-terminal path
  on macOS through BSD `script`, so the piped, `CI=1`, and real-terminal cases
  run on both Linux and macOS CI.

### Fixed

- The generated launchers now create the default `~/.zoveli` state directory
  before starting the CLI. A first `zoveli doctor` on a fresh install no longer
  reports `degraded` for the launcher-default `ZOVELI_VAULT_PATH` parent; a
  custom vault path is still validated as before.

## [0.1.6] - 2026-12-03

### Added

- **Download progress:** `zoveli update` and both runtime installers now show a
  live progress line for the runtime archive, so a 100 MB download on a slow
  connection no longer looks hung. `zoveli update` streams the archive to disk
  and hashes it as it arrives instead of buffering it in memory, then prints
  percent, transferred size, and transfer rate to stderr. Both installers use
  the same rule: on an interactive terminal only, and never when stderr is
  redirected, `CI` is set, or `TERM=dumb`. Piped installs, `--json` output, and
  CI logs stay byte-for-byte clean.

- **Manual backup retention:** installs, upgrades, and uninstalls never delete
  a backup. Every pre-upgrade backup stays under `~/.zoveli/backups` until you
  run `zoveli backups prune --keep N`; the newest valid pre-upgrade backup is
  always kept, even with `--keep 0`. `zoveli backups list` is read-only and
  exits successfully even when some entries are invalid. Pruning skips
  symlinks and junctions, manual `--out` backups, entries that resolve outside
  the backups directory, and directories without a valid `manifest.json`. It
  asks for confirmation on a terminal and requires `--yes` when stdin is not a
  TTY; `--json` also requires `--yes`.

- **Optional intelligence subsystem:** `@zoveli/intelligence-plugin` mounts the
  standalone
  [`zoveli-intelligence`](https://github.com/blessandy9104-hue/zoveli-intelligence)
  subsystem behind `ZOVELI_PLUGINS=zoveli-intelligence`. One governor routes
  deterministic document, market, planning, and preference domains, returns
  evidence and verification levels, and writes hash-chained receipts to
  `ZOVELI_INTEL_DATA_DIR` (default `~/.zoveli/intelligence`). It adds 16
  `intel_*` tools and an `intelligence` service without changing the default
  26-plugin surface. The v0.1.1 release tarball is vendored under `vendor/` so
  `--frozen-lockfile` installs stay reproducible and offline; the governor is
  created on first use, so a corrupt store cannot block startup. See
  [packages/intelligence-plugin](packages/intelligence-plugin/README.md).

### Fixed

- **Windows installer download race:** the runtime installer now stages
  downloads under `%USERPROFILE%\.zoveli\staging` instead of `%TEMP%`, uses
  `ResponseHeadersRead`, and creates the destination file as soon as the
  response headers arrive. Previously the entire 104 MB archive was buffered in
  memory before the file was created, so Storage Sense or another temp cleaner
  could delete the empty `%TEMP%\zoveli-install-*` directory mid-download and
  the installer failed with "Could not find a part of the path". If the staging
  directory disappears before the file opens, the installer recreates it and
  retries exactly once; HTTP and checksum failures are never retried.
  `scripts/installer-download-test.ps1` covers the retry classification in CI
  under Windows PowerShell 5.1 and PowerShell 7.

- **Docker builds with vendored dependencies:** both images now copy `vendor/`
  before `pnpm fetch`, so the vendored intelligence tarball resolves during the
  dependency-fetch layer instead of failing with `ENOENT`.

### Platform verification

- The clean-VM checklist has not been completed for any platform in this
  release cycle: Windows 11 x64 (Windows PowerShell 5.1 and PowerShell 7),
  Windows 10 x64, Windows 11 ARM64, macOS arm64, macOS x64, Linux x64, and
  Linux arm64 are build-verified only. CI builds, container runs, and the
  stub-curl test are not a substitute for the clean-VM run described in
  `docs/runbooks/release.md`. Do not mark those platforms as verified until
  the checklist is ticked on real hardware or a clean VM.

## [0.1.5] - 2026-11-18

### Fixed

- **Updater downloads on slower connections:** `zoveli update` now gives the
  runtime archive a 15-minute deadline while release metadata and checksums
  keep the 30-second deadline. The previous 30-second deadline covered the
  whole body, so a healthy 104 MB Windows download could abort mid-transfer
  with "The operation was aborted due to timeout".
- **Windows installer rerun diagnostics:** `install.ps1` no longer turns Node's
  SQLite stderr warning into a terminating `NativeCommandError` when it runs
  `zoveli doctor` after an install or same-version rerun.

## [0.1.4] - 2026-11-18

### Added

- **One-command macOS install:** `install/install.sh` now installs and upgrades
  the portable runtime on Apple Silicon and Intel Macs with the same command as
  Linux, selecting the `macos-arm64` or `macos-x64` archive. `--add-to-path`
  writes to the macOS shell profile (`~/.zprofile` for zsh), and CI runs the
  primary installer acceptance on both macOS runners.
- **Native Intel macOS builds:** the runtime workflow now builds on
  `macos-15-intel` as well as Apple Silicon, producing a `macos-x64` archive and
  `.dmg` alongside the `macos-arm64` artifacts. The macOS Gatekeeper guidance
  now covers both architectures.
- **One-command Docker fallback:** `install/install-docker.sh` runs the browser
  UI in a local container bound to `127.0.0.1`, keeps vault/session/audit data
  in a named volume, and supports idempotent upgrades with automatic rollback,
  `--check`, and uninstall/purge. The release workflow publishes the multi-arch
  `ghcr.io/blessandy9104-hue/zoveli-ai-web` image for amd64 and arm64, and CI
  runs the install/upgrade/rollback acceptance on both native runners.
- **One-command Windows install:** `install/install.ps1` resolves the latest
  published release, verifies the matching `windows-x64` or `windows-arm64`
  archive, installs per user under `%LOCALAPPDATA%\Zoveli`, records
  `install.json`, and runs `zoveli doctor`. It supports `-Check`,
  `-AddToPath`, `-Uninstall`, `-Purge`, `-Force`, and `-Unblock`, works under
  Windows PowerShell 5.1 and PowerShell 7 with the default Restricted execution
  policy, keeps the user PATH opt-in, and preserves `%USERPROFILE%\.zoveli`
  across upgrades and normal uninstalls.
- **Windows ARM64 asset checks and CI:** the installer checks the release
  assets before downloading and stops with a clear message when no
  `windows-arm64` archive exists instead of silently installing x64 under
  emulation. `Runtime Artifacts` builds a native `windows-arm64` archive on the
  `windows-11-arm` runner and uploads it with its checksum; the leg is
  non-blocking and real ARM64 client hardware remains untested.
- **Windows acceptance harness:** `scripts/install-acceptance.ps1` covers
  install, doctor, metadata, idempotent rerun, PATH opt-in and deduplication,
  uninstall with vault preservation, purge, protected-directory refusal, and
  Mark-of-the-Web unblocking on paths containing spaces and a non-ASCII user
  profile.
- **Public release smoke test:** on a published release, `Runtime Artifacts`
  runs the documented `irm ... | iex` one-liner on a clean `windows-latest`
  runner under Windows PowerShell 5.1, then checks `zoveli doctor`, an
  idempotent rerun, uninstall with vault preservation, and purge.

### Changed

- **Windows runtime engine:** `install-zoveli-runtime.ps1` now resolves
  `/releases/latest` instead of `main/package.json`, supports in-process
  invocation from the primary installer, merges `install.json` metadata across
  upgrades, reports Mark-of-the-Web and possible antivirus quarantine, and
  treats a same-version rerun as a no-op unless `-Force` is passed.
- **Real installer screenshots:** the Sovereign Install Guide now uses a real
  Windows 11 SmartScreen capture and a real macOS 15 Gatekeeper capture from the
  unsigned builds instead of placeholders.
- **Docker web image base:** the browser-UI image now uses
  `node:22-trixie-slim` in both stages so arm64 can install the `z3-solver`
  `manylinux_2_38_aarch64` wheel while amd64 keeps its `manylinux_2_27` wheel.

### Fixed

- **Windows forced reinstall:** `install.ps1 -Force` now actually reinstalls
  the same version instead of returning early, matching the documented behavior
  and the runtime installer.
- **Windows renamed local archives:** `-Archive` no longer rejects a copy whose
  filename does not match `zoveli-<version>-windows-<arch>.tar.gz`. The version
  and architecture are validated from the archive's `runtime.json` after the
  checksum passes, so a tampered renamed copy still fails checksum verification
  rather than failing on its name.
- **Windows upgrade file locks:** a transient lock during the runtime directory
  rename (for example from an antivirus scan or a just-exited child process) no
  longer aborts an upgrade. The installer retries the rename for a few seconds,
  removes the staging directory on failure, and reports that the existing
  runtime was left in place instead of claiming no runtime is installed.
- **Windows uninstall with environment defaults:** `-Uninstall` no longer
  conflicts with `ZOVELI_VERSION`, `ZOVELI_ARCHIVE`, or `ZOVELI_RUNTIME_URL`
  when those values come from the environment; only explicitly passed
  parameters conflict.
- **Portable archive lookup:** the runtime installer now finds the extracted
  runtime directory with a shell glob instead of GNU-style `find -mindepth` and
  `-maxdepth`, keeping it portable on macOS.
- **Compose pins and credentials:** optional Ollama, Prometheus, and Grafana
  images now use verified exact tags (`0.40.15`, `v3.16.0`, `13.2.5`); every
  published port binds to `127.0.0.1`; and PostgreSQL and Grafana passwords come
  from `POSTGRES_PASSWORD` and `GRAFANA_ADMIN_PASSWORD` secrets instead of
  hard-coded defaults. The `postgres` and `monitoring` profiles now fail closed
  when those variables are unset.
- **CI pin correctness:** repaired invalid action references, removed the
  Snyk dependency scan in favor of npm audit, Trivy, CodeQL, and secret
  scanning, pinned TruffleHog's scanner image instead of its `:latest`
  default, excluded the editable `mathcore` install from the nightly
  `pip-audit` file, and quoted Windows archive paths. CodeQL now watches only
  branches that exist remotely.
- **Remote MCP bearer parsing:** the `Authorization` header is parsed with a
  linear scan instead of a backtracking regular expression, removing a
  polynomial-time worst case on hostile header values without changing which
  tokens are accepted.
- **Installer runtime selection:** `findRuntime` now validates and compares full
  SemVer versions, including prerelease identifiers, rejects malformed or
  non-matching directory names, and returns the selected runtime path.
- **Verified-math runtime bundle:** PyInstaller now collects the `mathcore`
  package alongside `z3`.

## [0.1.3] - 2026-11-06

### Added

- **Core self-efficiency review:** `efficiency_review` reads a bounded
  in-memory sample of recent tool latency and failures, then returns advisory,
  evidence-based suggestions. It never edits code or settings, never includes
  error text, and never enables persistent telemetry. Applying a suggestion
  requires explicit user approval and a test; the default surface grows to 59
  tools.
- **Trusted KB manifests:** `trusted_kb/` now authenticates curated domains with
  SHA-256 manifests. A missing, malformed, or mismatched manifest fails closed,
  and knowledge verdicts record `verifier=knowledge`. `MATHCORE_TRUSTED_KB`
  accepts a manifest-authenticated directory or a legacy JSONL file.
- **Public evaluation harness:** `zoveli eval` runs GSM8K-mini,
  HumanEval-mini, and trusted-claim fixtures through the real verifier, writes
  `eval/report.json`, updates `website/trust.html`, and blocks a relative
  trust-score drop of 5% or more in CI.
- **Model capability tiers:** every math operation declares a minimum model
  size. Small local models fail high-tier work fast with `CapabilityError`,
  while a pinned cloud provider or a large enough model proceeds.
- **Resilient OpenAI transport:** native OpenAI-compatible transport with
  retries, a circuit breaker, a pre-routing health ping, and unified error
  mapping alongside Anthropic.
- **Verifiable updates and unsigned installers:** `zoveli update` checks the
  latest GitHub release, verifies SHA-256, and invokes the unified installer
  using manual redirects restricted to GitHub HTTPS hosts. Installers gained
  read-only version checks and upgrade/downgrade prompts; release CI builds
  unsigned macOS `.dmg` and Windows `.exe` installers under the Sovereign
  Distribution model.
- **Model portability:** `ZOVELI_OLLAMA_MODEL` selects any local Ollama model
  (0.8B through 70B), and `ZOVELI_MODEL` remains the global override. The
  installer accepts `--model` / `-Model`, and
  [docs/guides/models.md](docs/guides/models.md) documents presets and hardware
  guidance.
- **Optional Cloud Brain:** native Anthropic Messages API support alongside the
  existing OpenAI-compatible providers. `ZOVELI_PROVIDER` pins one provider
  explicitly; unknown values fail at startup, and `ZOVELI_PROVIDER=ollama`
  forces the local server. `ZOVELI_MAX_TOKENS` sets the Anthropic budget.
- **Pluggable claim verifiers:** `mathcore.audit_claim()` now runs registered
  non-math verifiers before verified math. Built-ins parse fenced Python with
  `ast.parse` (never executing it) and look up exact questions in a local
  trusted-knowledge JSONL file. `MATHCORE_VERIFIERS` selects the chain,
  `MATHCORE_TRUSTED_KB` sets the knowledge file, and `list_verifiers` exposes
  the surface over MCP.
- **Public Trust & Transparency page:** [docs/TRUST.md](docs/TRUST.md) and
  `website/trust.html` document what stays local, what a cloud provider sees,
  the hash-chained audit log, vault handling, and honest limits.
- **Benefits and trust narrative:** the README, website, and
  [docs/why-zoveli.md](docs/why-zoveli.md) now explain the "professionally safe"
  positioning and the confidence-signal, proof-on-demand, and audit-mode trust
  experience, with current implementation status called out.
- **Sovereign Install Guide:** [docs/INSTALL_GUIDE.md](docs/INSTALL_GUIDE.md)
  provides step-by-step Windows SmartScreen and macOS Gatekeeper guidance,
  screenshot placeholders, checksum/attestation verification, and
  troubleshooting.
- **Interface tiers:** [docs/interfaces.md](docs/interfaces.md) names Desktop as
  the primary interface, CLI as the supported automation surface, the browser UI
  as experimental, and other clients as community-supported.

### Changed

- **Sovereign distribution:** official macOS and Windows installers are now
  unsigned by design. Release CI no longer uses Apple or Microsoft signing
  certificates, fails if signing secrets are absent, or runs codesign,
  notarization, or signtool steps. Gatekeeper and SmartScreen warnings are
  documented as an expected first-launch step.
- Python math specialists now load lazily through `ops_catalog.py`; importing
  `mathcore` no longer imports every `ops_*` module, and the first operation
  loads only its own domain.
- The README and installers lead with one-command installation, model selection,
  and Desktop-first run instructions. Docker Compose passes through
  `ZOVELI_PROVIDER`, `ZOVELI_OLLAMA_MODEL`, Anthropic/OpenAI/Groq keys, and
  verifier settings.
- The website navigation now links Trust & Transparency from every page, and the
  install/features pages describe the same support tiers.
- Recorded GitHub Pages as the canonical website host and declined
  host-specific analytics scripts in
  [ADR 007](docs/adr/007-website-hosting.md).
- Configured the connected Vercel project as a static preview of `website/`
  with no install or build step, so its deployment status no longer fails on
  every commit.
- CLI subcommands and the runtime/release scripts now share one argument
  parser, and packaged-runtime checks share one Windows launcher helper, so
  flag handling and quoting no longer drift between commands.
- Runtime, smoke, and acceptance scripts now share one synchronous command
  runner with explicit failure-detail modes, so exit-code handling and
  diagnostics no longer drift between release steps.
- The plugin scaffolder's generated package, source, README, and test content
  now lives in `scripts/lib/plugin-templates.mjs`, leaving `create-plugin.mjs`
  focused on validation, generation, and mounting.
- Desktop HTML pages now live in `pages.ts` and the HTTP request pipeline in
  `routes.ts`, leaving `server.ts` responsible only for boot and shutdown.
- The memory store's SQLite schema/loader and Markdown codec now live in
  `database.ts` and `markdown.ts`, leaving `store.ts` focused on the
  `MemoryStore` class and search helpers.

### Removed

- **Breaking:** Removed the unused `@zoveli/memory`, `@zoveli/search`, and
  `@zoveli/skills` compatibility packages. `@zoveli/memory-store` already
  provides the `memory`/`search` services and the `memory_*`/`vault_search`
  tools.
- **Breaking:** Removed the never-registered `memoryTools` export from
  `@zoveli/core` and updated the package descriptions, docs, and profile
  examples to match.

### Fixed

- Desktop chat history is now keyed by the validated session or bearer
  credential instead of one process-wide array, so separate users cannot see
  each other's conversation context. Retained history is capped at 40 messages
  per conversation and 200 conversations per process.
- Session history keys now hash only the validated session token, so unrelated
  cookies or cookie reordering cannot reset or churn a conversation.
- Desktop Host validation and origin construction now accept bracketed IPv6
  loopback hosts such as `[::1]` instead of rejecting them or failing URL
  parsing.
- `.gitignore` and `pnpm clean` now cover the Vitest HTML reporter's
  `favicon.ico`, so running the test UI no longer leaves an untracked file at
  the repository root.

### Security

- Web research now validates every redirect hop, rejects private/reserved IPv4 and non-public IPv6 destinations, checks all DNS answers, and pins built-in HTTP(S) connections to validated addresses to reduce DNS-rebinding risk.
- Windows launcher arguments containing `cmd.exe` metacharacters (`&`, `|`,
  `<`, `>`, `^`, parentheses) are now quoted, so runtime and acceptance checks
  cannot split or redirect a launcher command.
- Bumped the pinned Vite override to 6.4.5 to clear a newly disclosed medium
  advisory affecting 6.4.4. Vite is a development-only dependency and is not
  included in the runtime archives.

## [0.1.2] - 2026-10-29

### Fixed

- `Runtime Artifacts` release uploads now locate the nested
  `release-assets/**/*.tar.gz` archives and `**/*.sha256` checksums, and a
  manual dispatch with `release_tag` can attach archives to an already
  published release.
- The release job calls `node scripts/release-check.mjs --release --tag ...`
  directly instead of forwarding arguments through `pnpm run`, which failed on
  Linux with `unknown option "--"`.

## [0.1.1] - 2026-10-28

### Security

- Closed all 29 open CodeQL alerts: backtracking-prone parsing in auth,
  language tooling, memory store, secscan, webresearch and math intelligence
  was replaced with linear scans; API error responses now return fixed
  client-safe text instead of exception details; the acceptance harness uses
  safe Windows argument quoting and no longer logs environment-derived data;
  CI workflows declare explicit `GITHUB_TOKEN` permissions.
- Upgraded the test toolchain to Vitest 4.1.12 with `@vitest/coverage-v8`,
  happy-dom 21.0.4 and a pinned patched Vite 6.4.4. This clears the critical
  and high Dependabot advisories for vitest, tinypool, vite, esbuild and
  happy-dom; `pnpm audit --prod` reports no known vulnerabilities.

### Added

- Offline `/remember <fact>` and `/recall <query>` REPL commands backed by the
  local SQLite memory store, so the core memory workflow needs no chat model.
- Prebuilt runtime archives for Linux, macOS and Windows: `app.cjs` plus a
  matching Node runtime and a PyInstaller mathcore sidecar, so target machines
  need no Git/Node/pnpm/Python/compiler toolchain.
- Source installers accept `--skip-update`/`-SkipUpdate` to reuse an existing
  checkout without fetching or switching branches. `Installer Check` now runs
  the real Windows `.ps1` source installer end-to-end and verifies a second
  run is idempotent.
- Portable installers (`install/install-zoveli-runtime.sh` and `.ps1`) that
  download the matching release archive, verify its SHA-256, and install
  without changing system packages. Upgrades stage and preflight the new
  runtime, create and verify a pre-upgrade backup, swap only after both pass,
  and automatically restore the previous runtime if the installed launcher
  check fails. The POSIX installer creates `~/.local/bin` when needed, links
  `zoveli` there, verifies the linked command runs, and prints the exact `PATH`
  export when that directory is not already on `PATH`. The Windows installer
  has an opt-in `-AddToPath` flag that idempotently adds the install directory
  to the user `PATH` while preserving existing `%VAR%` entries; the default
  install leaves `PATH` untouched.
- Clean-home product acceptance gate (`scripts/product-acceptance.mjs`,
  [runbook](docs/runbooks/product-acceptance.md)) installs the packaged archive
  with the real installer, runs the local workflows, checks the tools-only
  guidance, proves a first chat against a mock local Ollama endpoint, exercises
  rollback and upgrade paths, and writes a JSON report; CI runs it on Linux,
  Windows and macOS.
- `Runtime Artifacts` CI builds each platform archive, runs the packaged CLI
  and mathcore health probe, and exercises the portable installer. Push and
  release builds attach GitHub build-provenance attestations so downloads can
  be checked with `gh attestation verify`.
- Desktop Playwright e2e starts an isolated server with a loopback Ollama,
  proves the detected model appears in onboarding, sends the first chat
  message end-to-end, and verifies `/api/run` enforces bearer auth and rejects
  malformed JSON.
- Runtime health rollup: `health_report` tool, REPL `/health`, and
  `pnpm health:check` cover runtime, env drift, vault schema, MCP pool and
  capability availability (`--json`/`--offline` supported).
- Bounded tool-call trace with durations, failure counts and redacted errors:
  REPL `/trace`, `ZOVELI_TRACE=1`.
- Opt-in JSONL tool-call export (`ZOVELI_TRACE_LOG`) with size rotation,
  `tool/call` host events, and the same secret redaction as the in-memory trace.
- Interactive REPL warms the mathcore pool in the background when the binary
  resolves (`ZOVELI_MATHCORE_PREWARM=0` opts out); the health probe (`/health`)
  reuses a live pool instead of spawning a second interpreter.
- Performance budgets: `pnpm perf:check` reports CLI startup, host import,
  plugin mount and tool-dispatch cost, with `--version`/`--help` fast paths and
  lazy subcommand imports.
- Failure-mode hardening: unknown CLI commands/options exit 2 with a usage hint
  instead of booting; chat HTTP requests time out once (`ZOVELI_CHAT_TIMEOUT_MS`)
  with an actionable error; broken MCP stdin and oversized unterminated
  responses fail pending calls and restart the pool; the vault waits on SQLite
  locks (5s) and reports corrupt files with recovery steps; SIGTERM shuts down
  like SIGINT.
- Web/desktop accessibility: landmarks, labeled controls, live regions and skip
  links; WCAG AA text and 3:1 control borders across every theme; native
  `color-scheme` switching; reduced motion skips smooth scrolling and the
  animated Unicorn backdrop.
- Web/desktop UX: chat and login show announced loading/error states, transient
  network failures are not persisted, local history restores VERIFIED badges and
  reply metadata, tools render as a list, and the composer wraps on narrow
  screens.
- First-run onboarding: CLI startup reports missing mathcore/chat with exact
  fixes, the desktop UI shows a readiness line and Finish setup panel
  (`GET /api/onboarding`), and setup replies are not persisted. New
  [first-run guide](docs/guides/onboarding.md) covers install, verification,
  expected output and troubleshooting.
- Plugin ecosystem: `PLUGIN_API_VERSION` + contract validation at mount
  (sync setup, duplicate names, newer API versions rejected before any setup),
  opt-in `optionalPlugins` selected by `ZOVELI_PLUGINS`, `pnpm plugin:check`
  in CI, and a scaffolder that generates an `apiVersion`, typed tool schema,
  README and opt-in mount. Expanded [plugin SDK guide](docs/plugin-sdk/README.md)
  covers lifecycle, events, services, testing, security and versioning.
- Plugin control: `zoveli plugins [--json]` lists tier, mount status and
  description for every plugin. `ZOVELI_DISABLE_PLUGINS` removes any default or
  optional plugin without editing source; unknown names and request/disable
  conflicts fail startup instead of being ignored.
- `zoveli recovery-check [--json] [--keep]`: a safe backup/restore drill that
  creates synthetic data in an isolated temporary directory, verifies
  checksums and SQLite integrity, restores it, reads the note back, and cleans
  up without touching the real vault. Product acceptance now runs the drill
  from the installed runtime.
- Supervised mathcore MCP pool: one child process, request multiplexing,
  identity-guarded restart backoff, graceful shutdown, `mathcore_status` tool
  and REPL `/mcp`.
- Config drift detection: `@zoveli/config-audit`, `pnpm config:check`.
- Vault maintenance: schema versioning with forward migrations, refusal of
  newer databases, an automatic `VACUUM INTO` snapshot before migrating an
  existing database, checksum-verified backup/verify/restore and
  `pnpm migrate:vault`.
- Plugin scaffolder: `pnpm create:plugin <name> --mount`.
- Opt-in `@zoveli/daily-brief` plugin with a local `daily_brief_get` tool
  (date, weekday, time, time zone, greeting; no network). It stays out of
  `defaultPlugins` until an ADR and maintainer sign-off promote it.
- `zoveli --version` / `--help`; release metadata guard
  (`pnpm release:check`) verifies workspace versions, the runtime version
  constant and tsconfig references; upgrade and release runbooks.

### Changed

- Ollama detection reads `/api/tags` and uses `qwen3:4b` when present, otherwise
  the first installed chat model (embedding-only models are skipped). If Ollama
  runs without a chat model, chat stays off and the first-run banner keeps the
  exact pull command instead of failing on the first message. A pinned model
  that is not installed is treated as unavailable and named with its own pull
  command in the banner, desktop setup panel and chat fallback rather than
  advertised as ready.
- Capability discovery now reads the live host tool inventory. Existing tools
  are reported; nonexistent filesystem, shell, browser, terminal and LSP
  capabilities are no longer invented, and scans populate the registry so
  `capability_check`/`capability_list` see actual results.
- Default surface is 26 plugins / 59 tools: legacy `core`, `memory`, `search`
  and `skills` packages are no longer mounted, duplicate tool registrations
  fail `pnpm plugin:check`, and `guard` is opt-in for custom shell tools.
- The system prompt now describes the tools that are actually mounted and no
  longer claims skills, filesystem/shell/browser tools or a shell guard.
- CLI is branded `zoveli` (the `assistant` bin remains as an alias); docs and
  website counts now describe the 58-tool default surface.
- Desktop login is optional and off by default. `ZOVELI_AUTH_REQUIRED=1` gates
  the app and API on a valid session; TLS requests set the Secure cookie flag.
- Security documentation now reflects shipped controls: no OS keychain,
  certification, signed-artifact or append-only audit claims.
- `ctx.get` resolves provided services before registrations.
- Version is defined once in `packages/core/src/version.ts` and enforced
  against `package.json`.

### Fixed

- Nightly CI installs pnpm before enabling the `setup-node` pnpm cache, so the
  scheduled job reaches the build and test steps instead of failing during
  setup. It also no longer forwards pnpm's `--if-present` flag to `tsc` and
  `vitest`, which those tools reject.
- CI now enforces coverage thresholds on the Ubuntu unit-test leg (lines 72%,
  statements 70%, functions 71%, branches 58%) using the recorded baseline,
  instead of leaving the thresholds unenforced.
- The Windows source installer stops on failed git or pnpm steps instead of
  writing the success marker after a failed clone, install, or build.
- Auth endpoints validate emails before rate limiting, so malformed attempts
  return `400` without consuming the login budget. Dev/test echo mode also
  bypasses the per-email request cap and the login page fills the echoed code.
- Docker Compose keeps vault, session and audit data in a writable
  `zoveli-data` volume, documents the correct `-f docker/docker-compose.yml`
  commands, and runs Ollama on CPU unless the GPU reservation is uncommented.
- Release builds publish the `latest` Docker tag.
- The Docker image no longer copies `knowledge-vault` into the image or mounts
  the host vault into the CLI container; both were unnecessary because the
  runtime uses the writable `/app/data` volume. This also fixes the Docker build
  failure caused by the path being excluded by `.dockerignore`. The Compose
  smoke test now uses `--no-deps`, so the data-volume check does not require the
  optional Ollama sidecar.
- The Docker image ships the CLI's pnpm workspace links, so `zoveli` starts
  instead of failing with `MODULE_NOT_FOUND: @zoveli/core/version`; CI boots
  the image and checks `zoveli --version`, the plugin inventory, and
  `mathcore ops`.
- The POSIX runtime launcher follows symlinks, so `~/.local/bin/zoveli` finds
  the bundled Node runtime instead of looking for `node` next to the link.
- Mathcore command lines with quoted paths containing spaces (for example
  `"C:\Program Files\...\python.exe" -m mathcore.mcp_server`).
- `config-check` now accepts an existing unquoted mathcore path containing
  spaces, matching how the runtime resolves `MATHCORE_MCP_COMMAND`.
- Crash storms after a failed mathcore spawn: calls share backoff instead of
  restarting per request.
- Capabilities are scanned, registered and injected synchronously when a
  session is created, so capability tools are populated before the first turn.
- Plugin scaffolding no longer emits a shebang that breaks Windows checkouts
  under CRLF.
- `pnpm create:plugin --mount` now recognizes the host's typed
  `optionalPlugins` declaration instead of silently leaving the plugin out of
  `packages/host/src/index.ts`.
- Product acceptance exercises home and install paths containing spaces.
- `security_scan` now scans `.env` files instead of skipping every dotfile.
- Formatter/test helpers use `npx --no-install`, so they never fetch packages
  from the network.

## [0.1.0] - 2026-10-12

### Added

- Local-first assistant: REPL, web UI, desktop shell, one-line installer.
- Verified math through the vendored mathcore MCP server (certificates,
  `WITHHELD` on unverified results, proof memory).
- SQLite-backed persistent memory with Markdown export, full-text search,
  graph view and skills.
- Capability awareness, persona switching, SSRF-guarded web research,
  scheduler, code analysis, doc generation, security scanning and system info.
- Docker/Compose packaging, GHCR image, SBOMs, Playwright e2e and CI across
  Linux and Windows.
