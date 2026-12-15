# @effected/pnpm

## 0.7.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |

## 0.7.0

### Breaking Changes

- Requires `@effected/npm` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.40.0 in the same install as this release. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.6.0

### Breaking Changes

- Requires `@effected/npm` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.39.0 in the same install as this release. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

## 0.5.0

### Breaking Changes

- Requires `@effected/npm` 0.38.0 (`peerDependencies`: `^0.38.0`), a breaking release from 0.37.2. A consumer still on 0.37.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.38.0 in the same install as this release. [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.1 | 0.37.2 |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

## 0.4.0

### Breaking Changes

#### Span names carry the `effected.pnpm` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.pnpm.Module.operation`: `OverrideKey.parse` is now `effected.pnpm.OverrideKey.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.pnpm.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.3.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.2.0

### Breaking Changes

#### The `PnpmSetting` shape

- These change the `PnpmSetting` shape served by `@effected/pnpm/settings`.

- `PnpmSetting.summary` is a new required field. Code that builds a `PnpmSetting` value itself must supply it.

- `PnpmSetting.anchor` is now `Option<string>` instead of `string`. A setting that pnpm's docs give no heading is `Option.none()`, where it used to be `""`.

- An anchor is a page and heading relative to the docs root, and the page is not always under `settings/` (for example `workspaces#linkworkspacepackages` or `cli/init#initversion`). Prefix `https://pnpm.io/` to build a link.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
import { Option } from "effect";

const link = Option.map(
  PnpmSettingsCatalog.entries.fetchRetries.anchor,
  (anchor) => `https://pnpm.io/${anchor}`,
);
```

#### The catalog follows pnpm 12.24.0

- The settings catalog is reconciled with pnpm 12.24.0.

- The value types of `catalog`, `overrides`, `permissions` and `nodeLinker` are now unions that accept pnpm 12's second form. `catalog` is the name-to-range map or a section holding that map under `entries` beside `mode`, `defaultSaveTarget` and `unused`. `overrides` and `permissions` are the map or a section holding it under `rules` beside `unused` (`"warn"` or `"ignore"`). `nodeLinker` is a linker name or an object tagged by `type` with that linker's options. Code that narrowed these values to a plain record or string must handle both forms.

- `read()` no longer returns values from the global file for 29 settings pnpm 12 only reads from `pnpm-workspace.yaml` or the environment, so a global value for one of them is now ignored, as pnpm ignores it.

### Features

- Every setting has a `summary`: one plain-text sentence of at most 120 characters, for a table or a completion list. `description` stays as pnpm's markdown.
- Many settings that had an empty anchor now link to pnpm's docs.
- `PnpmSettingsCatalog.workspaceFileSettings` lists the settings pnpm reads from `pnpm-workspace.yaml`, and `PnpmSettingsCatalog.isWorkspaceFileSetting(key)` tests a key read from a file.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";

const keys = ["nodeLinker", "stateDir", "notASetting"];
keys.filter(PnpmSettingsCatalog.isWorkspaceFileSetting);
// ["nodeLinker"]
```

- New settings: `access`, `editor`, `globalPackagesConfig`, `referenceTime` and `warnUnusedOverrides`.
- `VersioningConfig.includePrivatePackages` is a new optional boolean. When `false`, `pnpm change` leaves private packages out of the packages it offers; release planning and lanes still include them.

#### Read a catalog or overrides section from the root

- `PnpmPackageMap` on the root export reads pnpm's `catalog` and `overrides` settings in either form: a plain map, or the section form with `entries` or `rules` beside its options. The root does not pull in the `./settings` catalog.

```ts
import { PnpmPackageMap } from "@effected/pnpm";
import { Result } from "effect";

const read = PnpmPackageMap.readResult({ entries: { react: "^19.0.0" }, mode: "strict" }, "catalog");
if (Result.isSuccess(read)) console.log(read.success.map, read.success.options);
```

- `PnpmPackageMap.catalog` and `.overrides` are the schemas, the same values the settings catalog serves. `read` throws and `readResult` fails with `PnpmPackageMapError` on an unknown or invalid section option.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |

## 0.1.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.1.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.1.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.1.0

### Features

#### Initial release

- `@effected/pnpm` is the kit's pnpm package: everything that is specifically pnpm's lives here, so the packages that only need npm or workspace facts no longer carry it.

#### Settings and release-age gate

- `PnpmSettings` models `pnpm-workspace.yaml` settings, with a typed `versioning()` accessor for the `versioning` block. It moved here from `@effected/workspaces`.
- `ReleaseAgeGate` and `PartialReleaseAgeGate` moved here from `@effected/npm`.
- `VersioningConfig` and `Epic` describe pnpm-native versioning, `OverrideKey` parses override keys, and `PeerDependencyRules` models `peerDependencyRules` with a `.empty` value.
- `PnpmMatcher` matches package names the way pnpm's settings do.
- `PnpmWorkspaceFile` edits `pnpm-workspace.yaml` while preserving comments and layout.

#### Lockfile documents

- `PnpmLockDocument`, `PnpmEnvDocument` and `PnpmExtension` model pnpm's lockfile and env-lockfile documents.

#### Registry and network view

- `PnpmNpmConfig` reads pnpm 12's registry, proxy and TLS settings as an `NpmConfig`. `@effected/npm` is a required peer dependency, so the `NpmConfig` it returns is the copy the caller's `NpmHttpClient` and `NpmRegistry` take. Values that come from the environment and that pnpm 12 refuses are refused here too, as `untrusted-env`.

#### Settings catalog

- The `./settings` subpath exports `PnpmSettingsCatalog`, the catalog of pnpm 12.20.0's settings, re-derived from pnpm's source.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |
