import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { Buffer } from 'node:buffer';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { MIGRATIONS, SCHEMA_VERSION, openDatabaseSync } from './database.js';
import {
  extractWikiLinks,
  normalizeTags,
  parseMarkdownFile,
  sanitizeFilename,
  toMarkdownFile,
} from './markdown.js';
import {
  INT8_OVERHEAD_BYTES,
  contentHash as hashContent,
  cosineInt8,
  quantizeInt8,
  type Int8Vector,
} from './vector.js';

export { SCHEMA_VERSION, openDatabaseSync } from './database.js';
export { sanitizeFilename } from './markdown.js';
export {
  INT8_OVERHEAD_BYTES,
  INT8_VECTOR_VERSION,
  contentHash,
  cosineInt8,
  dequantizeInt8,
  float32VectorBytes,
  int8VectorBytes,
  quantizeInt8,
} from './vector.js';
export type { Int8Vector, NumericVector } from './vector.js';

export interface CreateNoteInput {
  title: string;
  content: string;
  tags?: string[];
  links?: string[];
}

export interface UpdateNoteInput {
  title: string;
  newTitle?: string;
  content?: string;
  tags?: string[];
  links?: string[];
}

export interface SearchInput {
  query: string;
  tags?: string[];
  limit?: number;
  offset?: number;
  highlight?: boolean;
}

export interface NoteRow {
  title: string;
  body: string;
  created: string;
  updated: string;
  tags: string[];
  links: string[];
}

export interface SearchHit {
  id: string;
  title: string;
  path: string;
  content: string;
  tags: string[];
  links: string[];
  score: number;
  highlights: string[];
}

export interface GraphResult {
  nodes: { id: string; title: string; tags: string[] }[];
  edges: { from: string; to: string }[];
  orphans: string[];
  hubs: { id: string; degree: number }[];
}

export interface EmbeddingInput {
  noteTitle: string;
  model: string;
  vector: ArrayLike<number>;
  /** Hash of the exact text that produced the vector; defaults to the note body. */
  contentHash?: string;
}

export interface EmbeddingRecord {
  noteTitle: string;
  model: string;
  dim: number;
  formatVersion: number;
  contentHash: string;
  vector: Int8Vector;
  updated: string;
}

export interface EmbeddingHit {
  noteTitle: string;
  score: number;
}

export interface EmbeddingSearchInput {
  model: string;
  vector: ArrayLike<number>;
  limit?: number;
  minScore?: number;
}

export interface EmbeddingStats {
  count: number;
  bytes: number;
  models: { model: string; dim: number; count: number; bytes: number }[];
}

interface EmbeddingRow {
  note_title: string;
  model: string;
  dim: number;
  format_version: number;
  content_hash: string;
  scale: number;
  offset: number;
  codes: Uint8Array;
  updated: string;
}

export interface ImportReport {
  scanned: number;
  imported: number;
  skippedExisting: number;
  failed: { file: string; error: string }[];
}

export interface IntegrityReport {
  ok: boolean;
  schemaVersion: number;
  notes: number;
  ftsAvailable: boolean;
  ftsRows: number | null;
  errors: string[];
  warnings: string[];
}

export interface MemoryStoreOptions {
  /** Set false when the caller wants an explicit, reported import. */
  importVault?: boolean;
}

export function resolveDbPath(): string {
  if (process.env.ZOVELI_MEMORY_DB) return process.env.ZOVELI_MEMORY_DB;
  return path.join(os.homedir(), '.zoveli', 'memory.db');
}

export function resolveVaultPath(): string {
  return process.env.ZOVELI_VAULT_PATH || path.join(process.cwd(), 'knowledge-vault');
}

export function exportEnabled(): boolean {
  return process.env.ZOVELI_MEMORY_EXPORT !== '0';
}

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9_#@+-]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length > 1);
}

function toFtsQuery(query: string): string | null {
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return null;
  // Prefix search per term, OR-joined. Escape double quotes for FTS5.
  return terms.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' OR ');
}

