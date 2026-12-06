import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cosine,
  keywordScore,
  recallSemantic,
} from '../../packages/math-intelligence/src/semantic';
import { memorizeVerified, resetMathStatsForTests } from '../../packages/math-intelligence/src/index';
// Semantic recall imports the built package through its workspace link, so
// the test must use that same module instance for the store singleton. CI
// builds packages before running unit tests (`pnpm run build`).
import {
  contentHash,
  getStore,
  resetStoreForTests,
} from '../../packages/memory-store/dist/index.js';

/**
 * Deterministic embedder: prompts about calculus map to [0,1], everything
 * else (queries and quadratic docs) to [1,0]. Records each prompt so tests
 * can assert cache hits and re-embedding misses.
 */
function stubEmbedder(): string[] {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    async (_url: string, init?: { body?: string }) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { prompt?: string };
      const prompt = String(body.prompt ?? '');
      calls.push(prompt);
      const vector = /\b(integrat|sine|cos)\b/i.test(prompt) ? [0, 1] : [1, 0];
      return { ok: true, json: async () => ({ embedding: vector }) };
    }
  );
  return calls;
}

describe('semantic recall over proof memory', () => {
  let vaultDir: string;
  let savedVaultPath: string | undefined;

  // MemoryStore imports Markdown from ZOVELI_VAULT_PATH, so this test owns an
  // empty vault. It must not inherit a developer's real knowledge-vault/.
  beforeEach(() => {
    savedVaultPath = process.env.ZOVELI_VAULT_PATH;
    vaultDir = mkdtempSync(join(tmpdir(), 'zoveli-semantic-vault-'));
    process.env.ZOVELI_VAULT_PATH = vaultDir;
    process.env.ZOVELI_MEMORY_DB = ':memory:';
    process.env.ZOVELI_MEMORY_EXPORT = '0';
    process.env.ZOVELI_MATH_MEMORIZE = '1';
    delete process.env.ZOVELI_EMBED_MODEL;
    delete process.env.ZOVELI_OLLAMA_URL;
    delete process.env.ZOVELI_EMBED_INDEX;
    resetStoreForTests();
    resetMathStatsForTests();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    resetStoreForTests();
    resetMathStatsForTests();
    vi.unstubAllGlobals();
    delete process.env.ZOVELI_MEMORY_DB;
    delete process.env.ZOVELI_MEMORY_EXPORT;
    delete process.env.ZOVELI_MATH_MEMORIZE;
    delete process.env.ZOVELI_EMBED_INDEX;
    if (savedVaultPath === undefined) delete process.env.ZOVELI_VAULT_PATH;
    else process.env.ZOVELI_VAULT_PATH = savedVaultPath;
    rmSync(vaultDir, { recursive: true, force: true });
  });

  it('cosine is 1 for identical vectors, 0 for orthogonal/degenerate', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([], [])).toBe(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });

  it('keywordScore ranks title overlap above body-only overlap', () => {
    const titleHit = keywordScore('quadratic roots', 'quadratic formula', 'unrelated body text here');
    const bodyHit = keywordScore('quadratic roots', 'other note', 'quadratic roots appear in this body');
    expect(titleHit).toBeGreaterThan(bodyHit);
    expect(keywordScore('', 'anything', 'body')).toBe(0);
  });

  it('degrades to keyword mode when no embedder is reachable', async () => {
    process.env.ZOVELI_OLLAMA_URL = 'http://127.0.0.1:9';
    await memorizeVerified('solve quadratic equation', 'VERIFIED: x = 2', 'algebra');
    const out = await recallSemantic('quadratic solutions', { domain: 'algebra', limit: 5 });
    expect(out.mode).toBe('keyword');
    expect(out.model).toBeNull();
    expect(out.results.length).toBeGreaterThanOrEqual(1);
    expect(out.results[0].title).toContain('math/algebra/');
  });

  it('uses vector mode and cosine ranking when an embedder answers', async () => {
    await memorizeVerified('solve quadratic equation roots', 'VERIFIED: x = 2', 'algebra');
    await memorizeVerified('integrate sine wave area', 'VERIFIED: -cos(x)', 'calculus');
    stubEmbedder();
    const out = await recallSemantic('quadratic roots zeros', { limit: 5 });
    expect(out.mode).toBe('vector');
    expect(out.model).toBe('nomic-embed-text');
    expect(out.results[0].title).toContain('quadratic');
    expect(out.results[0].score).toBeCloseTo(1);
  });

  it('caches document vectors and embeds only the query on a cache hit', async () => {
    await memorizeVerified('solve quadratic equation roots', 'VERIFIED: common x = 2', 'algebra');
    await memorizeVerified('integrate sine wave area', 'VERIFIED: common -cos(x)', 'calculus');
    const calls = stubEmbedder();

    const first = await recallSemantic('common', { limit: 5 });
    expect(first.mode).toBe('vector');
    expect(first.results).toHaveLength(2);
    // Query + two document misses.
    expect(calls).toHaveLength(3);
    expect(getStore().embeddingStats('nomic-embed-text').count).toBe(2);

    const top = first.results[0].title;
    const note = getStore().readNote(top);
    const stored = getStore().getEmbedding(top, 'nomic-embed-text');
    expect(stored).not.toBeNull();
    expect(stored!.contentHash).toBe(contentHash(`${note.title} ${note.body}`));
    expect(stored!.dim).toBe(2);

    calls.length = 0;
    const second = await recallSemantic('common', { limit: 5 });
    // Only the query is embedded; every document vector came from the index.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('common');
    expect(second.results).toEqual(first.results);
    expect(getStore().embeddingStats('nomic-embed-text').count).toBe(2);
  });

  it('re-embeds only notes whose body changed', async () => {
    await memorizeVerified('solve quadratic equation roots', 'VERIFIED: common x = 2', 'algebra');
    await memorizeVerified('integrate sine wave area', 'VERIFIED: common -cos(x)', 'calculus');
    const calls = stubEmbedder();
    const first = await recallSemantic('common', { limit: 5 });
    expect(calls).toHaveLength(3);

    const target = first.results[0].title;
    getStore().updateNote({
      title: target,
      content: `## Request\n\ncommon rewritten\n\n## Verified result\n\nVERIFIED: new value\n`,
    });
    expect(getStore().getEmbedding(target, 'nomic-embed-text')).toBeNull();

    calls.length = 0;
    const second = await recallSemantic('common', { limit: 5 });
    // Query + exactly one changed document.
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('rewritten');
    expect(second.results).toHaveLength(2);
    expect(getStore().embeddingStats('nomic-embed-text').count).toBe(2);
  });

  it('uses the legacy float path when ZOVELI_EMBED_INDEX=0', async () => {
    process.env.ZOVELI_EMBED_INDEX = '0';
    await memorizeVerified('solve quadratic equation roots', 'VERIFIED: common x = 2', 'algebra');
    await memorizeVerified('integrate sine wave area', 'VERIFIED: common -cos(x)', 'calculus');
    const calls = stubEmbedder();

    await recallSemantic('common', { limit: 5 });
    expect(calls).toHaveLength(3);
    expect(getStore().embeddingStats('nomic-embed-text').count).toBe(0);

    calls.length = 0;
    await recallSemantic('common', { limit: 5 });
    // No cache in the legacy path: query and docs are embedded again.
    expect(calls).toHaveLength(3);
    expect(getStore().embeddingStats('nomic-embed-text').count).toBe(0);
  });

  it('returns empty results (never throws) when memory is empty', async () => {
    process.env.ZOVELI_OLLAMA_URL = 'http://127.0.0.1:9';
    const out = await recallSemantic('anything at all');
    expect(out.results).toEqual([]);
  });
});
