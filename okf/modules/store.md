---
type: Module
title: store
description: Durable local state for Effect v4 — a schema-versioned migrated SqlClient and a TTL key-value cache, sharing one migration-ledger engine over an abstract SqlClient, with the SQLite driver behind its ./node and ./testing entries.
status: stable
x-okfit-kind: package
resource: ../../packages/store
x-okfit-layer: L1
tags:
  - architecture
  - performance
sources:
  - id: store-package-json
    resource: ../../packages/store/package.json
  - id: store-claude-md
    resource: ../../packages/store/CLAUDE.md
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T22:40:48Z
x-okfit-integrity:
  generated:
    body: 06b54cfdb7b7fb96
---

# store

## Purpose

`@effected/store` is durable local state for Effect applications: two
services over one shared primitive.

- **`Store`** — a schema-versioned, migrated `SqlClient`: a managed
  database connection with a user-defined migration ledger.
- **`SqlCache`** — a key → `Uint8Array` cache with TTL, tags, an eviction
  policy and a `SqlCache.Event` PubSub.

The two are genuinely different services, not one with a flag: an
evicted cache entry is correct behaviour; a lost state row is a bug. The
shared primitive is the migration-ledger engine in
`src/internal/migrator.ts` — `Store` exposes it with user-supplied
migrations, `SqlCache` uses it privately to version its own fixed schema.
The engine is parameterized by ledger **table name**, so a Store and a
Cache can share one database file without id collisions.

XDG concepts are out of scope: every layer takes a `filename` or an
abstract `SqlClient`, so [xdg](xdg.md) and [app](app.md) wire `AppDirs ->
filename` without store knowing about either.

The store is the one kit package that reaches a SQLite driver. Its
`dependencies` is the pure [`@effected/telemetry`](telemetry.md) (the
guarded `CauseMessage.fromUnknown` read). The driver,
`@effect/sql-sqlite-node`, is an **optional peer** beside the required
`effect`, as [npm](npm.md) declares `@effect/platform-node` for its own
`./node`: only the `./node` and `./testing` entries reach it, through
`src/internal/sqlite.ts`, and a program that imports neither installs
nothing. See [store is v4 SQLite](../decisions/store-v4-sqlite.md) for why
that driver and not another. A package whose main entry reaches
`@effected/store/node` declares the driver as a required peer of its own; [app](app.md) is the one
that does. A regular dependency there does resolve, but store binds the
consumer's own copy of the driver when that version differs, so the package's
range would not decide which one runs. A required peer states the requirement
where the consumer meets it, and the install warns when it is missing.
**The driver must never leak upward**: the main entry names no
`SqliteClient` type and loads no driver, which
`__test__/main-entry-runtime.test.ts` enforces from the graph and
`__test__/integration/built-package.int.test.ts` proves by running a
consumer with no driver installed.

## Module layout

One file per module, and each index is `export * as X` lines alone, so the
service is `Store.Store` and a layer `SqlCache.layer`, and `Store`, `SqlCache`
and `Utf8Bytes` are subpaths too, per the
[module shape](../conventions/module-shape.md). The cache module is `SqlCache`
because core has a `Cache`; its service key, span names and schema identifiers
keep the older spelling.

`src/Store.ts`, `src/SqlCache.ts`, `src/Utf8Bytes.ts` (the `Utf8Bytes.FromString`
codec), `src/node/NodeStore.ts` and `src/node/NodeSqlCache.ts` behind
`./node`, `src/testing/TestStore.ts` and `src/testing/TestSqlCache.ts`
behind `./testing`, `src/internal/sqlite.ts` (`layerOver`, the one function
that builds the driver's client; the two entries share it because neither
may import the other's modules), `src/internal/migrator.ts` (the shared ledger engine, defining
its own record types rather than importing from either facade — an
import cycle there would trip Biome's error-level `noImportCycles`
rule) and `src/internal/migrateOnce.ts` (the process-global registry behind
`NodeStore.migrateOnce`, facade-free on the same terms: the facade hands in the
work to run).[^store-claude-md]

## Public surface

### The layers

`Store` and `SqlCache` have the same three layers, one per entry:

- **`Store.layer`, `SqlCache.layer`** (main entry) — driver-agnostic; requires
  an abstract `SqlClient` in `R`, so any v4 Effect SQL driver satisfies it.
