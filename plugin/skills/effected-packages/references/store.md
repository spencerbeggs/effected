# @effected/store

Durable local state: `Store` is a schema-versioned, migrated SQLite `SqlClient`; `SqlCache` is a `key → Uint8Array` TTL cache with tags, eviction and an event stream. **Store is your schema — migrations create your tables, `client` queries them.** It is not a key-value store; the KV shape is `SqlCache` (or core's `KeyValueStore`). Its main entry reaches no database driver: `@effected/store/node` is the one that opens SQLite files.

## Import

```ts
import { SqlCache, Store } from "@effected/store";
import { NodeSqlCache, NodeStore } from "@effected/store/node"; // SQLite files
import { TestSqlCache, TestStore } from "@effected/store/testing"; // tests only
```

Every export is a namespace, so the service in `Store` is `Store.Store` and the one in `SqlCache` is `SqlCache.SqlCache`. `Store`, `SqlCache` and `Utf8Bytes` are subpaths too (`@effected/store/Store`): an esbuild consumer imports one to drop the members it does not use. A module behind `./node` or `./testing` has no subpath.

**Platform**: `./node` and `./testing` need `@effect/sql-sqlite-node`, an OPTIONAL peer — add it to your own manifest when you import either, or the import fails with `Cannot find package '@effect/sql-sqlite-node'`. Their layers then require nothing in `R`, and run on Node only. The main entry never loads the driver: `Store.layer`/`SqlCache.layer` take any `SqlClient` you provide in `R`, so a program on another runtime wires its own driver at the edge.

## Core API

- **`Store`** (`Context.Service`) — `client: SqlClient` (tagged-template SQL), `migrate`, `rollback(toId)`, `status`. Layers: `Store.layer(options)` (abstract — needs a `SqlClient` in `R`), `NodeStore.layer(options & { filename })` (from `./node`, batteries included; the parent directory of `filename` must already exist — see Gotchas), `TestStore.layerMemory(options)` (from `./testing`, `:memory:`). A `Store.Migration`'s `up`/`down` return `Effect<unknown, SqlError>`.
- **Sqlite layer options** (`NodeStore.layer` and `NodeSqlCache.layer` alike) — `client` passes the remaining driver options through (`disableWAL`, `busyTimeout`, `prepareCacheSize`/`prepareCacheTTL`, `readonly`, `spanAttributes`; NOT the name-transform options, which would break the internal ledger queries), and `checkpointOnClose: true` registers the `PRAGMA wal_checkpoint(TRUNCATE)` finalizer that runs before the driver closes the connection. The driver opens ONE serialized connection per layer build and sets `journal_mode = WAL` (unless `disableWAL`) and `busy_timeout` (`busyTimeout`, default 5 s) on it itself — set those through `client`, never inside a migration (a migration runs once per database, not once per connection). For a per-connection setting `client` cannot carry, use `onConnect` (below).
- **Several processes opening one file** (parallel CLI hooks) never run an `up` twice: each migration's transaction re-checks the ledger under the SQLite driver's `BEGIN IMMEDIATE` write lock, and the loser waits up to `client.busyTimeout` then skips. Several processes creating a BRAND-NEW file at once are covered too: the driver retries the first switch to WAL until `busyTimeout` elapses, and a switch still refused then is a typed `StoreError` (`operation: "setup"`). Never retry a whole program on `SQLITE_BUSY` — the same code means a writer outlasted `busyTimeout`, and a program that already did work must not re-run.
- **`NodeStore.migrateOnce(options)`** → `Effect<void, StoreError | StoreMigrationError, FileSystem | Path>` — migrate a SQLite file at most once per process, sharing one in-flight run between concurrent callers (several reporters or workers in one process, each with its own `runPromise` runtime, opening the same database). Takes `NodeStore.layer`'s options, builds that layer and closes it. Keyed on the **real path** of the file's directory plus its name (relative, absolute and symlinked spellings share a run) and on the migration ids/names plus the two ledger options. The registry is **process-global** (`globalThis`, unversioned key), so every copy of the package in one process shares it; a failure from another copy fails `instanceof` but `Effect.catchTag` still matches. **It deduplicates work; it is not a lock and does not guarantee a migrated database**: a success is remembered for the process's life by path, not by file (delete and recreate the file and a later call returns at once — open with `NodeStore.layer`, which always migrates); a **failure is not cached**, so the next call starts afresh; interrupting a caller stops only its wait. Cross-process safety is the ledger's write-lock re-check (above), not this. The directory must exist (`StoreError` `"setup"` otherwise); `":memory:"`, `""` and a `file:` URI die as wiring.
- **`Store.fromMigratorRecord(record)`** → `ReadonlyArray<Store.Migration>` — convert effect/sql's `Migrator.fromRecord` shape (`"0001_initial"` → migration effect) so a program moving off `Migrator` keeps its modules. Keys parse with `Migrator`'s exact `/^(\d+)_(.+)$/` and `Number(id)` (`"0001_initial"` ⇒ `{ id: 1, name: "initial" }`, what `adoptMigratorLedger` matches); a non-matching key is skipped, as `Migrator` skips it; sorted by id; each `up` gets the store's `SqlClient`, and there is no `down`. Nothing is validated here: an id `0` or two keys sharing an id die at `Store.layer` as wiring. Values must already fail with `SqlError`.
- **`Store.Options.mirrorMigratorLedger`** (`boolean` or `{ table }`; `false` is off) — for a transition period in which OLDER versions still migrate the same file through effect/sql's `Migrator`: TWO-WAY for matching rows: every build creates `effect_sql_migrations` (effect/sql's exact SQLite DDL), IMPORTS foreign rows an older program applied (matched by id AND name; unknown id / mismatch fails typed) and copies out Store's own; every apply re-checks the foreign table under the write lock and imports instead of re-running, else inserts the row; rollback deletes it — so neither side ever re-runs the other's migration. Every rollback (mirror ON OR OFF) tombstones the ids in `_store_meta` with a snapshot of the foreign row, so a mirrored reopen re-runs a migration Store rolled back (stale row) but imports one an older program re-applied (changed row); an unsnapshotted table is refused typed. Every tombstone row is schema-decoded on read: a `rollback:*` row that is not JSON, is JSON of the wrong shape, or whose key suffix is not a canonical positive integer is refused typed too — `StoreError` with `operation: "setup"` from a build or `"migrate"` from an apply, naming the meta table, the row key and the decode issue — never skipped or guessed. Pair with `adoptMigratorLedger` (same default table). SQLite only.
- **`onConnect`** (on `NodeStore.layer`/`NodeSqlCache.layer` options) — runs once per build (= once per connection) before the ledger and OUTSIDE any transaction; failure is `StoreError`/`CacheError` `setup`. Foreign keys need NO hook: `node:sqlite` enables `foreign_keys` on every connection by default. Several pragmas chain as Effects: `onConnect: (sql) => Effect.andThen(sql`PRAGMA synchronous = NORMAL`, sql`PRAGMA temp_store = MEMORY`)` (or `Effect.gen`); the first failure fails the layer.
- **`Store.layerSqlClient(tag)`** → `Layer<SqlClient, never, I>` — a keyed store's `client` as the bare `SqlClient`, for existing layers written against it; provide it to those layers only.
- **Logs** — migration progress at `Debug` in effect/sql's `Migrator` shape: `Running migration` (`migration_id`, `migration_name`), `Migrations complete` (`latest_migration_id`, `latest_migration_name`), plus `Adopted migrator ledger`, `Imported migrator ledger rows` and `Imported migration` when the ledger options copy history in. Raise `References.MinimumLogLevel` to `Debug` to see them; `SqlCache`'s own schema ledger logs the same records.
- **`StoreError.message`** reads `Store <operation> failed: <detail>`: `detail` joins every distinct message in the `cause` chain nearest-first, colon-and-space separated — the driver's summary, then the database's own text (`Store setup failed: Failed to prepare statement: no such table: t`) — never a bound value, since SQLite's messages name objects, not values; with no readable message it is `Store <operation> failed` alone. `cause` is untouched.
- **`NodeStore.layerAs(tag, options)` / `NodeSqlCache.layerAs(tag, options)`** → `Layer<I, …>` — a second database under a key you define: `class RegistryStore extends Context.Service<RegistryStore, Store.Shape>()("myapp/RegistryStore") {}`. Outputs only your key (the inner `Store`/`SqlCache` never leaks, so it sits beside a primary). The key's service type must be `Store.Shape`/`SqlCache.Shape` — one that adds members (`Store.Shape & { … }`) errors as "not assignable to parameter of type 'never'"; the check cannot see through method-syntax parameter bivariance (a member redeclared as a method with a wider parameter still compiles).
- **`Store.Options.adoptMigratorLedger`** (`boolean` or `{ table }`; `false` is off) — move a live database off `effect/sql/Migrator` (`SqliteMigrator.layer`) without re-running its history. ONE-SHOT: the first layer build with the option on decides, in one write-locked transaction — copies the rows only when `_store_migrations` is empty and `effect_sql_migrations` exists, and always records the decision in `_store_meta`, so later builds (even after `rollback(0)`) skip it and re-apply from scratch instead of re-adopting. Never writes the foreign table; a failed adoption records nothing and retries next build. SQLite only (other dialects fail typed). Zone-less `created_at` is UTC; an unreadable one fails typed. It honours rollback history: a foreign row unchanged since a Store `rollback` (made with or without the option) is stale and re-runs instead of being adopted, so enabling it after such a rollback is safe. Matching is EXACT: each foreign row needs a migration with the same `id` AND `name`, where the Migrator recorded names prefix-stripped — `fromRecord`'s `"0001_initial"` ⇒ `{ id: 1, name: "initial" }`; and no migration at or below the highest id it actually ADOPTS may be missing from the foreign ledger (the Migrator never ran it); stale rows are not adopted, so they never set that mark. Turning it on after a database is already Store-migrated records the decision and adopts nothing. A mismatch fails typed: `StoreError` with `operation: "adopt"`.
- **`SqlCache`** (`Context.Service`) — `get`, `set`, `has`, `entries` (metadata only; never loads BLOBs), `invalidate`/`invalidateByTag`/`invalidateAll`/`prune` (each with an optional transactional `onRemoved` callback), `events: PubSub<SqlCache.Event>`. Same layer trio: `SqlCache.layer` / `NodeSqlCache.layer` / `TestSqlCache.layerMemory`.
- **`SqlCache.through(key, schema, options?)(onMiss)`** and **`SqlCache.throughVerbose`** — read-through caching in one call. `get` → decode → run `onMiss` → encode → `set` was ~25 lines every consumer wrote for itself. **Functions of the module, not shape members**: they take `SqlCache` from context, so `R` includes `SqlCache` and no test double needs an implementation. `throughVerbose` returns `{ value, hit }` for a caller that wants to print *(cached)* — the `SqlCache.Event` PubSub is telemetry and the wrong channel for that. Two policies the package owns: **a stored value that fails to decode (or is not valid UTF-8) is a MISS, not a failure**, and is overwritten; **`CacheError` is surfaced, not swallowed** — catch it yourself with `catchTag` if a broken cache should not stop you.
- **`Utf8Bytes.FromString`** — a `Schema.Codec<Uint8Array, string>`. Cache values are bytes, and core's Schema ships only `Uint8ArrayFromBase64` / `…Base64Url` / `…FromHex` — **nothing for UTF-8** — so "encode through a schema" could not be completed and every consumer hand-wired a `TextEncoder`. Encoding fails on malformed UTF-8 rather than substituting `U+FFFD`. Prefer a core equivalent if one ever ships.
- Errors: `StoreError` (`operation`: `setup` | `adopt` | `migrate` | `rollback` | `status`), `StoreMigrationError`, `CacheError`; events: `SqlCache.Event`/`SqlCache.EventPayload`.

