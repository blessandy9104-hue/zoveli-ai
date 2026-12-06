import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const CLI = join(ROOT, 'apps', 'cli', 'dist', 'cli.js');
const READY = existsSync(CLI);

let server: http.Server | null = null;
let baseUrl = '';

beforeEach(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'local-test-model' }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  server = null;
});

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Async spawn, not spawnSync: the fake server lives in this process, so the
 * event loop must stay free to answer the child CLI.
 */
function runLocal(args: string[], env: Record<string, string> = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, 'local', ...args], {
      cwd: ROOT,
      env: {
        ...process.env,
        ZOVELI_PROVIDER: '',
        ZOVELI_API_KEY: '',
        ZOVELI_LOCAL_URL: baseUrl,
        ...env,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

describe.skipIf(!READY)('zoveli local', () => {
  it('reports a ready local server as JSON and exits 0', async () => {
    const run = await runLocal(['--json']);
    expect(run.stderr).not.toContain('error:');
    expect(run.status).toBe(0);
    const report = JSON.parse(run.stdout);
    expect(report.provider).toBe('local');
    expect(report.ready).toBe(true);
    expect(report.model).toBe('local-test-model');
    expect(report.baseUrl).toBe(`${baseUrl}/v1`);
    expect(report.checkedAt).toEqual(expect.any(String));
  });

  it('prints a fix and exits 1 when no local server answers', async () => {
    const run = await runLocal(['--timeout', '250'], {
      ZOVELI_LOCAL_URL: 'http://127.0.0.1:9',
    });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('zoveli local: not ready');
    expect(run.stdout).toContain('ZOVELI_LOCAL_URL');
  });

  it('rejects a non-numeric timeout', async () => {
    const run = await runLocal(['--timeout', 'soon']);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('--timeout requires a whole number');
  });
});