- **`NodeStore.layer`, `NodeSqlCache.layer`** (`./node`) — provides the sqlite
  driver itself. It takes two
  options beyond `filename`: `client` (the remaining `SqliteClientConfig`
  passthrough, excluding `filename` and the two result-name-transform
  options — those would rewrite the ledger's internal query column names
  and silently make `status` report every migration pending), and
  `checkpointOnClose` (a best-effort `PRAGMA wal_checkpoint(TRUNCATE)`
  finalizer registered via a per-call internal layer that depends on the
  client layer, so it builds after the client and runs its finalizer
  before `db.close()`; it is a factory rather than a shared layer const
  because a shared const would checkpoint only the first of two open
  databases).
- **`TestStore.layerMemory`, `TestSqlCache.layerMemory`** (`./testing`) — the real
  service over a fresh `:memory:` database, hermetic; what the suites use.
  They open SQLite, so they cannot sit on the main entry.

Both Node modules also publish **`layerAs(tag, options)`**: their `layer`
provided under a consumer-defined `Context.Service` key, for an
application with a second database. The inner service is provided to a
re-tagging `Layer.effect` and never leaks, so a keyed layer composes
beside the primary. The key parameter rejects a service type wider than
`Store.Shape` / `SqlCache.Shape` with a conditional (`Context.Key<I, S> &
([Store.Shape] extends [S] ? unknown : never)`): a plain
`Context.Service<I, Store.Shape>` parameter is checked structurally, and
method bivariance lets a class key over a *wider* shape through, handing
its consumer a value missing members. The pin proves mutual
assignability, not identity, so it cannot see through method-syntax
parameter bivariance: a member redeclared as a method with a wider
parameter still passes. [app](app.md)'s keyed layers build
on these.

