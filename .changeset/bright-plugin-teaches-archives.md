---
"@effected/ai-plugins": patch
---

## Documentation

* The `actions` skill teaches `ToolInstaller.provisionArchive` with `RuntimeDistribution` in place of a hand-composed find, download, extract and cache chain, the `sha256` option, the `ToolInstaller` double's `cached` tool-cache model, and what the installer leaves on disk
* The `actions` skill covers `Checkout.show`, the `retry` option with `Schedule.recurs(0)` in tests, `Action.layerStepDebug`, `ActionManifest.runnerInputsStrict`, `TestOidcRunner`'s `envFor`, `tokens` and `presign`, the `OidcTokenError` union with `isTransient`, `CommandNeutralizer.quote`, and how `ActionLogger.command` cuts a line over 1 MiB
* The `actions` skill says `ToolInstaller.layer` and `PackageManagerInstaller.layer` are not in the default Action runtime, that a child raced against a timeout needs `forceKillAfter`, and when to withhold `ChildEnv.actionAndStepPrivate`
* The `actions` skill covers the installer's integrity record, `verified`, the `integrityUnverifiable` reason, the double's `cached` model and `prependPath` on `ChildEnv.withhold`, and that a checkout does not retry refused credentials
* The `actions` skill covers the `ActionCache` hit and save results, its time bounds, `ActionCache.literalPath` and `CacheKey.encodeSegment`
* The `effected-packages` skill lists the variable each package manager reads for its store beside `PackageManagerCache.defaultDirectory`
* The `effected-tool` skill says a committed schema document in another layout must be reformatted once after the formatter override is added, and that under a tab-indented formatter preset the difference from generated schema documents is short arrays packed onto one line, not the indent
* The `effect-testing` skill says `ScriptedSpawner` needs `@effected/commands` as a devDependency, and that `forceKillAfter` runs on native time, not `TestClock`
* The `effected-packages` skill describes the new `github-actions`, `github-commands` and `runtimes` surfaces, including the `@effected/runtimes/distribution` subpath
* The construct indexes for `github-actions`, `github-commands` and `runtimes`, and the span indexes for `github-actions` and `runtimes`, are regenerated

## Bug Fixes

* The `upgrade` skill's `stale-edges.mjs` now finds a split in the repository's own closure: a current kit package whose regular-dependency range deduped down onto a tool's older copy is labelled and gets its own override line, and an older copy of a kit package is labelled as stale instead of asking for inspection
* The `upgrade` skill tells how to spot that split (`effect(duplicatePackage)` warnings while build and tests pass), and where to record a temporary override block in a repository whose formatter strips YAML comments. Refs #1653

## Maintenance

* Adds ten upgrade-ledger entries (0033 to 0042): the `OidcTokenError` union and the `ToolInstaller` reason and shape changes, the installer's on-disk behaviour, the narrower `checkout` variable set, the long-line cut in `ActionLogger.command`, kit dependents releasing together, the `PackageManagerInstaller` integrity changes, the `ActionCache` results and time bounds, and the new surfaces worth adopting
