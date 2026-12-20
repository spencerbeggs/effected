---
"@effected/pnpm-plugin-effected": patch
---

## Bug Fixes

### The plugin no longer triggers pnpm's `peerDependencyRules` deprecation warning

The plugin served one `peerDependencyRules.allowedVersions` rule, `tsdown>typescript`, so a TypeScript 7.1 prerelease could sit under `tsdown`. pnpm now warns that `peerDependencyRules` is deprecated, and the warning reached every consumer of the plugin. The rule is gone and the plugin serves no `peerDependencyRules` at all. `tsdown`'s own `typescript` peer admits the stable release the catalog now holds. [#1633][#1633]

A repository that pins its own TypeScript 7.1 prerelease under `tsdown` sees `tsdown`'s peer warning again. Move it to a stable 7.1 release or declare the rule in your own pnpm settings.

## Maintenance

### The `effected` catalog moves the toolchain to stable TypeScript 7.1

- `typescript` `7.1.0-beta` -> `7.1.2`
- `@effect/tsgo` `0.74.1` -> `0.79.0` (peer `^0.74.0` -> `^0.79.0`)
- `tsdown` and `@tsdown/exe` `^0.23.7` -> `^0.23.11`
- `rolldown` `^1.3.4` -> `^1.5.1` (peer `^1.3.0` -> `^1.5.0`)
- `rolldown-plugin-dts` `^0.30.2` -> `^0.31.3` (peer `^0.30.0` -> `^0.31.0`), the line `tsdown` asks for itself
- `@microsoft/api-extractor` `^7.60.2` -> `^7.61.1` and `@microsoft/api-extractor-model` `^7.33.17` -> `^7.33.19`
- `tsx` `^4.23.15` -> `^4.23.16`, `@rsbuild/core` `^2.3.10`, `@types/node` `^26.6.12` and `@types/react` `^19.3.4`

A package that publishes with `catalog:effected:peers` carries the raised `rolldown`, `rolldown-plugin-dts`, `@effect/tsgo` and `typescript` peer ranges on its next release.

[#1633]: https://github.com/spencerbeggs/effected/issues/1633
