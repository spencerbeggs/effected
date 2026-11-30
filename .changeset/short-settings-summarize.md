---
"@effected/pnpm": minor
---

## Breaking Changes

### The `PnpmSetting` shape

These change the `PnpmSetting` shape served by `@effected/pnpm/settings`.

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

### The catalog follows pnpm 12.24.0

The settings catalog is reconciled with pnpm 12.24.0.

- The value types of `catalog`, `overrides`, `permissions` and `nodeLinker` are now unions that accept pnpm 12's second form. `catalog` is the name-to-range map or a section holding that map under `entries` beside `mode`, `defaultSaveTarget` and `unused`. `overrides` and `permissions` are the map or a section holding it under `rules` beside `unused` (`"warn"` or `"ignore"`). `nodeLinker` is a linker name or an object tagged by `type` with that linker's options. Code that narrowed these values to a plain record or string must handle both forms.
- `read()` no longer returns values from the global file for 29 settings pnpm 12 only reads from `pnpm-workspace.yaml` or the environment, so a global value for one of them is now ignored, as pnpm ignores it.

## Features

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

### Read a catalog or overrides section from the root

`PnpmPackageMap` on the root export reads pnpm's `catalog` and `overrides` settings in either form: a plain map, or the section form with `entries` or `rules` beside its options. The root does not pull in the `./settings` catalog.

```ts
import { PnpmPackageMap } from "@effected/pnpm";
import { Result } from "effect";

const read = PnpmPackageMap.readResult({ entries: { react: "^19.0.0" }, mode: "strict" }, "catalog");
if (Result.isSuccess(read)) console.log(read.success.map, read.success.options);
```

`PnpmPackageMap.catalog` and `.overrides` are the schemas, the same values the settings catalog serves. `read` throws and `readResult` fails with `PnpmPackageMapError` on an unknown or invalid section option.
