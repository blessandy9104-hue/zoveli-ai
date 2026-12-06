import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MemoryStore,
  SCHEMA_VERSION,
  contentHash,
  openDatabaseSync,
} from '../../packages/memory-store/src/index';
import { MIGRATIONS } from '../../packages/memory-store/src/database';
import { INT8_OVERHEAD_BYTES, quantizeInt8 } from '../../packages/memory-store/src/vector';

const MODEL = 'nomic-embed-text';

describe('int8 embedding index', () => {
  let base: string;
  let dbPath: string;
  let vaultPath: string;
  let store: MemoryStore;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'zoveli-embed-index-'));
    dbPath = join(base, 'memory.db');
    vaultPath = join(base, 'vault');
    store = new MemoryStore(dbPath, vaultPath, { importVault: false });
  });

  afterEach(() => {
    try {
      store.close();
    } catch {
      // already closed by an individual test
    }
    try {
      rmSync(base, { recursive: true, force: true });
    } catch {
      // Windows may briefly hold a handle; best-effort cleanup.
    }
  });

  it('creates schema v2 with the embeddings table', () => {
    expect(store.schemaVersion()).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(2);

    const raw = openDatabaseSync(dbPath);
    try {
      const table = raw
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'embeddings'")
        .get() as { name: string } | undefined;
      expect(table?.name).toBe('embeddings');
      const version = raw.prepare('PRAGMA user_version').get() as { user_version: number };
      expect(Number(version.user_version)).toBe(SCHEMA_VERSION);
    } finally {
      raw.close();
    }
  });

  it('upserts and reads back a quantized embedding', () => {
    store.createNote({ title: 'Alpha', content: 'quadratic roots' });
    const vector = [1, 0, -1, 0.5];

    const result = store.upsertEmbedding({ noteTitle: ' Alpha ', model: ` ${MODEL} `, vector });
    expect(result).toEqual({
      success: true,
      noteTitle: 'Alpha',
      model: MODEL,
      dim: vector.length,
      bytes: vector.length + INT8_OVERHEAD_BYTES,
    });

    const record = store.getEmbedding(' Alpha ', ` ${MODEL} `);
    expect(record).not.toBeNull();
    const expected = quantizeInt8(vector);
    expect(record!.noteTitle).toBe('Alpha');
    expect(record!.model).toBe(MODEL);
    expect(record!.dim).toBe(vector.length);
    expect(record!.formatVersion).toBe(1);
    expect(record!.contentHash).toBe(contentHash('quadratic roots'));
    expect(record!.vector.scale).toBeCloseTo(expected.scale);
    expect(record!.vector.offset).toBeCloseTo(expected.offset);
    expect(Array.from(record!.vector.codes)).toEqual(Array.from(expected.codes));
    expect(record!.updated).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('respects an explicit content hash and replaces rather than duplicates', () => {
    store.createNote({ title: 'Alpha', content: 'body one' });
    store.upsertEmbedding({
      noteTitle: 'Alpha',
      model: MODEL,
      vector: [1, 0, 0, 0],
      contentHash: 'hash-one',
    });
    expect(store.getEmbedding('Alpha', MODEL)!.contentHash).toBe('hash-one');

    store.upsertEmbedding({
      noteTitle: 'Alpha',
      model: MODEL,
      vector: [0, 1, 0, 0],
      contentHash: 'hash-two',
    });

    expect(store.embeddingStats().count).toBe(1);
    expect(store.getEmbedding('Alpha', MODEL)!.contentHash).toBe('hash-two');
  });

  it('rejects unknown notes, empty models, and non-finite vectors', () => {
    store.createNote({ title: 'Alpha', content: 'body' });

    expect(() =>
      store.upsertEmbedding({ noteTitle: 'Missing', model: MODEL, vector: [1, 0] })
    ).toThrow(/note not found/);
    expect(() =>
      store.upsertEmbedding({ noteTitle: 'Alpha', model: '   ', vector: [1, 0] })
    ).toThrow(/model is required/);
    expect(() =>
      store.upsertEmbedding({ noteTitle: 'Alpha', model: MODEL, vector: [1, Number.NaN] })
    ).toThrow(/finite/);
    expect(() =>
      store.upsertEmbedding({
        noteTitle: 'Alpha',
        model: 'x'.repeat(201),
        vector: [1, 0],
      })
    ).toThrow(/too long/);
  });

  it('batch reads only the requested model and titles', () => {
    for (const title of ['A', 'B', 'C', 'D']) {
      store.createNote({ title, content: `body ${title}` });
    }
    store.upsertEmbedding({ noteTitle: 'A', model: MODEL, vector: [1, 0, 0, 0] });
    store.upsertEmbedding({ noteTitle: 'B', model: 'other-model', vector: [1, 0, 0, 0] });
    store.upsertEmbedding({ noteTitle: 'C', model: MODEL, vector: [1, 0] });
    store.upsertEmbedding({ noteTitle: 'D', model: MODEL, vector: [0, 1, 0, 0] });

    const batch = store.getEmbeddings(['A', 'B', 'C', 'D', 'A', 'Missing'], MODEL);
    expect([...batch.keys()].sort()).toEqual(['A', 'C', 'D']);
    expect(batch.get('A')!.dim).toBe(4);
    expect(batch.get('C')!.dim).toBe(2);
    expect(store.getEmbeddings([], MODEL).size).toBe(0);
  });

  it('searches by model and dimension with score ordering and filters', () => {
    for (const title of ['A', 'B', 'C', 'D']) {
      store.createNote({ title, content: `body ${title}` });
    }
    store.upsertEmbedding({ noteTitle: 'A', model: MODEL, vector: [1, 0, 0, 0] });
    store.upsertEmbedding({ noteTitle: 'B', model: MODEL, vector: [0, 1, 0, 0] });
    store.upsertEmbedding({ noteTitle: 'C', model: MODEL, vector: [1, 0] });
    store.upsertEmbedding({ noteTitle: 'D', model: 'other-model', vector: [1, 0, 0, 0] });

    const all = store.searchEmbeddings({ model: MODEL, vector: [1, 0, 0, 0] });
    expect(all.model).toBe(MODEL);
    expect(all.dim).toBe(4);
    expect(all.scanned).toBe(2);
    expect(all.results.map((hit) => hit.noteTitle)).toEqual(['A', 'B']);
    expect(all.results[0].score).toBeCloseTo(1);
    expect(all.results[1].score).toBeCloseTo(0);

    const limited = store.searchEmbeddings({ model: MODEL, vector: [1, 0, 0, 0], limit: 1 });
    expect(limited.results.map((hit) => hit.noteTitle)).toEqual(['A']);

    const filtered = store.searchEmbeddings({
      model: MODEL,
      vector: [1, 0, 0, 0],
      minScore: 0.5,
    });
    expect(filtered.scanned).toBe(2);
    expect(filtered.results.map((hit) => hit.noteTitle)).toEqual(['A']);

    const opposite = store.searchEmbeddings({ model: MODEL, vector: [-1, 0, 0, 0], minScore: 0 });
    expect(opposite.results.map((hit) => hit.noteTitle)).toEqual(['B']);
  });

  it('cascades embedding deletes when a note is deleted', () => {
    store.createNote({ title: 'Alpha', content: 'body' });
    store.upsertEmbedding({ noteTitle: 'Alpha', model: MODEL, vector: [1, 0, 0, 0] });
    expect(store.embeddingStats().count).toBe(1);

    store.deleteNote('Alpha');

    expect(store.getEmbedding('Alpha', MODEL)).toBeNull();
    expect(store.embeddingStats()).toEqual({ count: 0, bytes: 0, models: [] });
  });

  it('invalidates stale vectors on body or title changes, but not tag-only edits', () => {
    store.createNote({ title: 'Alpha', content: 'old body' });
    store.upsertEmbedding({
      noteTitle: 'Alpha',
      model: MODEL,
      vector: [1, 0, 0, 0],
      contentHash: contentHash('old body'),
    });

    store.updateNote({ title: 'Alpha', tags: ['reference'] });
    expect(store.getEmbedding('Alpha', MODEL)).not.toBeNull();

    store.updateNote({ title: 'Alpha', content: 'new body' });
    expect(store.getEmbedding('Alpha', MODEL)).toBeNull();

    store.upsertEmbedding({ noteTitle: 'Alpha', model: MODEL, vector: [1, 0, 0, 0] });
    store.updateNote({ title: 'Alpha', newTitle: 'Beta' });
    expect(store.getEmbedding('Alpha', MODEL)).toBeNull();
    expect(store.getEmbedding('Beta', MODEL)).toBeNull();
  });

  it('reports per-model storage totals in int8 bytes', () => {
    for (const title of ['A', 'B', 'C']) {
      store.createNote({ title, content: `body ${title}` });
    }
    store.upsertEmbedding({ noteTitle: 'A', model: MODEL, vector: [1, 0, 0] });
    store.upsertEmbedding({ noteTitle: 'B', model: MODEL, vector: [1, 0, 0, 0, 0] });
    store.upsertEmbedding({ noteTitle: 'C', model: 'other-model', vector: [1, 0, 0] });

    const all = store.embeddingStats();
    expect(all.count).toBe(3);
    expect(all.bytes).toBe(3 + 5 + 3 + 3 * INT8_OVERHEAD_BYTES);
    expect(all.models).toEqual([
      { model: MODEL, dim: 3, count: 1, bytes: 3 + INT8_OVERHEAD_BYTES },
      { model: MODEL, dim: 5, count: 1, bytes: 5 + INT8_OVERHEAD_BYTES },
      { model: 'other-model', dim: 3, count: 1, bytes: 3 + INT8_OVERHEAD_BYTES },
    ]);
    expect(store.embeddingStats(MODEL).count).toBe(2);
    expect(store.embeddingStats(MODEL).bytes).toBe(3 + 5 + 2 * INT8_OVERHEAD_BYTES);
  });

  it('deletes one model or every model for a note', () => {
    store.createNote({ title: 'Alpha', content: 'body' });
    store.upsertEmbedding({ noteTitle: 'Alpha', model: MODEL, vector: [1, 0] });
    store.upsertEmbedding({ noteTitle: 'Alpha', model: 'other-model', vector: [1, 0] });

    expect(store.deleteEmbedding('Alpha', MODEL)).toEqual({ removed: 1 });
    expect(store.getEmbedding('Alpha', MODEL)).toBeNull();
    expect(store.getEmbedding('Alpha', 'other-model')).not.toBeNull();

    expect(store.deleteEmbedding('Alpha')).toEqual({ removed: 1 });
    expect(store.embeddingStats().count).toBe(0);
    expect(store.deleteEmbedding('Missing')).toEqual({ removed: 0 });
  });

  it('persists embeddings across store reopen', () => {
    store.createNote({ title: 'Alpha', content: 'body' });
    store.upsertEmbedding({
      noteTitle: 'Alpha',
      model: MODEL,
      vector: [0.25, -0.5, 1],
      contentHash: 'stable-hash',
    });
    store.close();

    store = new MemoryStore(dbPath, vaultPath, { importVault: false });
    const record = store.getEmbedding('Alpha', MODEL);
    expect(record).not.toBeNull();
    expect(record!.contentHash).toBe('stable-hash');
    expect(record!.dim).toBe(3);
  });

  it('migrates a v1 database to v2 and snapshots before migrating', () => {
    const legacyPath = join(base, 'legacy.db');
    const raw = openDatabaseSync(legacyPath);
    raw.exec('PRAGMA foreign_keys = ON;');
    const v1 = MIGRATIONS.find((migration) => migration.version === 1);
    expect(v1).toBeDefined();
    v1!.up(raw);
    raw
      .prepare('INSERT INTO notes(title, body, created, updated) VALUES(?, ?, ?, ?)')
      .run('Legacy', 'kept body', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z');
    raw.exec('PRAGMA user_version = 1');
    raw.close();

    const migrated = new MemoryStore(legacyPath, join(base, 'legacy-vault'), {
      importVault: false,
    });
    try {
      expect(migrated.schemaVersion()).toBe(2);
      expect(migrated.readNote('Legacy').body).toBe('kept body');
      migrated.upsertEmbedding({ noteTitle: 'Legacy', model: MODEL, vector: [1, 0] });
      expect(migrated.getEmbedding('Legacy', MODEL)!.dim).toBe(2);
    } finally {
      migrated.close();
    }

    const snapshots = readdirSync(base).filter(
      (name) => name.startsWith('legacy.db.pre-v1-') && name.endsWith('.bak')
    );
    expect(snapshots).toHaveLength(1);
  });

  it('refuses an unreadable embedding row instead of ranking garbage', () => {
    store.createNote({ title: 'Alpha', content: 'body' });
    store.upsertEmbedding({ noteTitle: 'Alpha', model: MODEL, vector: [1, 0, 0] });

    const raw = openDatabaseSync(dbPath);
    try {
      raw.prepare('UPDATE embeddings SET dim = 99 WHERE note_title = ?').run('Alpha');
    } finally {
      raw.close();
    }

    expect(() => store.getEmbedding('Alpha', MODEL)).toThrow(/corrupt/);
  });
});
