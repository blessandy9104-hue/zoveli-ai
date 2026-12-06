# Memory store (one subsystem)

Zoveli's memory is a single SQLite subsystem. The Markdown vault is an
export mirror for humans/Obsidian/git — never the source of truth.

```
Markdown vault     knowledge-vault/           human-readable export mirror
                        (import once when DB is empty, export on every write)
                             |
SQLite (node:sqlite) ~/.zoveli/memory.db      notes / tags / links / embeddings + FTS5
  zero-dep builtin, WAL, single file          ZOVELI_MEMORY_DB overrides path
                             |
TS store             @zoveli/memory-store     MemoryStore (sync) + getStore()
  single source: DB path, vault path,         no `node:sqlite` static import
  FTS query builder, markdown codec           (process.getBuiltinModule, vite-safe)
                             |
TS tools             memory_create_note       memory_* + vault_search
                     memory_search            registered by
                     memory_read_note         @zoveli/memory-store;
                     memory_list_tags         vault_graph by @zoveli/graph
                     memory_update_note       (honors vaultPath).
                     memory_delete_note
                     vault_search
                     vault_graph
                             |
Callers              CLI /tools, web /api/tools, agent loop, REPL
```

## Schema (do not duplicate — lives in `packages/memory-store/src/database.ts`)

- `notes(title TEXT PK, body TEXT, created TEXT, updated TEXT)` + implicit `rowid`
- `notes_fts(title, body)` with `tokenize='porter'`; `rowid` mapped manually
  (insert/update/delete keep FTS in sync; LIKE fallback when FTS missing)
- `tags(note_title, tag)` + `idx_tags_tag`; `links(from_title, to_title)` +
  `idx_links_to` (`to_title` dangling by design, like `[[missing]]`)
- `embeddings(note_title, model, dim, format_version, content_hash, scale,
  offset, codes, updated)` keyed by `(note_title, model)` + `idx_embeddings_model`;
  `note_title` cascades on note delete and rename
- `PRAGMA user_version = 2` (schema version). Migrations live in `MIGRATIONS`
  in `database.ts` and run inside one transaction on open; a database from a
  newer schema is refused instead of being silently downgraded. A pre-migration
  snapshot (`*.pre-v<N>-*.bak`) is written before upgrading an existing file.

`store.ts` owns the `MemoryStore` class and search helpers; the Markdown
frontmatter codec lives in `markdown.ts`.

## Environment

`ZOVELI_MEMORY_DB` (default `~/.zoveli/memory.db`, `:memory:` in tests),
`ZOVELI_VAULT_PATH` (default `./knowledge-vault`),
`ZOVELI_MEMORY_EXPORT=0` disables the Markdown mirror,
`ZOVELI_EMBED_INDEX=0` disables the int8 embedding cache and restores the
legacy float-only semantic recall path.
Engines: Node `>=22.16.0` (FTS5 guarantee; verified on 24.21 / SQLite 3.53.4).

## Int8 embedding index

Semantic recall caches document embeddings in SQLite instead of re-embedding
the whole candidate pool on every turn. The format is per-vector int8:

```text
header (24 bytes): version u32 | dim u32 | scale f64 | offset f64
codes  (dim bytes): round((value - offset) / scale) clamped to 0..255
```

`value = code * scale + offset` reconstructs each component with at most
`scale / 2` error. A 384-dimension float32 vector costs 1536 bytes; the int8
form costs 408 bytes (about 3.8x smaller). Search compares the quantized query
against cached codes directly with `cosineInt8`; it never dequantizes into a
heap allocation per row.

The cache is keyed by `(note_title, model)` and stores a `content_hash` of the
exact embedding text. A recall re-embeds a note only when the stored hash
differs, the model differs, or the dimension differs. Changing a note body or
title drops its cached vectors; deleting a note cascades. The legacy path
remains available with `ZOVELI_EMBED_INDEX=0` and is still used automatically
when the embedder is unreachable.

Measured on the benchmark in `experiments/quantum-inspired-bench/`: int8 had
zero recall@1/MRR loss at 3.9–4.0x compression across all ten retrieval
regimes. The per-regime gate and rejected alternatives are documented in
`REVIEW.md`.

