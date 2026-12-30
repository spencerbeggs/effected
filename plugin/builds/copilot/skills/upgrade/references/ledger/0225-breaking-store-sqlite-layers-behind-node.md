---
id: "0225"
title: "store: the SQLite file layers are in @effected/store/node, the in-memory ones in @effected/store/testing, and the driver is a peer you install"
kind: breaking
shows: typed
applies:
  "@effected/store": ">=0.29.0"
detect: ["(^|[^A-Za-z0-9_])(Store|Cache)[.](layerSqlite|layerSqliteAs|layerTest|migrateOnce)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(Store|Cache)SqliteOptions([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The main entry of `@effected/store` no longer reaches `@effect/sql-sqlite-node`. `Store.layer` and `Cache.layer`, which take a `SqlClient` from the context, stay on it. The layers that open SQLite moved to two entries. Entry 0226 covers the names left on the main entry. Check the names against the installed `.d.ts`.

| Old | New |
| --- | --- |
| `Store.layerSqlite` | `NodeStore.layer` from `@effected/store/node` |
| `Store.layerSqliteAs` | `NodeStore.layerAs` from `@effected/store/node` |
| `Store.migrateOnce` | `NodeStore.migrateOnce` from `@effected/store/node` |
| `StoreSqliteOptions` | `NodeStore.Options` from `@effected/store/node` |
| `Cache.layerSqlite` | `NodeSqlCache.layer` from `@effected/store/node` |
| `Cache.layerSqliteAs` | `NodeSqlCache.layerAs` from `@effected/store/node` |
| `CacheSqliteOptions` | `NodeSqlCache.Options` from `@effected/store/node` |
| `Store.layerTest` | `TestStore.layerTest` from `@effected/store/testing` |
| `Cache.layerTest` | `TestSqlCache.layerTest` from `@effected/store/testing` |

- Parameters, options, errors, error messages, span names, SQL and the files on disk are unchanged. A database an older version wrote opens as before.
- **Add `@effect/sql-sqlite-node` to the manifest of each package that imports `@effected/store/node` or `@effected/store/testing`**, as `catalog:effected`: under `dependencies` for the first, `devDependencies` for the second. It was a regular dependency of `@effected/store` and is now an optional peer, so an install does not bring it and does not warn. Without it the import fails with `Cannot find package '@effect/sql-sqlite-node'`.
- `@effected/app` keeps `AppStore`, `AppCache` and `AppTest` as they are and declares the driver as a required peer. A manager that installs peers by itself (npm, and pnpm unless `autoInstallPeers` is off) needs no edit; otherwise add the package beside `@effected/app`. `AppStoreOptions` and `AppCacheOptions` take the same options.
- A library of yours whose main entry imports `@effected/store/node` and that lists `@effected/store` as a peer must list `@effect/sql-sqlite-node` as a required peer too. As its regular dependency, the driver is not where `@effected/store` looks for it.
- No pattern finds: a static read through an alias (`import { Cache as DiskCache }`), a namespace import of the package, or a destructured `const { layerSqlite } = Store`. The typecheck reports each one.
- The first pattern also matches a class of your own named `Store` or `Cache` with such a member, and a string that holds the span name `effected.store.Store.migrateOnce` or the message that starts `Store.migrateOnce:`, both unchanged. Leave such a hit.