## Usage

```ts
import { Store } from "@effected/store";
import { NodeStore } from "@effected/store/node";
import { Effect } from "effect";

const StoreLive = NodeStore.layer({
 filename: "app.db",
 migrations: [{ id: 1, name: "init", up: (sql) => sql`CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)` }],
});

const program = Effect.gen(function* () {
 const store = yield* Store.Store;
 yield* store.client`INSERT INTO notes (body) VALUES ('hi')`;
}).pipe(Effect.provide(StoreLive));
```

Tag-based invalidation with a transactional callback — `onRemoved` runs inside the same delete transaction, before it commits, and only when something was actually removed:

```ts
import { SqlCache } from "@effected/store";
import { Effect } from "effect";

const program = Effect.gen(function* () {
 const cache = yield* SqlCache.SqlCache;
 yield* cache.set({ key: "pkg:some-package", value: new TextEncoder().encode("1.2.3"), tags: ["registry"] });
 const { count, keys } = yield* cache.invalidateByTag("registry", (result) =>
  Effect.log(`evicting ${result.count} entries: ${result.keys.join(", ")}`),
 );
 return { count, keys };
});
```

## Testing machinery

**`TestStore.layerMemory(options)`** and **`TestSqlCache.layerMemory(options)`** are hermetic `:memory:` layers in `@effected/store/testing` — use them directly in consumer test suites.

