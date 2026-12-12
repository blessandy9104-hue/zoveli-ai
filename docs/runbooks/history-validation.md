# History validation runbook

How Zoveli proves that every commit, not just `HEAD`, is structurally sound,
and how the end-to-end suite is exercised. Run this before a release or after
rewriting a branch.

## Scope

`scripts/audit-history.mjs` walks every commit reachable from the requested
revision (default `HEAD`) and validates the files each commit changed relative
to its first parent, without checking out the worktree:

| Check | Tool | Result |
|---|---|---|
| JavaScript, TypeScript, JSX, TSX parse | esbuild `transformSync` | error |
| JSON and JSONC parse | TypeScript config parser | error |
| Python parses | `ast.parse` in one interpreter per commit | error |
| Unresolved merge-conflict markers | line scan for `<<<<<<<` / `>>>>>>>` | error |
| Empty commit message | commit metadata | error |
| `fixup!` / `squash!` / `WIP` subjects | commit metadata | warning |
| Whitespace errors | `git diff-tree --check` | warning |

Binary files, files over 2 MiB, and generated directories (`node_modules/`,
`dist/`, `coverage/`, `release/`, `playwright-report/`) are skipped. Deleted
files are excluded with `--diff-filter=d`.

The static audit is cheap and runs anywhere. It is not the only per-commit
check: `.github/workflows/verify-commit.yml` can backfill commits that never
received their own push or pull_request run, such as native auto-merge commits
created with the repository `GITHUB_TOKEN`. It checks out the requested
revision and runs the build, lint, typecheck, unit, integration, plugin, perf,
release, mathcore, and E2E checks that the tree actually provides.

- **Static audit (any range):** syntax, JSON, Python AST, conflict markers,
  and whitespace.
- **On-demand per commit (repository writers):** the checks present at that
  revision, using the current runner toolchain.
- **At `HEAD`:** the complete gate on every push.

This split is recorded here so the claim is precise: every commit is
syntactically valid and conflict-free; revisions without their own CI run can
be backfilled; the current tip is fully tested.

## Run the audit

```bash
node scripts/audit-history.mjs                 # every commit reachable from HEAD
node scripts/audit-history.mjs --verbose       # one status line per commit
node scripts/audit-history.mjs --json          # machine-readable report
node scripts/audit-history.mjs --range v0.8.0..HEAD
node scripts/audit-history.mjs --all           # every ref, including branches
node scripts/audit-history.mjs --no-whitespace # errors only
node scripts/audit-history.mjs --python python3
```

Exit code is `0` when there are no errors; warnings never fail the run. Use
`--range` for a release branch or `--all` to include work-in-progress branches.
The script needs `git`, Node, the workspace dependencies (`esbuild` and
`typescript`), and a Python 3 interpreter.

### Latest recorded result

On 2026-11-05, `node scripts/audit-history.mjs` audited **204 commits** from the
first commit (`56b66a8`) through the v0.8 branch tip and reported:

- **0 errors** — every JavaScript/TypeScript/JSON/Python file parsed and no
  commit contained unresolved conflict markers.
- **342 warnings** — historical whitespace only, concentrated in the first
  commit and legacy files. They do not fail the audit and are left in place so
  history stays immutable.

Re-run the command for the current counts; the numbers move as commits land.

## Per-commit verification backfill

Use `verify-commit.yml` for a commit that has no CI run of its own. Only
repository writers can dispatch it, and the revision must be a full
40-character lowercase SHA that is already an ancestor of `main`:

```bash
gh workflow run verify-commit.yml --ref main \
  -f revision=<40-character-sha>
```

The workflow checks out the requested revision, not `main`, and detects which
scripts exist in that tree before running them. Missing current checks are
reported as not applicable instead of failing. `Core Checks` runs build,
typecheck, lint, unit tests, integration tests, plugin check, perf check,
release check, mathcore tests, and the production dependency audit when the
revision provides them. `E2E Tests` runs Playwright when the revision has a
Playwright config.

Adaptations for old trees, recorded so results are read honestly:

- `PNPM_CONFIG_STRICT_DEP_BUILDS=false` downgrades pnpm 11's unreviewed
  build-script gate to a warning. The checked-out `allowBuilds` list still
  decides which scripts execute, and pnpm's non-boolean placeholder is recorded
  as `false` before later pnpm commands run.
- The current runner Node, Python, pnpm, and package manager versions are used.
  A check can therefore fail for toolchain drift that did not exist when the
  commit landed, such as a new Node experimental warning or a newly published
  advisory. Triage those results before calling the commit broken.
- E2E coverage is Linux only. macOS and Windows behavior is covered by the
  current-tip CI and release acceptance, not by the backfill.
- The backfill does not modify the checked-out source and does not rewrite
  history. A confirmed defect on `main` gets a follow-up fix, not an amended
  commit.

