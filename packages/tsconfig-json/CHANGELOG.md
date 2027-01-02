# @effected/tsconfig-json

## 0.34.2

### Bug Fixes

- `TsconfigLoader` keeps a backslash in a POSIX path, where it is part of a file or directory name
- `ResolvedTsconfig.merge` converts backslashes only in a Windows absolute path (a drive letter and separator, or two leading backslashes). A win32-style path that is rooted without a drive, or relative, is not converted and gives a `pathsBase` of `"."` [#1862][#1862]

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.34.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.34.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.33.0

### Breaking Changes

- Requires `@effected/walker` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.40.0 in the same install as this release. [#1796][#1796]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1796]: https://github.com/spencerbeggs/effected/pull/1796

## 0.32.0

### Breaking Changes

- Requires `@effected/walker` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.39.0 in the same install as this release. [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.31.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.31.0

### Breaking Changes

- Requires `@effected/glob` 0.27.0 (`peerDependencies`: `^0.27.0`), a breaking release from 0.26.1. A consumer still on 0.26.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.27.0 in the same install as this release. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.30.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |

## 0.30.0

### Breaking Changes

- Requires `@effected/glob` 0.26.0 (`peerDependencies`: `^0.26.0`), a breaking release from 0.25.0. A consumer still on 0.25.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.26.0 in the same install as this release. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.29.0

### Breaking Changes

- Requires `@effected/walker` 0.36.0 (`peerDependencies`: `^0.36.0`), a breaking release from 0.35.0. A consumer still on 0.35.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.36.0 in the same install as this release. [#1579][#1579]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.28.0

### Breaking Changes

#### Span names carry the `effected.tsconfig_json` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.tsconfig_json.Module.operation`: `TsconfigLoader.load` is now `effected.tsconfig_json.TsconfigLoader.load`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.tsconfig_json.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.27.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |

## 0.26.0

### Breaking Changes

- Requires `@effected/walker` 0.33.0 (`peerDependencies`: `^0.33.0`), a breaking release from 0.32.0. A consumer still on 0.32.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.33.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.25.0

### Breaking Changes

- Requires `@effected/walker` 0.32.0 (`peerDependencies`: `^0.32.0`), a breaking release from 0.31.0. A consumer still on 0.31.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.32.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |

## 0.24.0

### Breaking Changes

- Requires `@effected/walker` 0.31.0 (`peerDependencies`: `^0.31.0`), a breaking release from 0.30.0. A consumer still on 0.30.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.31.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.23.0

### Breaking Changes

- Requires `@effected/glob` 0.23.0 (`peerDependencies`: `^0.23.0`), a breaking release from 0.22.0. A consumer still on 0.22.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.23.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.22.0

### Breaking Changes

- Requires `@effected/glob` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.22.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |

## 0.21.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |

## 0.21.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.20.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |

## 0.20.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/jsonc | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/walker | dependency | updated | 0.25.0 | 0.25.1 |

## 0.20.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/jsonc | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.24.0 | 0.25.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.19.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/jsonc | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.23.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.18.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.22.0 | 0.23.0 |

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/jsonc | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/walker | dependency | updated | 0.21.0 | 0.22.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.17.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/jsonc | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/walker | dependency | updated | 0.20.1 | 0.21.0 |

## 0.17.3

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.20.0 | 0.20.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.17.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.19.0 | 0.20.0 |

## 0.17.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.19.0 | 0.20.0 |

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/jsonc | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/walker | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/jsonc | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.17.0 | 0.18.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.15.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/jsonc | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.16.0 | 0.17.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.14.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/jsonc | dependency | updated | 0.15.2 | 0.16.0 |
| @effected/walker | dependency | updated | 0.15.1 | 0.16.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.13.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/jsonc | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/walker | dependency | updated | 0.15.0 | 0.15.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.13.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/jsonc | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/glob | peerDependency | added | — | 0.9.0 |

- The package now declares its full `@effected` peer closure: every peer required by an `@effected` package it peers on, recursively. These packages were already needed at runtime through those peers; declaring them lets your package manager report a missing one instead of relying on whatever your install happens to contain. [#905][#905]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.12.2

### Documentation

- The README now shows tests providing core's `Path.layer` plus an in-memory `@effected/memfs` volume instead of `FileSystem.layerNoop`. [#902][#902]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.14.0 | 0.14.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#902]: https://github.com/spencerbeggs/effected/pull/902

## 0.12.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.13.0 | 0.14.0 |

## 0.12.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.12.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.11.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.11.0 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.10.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.10.0 | 0.11.0 |

## 0.10.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/walker | dependency | updated | 0.9.1 | 0.10.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.9.2

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/walker | dependency | updated | 0.9.0 | 0.9.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.8.0 | 0.9.0 |

## 0.9.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/walker | dependency | updated | 0.7.0 | 0.8.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.8.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.9.0 | 0.10.0 |

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.6.0 | 0.7.0 |

## 0.8.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/walker | dependency | updated | 0.5.0 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.7.0

### Features

#### Decoding `compilerOptions` from TypeScript's programmatic spelling

- `CompilerOptionsFromProgrammatic` is a codec between the shape TypeScript's own API uses — `{ target: ts.ScriptTarget.ES2025 }`, a live `ts.CompilerOptions`, or the output of `TsEnumCodec.encodeCompilerOptions` — and this package's decoded `CompilerOptions.Type`.

- `encodeCompilerOptions` already provided a typed way *out* to the numeric-enum spelling. There was no typed way *in*, so a caller holding that spelling had to cast into the encoder.

```ts
import { Schema } from "effect";
import { CompilerOptionsFromProgrammatic } from "@effected/tsconfig-json";

// { target: "es2025", strict: true, lib: ["esnext"] }
Schema.decodeUnknownSync(CompilerOptionsFromProgrammatic)({
	target: 12,
	strict: true,
	lib: ["lib.esnext.d.ts"],
});
```

- Decoding accepts numeric enum values, canonical strings, case-varying strings (`"ESNext"`), any mixture of the three in one object, and `lib` entries in any of their three spellings. It is idempotent on already-canonical input, and unknown keys pass through as they do everywhere else in this package. Encoding produces the programmatic form.

- A numeric value with no table entry — a future TypeScript enum member — **fails decode** as a typed schema error rather than passing through. That is the difference between this codec and `TsEnumCodec.decodeCompilerOptions`, which passes such a value through and keeps its open return type for exactly that reason: pass-through is correct in the low-level data codec, rejection is correct at a boundary that promises `CompilerOptions.Type`.

- `ProgrammaticRecord`, the codec's encoded type, is exported alongside it.

- Nothing existing changed — this release is additive. [#581][#581]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#581]: https://github.com/spencerbeggs/effected/pull/581

## 0.6.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.7.0 | 0.8.0 |

## 0.6.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/walker | dependency | updated | 0.4.0 | 0.5.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.5.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.2 | 0.6.0 |
| @effected/walker | dependency | updated | 0.3.4 | 0.4.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.1 | 0.5.2 |
| @effected/walker | dependency | updated | 0.3.3 | 0.3.4 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.0

### Features

- `PortableTsconfig.make` accepts an optional second argument to include `@types` package names in the portable output:
  ```ts
  interface PortableTsconfigOptions {
  	readonly includeTypes?: boolean;
  }

  PortableTsconfig.make(input, { includeTypes: true });
  ```
  Portable tsconfigs previously dropped `types` unconditionally, which silently removed Node globals (`console`, `process`, `Buffer`, etc.) from virtual TypeScript environments built with `@typescript/vfs` and Twoslash. Passing `includeTypes: true` carries the source `types` array (package names, not paths) onto the portable shape.
  - Default is `false` — existing calls to `make(input)` are unaffected.
  - An empty `types: []` in the source is preserved as an explicit opt-out, not treated as absent.
  - `typeRoots` is still dropped in both modes since it holds absolute, machine-specific paths that can never be portable.

  `types` is opt-in rather than always included because it changes the failure mode: emitting it makes TypeScript require those packages to resolve, which a virtual environment with no `node_modules` cannot satisfy on its own. [#200][#200]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#200]: https://github.com/spencerbeggs/effected/pull/200

## 0.3.3

### Refactoring

- `PortableTsconfig`, `ResolvedTsconfig`, `TsEnumCodec`, `TsconfigDiscovery`,
  `TsconfigLoader` and `TsconfigLoaderSync` are now static classes with a
  private constructor rather than `as const` namespace objects. Call syntax is
  unchanged (`TsconfigLoader.resolve(...)`); each member's TSDoc now ships in
  the built `.d.ts`, where an `as const` object's inferred member types
  previously dropped it. [#180][#180]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.3.2 | 0.3.3 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.3.2

### Documentation

- The README documents the TypeScript 7 and classic-compiler-API recipe: keeping compile-time independence through `CompilerOptions.Type` and `TsEnumCodec`, the dev-only `typescript-classic` npm alias for the runtime that genuinely needs the JS compiler API, and the `tsLibDirectory` gotcha where `@typescript/vfs` otherwise returns a silently empty lib map [#175][#175]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#175]: https://github.com/spencerbeggs/effected/pull/175

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/walker | dependency | updated | 0.3.1 | 0.3.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.3.0

### Features

- ### `TsEnumCodec.encodeCompilerOptions` returns `ProgrammaticCompilerOptions`
  `encodeCompilerOptions` returned `Record<string, unknown>`, so a consumer
  handing the result to a `ts.CompilerOptions`-shaped API (`@typescript/vfs`,
  the TypeScript compiler API) had to cast. It now returns the new exported
  `ProgrammaticCompilerOptions` type (values `ProgrammaticCompilerOptionsValue`)
  — a structural transcription of TypeScript's own `CompilerOptionsValue`,
  verified assignable to the real `ts.CompilerOptions` without importing
  `typescript`, preserving the package's zero-`typescript`-import rule:
  ```ts
  import { TsEnumCodec } from "@effected/tsconfig-json";
  import { createVirtualTypeScriptEnvironment } from "@typescript/vfs";

  const compilerOptions = TsEnumCodec.encodeCompilerOptions(decoded);
  // no cast needed — assignable to ts.CompilerOptions
  createVirtualTypeScriptEnvironment(fsMap, rootFiles, system, compilerOptions);
  ```
  Runtime behavior is unchanged; only the declared return type narrows. [#139][#139]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#139]: https://github.com/spencerbeggs/effected/pull/139

## 0.2.7

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.3.0 | 0.3.1 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.2.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.4.0 | 0.5.0 |

## 0.2.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.2.2 | 0.3.0 |

## 0.2.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/walker | dependency | updated | 0.2.1 | 0.2.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.2.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.2.0 | 0.3.0 |

## 0.2.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.2.0 | 0.2.1 |

## 0.2.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/walker | dependency | updated | 0.1.0 | 0.2.0 |

## 0.2.0

### Features

- ### `TsconfigLoaderSync` — a synchronous facade
  For sync-only host APIs (bundler plugin hooks, config factories) that cannot run an Effect, `TsconfigLoaderSync` runs the same `TsconfigLoader` pipeline synchronously against consumer-supplied file and path operations:
  ```ts
  import { existsSync, readFileSync } from "node:fs";
  import * as path from "node:path";
  import { TsconfigLoaderSync } from "@effected/tsconfig-json";

  const resolved = TsconfigLoaderSync.resolve("./tsconfig.json", {
  	fileSystem: { exists: existsSync, readFile: (p) => readFileSync(p, "utf8") },
  	path,
  });
  ```
  `TsconfigLoaderSync.load`, `.resolve` and `.compilerOptions` mirror the async pipeline's typed failures (`TsconfigParseError`, `TsconfigExtendsError`, or a `PlatformError` wrapping a thrown read) — thrown as themselves rather than a fiber-failure wrapper. No `node:*` import and no posix assumption: pass a win32-appropriate `path` for Windows correctness.
  ### `JsxConfig` — JSX transform projection
  `JsxConfig.fromCompilerOptions` projects decoded compiler options to the JSX transform a bundler can configure: the automatic runtime (`react-jsx` / `react-jsxdev`, with `importSource` defaulting to `"react"` per tsc) or the classic runtime (`react`). `"preserve"`, `"react-native"` and an absent `jsx` project to `Option.none()` — there is nothing for a bundler to configure.
  ```ts
  import { JsxConfig } from "@effected/tsconfig-json";

  const jsx = JsxConfig.fromCompilerOptions(compilerOptions);
  // Option.some(JsxConfig({ runtime: "automatic", importSource: "react" }))
  ```
  ### `TsconfigLoader.compilerOptions`
  A thin projection of `TsconfigLoader.resolve` down to the merged `compilerOptions`, for the common "just give me the effective options" query:
  ````ts
  import { TsconfigLoader } from "@effected/tsconfig-json";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const options = yield* TsconfigLoader.compilerOptions("./tsconfig.json");
  	return options;
  });
  ``` [#83](https://github.com/spencerbeggs/effected/pull/83) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!
  ````

## 0.1.0

### Features

- Composable tsconfig.json handling for Effect: document and compiler-option schemas, `extends`-chain resolution with tsc's own merge semantics, nearest-config discovery, and a portable-config filter for virtual TypeScript environments. Every parse is JSONC — comments and trailing commas are legal everywhere — and options the schemas do not know pass through untouched. Zero `typescript` imports.
  ### Resolve a config and its whole extends chain
  `TsconfigLoader.resolve` folds the full `extends` chain with tsc's per-field merge semantics — later configs win, path options absolutize against the config that declared them, and `${configDir}` substitutes once at the end.
  ```ts
  import { TsconfigLoader } from "@effected/tsconfig-json";
  import { NodeFileSystem, NodePath } from "@effect/platform-node";
  import { Effect, Layer } from "effect";

  const PlatformLive = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

  const resolved = await Effect.runPromise(
    TsconfigLoader.resolve("./tsconfig.json").pipe(Effect.provide(PlatformLive)),
  );

  console.log(resolved.extendedPaths);   // every config on the chain, base-most first
  console.log(resolved.compilerOptions); // the merged options after folding the chain
  ```
  ### Discovery, enum encoding and the portable subset
  `TsconfigDiscovery.findNearest` walks up for the nearest config (absence is `Option.none()`, never an error). `TsEnumCodec` converts the string-level options to the numeric shape a real compiler expects, and `PortableTsconfig.make` narrows a resolved config to the machine-independent slice a virtual TypeScript environment can safely reuse.
  ```ts
  import { PortableTsconfig, TsEnumCodec } from "@effected/tsconfig-json";

  console.log(TsEnumCodec.encodeCompilerOptions({ target: "es2023", strict: true, lib: ["esnext"] }));
  // { target: 10, strict: true, lib: [ 'lib.esnext.d.ts' ] }

  console.log(PortableTsconfig.make(resolved).compilerOptions.noEmit);
  // true — always forced, whatever the source config declared
  ```
  Typed failures everywhere: a malformed file is a `TsconfigParseError`, a broken chain is a `TsconfigExtendsError` with a `not-found` / `cycle` / `depth` / `empty` reason, and IO errors flow through as `PlatformError`. Nothing fails as a defect. [#81][#81]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/walker | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
