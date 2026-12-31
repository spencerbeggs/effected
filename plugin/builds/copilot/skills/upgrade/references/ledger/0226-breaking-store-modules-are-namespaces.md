---
id: "0226"
title: "store: one namespace per module, the services are Store.Store and SqlCache.SqlCache, and Cache is named SqlCache"
kind: breaking
shows: typed
applies:
  "@effected/store": ">=0.29.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(Cache|CacheEntry|CacheEntryMeta|CacheError|CacheEvent|CacheEventPayload|CacheHit|CacheOptions|CacheRemovalResult|CacheShape|CacheThroughOptions|StoreError|StoreMigration|StoreMigrationError|StoreMigrationResult|StoreMigrationStatus|StoreOptions|StoreShape|Uint8ArrayFromUtf8)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/store[\"']", "^[[:space:]]*(type[[:space:]]+)?(CacheEntryMeta|CacheEventPayload|CacheRemovalResult|CacheShape|CacheThroughOptions|StoreMigration|StoreMigrationError|StoreMigrationResult|StoreMigrationStatus|StoreShape|Uint8ArrayFromUtf8),?[[:space:]]*$", "(yield\\*|provide\\(|service\\(|serviceOption\\(|succeed\\(|provideService\\([^,()]*,)[[:space:]]*(Store|Cache)([^A-Za-z0-9_.]|$)", "(<|[|])[[:space:]]*(Store|Cache)[[:space:]]*[>|,]|,[[:space:]]*(Store|Cache)[[:space:]]*[>|]", "(^|[^A-Za-z0-9_.])(Cache[.](layer|degrading|through|throughVerbose)|Store[.]sqlClient)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/store` exports three namespaces, `Store`, `SqlCache` and `Utf8Bytes`, from the root and from the subpaths of the same names. Entry 0225 covers what moved to `@effected/store/node` and `@effected/store/testing`. Check the names against the installed `.d.ts`.
- `Store` is now the module, and the service class is `Store.Store`. The module `Cache` is `SqlCache`, and its service class is `SqlCache.SqlCache`: `yield* Store` becomes `yield* Store.Store`, and `yield* Cache` becomes `yield* SqlCache.SqlCache`.
- Error classes, their `_tag`s, messages, span names, SQL and the files on disk are unchanged. So are the service keys, `@effected/store/Store` and `@effected/store/Cache`, and the schema identifiers `CacheEntry`, `CacheEvent` and `StoreMigrationStatus`.
- Old name to new name:

| Old | New |
| --- | --- |
| `Store` (the service class) | `Store.Store` |
| `Store.layer`, `Store.fromMigratorRecord` | unchanged, as exports of `Store` |
| `Store.sqlClient` | `Store.layerSqlClient` |
| `StoreError` | `Store.StoreError` |
| `StoreMigrationError` | `Store.StoreMigrationError` |
| `StoreMigration` | `Store.Migration` |
| `StoreMigrationResult` | `Store.MigrationResult` |
| `StoreMigrationStatus` | `Store.MigrationStatus` |
| `StoreOptions` | `Store.Options` |
| `StoreShape` | `Store.Shape` |
| `Cache` (the service class) | `SqlCache.SqlCache` |
| `Cache.layer` | `SqlCache.layer` |
| `Cache.degrading` | `SqlCache.degrading` |
| `Cache.through` | `SqlCache.through` |
| `Cache.throughVerbose` | `SqlCache.throughVerbose` |
| `CacheError` | `SqlCache.CacheError` |
| `CacheEntry` | `SqlCache.Entry` |
| `CacheEntryMeta` | `SqlCache.EntryMeta` |
| `CacheEvent` | `SqlCache.Event` |
| `CacheEventPayload` | `SqlCache.EventPayload` |
| `CacheHit` | `SqlCache.Hit` |
| `CacheOptions` | `SqlCache.Options` |
| `CacheRemovalResult` | `SqlCache.RemovalResult` |
| `CacheShape` | `SqlCache.Shape` |
| `CacheThroughOptions` | `SqlCache.ThroughOptions` |
| `Uint8ArrayFromUtf8` | `Utf8Bytes.FromString` |

- `@effected/app` changes no export, but the services it provides and the option types it extends are named by these modules: an annotation such as `Layer<Store | Cache>` over `App.layer` becomes `Layer<Store.Store | SqlCache.SqlCache>`.
- No pattern finds: `Cache`, `CacheEntry`, `CacheError`, `CacheEvent`, `CacheHit`, `CacheOptions`, `StoreError` or `StoreOptions` alone on a line of an import of several lines; several names on one line of an import of several lines; an import of `Store` alone; `Store` or `Cache` passed as any other argument, such as `ImageBackend.layerFrom(Cache)`, or alone on a line of a call or a type written over several lines; a static the class inherits (`Store.of`, now `Store.Store.of`); a name brought in under an alias; a dynamic `import()` or an `import()` type of the package; or a name read through a namespace import of the root. The typecheck reports each one.
- The third and fourth patterns also match a class of your own named `Store`, core's `Cache` type where it stands with no type arguments, and code that imports the service by name from its subpath, `import { Store } from "@effected/store/Store"`. The second matches a type of your own with one of those names. The last matches a string that quotes the message `Cache.layer: maxEntries must be a positive integer`, which is unchanged. Leave such a hit.
- Under esbuild, import the module subpath to drop the members you do not use: `import * as SqlCache from "@effected/store/SqlCache"`.