**The memoization trap.** These functions are parameterized factories, not
layer values: each call builds a new `Layer`, and Effect memoizes layers
by reference. Calling `NodeStore.layer({...})` inline at two provide
sites opens the database **twice** — two connections onto one file, two
ledger setups, and for `SqlCache` two independent PubSubs whose subscribers
each see half the events. Bind the result to a `const` once and reuse
that binding; every package wiring a layer over a path inherits this
discipline (see [app](app.md#memoization) for
where it bites hardest).

Deliberately not done: no `mkdir: true` on `NodeStore.layer` — directory
creation is path policy, owned by the caller or [xdg](xdg.md).
Per-connection PRAGMAs split between the driver and `onConnect`:
`SqliteClient` opens one serialized connection per layer build and itself
sets `busy_timeout` (`client.busyTimeout`, default five seconds) and
`journal_mode = WAL` (unless `client.disableWAL`), both reachable through
the `client` passthrough; anything else per-connection (`PRAGMA
synchronous`, `cache_size`) goes in `onConnect`, which runs once per build
and so once per connection. A consumer setting either inside a migration,
which runs once per database rather than once per connection, moves it to
`client` or `onConnect`.

### Store

Layer construction ensures the ledger table and runs all pending
migrations, surfacing construction failures on the layer's **typed**
error channel. `migrate` re-applies after a `rollback`; `status`
projects the full list with per-migration application time;
`rollback(toId)` rolls back applied migrations with a higher id in
descending order, invoking `down` where defined — a migration without
`down` is skipped over, its ledger row still removed. **A migration
without `down` therefore leaves its schema change in place while its
ledger row disappears**, so a later `migrate` re-runs its `up` against a
database that still has the table; give every migration a `down`, or
treat one without as a floor `rollback(toId)` may never cross.

**Adopting a Migrator ledger.** `Store.Options.adoptMigratorLedger`
(`true`, or `{ table }`) moves a live database off core's
`effect/sql/Migrator` without re-running its history. The Migrator's
ledger is `migration_id`, `name`, `created_at`, and its loaders record
names with the numeric key prefix stripped — `fromRecord`'s
`"0001_initial"` is id 1, name `"initial"`. Adoption is one-shot,
decided by the first layer build with the option on: after the ledger is
ensured and before pending migrations run, in one write-locked
transaction, the foreign rows are copied in when `_store_migrations` is
empty and the foreign table exists, and in every case a marker row is
written to `_store_meta` in the same transaction. Every later build sees
the marker and skips — which is what keeps `rollback(0)` followed by a
reopen from re-adopting history the rollback unwound. The foreign table
is never written, a failed adoption records nothing (marker included),
an unreadable `created_at` is refused rather than defaulted, and any
dialect other than SQLite is refused. Adoption honours rollback history: a foreign row unchanged
since a Store rollback is stale and re-runs instead of being adopted, a
changed or new one is adopted, and an untracked one is refused. Matching is exact: each foreign row needs
a migration with the same id and name, and no migration at or below the
foreign high-water mark may be missing from the foreign ledger, because
the Migrator never runs an id at or below its latest and such a
migration was therefore never applied. Any disagreement is a typed
`StoreError` with `operation: "adopt"` before anything is recorded.

**Concurrent openers.** The pending plan is read outside any
transaction, so each migration's transaction re-checks the ledger before
running `up` and skips an id another connection already recorded. The
SQLite driver opens a writable transaction with `BEGIN IMMEDIATE`, so
that re-check holds the write lock and several processes opening one
file never run an `up` twice; per-migration commits are unchanged. This
rests on the driver's lock, so it holds for `NodeStore.layer` and for the
abstract `layer` only over a driver that locks the same way. The first open of
a brand-new file is the driver's to absorb: SQLite refuses the switch to
WAL at once under contention without waiting out `busy_timeout`, so the
driver retries that switch until `busyTimeout` elapses, and a switch still
refused at the deadline is a typed `SqlError` that `NodeStore.layer` re-raises
as `StoreError` (`operation: "setup"`). Never retry a whole program on
`SQLITE_BUSY`: the same code means a writer outlasted the timeout, and a
program that already did work must not re-run.

**Mirroring the Migrator ledger.** `Store.Options.mirrorMigratorLedger`
covers the reverse of adoption: an older program still migrating
through effect/sql's `Migrator` opening a database the new program
created. It is two-way for matching rows: every build creates
effect/sql's ledger with its own SQLite DDL if absent, imports foreign
rows that match a migration by id and name (an older program may have
migrated forward), then backfills from `_store_migrations`; every apply
re-checks the foreign table under the write lock and imports rather than
re-runs, otherwise inserts, and every rollback deletes the matching row,
inside the migration's own transaction. Import is validated like
adoption and refused typed on an unknown id, a name mismatch, an
unreadable timestamp, or a gap below the imported high-water mark.
Every rollback, mirror on or off, tombstones the unwound ids in
`_store_meta` with a snapshot of each foreign ledger's row, so a later
import tells a row Store rolled back (unchanged → re-run) from one an
older program re-applied (changed → import), and refuses a table it never
snapshotted. Tombstone rows are decoded against a schema on read — the
JSON value against the tombstone struct, the key suffix as a positive
integer — and a row that fails either is refused typed, naming the row
and the decode issue, rather than cast through or skipped: `_store_meta`
is on-disk state the store does not exclusively control, and a tombstone
decides whether a migration re-runs. Paired with adoption, both default to the same table.
SQLite only. **Connection hook.** `onConnect` on the SQLite layers runs
once per build (one connection per build), before the ledger and outside
any transaction. Foreign keys need no hook: `node:sqlite` enables them on
every connection by default. **Messages and logs.** `StoreError.message`
folds in the cause's message, and migration progress is logged at
`Debug` in effect/sql's `Migrator` record shape (`Running migration`,
`Migrations complete`), from the shared engine, so `SqlCache` logs too.

Adoption replaced a hand-run SQL seeding recipe once the
[vitest-agent](../consumers/vitest-agent.md) consumer needed to move
three populated databases whose first migration is a bare `CREATE
TABLE`.

A migration's `up`/`down` return `Effect<unknown, SqlError>`, not
`Effect<void, ...>` — a `SqlClient` tagged template resolves to the
statement's rows, so a `void` return type would force every consumer to
pipe an `Effect.asVoid` onto an otherwise self-describing statement. The
engine discards the value either way.

### Migrating from effect/sql, and migrating once

**`Store.fromMigratorRecord(record)`** converts a migration record in
effect/sql's `Migrator.fromRecord` shape (`"<id>_<name>"` → migration
effect) into the `Store.Migration` list `Store` runs, so a program moving off
`Migrator` keeps its migration modules as they are. Keys parse with
`Migrator.fromRecord`'s exact regex, `/^(\d+)_(.+)$/` with no flags, and
`Number(id)`: `"0001_initial"` is id `1`, name `"initial"`, which is what
effect/sql recorded and what `adoptMigratorLedger` matches against. A key
that does not match is skipped, as effect/sql skips it; the list is sorted
by id; each `up` provides the effect with the store's `SqlClient`, and
there is no `down`. A differential test runs core's loader over the same
keys. **It validates nothing**: an id `0` (which `Migrator` runs, but `Store`
ids are positive integers) or two keys with one id (`"1_a"`, `"01_b"`, which `Migrator` refuses
typed) dies in `Store.layer` as a wiring defect, deliberately louder than
effect/sql.

