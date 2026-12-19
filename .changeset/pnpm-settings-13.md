---
"@effected/pnpm": minor
---

## Features

### The settings catalog describes pnpm 13 beside pnpm 12

`PnpmSettingsCatalog.byMajor[12]` is the existing `entries`, unchanged for a caller that reads only those, and `byMajor[13]` holds the settings pnpm 13 reads, as 13.0.0-alpha.0 reads them. Each entry's `majors` names the majors that read it.

### Deprecations as data

`deprecation` on an entry carries pnpm's advice for each major, the setting or key that replaces it, and whether that successor behaves the same. `peerDependencyRules` has a successor that does not.

### What an updateConfig hook may return

`hook` on an entry says whether pnpm reads the setting from a hook's return, and in which shape. That shape is not always the file's: a returned `catalog` has its entries ignored, and `catalogs` takes flat maps only.

`hook.unset` says what a hook receives for a setting nobody set. pnpm fills most defaults in, so a value in the input is not proof that the project chose it. `derivedFrom` names what else changes it: a setting, or the one key of a setting that does, such as `catalog.mode`.

### Convert deprecated settings

`PnpmSettingsCatalog.convertDeprecated(settings, major)` moves a document's deprecated settings to their successors where that keeps what pnpm does, and reports the rest with a reason.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";

const { settings, unconverted } = PnpmSettingsCatalog.convertDeprecated({ auditLevel: "high" }, 13);
// settings: { audit: { level: "high" } }
```

Under `12` the result is for a current pnpm 12. pnpm before 12.24.0 refuses `overrides` with `rules` and `catalog` with `entries`.

### pnpm 12.30.1

The catalog is reconciled with pnpm 12.30.1:

* `ghReleaseTools` is a new entry
* `patchedDependencies` takes a `{ rules, unused }` section, and a patch may be `{ path, unused, fixes }`. Its decoded type is now a union, so narrow it before reading a value as a path
* `sideEffectsCache.key`, `skills.gitignore` and `versioning.publishedPrivatePackages` are read
* `skills` is read from the global file and the environment too, and `minimumReleaseAgeExcludePrune` and `trustPolicyExcludePrune` from the environment

## Bug Fixes

* `PnpmWorkspaceFile.write` keeps comments and key order when a map or list moves: a flat `overrides` or catalog into its section, `catalogs.default` to `catalog.entries`, or a list such as `auditConfig.ignoreGhsas` to `audit.ignore`, with items added or removed in the same write. It re-rendered the whole file before, so writing back what `convertDeprecated` returns lost every comment
* `PnpmWorkspaceFile.write` replaces a map that shares no key with its successor in place, where it could re-render the whole file
* `PnpmWorkspaceFile.write` removes the comment above a list's first item with that item when the other items have comments of their own. It was left above the next item before
* `hoistingLimits` accepts `projects`, pnpm's current name for `workspaces`
