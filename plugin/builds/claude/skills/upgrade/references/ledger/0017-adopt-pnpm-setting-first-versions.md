---
id: "0017"
title: "pnpm: convert deprecated settings for a full pnpm version"
kind: adopt
shows: typed
applies:
  "@effected/pnpm": ">=0.10.0"
detect: ["convertDeprecated", "PnpmSettingConversionFailure", "12\\.24\\.0"]
exclude: ["*.md", "pnpm-lock.yaml", "**/CHANGELOG.md"]
closes: ["#1752"]
changesets: ["pnpm-setting-first-versions"]
---

- Pass `convertDeprecated` the pnpm version that will read the result, as a `SemVer`, where you pass the major `12`. For a range, pass the lowest version it allows. A setting whose replacement that version does not read stays and is reported as `"TargetTooOld"`; with a bare `12`, an old pnpm 12 fails on the file or ignores the setting.
- Handle `"TargetTooOld"` in a `switch` that covers every `PnpmSettingConversionFailure.reason`.
- Replace a version you keep by hand for a new spelling (12.24.0 for `overrides.rules` and `catalog.entries`) with `PnpmSettingsCatalog.entries.overrides.objectFormSince`, or `deprecation.successorSince` on the deprecated setting.