function sentenceHighlights(body: string, query: string, max = 3): string[] {
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return [];
  return body
    .split(/[.!?\n]+/)
    .filter((s) => {
      const low = s.toLowerCase();
      return terms.some((t) => low.includes(t));
    })
    .slice(0, max)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeModel(model: string): string {
  const value = String(model ?? '').trim();
  if (!value) throw new Error('embedding model is required');
  if (value.length > 200) throw new Error('embedding model is too long (max 200 characters)');
  return value;
}

function embeddingFromRow(row: EmbeddingRow): EmbeddingRecord {
  const codes = new Uint8Array(row.codes);
  if (codes.length !== Number(row.dim)) {
    throw new Error(`embedding for "${row.note_title}" is corrupt: ${codes.length} codes for dim ${row.dim}`);
  }
  return {
    noteTitle: row.note_title,
    model: row.model,
    dim: Number(row.dim),
    formatVersion: Number(row.format_version),
    contentHash: row.content_hash,
    vector: {
      version: Number(row.format_version),
      dim: Number(row.dim),
      scale: Number(row.scale),
      offset: Number(row.offset),
      codes,
    },
    updated: row.updated,
  };
}

/**
 * SQLite-backed memory store. Single file, synchronous (node:sqlite),
 * FTS5 with LIKE fallback. Markdown vault is an export mirror, not truth.
 */
export class MemoryStore {
  private db: DatabaseSyncType;
  private ftsAvailable: boolean;
  readonly dbPath: string;
  readonly vaultPath: string;

  constructor(
    dbPath = resolveDbPath(),
    vaultPath = resolveVaultPath(),
    options: MemoryStoreOptions = {}
  ) {
    this.dbPath = dbPath;
    this.vaultPath = vaultPath;
    const existed =
      dbPath !== ':memory:' && fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    try {
      this.db = openDatabaseSync(dbPath);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      throw new Error(
        `cannot open memory database at ${dbPath}: ${detail}. ` +
          `If another Zoveli process is writing, close it and retry. ` +
          `If the file is corrupt, restore a backup (zoveli restore --help) ` +
          `or move it aside to start fresh.`
      );
    }
    // Owner-only DB file: memory holds personal notes and proof history.
    // Best-effort (no-op on Windows ACLs, harmless if it fails).
    if (dbPath !== ':memory:') {
      try {
        fs.chmodSync(dbPath, 0o600);
      } catch {
        // ignore
      }
    }
    this.db.exec('PRAGMA journal_mode=WAL;');
    this.db.exec('PRAGMA foreign_keys=ON;');
    try {
      const current = this.schemaVersion();
      if (existed && current < SCHEMA_VERSION) this.snapshotBeforeMigration(current);
      this.runMigrations(current);
    } catch (e) {
      try {
        this.db.close();
      } catch {
        // ignore close failure; surface the migration error
      }
      throw e;
    }
    this.ftsAvailable = this.detectFts();
    if (!this.ftsAvailable) {
      // Recreate FTS as plain table? No — just use LIKE fallback at query time.
    }
    if (options.importVault !== false) this.maybeImportVault();
  }

  private snapshotBeforeMigration(fromVersion: number): void {
    const stamp = new Date()
      .toISOString()
      .replace(/\.\d{3}Z$/, '')
      .replace(/[-:]/g, '')
      .replace('T', '-');
    const base = `${this.dbPath}.pre-v${fromVersion}-${stamp}.bak`;
    let target = base;
    for (let i = 1; fs.existsSync(target); i += 1) target = `${base}-${i}`;
    try {
      this.db.prepare('VACUUM INTO ?').run(target);
      try {
        fs.chmodSync(target, 0o600);
      } catch {
        // Best-effort on Windows ACLs.
      }
    } catch (e) {
      try {
        fs.rmSync(target, { force: true });
      } catch {
        // ignore cleanup failure
      }
      const detail = e instanceof Error ? e.message : String(e);
      throw new Error(
        `refusing to migrate the memory database from schema v${fromVersion} without a backup: ` +
          `${detail}. Free disk space and retry; no migration was applied.`
      );
    }
  }

  private runMigrations(fromVersion: number): void {
    let current = fromVersion;
    if (current > SCHEMA_VERSION) {
      throw new Error(
        `memory database schema v${current} is newer than supported v${SCHEMA_VERSION}; upgrade Zoveli`
      );
    }
    for (const migration of MIGRATIONS) {
      if (migration.version <= current) continue;
      this.db.exec('BEGIN IMMEDIATE');
      try {
        migration.up(this.db);
        this.db.exec(`PRAGMA user_version = ${migration.version}`);
        this.db.exec('COMMIT');
        current = migration.version;
      } catch (e) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          // ignore rollback failure; surface the original error
        }
        throw e;
      }
    }
  }

  schemaVersion(): number {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
    return Number(row?.user_version ?? 0);
  }

  private detectFts(): boolean {
    try {
      this.db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(title, body, tokenize='porter');`);
      return true;
    } catch {
      return false;
    }
  }

  private maybeImportVault(): void {
    try {
      const count = (this.db.prepare('SELECT COUNT(*) AS c FROM notes').get() as { c: number }).c;
      if (count > 0) return;
      const files = this.findMarkdownFiles(this.vaultPath);
      if (files.length === 0) return;
      // Seed without re-exporting (files already exist). Best-effort on boot;
      // `migrate` uses importMarkdownFiles directly for a full report.
      this.importMarkdownFiles(this.vaultPath);
    } catch {
      // Import is best-effort; DB remains usable.
    }
  }

  /**
   * Import Markdown files from a legacy vault into SQLite. Existing titles
   * are skipped (never overwritten). Timestamps come from frontmatter when
   * present, otherwise from the file mtime.
   */
  importMarkdownFiles(dir: string): ImportReport {
    const files = this.findMarkdownFiles(dir);
    const report: ImportReport = { scanned: files.length, imported: 0, skippedExisting: 0, failed: [] };
    for (const file of files) {
      try {
        const raw = fs.readFileSync(file, 'utf-8');
        const parsed = parseMarkdownFile(raw, path.basename(file, '.md'));
        const title = parsed.title.trim();
        if (!title) throw new Error('empty note title');
        const existing = this.db.prepare('SELECT title FROM notes WHERE title = ?').get(title) as
          | { title: string }
          | undefined;
        if (existing) {
          report.skippedExisting += 1;
          continue;
        }
        const stat = fs.statSync(file);
        const created = parsed.created ?? stat.mtime.toISOString();
        const updated = parsed.updated ?? created;
        const links = extractWikiLinks(raw);
        this.insertNoteRow(title, parsed.body, parsed.tags, links, false, { created, updated });
        report.imported += 1;
      } catch (e) {
        report.failed.push({
          file,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    return report;
  }

  /** Run SQLite integrity checks and compare the FTS index with the notes table. */
  checkIntegrity(): IntegrityReport {
    const errors: string[] = [];
    const warnings: string[] = [];
    let notes = 0;
    try {
      notes = this.count();
    } catch (e) {
      errors.push(`notes count failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const rows = this.db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
      for (const row of rows) {
        if (row.integrity_check !== 'ok') errors.push(`integrity_check: ${row.integrity_check}`);
      }
    } catch (e) {
      errors.push(`integrity_check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      const rows = this.db.prepare('PRAGMA foreign_key_check').all() as unknown[];
      if (rows.length > 0) errors.push(`${rows.length} foreign key violation(s)`);
    } catch (e) {
      errors.push(`foreign_key_check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    let ftsRows: number | null = null;
    if (this.ftsAvailable) {
      try {
        ftsRows = (this.db.prepare('SELECT COUNT(*) AS c FROM notes_fts').get() as { c: number }).c;
        if (ftsRows !== notes) {
          warnings.push(`FTS index has ${ftsRows} row(s) but notes has ${notes}`);
        }
      } catch (e) {
        warnings.push(`FTS check failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return {
      ok: errors.length === 0,
      schemaVersion: this.schemaVersion(),
      notes,
      ftsAvailable: this.ftsAvailable,
      ftsRows,
      errors,
      warnings,
    };
  }

  private findMarkdownFiles(dir: string): string[] {
    const out: string[] = [];
    const walk = (d: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.isFile() && e.name.endsWith('.md')) out.push(full);
      }
    };
    walk(dir);
    return out;
  }

  private exportNote(title: string, body: string, tags: string[], links: string[]): void {
    if (!exportEnabled()) return;
    if (this.dbPath === ':memory:') return;
    try {
      const row = this.db
        .prepare('SELECT created, updated FROM notes WHERE title = ?')
        .get(title) as { created: string; updated: string } | undefined;
      if (!row) return;
      fs.mkdirSync(this.vaultPath, { recursive: true });
      const file = path.join(this.vaultPath, sanitizeFilename(title) + '.md');
      fs.writeFileSync(file, toMarkdownFile(title, body, tags, links, row.created, row.updated), 'utf-8');
    } catch {
      // Export is best-effort.
    }
  }

  private removeExport(title: string): void {
    if (!exportEnabled()) return;
    if (this.dbPath === ':memory:') return;
    try {
      const file = path.join(this.vaultPath, sanitizeFilename(title) + '.md');
      fs.rmSync(file, { force: true });
    } catch {
      // ignore
    }
  }

  private getRowId(title: string): number | null {
    try {
      const row = this.db.prepare('SELECT rowid AS id FROM notes WHERE title = ?').get(title) as { id: number } | undefined;
      return row ? row.id : null;
    } catch {
      return null;
    }
  }

  private insertNoteRow(
    title: string,
    body: string,
    tags: string[],
    links: string[],
    doExport = true,
    timestamps?: { created?: string; updated?: string }
  ): void {
    const now = new Date().toISOString();
    const created = timestamps?.created ?? now;
    const updated = timestamps?.updated ?? created;
    const cleanTags = normalizeTags(tags);
    const wiki = extractWikiLinks(body);
    const allLinks = [...new Set([...(links || []).map(String).map((s) => s.trim()).filter(Boolean), ...wiki])];
    // Single transaction: one round trip instead of 1 + N_tags + N_links.
    // Export stays outside the txn (best-effort file write, never rolls back DB).
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const info = this.db.prepare('INSERT INTO notes(title, body, created, updated) VALUES(?, ?, ?, ?)').run(title, body, created, updated) as unknown as { lastInsertRowid: number | bigint };
      if (this.ftsAvailable && info && info.lastInsertRowid !== undefined) {
        this.db.prepare('INSERT INTO notes_fts(rowid, title, body) VALUES(?, ?, ?)').run(Number(info.lastInsertRowid), title, body);
      }
      for (const t of cleanTags) {
        this.db.prepare('INSERT OR IGNORE INTO tags(note_title, tag) VALUES(?, ?)').run(title, t);
      }
      for (const l of allLinks) {
        this.db.prepare('INSERT OR IGNORE INTO links(from_title, to_title) VALUES(?, ?)').run(title, l);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }
    if (doExport) this.exportNote(title, body, cleanTags, allLinks);
  }

  createNote(input: CreateNoteInput): { success: boolean; title: string } {
    const title = String(input.title || '').trim();
    if (!title) throw new Error('title is required');
    const body = String(input.content ?? '');
    const existing = this.db.prepare('SELECT title FROM notes WHERE title = ?').get(title) as { title: string } | undefined;
    if (existing) throw new Error(`note already exists: ${title}`);
    this.insertNoteRow(title, body, input.tags || [], input.links || [], true);
    return { success: true, title };
  }

  readNote(title: string): NoteRow {
    const name = String(title || '').trim();
    // Single round trip: note + tags + links via GROUP_CONCAT subselects
    // (unit separator avoids comma collisions in tag/link names).
    const fetch = (key: string) => this.db.prepare(
      `SELECT title, body, created, updated,
        (SELECT GROUP_CONCAT(tag, CHAR(31)) FROM tags WHERE note_title = notes.title) AS tags,
        (SELECT GROUP_CONCAT(to_title, CHAR(31)) FROM links WHERE from_title = notes.title) AS links
       FROM notes WHERE title = ?`
    ).get(key) as { title: string; body: string; created: string; updated: string; tags: string | null; links: string | null } | undefined;
    let row = fetch(name);
    if (!row && name.endsWith('.md')) {
      row = fetch(path.basename(name, '.md'));
    }
    if (!row) throw new Error(`note not found: ${title}`);
    return {
      ...row,
      tags: row.tags ? row.tags.split('\u001f').sort() : [],
      links: row.links ? row.links.split('\u001f').sort() : [],
    };
  }

  updateNote(input: UpdateNoteInput): { success: boolean; title: string } {
    const title = String(input.title || '').trim();
    if (!title) throw new Error('title is required');
    const current = this.db.prepare('SELECT title, body FROM notes WHERE title = ?').get(title) as { title: string; body: string } | undefined;
    if (!current) throw new Error(`note not found: ${title}`);
    const newTitle = (input.newTitle || title).trim() || title;
    const body = input.content !== undefined ? String(input.content) : current.body;
    const now = new Date().toISOString();

    if (newTitle !== title) {
      const clash = this.db.prepare('SELECT title FROM notes WHERE title = ?').get(newTitle) as { title: string } | undefined;
      if (clash) throw new Error(`note already exists: ${newTitle}`);
    }

    const tags = input.tags !== undefined ? normalizeTags(input.tags) : null;
    let links: string[] | null = null;
    if (input.links !== undefined) {
      const wiki = extractWikiLinks(body);
      links = [...new Set([...input.links.map(String).map((s) => s.trim()).filter(Boolean), ...wiki])];
    } else if (input.content !== undefined) {
      // Body changed: merge stored explicit links with newly extracted wiki links.
      const stored = (this.db.prepare('SELECT to_title AS t FROM links WHERE from_title = ?').all(title) as { t: string }[]).map((r) => r.t);
      const wiki = extractWikiLinks(body);
      links = [...new Set([...stored, ...wiki])];
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('UPDATE notes SET title = ?, body = ?, updated = ? WHERE title = ?').run(newTitle, body, now, title);
      if (input.content !== undefined || newTitle !== title) {
        // Cached vectors are derived from "title body"; a body or title change
        // makes them stale, so force a re-embed on the next recall.
        this.db.prepare('DELETE FROM embeddings WHERE note_title = ?').run(newTitle);
      }
      if (newTitle !== title) {
        // ON UPDATE CASCADE handles tags.from/link.from; to_title is dangling by design — remap manually.
        this.db.prepare('UPDATE links SET to_title = ? WHERE to_title = ?').run(newTitle, title);
        this.removeExport(title);
      }
      const rowid = this.getRowId(newTitle);
      if (this.ftsAvailable && rowid !== null) {
        this.db.prepare('UPDATE notes_fts SET title = ?, body = ? WHERE rowid = ?').run(newTitle, body, rowid);
      }
      if (tags !== null) {
        this.db.prepare('DELETE FROM tags WHERE note_title = ?').run(newTitle);
        for (const t of tags) this.db.prepare('INSERT OR IGNORE INTO tags(note_title, tag) VALUES(?, ?)').run(newTitle, t);
      }
      if (links !== null) {
        this.db.prepare('DELETE FROM links WHERE from_title = ?').run(newTitle);
        for (const l of links) this.db.prepare('INSERT OR IGNORE INTO links(from_title, to_title) VALUES(?, ?)').run(newTitle, l);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }
    const finalTags = tags !== null ? tags : (this.db.prepare('SELECT tag FROM tags WHERE note_title = ?').all(newTitle) as { tag: string }[]).map((r) => r.tag);
    const finalLinks = links !== null ? links : (this.db.prepare('SELECT to_title AS t FROM links WHERE from_title = ?').all(newTitle) as { t: string }[]).map((r) => r.t);
    this.exportNote(newTitle, body, finalTags, finalLinks);
    return { success: true, title: newTitle };
  }

  deleteNote(title: string): { success: boolean; title: string } {
    const name = String(title || '').trim();
    const row = this.db.prepare('SELECT title FROM notes WHERE title = ?').get(name) as { title: string } | undefined;
    // A `.md` filename is accepted when the note exists under its basename.
    const target = row ? row.title : name.endsWith('.md') ? path.basename(name, '.md') : null;
    if (!target) throw new Error(`note not found: ${title}`);
    if (!row) {
      const exists = this.db.prepare('SELECT title FROM notes WHERE title = ?').get(target) as { title: string } | undefined;
      if (!exists) throw new Error(`note not found: ${title}`);
    }
    const rowid = this.getRowId(target);
    this.db.prepare('DELETE FROM notes WHERE title = ?').run(target);
    if (this.ftsAvailable && rowid !== null) {
      try {
        this.db.prepare('DELETE FROM notes_fts WHERE rowid = ?').run(rowid);
      } catch {
        // ignore
      }
    }
    this.removeExport(target);
    return { success: true, title: target };
  }

  /** Insert or replace the int8 embedding for one note/model pair. */
  upsertEmbedding(input: EmbeddingInput): {
    success: boolean;
    noteTitle: string;
    model: string;
    dim: number;
    bytes: number;
  } {
    const noteTitle = String(input.noteTitle || '').trim();
    if (!noteTitle) throw new Error('note title is required');
    const model = normalizeModel(input.model);
    const note = this.db.prepare('SELECT body FROM notes WHERE title = ?').get(noteTitle) as
      | { body: string }
      | undefined;
    if (!note) throw new Error(`note not found: ${noteTitle}`);
    const vector = quantizeInt8(input.vector);
    const digest = String(input.contentHash || '').trim() || hashContent(note.body);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO embeddings(
           note_title, model, dim, format_version, content_hash, scale, offset, codes, updated
         ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(note_title, model) DO UPDATE SET
           dim = excluded.dim,
           format_version = excluded.format_version,
           content_hash = excluded.content_hash,
           scale = excluded.scale,
           offset = excluded.offset,
           codes = excluded.codes,
           updated = excluded.updated`
      )
      .run(
        noteTitle,
        model,
        vector.dim,
        vector.version,
        digest,
        vector.scale,
        vector.offset,
        Buffer.from(vector.codes),
        now
      );
    return {
      success: true,
      noteTitle,
      model,
      dim: vector.dim,
      bytes: vector.dim + INT8_OVERHEAD_BYTES,
    };
  }

  getEmbedding(noteTitle: string, model: string): EmbeddingRecord | null {
    const title = String(noteTitle || '').trim();
    const name = String(model || '').trim();
    if (!title || !name) return null;
    const row = this.db
      .prepare(
        `SELECT note_title, model, dim, format_version, content_hash, scale, offset, codes, updated
         FROM embeddings WHERE note_title = ? AND model = ?`
      )
      .get(title, normalizeModel(name)) as EmbeddingRow | undefined;
    return row ? embeddingFromRow(row) : null;
  }

  /** Batch read used by semantic recall to avoid N+1 queries. */
  getEmbeddings(noteTitles: string[], model: string): Map<string, EmbeddingRecord> {
    const name = normalizeModel(model);
    const titles = [...new Set((noteTitles || []).map((t) => String(t || '').trim()).filter(Boolean))];
    const out = new Map<string, EmbeddingRecord>();
    if (titles.length === 0) return out;
    const placeholders = titles.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT note_title, model, dim, format_version, content_hash, scale, offset, codes, updated
         FROM embeddings WHERE model = ? AND note_title IN (${placeholders})`
      )
      .all(name, ...titles) as unknown as EmbeddingRow[];
    for (const row of rows) out.set(row.note_title, embeddingFromRow(row));
    return out;
  }

  deleteEmbedding(noteTitle: string, model?: string): { removed: number } {
    const title = String(noteTitle || '').trim();
    if (!title) return { removed: 0 };
    const result =
      model === undefined
        ? this.db.prepare('DELETE FROM embeddings WHERE note_title = ?').run(title)
        : this.db
            .prepare('DELETE FROM embeddings WHERE note_title = ? AND model = ?')
            .run(title, normalizeModel(model));
    return { removed: Number(result.changes ?? 0) };
  }

  /** Exact int8 cosine search. The model and dimension must match. */
  searchEmbeddings(input: EmbeddingSearchInput): {
    model: string;
    dim: number;
    scanned: number;
    results: EmbeddingHit[];
  } {
    const model = normalizeModel(input.model);
    const query = quantizeInt8(input.vector);
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 100);
    const minScore = Number.isFinite(input.minScore) ? Number(input.minScore) : -1;
    const rows = this.db
      .prepare(
        `SELECT note_title, model, dim, format_version, content_hash, scale, offset, codes, updated
         FROM embeddings WHERE model = ? AND dim = ?`
      )
      .all(model, query.dim) as unknown as EmbeddingRow[];
    const results = rows
      .map((row) => ({
        noteTitle: row.note_title,
        score: cosineInt8(query, embeddingFromRow(row).vector),
      }))
      .filter((hit) => hit.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return { model, dim: query.dim, scanned: rows.length, results };
  }

  embeddingStats(model?: string): EmbeddingStats {
    const rows = (
      model === undefined
        ? this.db
            .prepare(
              `SELECT model, dim, COUNT(*) AS count, COALESCE(SUM(length(codes)), 0) AS bytes
               FROM embeddings GROUP BY model, dim ORDER BY model, dim`
            )
            .all()
        : this.db
            .prepare(
              `SELECT model, dim, COUNT(*) AS count, COALESCE(SUM(length(codes)), 0) AS bytes
               FROM embeddings WHERE model = ? GROUP BY model, dim ORDER BY model, dim`
            )
            .all(normalizeModel(model))
    ) as unknown as { model: string; dim: number; count: number; bytes: number }[];
    const models = rows.map((row) => ({
      model: row.model,
      dim: Number(row.dim),
      count: Number(row.count),
      bytes: Number(row.bytes) + Number(row.count) * INT8_OVERHEAD_BYTES,
    }));
    return {
      count: models.reduce((sum, row) => sum + row.count, 0),
      bytes: models.reduce((sum, row) => sum + row.bytes, 0),
      models,
    };
  }

  searchNotes(input: SearchInput): { results: SearchHit[] } {
    const query = String(input.query || '');
    // Empty/whitespace queries return nothing; check before any table scan.
    if (!query.trim()) return { results: [] };
    const tags = (input.tags || []).map(String).map((s) => s.trim()).filter(Boolean);
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 100);
    const offset = Math.max(input.offset ?? 0, 0);
    const highlight = input.highlight !== false;

    const tagFilter = tags.length > 0 ? `AND n.title IN (SELECT note_title FROM tags WHERE tag IN (${tags.map(() => '?').join(', ')}))` : '';
    const tagParams: string[] = [...tags];

    const ftsQuery = toFtsQuery(query);
    let rows: { title: string; body: string; rank: number; tags: string | null; links: string | null }[] = [];

    if (this.ftsAvailable && ftsQuery) {
      try {
        const sql = `
          SELECT n.title AS title, n.body AS body, bm25(notes_fts) AS rank,
            (SELECT GROUP_CONCAT(tag, CHAR(31)) FROM tags WHERE note_title = n.title) AS tags,
            (SELECT GROUP_CONCAT(to_title, CHAR(31)) FROM links WHERE from_title = n.title) AS links
          FROM notes_fts JOIN notes n ON n.rowid = notes_fts.rowid
          WHERE notes_fts MATCH ? ${tagFilter}
          ORDER BY rank LIMIT ? OFFSET ?`;
        rows = this.db.prepare(sql).all(ftsQuery, ...tagParams, limit, offset) as typeof rows;
      } catch {
        rows = [];
      }
    }

    if (rows.length === 0) {
      // LIKE fallback (also covers single-char queries and FTS-unavailable runtimes).
      const like = `%${query}%`;
      const sql = `
        SELECT n.title AS title, n.body AS body, 0 AS rank,
          (SELECT GROUP_CONCAT(tag, CHAR(31)) FROM tags WHERE note_title = n.title) AS tags,
          (SELECT GROUP_CONCAT(to_title, CHAR(31)) FROM links WHERE from_title = n.title) AS links FROM notes n
        WHERE (n.title LIKE ? OR n.body LIKE ?) ${tagFilter}
        ORDER BY n.updated DESC LIMIT ? OFFSET ?`;
      try {
        rows = this.db.prepare(sql).all(like, like, ...tagParams, limit, offset) as typeof rows;
      } catch {
        rows = [];
      }
    }

    const results: SearchHit[] = rows.map((r) => {
      // Tags/links arrive pre-joined (unit separator); split + sort to match
      // the old per-row ORDER BY queries without the N+1 round trips.
      const tags = r.tags ? (r.tags as unknown as string).split('\u001f').sort() : [];
      const links = r.links ? (r.links as unknown as string).split('\u001f').sort() : [];
      // FTS rank is negative (lower = better); convert to positive score.
      const score = typeof r.rank === 'number' && r.rank < 0 ? -r.rank : 1;
      return {
        id: r.title,
        title: r.title,
        path: r.title,
        content: r.body.slice(0, 500),
        tags,
        links,
        score,
        highlights: highlight ? sentenceHighlights(r.body, query) : [],
      };
    });
    return { results };
  }

  listTags(): { tags: string[] } {
    const rows = this.db.prepare('SELECT tag FROM tags GROUP BY tag ORDER BY tag').all() as { tag: string }[];
    return { tags: rows.map((r) => r.tag) };
  }

  buildGraph(): GraphResult {
    // One round trip for notes+tags (was 1 + N per-note tag queries).
    const notes = this.db.prepare(
      `SELECT title,
        (SELECT GROUP_CONCAT(tag, CHAR(31)) FROM tags WHERE note_title = notes.title) AS tags
       FROM notes ORDER BY title`
    ).all() as { title: string; tags: string | null }[];
    const nodes = notes.map((n) => ({
      id: n.title,
      title: n.title,
      tags: (n.tags ? n.tags.split('\u001f').sort() : []).slice(0, 20),
    }));
    const edges = (this.db.prepare('SELECT from_title AS f, to_title AS t FROM links ORDER BY from_title, to_title').all() as { f: string; t: string }[])
      .filter((e) => e.f && e.t && e.f !== e.t)
      .map((e) => ({ from: e.f, to: e.t }));
    const degree = new Map<string, number>();
    for (const e of edges) {
      degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
      degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
    }
    const linked = new Set([...edges.map((e) => e.from), ...edges.map((e) => e.to)]);
    const orphans = nodes.map((n) => n.id).filter((id) => !linked.has(id));
    const hubs = [...degree.entries()]
      .map(([id, d]) => ({ id, degree: d }))
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 10);
    return { nodes, edges, orphans, hubs };
  }

  toDot(graph: GraphResult): string {
    const lines = ['digraph vault {', '  rankdir=LR;', '  node [shape=box, style=rounded];'];
    for (const n of graph.nodes) lines.push(`  "${n.id.replace(/"/g, "'")}" [label="${n.title.replace(/"/g, "'")}"];`);
    for (const e of graph.edges) lines.push(`  "${e.from.replace(/"/g, "'")}" -> "${e.to.replace(/"/g, "'")}";`);
    lines.push('}');
    return lines.join('\n');
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS c FROM notes').get() as { c: number }).c;
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // ignore
    }
  }
}

const singletons = new Map<string, MemoryStore>();

/** Process-wide singleton per DB path (resettable in tests). */
export function getStore(dbPath = resolveDbPath(), vaultPath = resolveVaultPath()): MemoryStore {
  const key = `${dbPath}::${vaultPath}`;
  let s = singletons.get(key);
  if (!s) {
    s = new MemoryStore(dbPath, vaultPath);
    singletons.set(key, s);
  }
  return s;
}

export function resetStoreForTests(): void {
  for (const s of singletons.values()) {
    try {
      s.close();
    } catch {
      // ignore
    }
  }
  singletons.clear();
}