**`NodeStore.migrateOnce(options)`** migrates a SQLite database file at most
once per process, sharing one in-flight run between concurrent callers —
several reporters or workers that each open the same file. It builds
`NodeStore.layer(options)` and closes it, and requires `FileSystem` and
`Path` in `R`. Runs are keyed on the real path of the file's directory plus
its basename (so relative, absolute and symlinked-directory spellings share
a run; the directory must exist, and failing to resolve it is a
`StoreError` with `operation: "setup"`), then on a fingerprint of the
migration ids and names and the two ledger options. A failure is not
remembered: its entry is removed before waiters are released. The run is
detached, so interrupting a caller stops only its wait. `":memory:"`, `""`
and a `file:` URI die as wiring. **It deduplicates work and is not a
lock**: a success is remembered per path for the process lifetime, so a
database deleted and recreated at the same path is not re-migrated by it,
and there is no reset; the ledger re-check under `BEGIN IMMEDIATE` is what
makes concurrent opens safe. Why the registry is process-global, holds plain
`Promise`s and is a frozen cross-version contract →
[the migrateOnce registry decision](../decisions/migrate-once-registry.md).

### Cache

- **The transactional `onRemoved` contract** — the callback runs inside
  the delete transaction; a typed failure rolls the delete back and
  suppresses the event, and the caller's `E` survives in the signature. A
  callback that throws propagates as a defect, never laundered into
  `CacheError`.
- **Lazy expiry** — `get`/`has` delete an expired row on read; `prune`
  sweeps in bulk. Expiry reads the clock via `DateTime.now`, so
  `TestClock` drives it deterministically.
- **Eviction is least-recently-written, not LRU-read.** `INSERT OR
  REPLACE` re-mints the rowid, so ascending rowid is exactly write order
  — deterministic and index-free.
- **`SqlCache.through` / `throughVerbose`** is a function of the module that
  takes the service from context rather than a member of the cache shape, so no test double
  needs an implementation for it. Two policies are load-bearing: a value
  that fails to decode, or is not valid UTF-8, is a **miss, not a
  failure** (those bytes were written by an older build of the caller's
  own program, and every cached value is re-derivable by definition), and
  `CacheError` is **surfaced, never swallowed** — a cache is additive, so
  swallowing is defensible, but it is the caller's call via `catchTag`.
- **`Utf8Bytes.FromString`** (`src/Utf8Bytes.ts`) exists because core's Schema
  ships `Uint8ArrayFromBase64`/`Base64Url`/`Hex` and nothing for UTF-8.
  Encoding fails on malformed UTF-8 rather than substituting `U+FFFD`,
  keeping a corrupt value distinguishable from a valid one containing
  that character.
- **`invalidateByTag` matches in the encoded domain.** Tags are stored as
  one JSON-encoded array in a TEXT column; the `LIKE` pattern is built
  from the JSON-encoded tag, with `LIKE` metacharacters escaped and an
  explicit `ESCAPE` clause, so a tag containing a backslash or quote
  still matches its own entry. The pattern still reaches SQLite as a
  parameter.
- **`SqlCache.degrading`** is an opt-in combinator over any `SqlCache` layer: a
  construction failure yields a working, empty cache instead of failing
  the layer, and `SqlCache.Shape.degraded` reads `true`. It catches
  **typed failures and defects**: `NodeSqlCache.layer` reports its most common
  construction failure — a missing parent directory — as a typed
  `CacheError`, but any `SqlCache` layer can die during construction, and a
  failure-only catch would let that abort the program. It deliberately does **not** catch interruption:
  a shutting-down fiber must not receive a working cache in its place.
  When a cause carries both a failure and an interruption, interruption
  wins and the failure half is dropped from what is re-raised — the
  posture is right but lossy, and the loss is invisible in the type. The
  degraded shape runs no `onRemoved` callbacks, since nothing ever
  entered it. It is opt-in, never the default, and it belongs at layer
  level rather than inside each service method: hoisting layer
  construction to build time is what would move the failure from a
  caught construction error to an uncaught runtime abort, and nothing
  behavioural about that change is visible to a reviewer.

### Events

