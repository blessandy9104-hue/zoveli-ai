#!/usr/bin/env node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib/args.mjs';
import { launcherInvocation, runSync } from './lib/process.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseOptions(argv) {
  return parseArgs(argv, {
    values: { '--dir': { key: 'dir', parse: resolve } },
    booleans: { '--help': 'help' },
  });
}

function run(command, args, options = {}) {
  return runSync(command, args, { errorDetail: 'output', ...options });
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function main() {
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    console.log('usage: node scripts/smoke-runtime.mjs --dir <runtime directory>');
    return;
  }
  let dir = options.dir;
  if (!dir) {
    const releaseDir = join(ROOT, 'release');
    const candidates = readdirSync(releaseDir)
      .filter((name) => name.startsWith('zoveli-'))
      .map((name) => join(releaseDir, name))
      .filter((candidate) => existsSync(join(candidate, 'runtime.json')))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (candidates.length === 0) throw new Error('no packaged runtime found under release/');
    dir = candidates[0];
  }

  const runtime = JSON.parse(readFileSync(join(dir, 'runtime.json'), 'utf8'));
  check(runtime.schema === 1, 'runtime.json schema must be 1');
  check(runtime.mathcore === 'bundled', 'runtime.json must declare bundled mathcore');

  const node = join(dir, process.platform === 'win32' ? 'node.exe' : 'node');
  const app = join(dir, 'app.cjs');
  const mathcore = join(
    dir,
    'mathcore',
    process.platform === 'win32' ? 'mathcore-mcp.exe' : 'mathcore-mcp'
  );
  const launcher = join(dir, process.platform === 'win32' ? 'zoveli.cmd' : 'zoveli');
  for (const file of [node, app, mathcore, launcher]) {
    check(existsSync(file), `missing runtime file: ${file}`);
  }

  const versionOut = run(node, [app, '--version']).trim();
  check(versionOut === `zoveli ${runtime.version}`, `unexpected version: ${versionOut}`);
  const help = run(node, [app, '--help']);
  check(help.includes('Usage:'), 'help output is missing usage');

  const runLauncher = (args, options = {}) => {
    const invocation = launcherInvocation(launcher, args);
    return run(invocation.command, invocation.args, {
      ...(invocation.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      ...options,
    });
  };

  const launcherVersion = runLauncher(['--version']).trim();
  check(
    launcherVersion === `zoveli ${runtime.version}`,
    `launcher returned unexpected version: ${launcherVersion}`
  );

  const temp = mkdtempSync(join(tmpdir(), 'zoveli-runtime-smoke-'));
  try {
    const env = {
      ...process.env,
      MATHCORE_AUDIT: join(temp, 'audit.jsonl'),
      MATHCORE_MCP_COMMAND: mathcore,
      ZOVELI_MEMORY_DB: join(temp, 'memory.db'),
      ZOVELI_VAULT_PATH: join(temp, 'vault'),
    };

    const rpc = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'compute', arguments: { request: '2+2' } },
      }),
      '',
    ].join('\n');
    const mathOut = run(mathcore, [], { env, input: rpc });
    const replies = mathOut
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const compute = replies.find((reply) => reply.id === 2);
    check(compute, 'mathcore did not answer the compute call');
    check(compute.result?.isError === false, 'mathcore compute failed');
    check(compute.result.content[0].text.includes('"all_verified": true'), 'mathcore result was not verified');
    check(compute.result.content[0].text.includes('"value": "4"'), 'mathcore returned the wrong value');

    const launcherEnv = { ...env };
    delete launcherEnv.MATHCORE_MCP_COMMAND;

    const config = JSON.parse(runLauncher(['config-check', '--json'], { env: launcherEnv }));
    check(config.ready === true, `config-check reported: ${config.failures}`);
    check(
      config.effective.math.command === mathcore,
      `launcher resolved the wrong math command: ${config.effective.math.command}`
    );

    const healthOut = runLauncher(['health', '--json'], { env: launcherEnv });
    const health = JSON.parse(healthOut);
    const probe = health.checks.find((entry) => entry.id === 'mathcore-probe');
    check(health.status !== 'fail', `health reported ${health.status}`);
    check(probe?.level === 'ok', `mathcore health probe was ${probe?.level ?? 'missing'}`);

    // A fresh install has no ~/.zoveli yet. The launcher supplies the default
    // vault path, so it must create the state root before the config audit runs.
    const freshHome = join(temp, 'fresh-home');
    mkdirSync(freshHome, { recursive: true });
    const firstRunEnv = {
      ...launcherEnv,
      HOME: freshHome,
      USERPROFILE: freshHome,
      LOCALAPPDATA: join(freshHome, 'AppData', 'Local'),
      XDG_BIN_HOME: join(freshHome, '.local', 'bin'),
      MATHCORE_AUDIT: join(temp, 'first-run-audit.jsonl'),
    };
    delete firstRunEnv.ZOVELI_VAULT_PATH;
    delete firstRunEnv.ZOVELI_MEMORY_DB;
    const firstRunDoctor = runLauncher(['doctor'], { env: firstRunEnv });
    check(
      existsSync(join(freshHome, '.zoveli')),
      `launcher did not create the default state directory under ${freshHome}`
    );
    check(
      !firstRunDoctor.includes('WARN env ZOVELI_VAULT_PATH'),
      `first-run doctor warned about the default vault path:\n${firstRunDoctor}`
    );
    check(
      firstRunDoctor.includes('zoveli doctor: ok'),
      `first-run doctor did not report ok:\n${firstRunDoctor}`
    );

    console.log(
      `runtime OK: zoveli ${runtime.version}, ${runtime.node}, mathcore ${probe.summary}`
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