Run the batch sequentially in small waves. Every dispatch creates two jobs, and
GitHub Actions queues them behind the current-tip CI, so a full history backfill
can take hours.

### Backfill results (2026-12-11)

All 120 revisions reachable from `main` that had no push or pull request run of
their own were verified through `verify-commit.yml`: **82 passed** every check
present in their tree and **38 failed** at least one check. The failures are
grouped below; none were suppressed or marked green without evidence.

| Failure | Count | Cause and resolution |
|---|---|---|
| Production dependency audit | 2 | The lockfile pins `cross-spawn` 7.1.0, below the fixed 7.1.1 (GHSA-w3gc-668g-rf8f). `1d423b6` bumps the override; current `main` passes the audit. |
| E2E auth rate limit | 14 | The 30/min per-IP limiter was tripped by five browser projects hitting one server. `9e85201` disables the limiter only when the test OTP echo is enabled. |
| E2E CLI timeout | 15 | The Linux CLI kept the process alive after batch output and `/quit`, so all five projects timed out at 90s. `c0e7fc4` destroys stdin and adds an exit backstop. |
| E2E web server start | 2 | The two 2026-10-11 trees run `tsdown --watch` with no entry point while their workspace override pins `tsdown ^0.23.1`, which refuses to start. `ac856bd` (2026-10-16) limits the project to desktop and CLI and replaces the web server under test, removing this combination. |
| E2E mathcore command | 5 | These trees hardcode `.venv/bin/mathcore-mcp` in `playwright.config.ts`, while the backfill installs `mathcore` into the runner Python. `67d1bcb` resolves it from `PATH`. This is a backfill environment gap, not a source defect. |

Two runs failed only on runner infrastructure and passed on retry: `bb506ff`
(current Node emits an SQLite `ExperimentalWarning` that old CLI tests treated
as failure) and `2ab02e28` (Playwright browser apt/CDN download). The retries
are recorded as passes, with the original failure noted here.

A pass means every check that revision exposes passed under the current runner
toolchain. It does not claim a bit-for-bit historical environment, and it does
not replace the current-tip CI gate.

## End-to-end tests

Playwright drives the built desktop server and the CLI. The same command CI
uses is:

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm exec playwright test
```

`playwright.config.ts` starts `node apps/desktop/dist/server/server.js` on
`http://127.0.0.1:3081` and waits for `/health`, then runs Chromium, Firefox,
and WebKit with one worker and no parallelism. Failure artifacts (trace,
screenshot, video) land in `test-results/`; the HTML report is written to
`playwright-report/`.

Local prerequisites:

- Python 3.11 with `mathcore` installed (`python -m pip install -e "./mathcore[test]"`).
- Playwright browsers (`pnpm exec playwright install --with-deps` on Linux; on
  Windows/macOS install the browsers without `--with-deps`).
- Port 3081 free, or set `ZOVELI_E2E_PORT` and `ZOVELI_E2E_BASE_URL`
  consistently.

CI runs the suite in the pinned `mcr.microsoft.com/playwright:v1.65.1-noble`
container after unit and integration tests. The container tag must match the
`@playwright/test` version in `package.json`.

## Full gate at HEAD

Run these before tagging or merging a large change:

```bash
pnpm run lint
pnpm run typecheck
pnpm test
python -m pytest mathcore/tests -q          # with PYTHONPATH=mathcore/src on Windows
pnpm run build
node scripts/audit-history.mjs
pnpm exec playwright test
```

The Windows CI job runs the unit suite with Node 22 even when local Node is
newer, so a green local run on Node 24 is not a substitute for CI.

## When the audit fails

1. Read the reported `sha`, `path`, and message.
2. If the commit is on a branch you own and has not been shared, fix the commit
   or rebase the branch and re-run.
3. If the commit is already on `main` or a release tag, do not rewrite public
   history. Add a follow-up fix, document the exception, and, for a real defect,
   cut a patch release.
4. Conflict markers in a historical commit are an error because the commit
   cannot have been valid at the time; investigate before trusting that range.
5. Python parse failures usually mean the audit ran with a Python version older
   than the syntax used. Re-run with the version from `.python-version` or CI.

## Limitations

- The static audit does not execute tests, install dependencies, or build
  artifacts per commit. Use `verify-commit.yml` when a revision needs the
  executable checks too.
- The per-commit backfill runs against current runner toolchains, not a
  bit-for-bit reproduction of the environment at that commit. Toolchain drift
  (new Node warnings, newly published advisories, dependency overrides) can
  fail an old commit that was green at the time.
- Whitespace warnings are advisory and allowed to remain.
- Unsigned installer builds are exercised in the release workflow on macOS and
  Windows runners. Physical Gatekeeper and SmartScreen first-launch behavior is
  documented in `docs/INSTALL_GUIDE.md` but is not automated in CI.
- Bash scripts are not parsed by this audit; CI's installer and shell checks
  cover them.
