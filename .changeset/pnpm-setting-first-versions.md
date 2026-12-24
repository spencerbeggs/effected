---
"@effected/pnpm": minor
---

## Breaking Changes

- `PnpmSettingConversionFailure.reason` has a new value, `"TargetTooOld"`. It appears only when `convertDeprecated` is given a full version, but a `switch` that covers every reason must handle it

## Features

- `PnpmSettingsCatalog.convertDeprecated` takes a full version (`SemVer`) as well as a major, and leaves a setting as it is when that pnpm does not read its replacement. `warnUnusedOverrides` moves to `overrides.unused` for 12.24.0 and stays for 12.23.0, which would fail on the new form
- `deprecation.successorSince` on a deprecated setting is the first pnpm 12 version that reads its replacement
- `objectFormSince` on a setting that also takes an object is the first pnpm 12 version that reads it: 12.24.0 for `overrides` with `rules` and `catalog` with `entries`, 12.1.0 for `sideEffectsCache` with `read` and `write`
