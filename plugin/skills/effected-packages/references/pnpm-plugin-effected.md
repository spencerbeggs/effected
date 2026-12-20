# @effected/pnpm-plugin-effected

The kit's one **companion** package (a category, not a tier): published and installable, but not a library — there is no *application-facing* API to import. It is a pnpm **config dependency** that serves one pnpm catalog, `effected`: the Effect family and the whole kit at the versions the kit is built and tested against, and the build chain `effected package build` runs.

Its source exports one value from the published entrypoint — `catalogs` from `@effected/pnpm-plugin-effected`, the consumer catalog `effected` and its `effected:peers` twin, as a `ReadonlyMap` — plus `hooks` from an internal `src/pnpmfile.ts` module that carries no package.json export path (pnpm's config-dependency loader finds the built `pnpmfile.mjs` by convention). Both exist for pnpm's own tooling; nothing in a normal application dependency graph imports either.

## Install (pnpm 11+, config install — not a normal add)

```bash
pnpm add --config @effected/pnpm-plugin-effected
```

This writes a `configDependencies` entry into the workspace's `pnpm-workspace.yaml`. Installing it any other way does NOT activate its catalog or hooks.

The entry is a plain version (`"@effected/pnpm-plugin-effected": <version>`), the canonical form; pnpm still honours a `+sha512-…` suffix if one is present, but none is needed. A workspace that sets `minimumReleaseAge` lists `@effected/pnpm-plugin-effected` in `minimumReleaseAgeExclude`, so a fresh plugin release installs.

## What it ships

**One catalog, `effected`, with a `:peers` twin and an `:exact` twin**, and a pnpmfile. Write the plain catalog in `dependencies` and `devDependencies`, and the `:peers` twin in `peerDependencies`.

- **`catalog:effected`** — `effect`, every `@effect/*` package, `@effect/tsgo` and every published `@effected/*` package except the plugin itself, and the build chain. It is the catalog name a consumer writes for anything its code runs on or builds with, in `dependencies` and `devDependencies`.
  - **The Effect family is served at one exact version** (`4.<minor>.<patch>`), not a range. Every kit package peers on `effect`, and pnpm never applies an override to a peer edge, so your `catalog:effected` dependency is what fixes the `effect` the kit runs on. A new Effect patch or minor reaches a consumer only through a new plugin release. `@effect/tsgo` is exact the same way on its own `0.x` line.
  - **Kit packages carry their current release** as a caret, which on `0.x` pins the minor.
  - The exact version a repo builds against is its **lockfile's resolution**, not the catalog literal; re-pin a vendored Effect source tree whenever that resolution moves.
  - **The build chain and toolchain** are in it too: `tsdown`, `@tsdown/exe`, `rolldown`, `rolldown-plugin-dts`, `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc`, `@microsoft/tsdoc-config`, `typescript`, `@types/node`, `tsx`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `ink` and `@rsbuild/core`. A repository that builds with `effected package build` takes these from `catalog:effected`, not from `@savvy-web/pnpm-plugin-silk`'s `catalog:build`. There is no `catalog:effected:build` any more: write `catalog:effected` and `catalog:effected:peers`. No override is derived for them, and the pnpmfile allows a TypeScript 7.1 prerelease under `tsdown`, whose own `typescript` peer admits none.
- **`catalog:effected:peers`** — the same members with each range floored to its minor: `~4.<minor>.0` for the Effect family, `^0.<minor>.0` for a kit package. `pnpm pack` writes a `catalog:` specifier as the served catalog's value, so a peer spelled `catalog:effected` publishes an exact Effect version and pins every consumer to that patch. Spell every peer `catalog:effected:peers`. When a library needs a wider peer than the floor, write that range by hand.
- **There is no `catalog:effect`, `catalog:effect:peers`, `catalog:effected:build` or `catalog:effected:build:peers`**, so a manifest still naming one fails the install. A consumer's own entry in a catalog the plugin serves wins over the plugin's for the same package, and a local `catalogs.effected` block left by an earlier export keeps its old ranges until it is re-exported or deleted; a consumer's other catalogs are kept.
- **`@effected/pnpm-plugin-effected` is deliberately absent from its own catalog.** Catalogue it and every catalog rewrite bumps the plugin, which invalidates the catalog — a release loop with no termination condition.

The pnpmfile also applies, to every consumer:

- **A public hoist of `@effected/plugin`**, so the `effected` and `effected-mcp` bins resolve from any workspace package, not only the root.

- **Effect overrides scoped to the kit**, one per family member (`"@effected/*>effect:prod": "<version>"`, `"@effected/*>@effect/<name>:prod": "<version>"`), generated from the catalog so they move with it. They pin the kit's own regular edges on the Effect family and nothing else: an unrelated dependency that brings its own `effect` keeps it. When such a copy meets the kit at runtime, collapse it with your own `overrides` entry. `@effect/tsgo` gets no override. A consumer's own `overrides` are kept, and a consumer value for the same selector wins.
- **One peer rule:** `peerDependencyRules.allowedVersions` admits a TypeScript 7.1 prerelease under `tsdown` (`tsdown>typescript`).
- **Release-age exclusion:** `effect`, `@effect/*` and `@effect/tsgo-*` are exempt from `minimumReleaseAge`, so a pinned Effect release only hours old still installs.

## Usage (in a consuming workspace's package manifests)

Application:

```json
{
 "dependencies": {
  "effect": "catalog:effected",
  "@effect/platform-node": "catalog:effected",
  "@effected/workspaces": "catalog:effected"
 }
}
```

Library — the plain catalog for the dev copy, the `:peers` twin for the peer:

```json
{
 "devDependencies": { "effect": "catalog:effected", "@effected/workspaces": "catalog:effected" },
 "peerDependencies": { "effect": "catalog:effected:peers", "@effected/workspaces": "catalog:effected:peers" }
}
```

A package built with the kit takes its toolchain from the same catalog:

```json
{
 "devDependencies": {
  "@effected/plugin": "catalog:effected",
  "typescript": "catalog:effected",
  "@types/node": "catalog:effected"
 }
}
```

Upgrading is `pnpm update --config @effected/pnpm-plugin-effected` (restore the hashes again), then a fresh resolve; every `catalog:effected` specifier moves at once.

## Testing machinery

One suite, `__test__/catalog.test.ts`:

- **The `effected` declaration.** It reads the `PnpmConfigPlugin(...)` literal from its `effected.toml` plugin module (`lib/build/pnpm-config.plugin.ts`) the way the upgrade CLI does, without importing it, and asserts every publishable package except the plugin is a member.
- **The Effect family.** The `effect` and `tsgo` families are read off the literal; every member is exact at `effect`'s own version with a peer floored to its minor under `lock-minor`.
- **The overrides.** It imports the built `pnpmfile.mjs` and checks the served overrides are the owner-scoped family pins and nothing else, and that they merge with a consumer's own `overrides`, with a consumer value for the same selector winning.
- **The build chain.** `effected` holds exactly the build chain beside the family and the kit; no family covers a build-chain entry and no override targets one, and the only `allowedVersions` rule is `tsdown>typescript`.
- **The consumer's catalog.** The hook serves exactly `effected` (the Effect family pinned exactly, the kit and the build chain), its floored `effected:peers` twin and `effected:exact`, and keeps a consumer's own catalogs.

## Gotchas

- pnpm-only: config dependencies and catalogs have no npm or bun equivalent.
- It is a real public package, released with the kit. Its source manifest says `"private": true` like every package here; the bundler's `publishConfig` transform produces the publishable manifest.
- The catalog is a convenience rather than a necessity — optional, but shipped and supported.
