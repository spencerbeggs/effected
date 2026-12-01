---
"@effected/pnpm-plugin-effected": minor
---

## Breaking Changes

### The Effect family is locked, and its overrides pin only the kit

The plugin now builds on `rolldown-pnpm-config` 4.1. The Effect family (`effect` and every `@effect/*` package) is a locked family of exact versions, and the overrides the pnpmfile serves change shape.

* **No more graph-wide Effect pins.** The `effect@^4.0.0` and `@effect/<name>@^4.0.0` overrides are gone. In their place is one `@effected/*><member>` override per family member, which pins only the kit's own dependency edges. If another dependency brings its own copy of `effect`, that copy is no longer forced onto the catalog version, so pnpm may install it beside yours. The `@effect/tsgo` override is gone too.
* **The served family versions are exact.** `catalog:effected` names `effect`, every satellite and `@effect/tsgo` at one exact version (for example `effect: 4.1.7`). `catalog:effected:peers` still floors them to the minor (`~4.1.0`).
* **The Effect family no longer moves with a plugin patch.** A new Effect patch or minor arrives only in a plugin release that deliberately advances the family, never through the release PR's catalog sync.
* **The release-candidate overrides are removed.** The two `@effect/platform-node@4.0.0-rc.117>@effect/platform-node-shared` and `…rc.118…` pairings are no longer served. A tool still built on an Effect release candidate can pair its `@effect/platform-node` with a newer `@effect/platform-node-shared` again and crash at startup.

### The build chain moves into `effected`

The `effected:build` and `effected:build:peers` catalogs are gone. The build chain and toolchain they held (`tsdown`, `@tsdown/exe`, `rolldown`, `rolldown-plugin-dts`, `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc`, `@microsoft/tsdoc-config`, `typescript`, `@types/node`, `tsx`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `ink` and `@rsbuild/core`) are now served in `effected`, `effected:peers` and `effected:exact`, at the same versions. A manifest still naming `catalog:effected:build` fails the install.

* The package's `catalogs` export now holds only `effected` and `effected:peers`; the `effected:build` and `effected:build:peers` keys are removed.
* `peerDependencyRules.allowedVersions` serves only the `tsdown>typescript` rule.

### Migration

* Rewrite every `catalog:effected:build` specifier to `catalog:effected`, and every `catalog:effected:build:peers` to `catalog:effected:peers`, in every `package.json`. Do it after re-exporting the catalogs or updating the plugin, or the next install cannot resolve them.
* If your `pnpm-workspace.yaml` carries exported `effected:build` and `effected:build:peers` blocks, delete them by hand: a re-export keeps catalogs the plugin no longer serves.
* Update the plugin in `configDependencies` and reinstall. Check the lockfile for a second `effect` copy (`grep -c "^  effect@" pnpm-lock.yaml`).
* If a dependency's own `effect` copy meets the kit at runtime, collapse it with your own override, for example `overrides: { "effect@^4.0.0": "4.1.7" }` in `pnpm-workspace.yaml`.
* If you still run a tool built on an Effect release candidate, add its pairing back yourself: `"@effect/platform-node@4.0.0-rc.117>@effect/platform-node-shared": "4.0.0-rc.117"`.

## Dependencies

| Dependency           | Type          | Action  | From  | To    |
| :------------------- | :------------ | :------ | :---- | :---- |
| rolldown-pnpm-config | devDependency | updated | 3.2.1 | 4.1.0 |
