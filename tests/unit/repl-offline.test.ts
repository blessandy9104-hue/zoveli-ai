import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = join(__dirname, '..', '..');
const CLI = join(ROOT, 'apps', 'cli', 'dist', 'cli.js');
const READY = existsSync(CLI);

const CHAT_KEYS = [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'DEEPSEEK_API_KEY',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'TOGETHER_API_KEY',
  'ZOVELI_API_KEY',
  'ZOVELI_LOCAL_URL',
];

function offlineEnv(dir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of CHAT_KEYS) delete env[key];
  return {
    ...env,
    ZOVELI_PROVIDER: 'ollama',
    ZOVELI_OLLAMA_URL: 'http://127.0.0.1:9',
    ZOVELI_OLLAMA_MODEL: 'qwen3:4b',
    ZOVELI_CHAT_TIMEOUT_MS: '2000',
    ZOVELI_MATHCORE_PREWARM: '0',
    ZOVELI_MEMORY_DB: join(dir, 'memory.db'),
    ZOVELI_MEMORY_EXPORT: '0',
    ZOVELI_VAULT_PATH: join(dir, 'vault'),
  };
}

describe.skipIf(!READY)('REPL tools-only conversation', () => {
  it('answers deterministic conversation without a model and keeps free-form honest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zoveli-repl-offline-'));
    try {
      const run = spawnSync(process.execPath, [CLI], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 60000,
        input: [
          'hello',
          'what is your name',
          'are you conscious',
          'how are you',
          'thanks',
          'tell me about black holes',
          '/quit',
          '',
        ].join('\n'),
        env: offlineEnv(dir),
      });

      expect(run.status).toBe(0);
      expect(run.stdout).toContain("Hello. I'm Zoveli.");
      expect(run.stdout).toContain("I'm Zoveli.");
      expect(run.stdout).toContain('not a person');
      expect(run.stdout).toContain("I don't have consciousness");
      expect(run.stdout).toContain("I'm running locally. How can I help?");
      expect(run.stdout).toContain("You're welcome.");
      expect(run.stdout.match(/That looks like a chat request/g)).toHaveLength(1);
      expect(run.stdout).not.toContain('error:');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
