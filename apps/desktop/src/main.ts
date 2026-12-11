import { app, BrowserWindow, dialog } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';

/**
 * Zoveli desktop shell: starts the local web server as a child
 * process, waits for /health, then opens it in a window. No remote
 * servers, no accounts, no telemetry — same local-first guarantees as
 * the CLI.
 *
 * Development: `pnpm --filter @zoveli/desktop start`.
 * Packaged: `pnpm package:desktop` builds the installer; the bundle and
 * mathcore sidecar are produced by scripts/build-desktop.mjs.
 */

const PORT = parseInt(process.env.ZOVELI_DESKTOP_PORT || '3080', 10);
const HOST = '127.0.0.1';
const SERVER_ENTRY = app.isPackaged
  ? path.join(__dirname, 'server.cjs')
  : path.join(__dirname, 'server', 'server.js');

let serverProc: ChildProcess | null = null;
let mainWindow: BrowserWindow | null = null;
let winOpen = false;
let attempts = 0;

/**
 * Point the server at resources that live outside the app bundle. The
 * mathcore sidecar must stay executable, so electron-builder copies it to
 * resources/mathcore rather than into app.asar.
 */
function packagedEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(PORT) };
  if (!app.isPackaged) return env;

  const mathcoreName = process.platform === 'win32' ? 'mathcore-mcp.exe' : 'mathcore-mcp';
  const mathcore = path.join(process.resourcesPath, 'mathcore', mathcoreName);
  if (!env.MATHCORE_MCP_COMMAND) env.MATHCORE_MCP_COMMAND = mathcore;
  if (!env.MATHCORE_TRUSTED_KB) {
    env.MATHCORE_TRUSTED_KB = path.join(process.resourcesPath, 'trusted_kb');
  }
  return env;
}

function startServer(): Promise<void> {
  return new Promise((resolve, reject) => {
    serverProc = spawn(process.execPath, [SERVER_ENTRY], {
      env: {
        ...packagedEnvironment(),
        // Electron's binary is also a Node runtime. Without this flag the
        // child starts a second full Electron app instead of the server.
        ELECTRON_RUN_AS_NODE: '1',
      },
      stdio: process.env.ZOVELI_DESKTOP_SMOKE === '1' ? 'inherit' : 'ignore',
    });
    serverProc.on('error', reject);
    serverProc.on('exit', (code) => {
      if (!winOpen) {
        reject(new Error(`zoveli-web exited before ready (code ${code})`));
      }
    });
    pollHealth(resolve, reject);
  });
}

function pollHealth(resolve: () => void, reject: (e: Error) => void): void {
  attempts++;
  const req = http.get(
    { host: HOST, port: PORT, path: '/health', timeout: 2000 },
    (res) => {
      res.resume();
      if (res.statusCode === 200) {
        resolve();
      } else if (attempts > 60) {
        reject(new Error('zoveli-web health check failed'));
      } else {
        setTimeout(() => pollHealth(resolve, reject), 500);
      }
    }
  );
  req.on('error', () => {
    if (serverProc?.exitCode !== null && serverProc?.exitCode !== undefined) {
      reject(new Error('zoveli-web process died during startup'));
    } else if (attempts > 60) {
      reject(new Error('zoveli-web did not become ready in time'));
    } else {
      setTimeout(() => pollHealth(resolve, reject), 500);
    }
  });
  req.on('timeout', () => req.destroy());
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'Zoveli AI',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
    },
  });
  winOpen = true;
  mainWindow.on('closed', () => {
    mainWindow = null;
    winOpen = false;
  });
  void mainWindow.loadURL(`http://${HOST}:${PORT}/`);
}

async function boot(): Promise<void> {
  const lock = app.requestSingleInstanceLock();
  if (!lock) {
    app.quit();
    return;
  }
  await app.whenReady();
  if (process.platform === 'win32') app.setAppUserModelId('com.zoveli.desktop');
  try {
    await startServer();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (process.env.ZOVELI_DESKTOP_SMOKE === '1') {
      writeSmokeReport(false, message);
      console.error(`Zoveli desktop smoke FAILED: ${message}`);
      app.exit(1);
      return;
    }
    dialog.showErrorBox('Zoveli failed to start', message);
    app.quit();
    return;
  }
  // Headless smoke hook (CI / verification): prove server boot works
  // end-to-end without opening a window.
  if (process.env.ZOVELI_DESKTOP_SMOKE === '1') {
    writeSmokeReport(true, `server healthy on ${HOST}:${PORT}`);
    console.log(`Zoveli desktop smoke OK: server healthy on ${HOST}:${PORT}`);
    shutdown();
    app.quit();
    return;
  }
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}

function writeSmokeReport(ok: boolean, detail: string): void {
  const report = process.env.ZOVELI_DESKTOP_SMOKE_REPORT;
  if (!report) return;
  try {
    fs.mkdirSync(path.dirname(report), { recursive: true });
    fs.writeFileSync(
      report,
      `${JSON.stringify(
        {
          ok,
          detail,
          version: app.getVersion(),
          port: PORT,
          platform: process.platform,
          arch: process.arch,
        },
        null,
        2
      )}\n`
    );
  } catch {
    // A missing report is surfaced by the caller; never hide the smoke result.
  }
}

function shutdown(): void {
  try {
    serverProc?.kill();
  } catch {
    // already gone
  }
  serverProc = null;
}

app.on('window-all-closed', () => {
  shutdown();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', shutdown);

void boot();

