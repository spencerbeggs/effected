# @effected/lockfiles

## 0.39.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.4.1 | 0.4.2 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/pnpm | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.39.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.4.0 | 0.4.1 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/pnpm | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.39.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.13 | 0.4.0 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/pnpm | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.38.0

### Breaking Changes

- Requires `@effected/pnpm` 0.10.0 (`peerDependencies`: `^0.10.0`), a breaking release from 0.9.3. A consumer still on 0.9.3 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/pnpm` to 0.10.0 in the same install as this release. [#1810][#1810]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.12 | 0.3.13 |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |
| @effected/pnpm | dependency | updated | 0.9.3 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.37.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.11 | 0.3.12 |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |
| @effected/pnpm | dependency | updated | 0.9.2 | 0.9.3 |

## 0.37.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.10 | 0.3.11 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/pnpm | dependency | updated | 0.9.1 | 0.9.2 |

## 0.37.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.9 | 0.3.10 |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/pnpm | dependency | updated | 0.9.0 | 0.9.1 |

## 0.37.0

### Breaking Changes

- Requires `@effected/npm` 0.41.0 (`peerDependencies`: `^0.41.0`), a breaking release from 0.40.4. A consumer still on 0.40.4 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.41.0 in the same install as this release. [#1761][#1761]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.8 | 0.3.9 |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |
| @effected/pnpm | dependency | updated | 0.8.1 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1761]: https://github.com/spencerbeggs/effected/pull/1761

## 0.36.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.7 | 0.3.8 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |
| @effected/pnpm | dependency | updated | 0.8.0 | 0.8.1 |

## 0.36.0

### Breaking Changes

- Requires `@effected/pnpm` 0.8.0 (`peerDependencies`: `^0.8.0`), a breaking release from 0.7.2. A consumer still on 0.7.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/pnpm` to 0.8.0 in the same install as this release. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.6 | 0.3.7 |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |
| @effected/pnpm | dependency | updated | 0.7.2 | 0.8.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.35.0

### Breaking Changes

- Requires `@effected/glob` 0.27.0 (`peerDependencies`: `^0.27.0`), a breaking release from 0.26.1. A consumer still on 0.26.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.27.0 in the same install as this release. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.5 | 0.3.6 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/pnpm | dependency | updated | 0.7.1 | 0.7.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.34.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.4 | 0.3.5 |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |
| @effected/pnpm | dependency | updated | 0.7.0 | 0.7.1 |

## 0.34.0

### Breaking Changes

- Requires `@effected/npm` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.40.0 in the same install as this release. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.3 | 0.3.4 |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/pnpm | dependency | updated | 0.6.0 | 0.7.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.33.0

### Breaking Changes

- Requires `@effected/npm` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.39.0 in the same install as this release. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.2 | 0.3.3 |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |
| @effected/pnpm | dependency | updated | 0.5.1 | 0.6.0 |

### Maintenance

- `LockfileFormat` reads each format's lockfile filenames from `PackageManagerLockfile.filenames` in `@effected/npm` instead of keeping its own copy. Detection and the names it answers are unchanged. [#1679][#1679]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.32.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.1 | 0.3.2 |

## 0.32.0

### Breaking Changes

- Requires `@effected/glob` 0.26.0 (`peerDependencies`: `^0.26.0`), a breaking release from 0.25.0. A consumer still on 0.25.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.26.0 in the same install as this release. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/pnpm | dependency | updated | 0.5.0 | 0.5.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.31.0

### Breaking Changes

