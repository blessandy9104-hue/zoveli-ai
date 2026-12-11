#!/usr/bin/env node
/**
 * Build the self-contained desktop application bundle.
 *
 * The Electron shell and its local server are bundled with esbuild so the
 * packaged app does not depend on pnpm's workspace symlinks or node_modules.
 * The mathcore sidecar and curated knowledge base are copied next to the
 * bundle and later placed in Electron's resources directory by
 * electron-builder (see apps/desktop/electron-builder.yml).
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseArgs } from './lib/args.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function platformSlug(platform = process.platform) {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'macos';
  return 'linux';
}

/**
 * PyInstaller emits `mathcore-mcp/mathcore-mcp[.exe]` under its distpath, but a
 * manually assembled runtime directory may already be flattened. Accept both
 * so `--mathcore` works with either layout.
 */
export function resolveMathcoreDir(root) {
  const binary = process.platform === 'win32' ? 'mathcore-mcp.exe' : 'mathcore-mcp';
  for (const candidate of [root, join(root, 'mathcore-mcp')]) {
    const file = join(candidate, binary);
    // On POSIX the nested directory is also named mathcore-mcp, so a plain
    // existsSync would mistake the directory for the executable.
    if (existsSync(file) && statSync(file).isFile()) return candidate;
  }
  return null;
}

function parseOptions(argv) {
  return parseArgs(argv, {
    defaults: {
      out: join(ROOT, 'apps', 'desktop', 'bundle'),
      mathcore: join(
        ROOT,
        'release',
        `mathcore-${platformSlug()}-${process.arch}`
      ),
    },
    values: {
      '--out': { key: 'out', parse: resolve },
      '--mathcore': { key: 'mathcore', parse: resolve },
    },
    booleans: { '--help': 'help' },
  });
}

function version() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const source = readFileSync(join(ROOT, 'packages', 'core', 'src', 'version.ts'), 'utf8');
  const match = source.match(/ZOVELI_VERSION\s*=\s*['"]([^'"]+)['"]/);
  if (!match) throw new Error('ZOVELI_VERSION is missing from packages/core/src/version.ts');
  if (match[1] !== pkg.version) {
    throw new Error(`version mismatch: package.json ${pkg.version}, runtime ${match[1]}`);
  }
  return pkg.version;
}

function requireFile(file, hint) {
  if (!existsSync(file)) throw new Error(`${file} is missing; ${hint}`);
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    console.log(
      'usage: node scripts/build-desktop.mjs [--out DIR] [--mathcore DIR]'
    );
    return;
  }

  const buildVersion = version();
  const mathcoreDir = resolveMathcoreDir(options.mathcore);
  if (!mathcoreDir) {
    throw new Error(
      `${options.mathcore} has no mathcore-mcp binary; build it with ` +
        '"node scripts/build-mathcore-runtime.mjs" or pass --mathcore <runtime dir>'
    );
  }
  requireFile(
    join(ROOT, 'packages', 'host', 'dist', 'index.js'),
    'run "pnpm run build" first'
  );

  rmSync(options.out, { recursive: true, force: true });
  mkdirSync(options.out, { recursive: true });

  const common = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    logLevel: 'warning',
    legalComments: 'none',
    sourcemap: false,
    external: ['electron'],
  };

  await build({
    ...common,
    entryPoints: [join(ROOT, 'apps', 'desktop', 'src', 'main.ts')],
    outfile: join(options.out, 'main.cjs'),
  });

  await build({
    ...common,
    entryPoints: [join(ROOT, 'apps', 'desktop', 'src', 'server', 'server.ts')],
    outfile: join(options.out, 'server.cjs'),
  });

  cpSync(join(ROOT, 'apps', 'desktop', 'vendor'), join(options.out, 'vendor'), {
    recursive: true,
  });
  cpSync(mathcoreDir, join(options.out, 'mathcore'), { recursive: true });
  cpSync(join(ROOT, 'trusted_kb'), join(options.out, 'trusted_kb'), {
    recursive: true,
  });
  copyFileSync(join(ROOT, 'LICENSE'), join(options.out, 'LICENSE'));

  const size = statSync(join(options.out, 'server.cjs')).size;
  console.log(`${options.out} (server.cjs ${size} bytes, desktop ${buildVersion})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
