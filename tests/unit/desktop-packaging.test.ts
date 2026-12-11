import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveMathcoreDir } from '../../scripts/build-desktop.mjs';

const temporary: string[] = [];

function binaryName() {
  return process.platform === 'win32' ? 'mathcore-mcp.exe' : 'mathcore-mcp';
}

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'zoveli-desktop-packaging-'));
  temporary.push(root);
  return root;
}

afterEach(() => {
  while (temporary.length > 0) {
    rmSync(temporary.pop()!, { recursive: true, force: true });
  }
});

describe('desktop packaging', () => {
  it('resolves a flattened mathcore runtime', () => {
    const root = tempRoot();
    writeFileSync(join(root, binaryName()), '');
    expect(resolveMathcoreDir(root)).toBe(root);
  });

  it('resolves the nested PyInstaller layout', () => {
    // PyInstaller writes --onedir output to <distpath>/mathcore-mcp/.
    const root = tempRoot();
    const nested = join(root, 'mathcore-mcp');
    mkdirSync(nested);
    writeFileSync(join(nested, binaryName()), '');
    expect(resolveMathcoreDir(root)).toBe(nested);
  });

  it('reports a runtime directory without a mathcore binary', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'mathcore-mcp'));
    expect(resolveMathcoreDir(root)).toBeNull();
  });

  it('ignores a directory that happens to have the binary name', () => {
    // On POSIX the nested PyInstaller directory is named mathcore-mcp, the
    // same as the executable, so the flattened check must require a file.
    const root = tempRoot();
    mkdirSync(join(root, binaryName()));
    expect(resolveMathcoreDir(root)).toBeNull();
  });

  it('names Linux desktop assets for the release contract', () => {
    // electron-builder expands ${arch} to x86_64 on Linux, which would break
    // the documented linux-x64 asset name; the executable also cannot use the
    // scoped workspace package name.
    const config = readFileSync(
      join(process.cwd(), 'apps', 'desktop', 'electron-builder.yml'),
      'utf8'
    );
    expect(config).toContain('executableName: zoveli');
    expect(config).toContain(
      'artifactName: zoveli-${version}-linux-x64-desktop.${ext}'
    );
  });
});