**Testing expiry has an ordering rule**: provide `TestClock.layer()` **outside** the `Effect.provide` that supplies the cache, never beneath it. Underneath, the test body has no `TestClock` in its own context and `TestClock.adjust` **dies as a defect** — so nothing you try to expire ever expires.

## Gotchas

- The layer functions are parameterized factories and layers memoize BY REFERENCE: calling `NodeStore.layer(...)` inline at two sites opens the database twice (and two Cache PubSubs each see half the events). Bind to a `const` and reuse. A bound const is built once per provided layer graph — and an `Effect.provide` nested inside another reuses it — but two provides that are NOT nested (sequential, or siblings) each open it again.
- `NodeStore.layer`/`NodeSqlCache.layer` cannot create a missing parent directory — that fails the layer with a typed `StoreError`/`CacheError` (`operation: "setup"`); ensure the directory first (or let `@effected/app` do it).
- No defect laundering: a throwing migration or `onRemoved` callback stays a defect, never a typed error.
- `invalidateByTag` matches JSON-encoded tags with escaped LIKE metacharacters — tags containing backslashes/quotes won't match raw-string comparisons.
- Eviction is least-recently-WRITTEN (rowid order), not LRU-read.
- There is no `@effect/sql` package on v4 — `SqlClient`/`SqlError` live in `effect/sql`.
- A database previously migrated by `effect/sql/Migrator` keeps its ledger in `effect_sql_migrations`; without `adoptMigratorLedger`, first construction re-runs every migration (a bare `CREATE TABLE` then fails as `StoreMigrationError`). Turn the option on — and name migrations `"initial"`, not `"0001_initial"` (or keep the record and convert it with `Store.fromMigratorRecord`).