- Requires `@effected/npm` 0.38.0 (`peerDependencies`: `^0.38.0`), a breaking release from 0.37.2. A consumer still on 0.37.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.38.0 in the same install as this release. [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |
| @effected/pnpm | dependency | updated | 0.4.2 | 0.5.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.30.0

### Breaking Changes

#### Span names carry the `effected.lockfiles` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.lockfiles.Module.operation`: `Lockfile.parse` is now `effected.lockfiles.Lockfile.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.lockfiles.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/pnpm | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.29.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/pnpm | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |

## 0.28.0

### Breaking Changes

- Requires `@effected/pnpm` 0.2.0 (`peerDependencies`: `^0.2.0`), a breaking release from 0.1.4. A consumer still on 0.1.4 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/pnpm` to 0.2.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/pnpm | dependency | updated | 0.1.4 | 0.2.0 |

## 0.27.0

### Breaking Changes

- Requires `@effected/glob` 0.23.0 (`peerDependencies`: `^0.23.0`), a breaking release from 0.22.0. A consumer still on 0.22.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.23.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/pnpm | dependency | updated | 0.1.0 | 0.1.1 |

## 0.26.0

### Breaking Changes

- The yarn grammar is removed and `"yarn"` is no longer a `LockfileFormat`. A yarn lockfile is refused rather than parsed.
- Each manager's own document is now parsed by that manager's package. `PnpmExtension`, the pnpm env-lockfile document and `BunExtension` moved out of this package, to `@effected/pnpm` and `@effected/bun`.
- `@effected/pnpm` and `@effected/bun` are new required peer dependencies. Install both beside this package.
- `@effected/jsonc` and `@effected/yaml` are no longer peer dependencies: nothing in this package imports them, since the manager packages parse their own documents.
- The config-only path decodes the whole env-lockfile preamble, so a malformed preamble now fails validation.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/bun | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/pnpm | dependency | updated | 0.0.0 | 0.1.0 |

## 0.25.0

### Breaking Changes

- Requires `@effected/glob` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.22.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.34.0 | 0.34.1 |

## 0.24.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.33.0 | 0.34.0 |

### Maintenance

- Reads npm's workspace-pattern rules from `@effected/npm` instead of carrying its own copy. Decisions and messages are unchanged.

## 0.24.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/npm | dependency | updated | 0.32.1 | 0.33.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/yaml | dependency | updated | 0.29.0 | 0.30.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.23.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.32.0 | 0.32.1 |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |

## 0.23.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.31.0 | 0.32.0 |

## 0.23.0

### Breaking Changes

- Install `@effected/glob` alongside `@effected/lockfiles`, since it is now a required peer. [#1295][#1295]

### Features

#### `LockfileDiff.compare`

- Reports what moved between two parsed lockfiles, as an update tool does after an install. It is pure and total. The result carries `catalogs` and `importers` lists and a `hasChanges` getter. Each `CatalogChange` and `ImporterChange` holds `specifier` and `version` as `{ before, after }` and a `kind` of `added`, `removed` or `changed`.

```ts
import { Lockfile, LockfileDiff } from "@effected/lockfiles";
import { Effect } from "effect";

declare const beforeText: string; // the lockfile before `pnpm update`
declare const afterText: string; // and after

const program = Effect.gen(function* () {
  const before = yield* Lockfile.parse(beforeText, { format: "pnpm" });
  const after = yield* Lockfile.parse(afterText, { format: "pnpm" });
  const diff = LockfileDiff.compare(before, after);

  for (const change of diff.catalogs) {
    // A side that does not exist, or a version that does not resolve, is absent.
    const from = change.version.before ?? "-";
    const to = change.version.after ?? "-";
    console.log(`${change.catalog}/${change.name} ${change.kind}: ${from} -> ${to}`);
  }
});
```

- Resolved versions are normalized across pnpm, bun and npm. Yarn always compares empty, because it records no importers or catalogs. Changes name importers by path (`.` for the root), and the default catalog is named `default` in every format. [#1250][#1250]
- `@effected/glob` is a new peer dependency, used to match npm `workspaces` globs
- `LockfileDiff` reads a non-workspace `file:` link as `file:<root-relative>`, and on bun and npm reads a catalog-to-workspace entry by its specifier, as pnpm records it
- On npm, a peer provided by a `file:` directory is checked against its version

### Bug Fixes

- The npm parser marks a link row a workspace only when the root `workspaces` globs match, following npm's map-workspaces rules, so a `file:` directory is no longer an importer, and importers are deduplicated
- A hostile `workspaces` field fails typed with a `LockfileParseError` (validation) at these caps: 1,000 patterns, 32 wildcard patterns, 256 brace alternatives (exact count; a range of 100 or more values weighs its value count) and 256 characters per wildcard pattern
- A `workspaces` pattern that cannot compile fails typed, with no fallback

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.30.1 | 0.31.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.22.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/npm | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/semver | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/yaml | dependency | updated | 0.28.0 | 0.29.0 |

## 0.22.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/semver | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/yaml | dependency | updated | 0.27.0 | 0.28.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.21.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/semver | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/yaml | dependency | updated | 0.26.0 | 0.27.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.20.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/npm | dependency | updated | 0.27.1 | 0.28.0 |
| @effected/semver | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/yaml | dependency | updated | 0.25.1 | 0.26.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.19.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.26.2 | 0.27.0 |

## 0.19.4

### Refactoring

- Rebuilt instances are now created by spreading the original, so a field added later cannot be dropped silently. Behaviour is unchanged. [#1098][#1098]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/semver | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/yaml | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.19.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/semver | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/yaml | dependency | updated | 0.24.0 | 0.25.0 |

## 0.19.2

### Bug Fixes

- `LockfileIntegrity` now judges constraint rows written with whitespace after the operator (such as `>= 18`), which it used to skip. A lockfile can report new unsatisfied rows and `valid: false` as a result.
- A `>*` or `<*` constraint now matches nothing, so `LockfileIntegrity` flags every candidate under it. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/semver | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/yaml | dependency | updated | 0.23.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.19.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.24.0 | 0.25.0 |

## 0.19.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/npm | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/semver | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/yaml | dependency | updated | 0.22.0 | 0.23.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/npm | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/semver | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/yaml | dependency | updated | 0.21.0 | 0.22.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/npm | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/semver | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/yaml | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.2 | 0.16.0 |
| @effected/npm | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/semver | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/yaml | dependency | updated | 0.19.2 | 0.20.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.15.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/npm | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/semver | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/yaml | dependency | updated | 0.19.1 | 0.19.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.15.0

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
| @effected/jsonc | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/npm | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/semver | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/yaml | dependency | updated | 0.18.0 | 0.19.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.14.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/npm | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/semver | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/yaml | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.13.0

### Breaking Changes

- `Lockfile.parse` now fails a pnpm YAML stream of more than two documents with `LockfileFramingError` and reason `"unexpectedDocuments"`, where it previously read the last document regardless of how many preceded it. This is the same framing rule `PnpmEnvLockfile` already enforced — both readers now share one document splitter, so a malformed or unexpectedly multi-document pnpm lockfile is rejected consistently everywhere it's parsed. [#859][#859]

### Features

- `Lockfile.parse` takes a new `configOnly` option for pnpm lockfiles. Pass `configOnly: true` when the workspace root has no `package.json`, and a stream holding only the env preamble and an empty main document reads as an empty lockfile, with `lockfileVersion` taken from the preamble. pnpm 11 and 12 write that stream for a workspace that declares only `configDependencies`. Closes #845.

```ts
const lockfile = yield* Lockfile.parse(content, { format: "pnpm", configOnly: true });
```

- Without the option, that stream still fails with `LockfileFramingError` and reason `"noLockfileDocument"`. pnpm writes the same bytes when a first install fails after its config dependencies are installed, so only the caller can tell the two apart. The option changes nothing else, and non-pnpm formats ignore it.

### Bug Fixes

- pnpm peer suffixes are now split off `file:` resolutions as they are off registry versions. pnpm suffixes a `file:` directory or tarball whenever the package declares peers (`lib@file:vendor/lib(react@18.3.1)`), and such an instance previously parsed as name `lib@file:vendor/lib(react` at version `18.3.1)`, with its `packages:` entry re-emitted as a second, orphan instance. It now parses as `lib` at `file:vendor/lib`, one instance, with its peer declarations joined. Importer dependency versions split the same way into `version` and `peerSuffix`.
- The suffix is the trailing run of balanced parenthesized groups, as pnpm itself reads it, so a nested chain splits whole and a parenthesis followed by more path stays in the path. A `link:` resolution, which pnpm never suffixes, is left whole.
- A `name@version` key is split at the first `@` after a scoped name's own, so an `@` inside the version part (`file:../@scope/lib`) no longer moves the boundary. This applies to pnpm and bun. [#811][#811]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) and [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#811]: https://github.com/spencerbeggs/effected/pull/811

[#859]: https://github.com/spencerbeggs/effected/pull/859

## 0.12.0

### Features

#### Read the package manager pinned in pnpm-lock.yaml

- `PnpmEnvLockfile.packageManager(content)` reads the pnpm version a `pnpm-lock.yaml` pins, and the integrity pnpm recorded for it. It reads from the env preamble, the first of the two YAML documents pnpm 11 and 12 write when a workspace declares `devEngines.packageManager` or `configDependencies`. Like `Lockfile.parse`, it takes the text and performs no IO.

- It succeeds with `Option.some` of a `PackageManagerLock`, which carries:

- `specifier` verbatim, including any `+sha512.<hex>` suffix.

- `version`, the exact version pnpm resolved.

- `integrity`, the SRI of `pnpm@<version>`.

- `nativeIntegrity`, the SRI of each native package keyed by bare name (`"@pnpm/exe.linux-x64"`). pnpm 12 records one per platform. For pnpm 11 it is empty.

- A lockfile that records no package manager returns `Option.none()`. That covers a single-document lockfile and a preamble with no `pnpm` package-manager dependency. A lockfile that records a version it cannot back fails with `LockfileParseError` at `stage: "validation"` instead. That happens when the `pnpm@<version>` entry, its snapshot or its SRI integrity is missing, or when a native lacks its integrity. A stream of more than two documents fails with `LockfileFramingError`.

#### Read the config dependencies recorded in pnpm-lock.yaml

- `PnpmEnvLockfile.configDependencies(content)` reads the config dependencies a `pnpm-lock.yaml` env preamble records, as a `ReadonlyMap` keyed by name. Each value is a `ConfigDependencyLock` carrying `specifier`, `version` and the SRI `integrity`. A workspace that writes `configDependencies` as bare versions keeps their integrity only here (#842).

- A lockfile that records none returns an empty map. It fails the same way `packageManager` does: an entry with no `packages` entry, no integrity, a non-SRI integrity or an empty version fails with `LockfileParseError` at `stage: "validation"`. An entry is never silently dropped. [#843][#843]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#843]: https://github.com/spencerbeggs/effected/pull/843

## 0.11.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/npm | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/semver | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/yaml | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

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
| @effected/npm | dependency | updated | 0.14.2 | 0.15.0 |
| @effected/semver | dependency | updated | 0.7.1 | 0.8.0 |
| @effected/yaml | dependency | updated | 0.15.2 | 0.16.0 |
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

## 0.9.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/npm | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/semver | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/yaml | dependency | updated | 0.15.1 | 0.15.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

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
| @effected/npm | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/semver | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/yaml | dependency | updated | 0.14.0 | 0.15.0 |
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
| @effected/yaml | dependency | updated | 0.13.0 | 0.14.0 |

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
| @effected/npm | dependency | updated | 0.12.1 | 0.13.0 |
| @effected/semver | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/yaml | dependency | updated | 0.12.0 | 0.13.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/yaml | dependency | updated | 0.11.0 | 0.12.0 |

## 0.7.0

### Features

- `Lockfile.packageByInstanceId` — looks up a `ResolvedPackage` by its instance id, answering `Option.none()` when unmatched. The index is built lazily and cached; when a malformed lockfile repeats an id, the first occurrence wins so the answer is stable regardless of iteration order. [#497][#497]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.11.1 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#497]: https://github.com/spencerbeggs/effected/pull/497

## 0.6.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.10.0 | 0.11.0 |

## 0.6.2

### Bug Fixes

- ### pnpm `npm:` aliases no longer report a false unresolved edge
  pnpm records an aliased dependency (`typescript-classic: npm:typescript@^6.0.3`) with the referenced instance's own key as the version — `typescript@6.0.3`, peer suffix included when one applies. The bare `name@version` composition (`typescript-classic@typescript@6.0.3`) matches nothing, so the edge landed in `unresolvedEdges`, and one layer up `@effected/workspaces`' `PeerCheck` reported `unverified ("unresolvedEdge")` for a lockfile pnpm itself considers clean. A failed composition now gets a second reading — the recorded version itself as an instance id — on both the snapshot-body and importer paths. Still compose-then-verify: a plain version (`6.0.3`) can never be an instance id, because ids always carry a name, so the reading admits exactly the alias shape.
  ### Snapshot `link:` edges into a declared `publishDirectory` now resolve
  `publishConfig.linkDirectory` makes a workspace link point at a package's publish directory (`link:packages/jsonc/dist/dev/pkg`), a build output that is no importer. The importer path already resolved these via the `workspace:`-specifier ancestor walk, but snapshot bodies carry no specifier, so their edges stayed unnameable. The lockfile itself supplies exact evidence: each importer entry may declare `publishDirectory`. The parser now reads it, builds a map from normalized `<importerPath>/<publishDirectory>` to the importer's instance id (the root importer's key is the normalized publishDirectory alone), and consults it on both paths — unconditionally, since a declaration is the lockfile's own claim rather than a guess. On the importer path it runs before the specifier-gated ancestor walk; a `link:` into a directory no importer declares stays honestly in `unresolvedEdges`. [#453][#453]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#453]: https://github.com/spencerbeggs/effected/pull/453

## 0.6.1

### Bug Fixes

- A pnpm `link:` target that lands inside a workspace package now resolves to that importer, so a workspace using `publishConfig.linkDirectory` no longer reports every workspace edge as unresolved.

  pnpm records such a link against the package's publish directory — `link:../bundler/dist/dev/pkg` where `packages/bundler` is the importer — and that directory is a build output, so the edge landed in `ResolvedPackage.unresolvedEdges` and `@effected/workspaces`' `PeerCheck` reported `unverified: ["unresolvedEdge"]` permanently on a workspace `pnpm peers check` calls clean.
  - The target resolves to the longest ancestor of it that is an importer path, and only when the recorded specifier starts with `workspace:` — a hand-written `link:` target may be a vendored stub with its own identity, so it stays unnameable rather than being attributed to the importer that encloses it
  - The root importer is never the answer, being an ancestor of every path in the workspace
  - Snapshot edges are unchanged: a snapshot body records no specifier, so the evidence the rule turns on is not available there [#438][#438]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#438]: https://github.com/spencerbeggs/effected/pull/438

## 0.6.0

### Breaking Changes

- The supported input domain narrows to pnpm `lockfileVersion` **9+** and npm `lockfileVersion` **3+**. This is a lockfile-format gate, not a package-manager-version claim — a lockfile records no manager version, and format 9 is written by pnpm 9, 10 and 11 alike.

  An older lockfile that previously parsed now fails typed at `stage: "validation"` with a structured cause:
  ```ts
  import { Lockfile, isUnsupportedLockfileVersion } from "@effected/lockfiles";
  import { Effect } from "effect";

  const parsed = Lockfile.parse(text, { format: "npm" }).pipe(
    Effect.catchTag("LockfileParseError", (error) =>
      isUnsupportedLockfileVersion(error.cause)
        ? Effect.fail(`lockfile too old: needs ${error.cause.format} lockfileVersion ${error.cause.minimumSupported}+`)
        : Effect.fail("malformed lockfile"),
    ),
  );
  ```
  `error.cause` carries `{ _tag: "UnsupportedLockfileVersion", format, lockfileVersion, minimumSupported, message }`; discriminate on `_tag` via the new `isUnsupportedLockfileVersion` predicate rather than parsing `message`. bun and yarn are unaffected — neither format records a comparable version line.

### Features

- `ResolvedPackage` gained `peerDependencies` and `peerDependenciesMeta` (declared peer ranges and their `{ optional }` flags, normalized across all four formats), `instanceId` (the lockfile-native identity of this instance — opaque, look it up rather than parse it), `resolved` (dependency/peer name → the `instanceId` it resolved to) and `unresolvedEdges` (edges the lockfile records but the model could not name, distinct from a genuine absence).
- New exports `UnsupportedLockfileVersion` (type) and `isUnsupportedLockfileVersion` (predicate) so the `cause._tag` discrimination above typechecks.

### Bug Fixes

- Nested npm entries no longer retain their path in `name` — an entry previously named `express/node_modules/debug` now resolves to `debug`.
- npm/pnpm entries nested under a workspace directory (e.g. `packages/lib/node_modules/react`) are no longer dropped. A lockfile recording two `react` versions previously parsed to one, silently, with no error — any consumer comparing resolved versions could report a stale or missing answer. [#432][#432]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#432]: https://github.com/spencerbeggs/effected/pull/432

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.10.0 | 0.11.0 |

## 0.5.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/npm | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/semver | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/yaml | dependency | updated | 0.9.0 | 0.10.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.8.0 | 0.9.0 |

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.7.0 | 0.8.0 |

## 0.4.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.2 | 0.6.0 |
| @effected/npm | dependency | updated | 0.8.3 | 0.9.0 |
| @effected/semver | dependency | updated | 0.3.2 | 0.4.0 |
| @effected/yaml | dependency | updated | 0.6.1 | 0.7.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.8.1 | 0.8.2 |
| @effected/semver | dependency | updated | 0.3.1 | 0.3.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/semver | peerDependency | updated | 0.3.1 | 0.3.2 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.1 | 0.5.2 |
| @effected/npm | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/semver | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/yaml | dependency | updated | 0.6.0 | 0.6.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.3.0

### Features

- `filenamesFor(format)` returns every filename a format is genuinely written
  under, primary name first — npm's `npm-shrinkwrap.json` alternate and bun's
  older binary `bun.lockb` variant, in addition to the conventional name.
  `filenameFor` now delegates to it, so the conventional-name behavior is
  unchanged.

````ts
import { filenamesFor } from "@effected/lockfiles";

filenamesFor("npm"); // ["package-lock.json", "npm-shrinkwrap.json"]
``` [#219](https://github.com/spencerbeggs/effected/pull/219) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!

### Patch Changes

### Dependencies

| Dependency    | Type       | Action  | From  | To    |
| ------------- | ---------- | ------- | ----- | ----- |
| @effected/npm | dependency | updated | 0.7.0 | 0.8.0 |

## 0.2.3

### Dependencies

| Dependency       | Type       | Action  | From  | To    |
| ---------------- | ---------- | ------- | ----- | ----- |
| @effected/npm    | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/semver | dependency | updated | 0.2.1 | 0.3.0 |

## 0.2.2

### Dependencies

| Dependency    | Type       | Action  | From  | To    |
| ------------- | ---------- | ------- | ----- | ----- |
| @effected/npm | dependency | updated | 0.5.0 | 0.6.0 |

## 0.2.1

### Dependencies

| Dependency    | Type       | Action  | From  | To    |
| ------------- | ---------- | ------- | ----- | ----- |
| @effected/npm | dependency | updated | 0.4.0 | 0.5.0 |

## 0.2.0

### Breaking Changes

* ### `ImporterDependency.version` no longer carries pnpm's peer suffix

  pnpm records an importer dependency's version with a peer-disambiguation chain appended to it. That chain was previously stored verbatim in `version`, so the field was neither printable nor comparable across refs — it changed whenever any peer moved, even when the dependency itself did not.

  The parser now splits the two apart. `version` holds the plain resolved version, and the new optional `peerSuffix` holds the raw parenthesized chain:

  ```ts
  // pnpm-lock.yaml records: 4.0.0-beta.101(effect@4.0.0-beta.101)(ioredis@5.11.1)

  dep.version;
  // before: "4.0.0-beta.101(effect@4.0.0-beta.101)(ioredis@5.11.1)"
  // after:  "4.0.0-beta.101"

  dep.peerSuffix;
  // after:  "(effect@4.0.0-beta.101)(ioredis@5.11.1)"
````

Consumers that stripped the suffix themselves can delete that code and read `version` directly. Non-registry resolutions such as `link:../utils` and `file:...` still pass through verbatim, and the bun, npm and yarn formats never populate `peerSuffix`.

The same splitter now serves the pnpm `packages:` key parser, so both halves of the model normalize identically.

### Tests

- The codec round-trip arbitrary generates `peerSuffix` as part of a resolution record rather than independently of `version`, so it no longer samples a suffix-without-version state the parser cannot emit [#175][#175]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.3.1 | 0.4.0 |
| @effected/yaml | dependency | updated | 0.5.1 | 0.6.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#175]: https://github.com/spencerbeggs/effected/pull/175

## 0.1.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/npm | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/semver | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/yaml | dependency | updated | 0.5.0 | 0.5.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.1.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.3 | 0.3.0 |

## 0.1.8

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.2 | 0.2.3 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.1.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.4.0 | 0.5.0 |

## 0.1.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/semver | dependency | updated | 0.1.1 | 0.2.0 |
| @effected/yaml | dependency | updated | 0.4.0 | 0.5.0 |

## 0.1.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/npm | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/semver | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/yaml | dependency | updated | 0.3.1 | 0.4.0 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/yaml | dependency | updated | 0.3.0 | 0.3.1 |

## 0.1.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.2.0 | 0.3.0 |

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/yaml | dependency | updated | 0.1.0 | 0.2.0 |

## 0.1.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.1.0 | 0.2.0 |

## 0.1.0

### Features

- Lockfile parsing for Effect v4: bun (`bun.lock`), npm (`package-lock.json` v2/v3), pnpm (`pnpm-lock.yaml`) and yarn Berry (`yarn.lock`) all normalized into one `Lockfile` schema model, plus pure integrity checking of that model against workspace manifests. Four formats, one model. Every entrypoint takes content as a string — no IO — and malformed input always exits through a typed error channel, never as a defect. No external runtime dependencies.
  ### One model over four formats
  `Lockfile.parse` is the only fallible boundary; everything else is total. pnpm workspace packages come back keyed by importer path, so `withImporterNames` is a pure second stage that rewrites them once the consumer has read the manifests. `LockfileIntegrity.compare` checks the model against manifests with no error channel at all.
  ```ts
  import { Lockfile, LockfileIntegrity, WorkspaceManifest } from "@effected/lockfiles";
  import { Effect } from "effect";

  declare const content: string; // lockfile text, read by the caller

  const program = Effect.gen(function* () {
    const lockfile = yield* Lockfile.parse(content, { format: "pnpm" });

    const named = lockfile.withImporterNames(new Map([["packages/core", "@acme/core"]]));
    const versions = named.packagesNamed("typescript").map((p) => p.version);

    const report = LockfileIntegrity.compare(named, [
      WorkspaceManifest.make({ name: "@acme/core", dependencies: { lodash: "^4.17.0" } }),
    ]);

    return { versions, workspaces: named.workspacePackages.length, valid: report.valid };
  });

  Effect.runPromise(program).then(console.log);
  ```
  `LockfileFormat` carries `filenameFor` / `fromFilename` so a consumer that detected a package manager never hard-codes a filename.
  ### Typed failures, no silent wrong answers
  `Lockfile.parse` fails two ways: `LockfileParseError` (invalid content, with `stage` distinguishing a syntax failure from a shape failure) and `LockfileFramingError` (the text parsed but no single lockfile document could be located). The framing error exists because `pnpm-lock.yaml` is a YAML *stream* — pnpm 11 writes a config-dependencies preamble ahead of the lockfile, and the lockfile is deterministically the last document. A stream carrying no lockfile document fails typed rather than degrading into an empty `Lockfile`; yarn multi-document content fails with `"unexpectedDocuments"` rather than being silently truncated. Yarn support is Berry only, and classic v1 fails typed instead of mis-normalizing. [#81][#81]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/npm | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/semver | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/yaml | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