## Tool ownership

The host dedupes tools by name with first registration winning, so plugins
must not register the same name with *different behavior*. The `memory_*`
tools and `vault_search` are registered here; `vault_graph` is registered by
`@zoveli/graph`. This package deliberately does not register `vault_graph`:
it would shadow the graph plugin's `vaultPath`-aware implementation.

## Guarantees

- **ACID + ranked search:** one writer (WAL), FTS5 `bm25` ranking, tag filter,
  `LIMIT/OFFSET` pagination; empty query returns nothing (no full dump).
- **CRUD complete:** old vault had no update/delete; now `memory_update_note`
  (incl. rename + link remap) and `memory_delete_note` (removes export too).
- **Graph from SQL:** nodes/edges/orphans/hubs via queries, `DOT` export —
  no per-call file walk; `vault_graph` accepts the vault path it should read.
- **Obsidian interop kept:** every write exports frontmatter Markdown;
  first boot with an empty DB imports existing `*.md` (migration).
- **Schema evolution is explicit:** `PRAGMA user_version` tracks the schema;
  migrations are transactional and future databases are rejected.

## Backup, verify, restore

`@zoveli/memory-store/maintenance` (also exposed as CLI subcommands) uses
SQLite `VACUUM INTO` for the database, so a backup is consistent even while
Zoveli is running. A manifest records the schema version, note count, source
paths and a SHA-256 checksum for every file.

```bash
pnpm vault:backup -- --out ./backups/2026-10-19
pnpm vault:verify -- ./backups/2026-10-19
pnpm vault:restore -- ./backups/2026-10-19 --force   # stop Zoveli first
pnpm migrate:vault -- --db ./memory.db --vault ./knowledge-vault
```

- Backup includes `memory.db`, the Markdown mirror, `auth.json` +
  `.session-secret`, and `audit.jsonl` when present. Default target is
  `~/.zoveli/backups/zoveli-<UTC timestamp>`; `--out` must be empty and
  outside the vault.
- `verify` checks checksums, sizes, SQLite `integrity_check`,
  `foreign_key_check`, the note count and schema compatibility. It never
  modifies the backup.
- `restore` refuses to overwrite existing database/vault/auth/audit files
  without `--force`, removes stale `-wal`/`-shm`/`-journal` sidecars before
  copying the database, and verifies the backup first.
- `migrate:vault` imports legacy Markdown (honoring frontmatter
  `created`/`updated` and extracting `[[links]]`), skips titles that already
  exist, and reports per-file failures. Run it against a fresh `--db` to
  rebuild a damaged store without touching the vault.

## Tests

- `tests/unit/memory-store.test.ts` — CRUD, ranked+tag search, graph/dot,
  tags sorted, tool-name contract + delegation. Regression: `vault_graph`
  resolves to `graph-tools` and reads the requested `vaultPath`, not the
  default vault.
- `tests/unit/vector-int8.test.ts` — quantization round-trip bounds, constant
  and degenerate vectors, cosine equivalence, malformed input rejection,
  content hashing, and storage-size math.
- `tests/unit/embedding-index.test.ts` — schema v2 migration + snapshot,
  upsert/get/batch/search with model+dimension filters, content-hash
  invalidation on body/title edits, cascade delete, stats, persistence, and
  corrupt-row refusal.
- `tests/unit/math-semantic.test.ts` — cache hits/misses, re-embedding changed
  notes, and the `ZOVELI_EMBED_INDEX=0` fallback.
- `tests/unit/consciousness.test.ts` — prompt/persona honesty guardrails and
  capability reports that never invent a consciousness capability.
- `tests/unit/vault-maintenance.test.ts` — schema version + future-DB
  refusal, WAL-safe backup manifest/checksums, tamper detection, restore
  force/refusal + sidecar removal, legacy import with timestamps/links and
  idempotency.
- E2E: `/tools` lists `vault_graph`; host smoke: create→search→graph→
  update→read→delete + legacy `.md` import.
