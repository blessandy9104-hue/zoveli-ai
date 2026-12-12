# Zoveli Desktop Guide

## Run (development)

```bash
pnpm install
pnpm run build
pnpm --filter @zoveli/desktop start
```

The shell spawns the local web app, waits for `/health`, then opens
it in a window. No remote servers, no accounts. Set `ZOVELI_DESKTOP_PORT`
to change the port (default 3080). See the [first-run guide](onboarding.md)
for setup checks and the readiness panel (`GET /api/onboarding`).

Without a chat model, verified math and local tools still work. Greetings,
identity questions, wellbeing checks, and thanks are answered deterministically;
free-form chat shows the setup steps rather than a fabricated reply.

## Optional login

The desktop is account-free by default. Set `ZOVELI_AUTH_REQUIRED=1` to
require a valid email-OTP session for the app, `/api/chat`, `/api/run` and
other non-public routes. Configure `ZOVELI_SMTP_URL` and `ZOVELI_SMTP_FROM`
for real code delivery; otherwise codes print to the server console. A
configured `ZOVELI_API_TOKEN` lets machine clients bypass the session gate
with a bearer token.

## Automatic maintenance

The desktop can run the scheduler's read-only maintenance checks on an
interval. It is off by default:

```bash
ZOVELI_MAINTENANCE_LOOP=1 pnpm --filter @zoveli/desktop start
```

- `ZOVELI_MAINTENANCE_INTERVAL_MS` sets the tick interval. Default `60000`;
  minimum `10000`.
- The first check runs at startup. The loop can only run due **read-only**
  body, mind, and skin jobs. Mutating jobs stay due and still require
  `maintenance_run` with a human approval id.
- Overlapping checks are skipped, failures are reported in
  `maintenance_status.loop`, and the loop stops when the server shuts down.
- There is no model-callable start or stop. See
  [soul maintenance](../soul/maintenance.md) and
  [ADR 014](../adr/014-maintenance-loop.md).

## Verify without a window

```bash
ZOVELI_DESKTOP_SMOKE=1 pnpm --filter @zoveli/desktop start
# → "zoveli desktop smoke OK: server healthy on 127.0.0.1:3080"
```

## Accessibility

- Every page has landmarks, a skip link, labeled controls and visible keyboard
  focus; the chat log is a polite live region, so replies and errors are
  announced.
- Themes declare a native light/dark `color-scheme`, and text plus control
  borders meet WCAG AA contrast (verified by unit tests).
- `prefers-reduced-motion: reduce` disables smooth scrolling and skips loading
  the animated Unicorn backdrop; the static gradient remains.
- Chat history stays in this browser. Transient network errors are shown but not
  persisted; reloading restores VERIFIED badges and reply metadata.

## Packaged installers

Release builds publish unsigned Electron installers for Windows x64, macOS
arm64/Intel, and Linux x64. The package contains:

- `bundle/main.cjs` - Electron shell (spawns the local server as Node);
- `bundle/server.cjs` - the local server and every workspace plugin, bundled by
  esbuild so no `node_modules` tree is required;
- `bundle/vendor/lenis.min.js` - the pinned same-origin scroll runtime;
- `resources/mathcore/` - the PyInstaller sidecar, kept outside `app.asar` so it
  stays executable;
- `resources/trusted_kb/` - the curated offline knowledge base.

Build one locally (requires `pnpm build` and a mathcore runtime):

```bash
pnpm run build
pnpm run package:mathcore          # or reuse release/mathcore-<platform>-<arch>
pnpm run package:desktop:win       # Windows NSIS installer
pnpm run package:desktop:mac       # macOS DMG (both arches)
pnpm run package:desktop:linux     # Linux AppImage x64
```

Artifacts land in `release/desktop/`:

- `zoveli-<version>-windows-x64-desktop-setup.exe`
- `zoveli-<version>-macos-arm64-desktop-setup.dmg`
- `zoveli-<version>-macos-x64-desktop-setup.dmg`
- `zoveli-<version>-linux-x64-desktop.AppImage`

The [Desktop Installers workflow](../../.github/workflows/desktop-installers.yml)
builds, smoke-tests, attests, and attaches these to a published release. The
Windows job also runs [desktop-acceptance.ps1](../../scripts/desktop-acceptance.ps1):
silent install, headless app smoke, bundled mathcore verification through
`/api/run`, silent uninstall, and vault preservation. Builds are unsigned by
design; see the [Sovereign Install Guide](../INSTALL_GUIDE.md#desktop-app-installers).

For headless verification of a built tree, set
`ZOVELI_DESKTOP_SMOKE=1` and optionally
`ZOVELI_DESKTOP_SMOKE_REPORT=<path>`. The app starts the server, waits for
`/health`, writes a JSON report, and exits without opening a window. The server
child runs with `ELECTRON_RUN_AS_NODE=1`; without it Electron would start a
second full app instead of the server.