The `SqlCache.Event` PubSub lives on the cache shape rather than a separate
opt-in service, created unbounded so a slow subscriber never
backpressures a write, with infallible emission. Events are a consumer
hook, not the package's own telemetry.

A consumer service built on `Store` is tested over its real implementation, by convention: one implementation effect against `Store`, a `layer(filename)` and a `layerMemory()` factory over `TestStore.layerMemory` (a fresh `:memory:` database per build), documented in the README and pinned by `__test__/layerMemory.test.ts`; `TestStore.layerMemory` already is the in-memory factory, so no helper API exists for it.

## Relationship to core persistence

Core's `effect/persistence/KeyValueStore` is the plain-KV subset
of this package's noun. It has no TTL, no tag invalidation, no eviction
policy, no event stream and no reversible migration ledger — the
value-add that justifies `SqlCache` and `Store`. A future surface here that
drops that value-add is a reinvention and should point the consumer at
`KeyValueStore` instead; request-level durable caching belongs on core's
`PersistedCache`/`Persistence`, not beside them.

## Errors

Three SQL `Schema.TaggedError` types — `StoreError`, `StoreMigrationError` and
`CacheError` — each carrying the underlying failure structurally in a
`cause: Schema.Defect()` field; `StoreMigrationError` additionally
carries the migration's `direction`, `id` and `name`. `SqlError` is
wrapped, never leaked. No defect laundering: only typed failures map into
a domain error, and a throwing `onRemoved` or migration callback
propagates as a defect (`withTransaction` still rolls back on it).
`StoreError.operation` includes `"adopt"`: an adopted Migrator ledger
that disagrees with the migration list is data the caller can repair
(rename or renumber a migration), so it is typed, its `cause` an `Error`
naming the mismatched migration.
Wiring errors are construction defects: duplicate or non-positive-integer
migration ids, a `maxEntries` that is not a positive integer, a
non-integer or negative rollback target, each guarded
`Number.isInteger(n) && n >= 1`-shaped rather than a bare `< 1`. A bad
`filename` is not one of them: the driver fails it typed, and the Node
layers re-raise it with `operation: "setup"`. The caller wiring the path is
responsible for ensuring the directory exists first.

## Observability

Every public fallible method is a named `Effect.fn` span
(`effected.store.<Module>.<operation>`). `store.client` is a value, not an
operation, so it carries no span. One metric, `effected.store.cache.lookups`,
counts `SqlCache` lookups tagged `hit` (`true` only for a live entry; absent and
expired are both a miss). No hot-path logging: the one warning is a `SqlCache`
that failed to construct and degrades to a no-op. The migration log keys
(`migration_id`, `migration_name` and their `latest_` pair) keep effect/sql's
`Migrator` names under a documented span-index exemption. The package picks
no exporter. The `SqlClient`
layer beneath annotates statement spans, so store spans nest over driver
spans for free.

## Testing

Suites in `__test__/`, hermetic on `layerMemory` (`:memory:`); TTL and
expiry are driven by `TestClock.adjust`, never real sleeps. Preserved
properties: migrations apply in id order regardless of supplied order; a
second construction over the same file applies nothing further; rollback
stops at its target and `migrate` re-applies afterward; a failing typed
`up` surfaces with the right identity and leaves prior migrations
applied, while a throwing `up` stays a defect; a failing `onRemoved`
rolls the delete back and suppresses the event; operations against a
hostile client surface the domain error, never a bare `SqlError`.
Rollback is additionally exercised against a real on-disk database by
the reposets consumer, not only the suite's hermetic `:memory:` coverage.

## Hardening

Not a parser; no untrusted-text recursion, no nesting-depth cap. Numeric
wiring guards reject `NaN` and non-integers explicitly. SQL injection is
structurally closed — every value reaches SQLite through the
tagged-template `SqlClient`, and the one hand-built string (the `LIKE`
pattern) is escaped and passed as a parameter with an `ESCAPE` clause.
Keys, tags and values are data, never SQL or paths — a `__proto__` key is
an ordinary TEXT primary key.

## Build

The bundler's default config carries the standard narrow `{ messageId:
"ae-forgotten-export", pattern: "_base" }` suppression for the
synthesized bases of the schema and service classes. Gate on a
zero-warning `dist/prod/issues.json` via `pnpm build --filter
@effected/store`.

[^store-claude-md]: `packages/store/CLAUDE.md` — module layout, the
    layer trio, and the error/defect line.
