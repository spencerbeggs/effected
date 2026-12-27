# @effected/pnpm-plugin-effected

The kit's **companion** package: published and installable, but **not a library** — it exposes no API, so nothing can import it and it has **no tier**. Companion is a *category, not a fourth tier* ([the companion-package glossary entry](../../okf/glossary/companion-package.md)).

**Do not call it "repo infrastructure"** — that reads as internal-only tooling and twice produced errors claiming it does not publish. It **is public and published to npm**, released alongside the rest of the kit. **Do not infer from `"private": true` that it will not publish**; every source manifest here is private and the bundler's `publishConfig` transform emits the publishable one at build time.

It replaces `@effected/pnpm-plugin-effect` and continues that package's version line; the old name gets no further release. It needs its own npm trusted publisher before its first release.

**For full design rationale:**
→ `@./okf/modules/pnpm-plugin-effected.md`

Load when changing catalog strategy, advancing the Effect pin, or debugging workspace peer resolution.

## What it is

A pnpm **config dependency**, built with `rolldown-pnpm-config`. All catalog configuration lives in `lib/build/pnpm-config.plugin.ts`, where `PnpmConfigPlugin` declares each catalogued package as `{ dependency, peer: { value, strategy }, source? }` (rolldown-pnpm-config 4.x; the old `range`, entry-level `strategy` and `source: "registry"` fail the build). Source is two small files over the virtual modules:

- `src/pnpmfile.ts` re-exports the generated `updateConfig` unchanged; it serves every declared catalog, the `:peers` twins included.
- `src/index.ts` exports the declared `effected` catalog as `catalogs`.

## What consumers see: one catalog, its peers twin, and `effected:exact`

A consumer sees **`effected`** (the Effect family, every publishable `@effected/*` package but this one, and the build chain and toolchain) with its `:peers` twin, plus **`effected:exact`**: the `effected` catalog with every operator stripped, which `rolldown-pnpm-config` derives from `exact: true` on the declaration. A tool package writes `catalog:effected:exact` to pin the kit exactly (the carrier closure, `plugin/skills/effect-cli-and-mcp/references/design-patterns/carrier-closure.md`); libraries never do. The variant agrees with the exact family versions by construction, derives no override, and moves with every catalog rewrite, so `upgrade` never reports it. The build chain includes `ink`, the CLI layer's renderer, beside React, and rides along in `effected:exact` with its operators stripped; nothing reads it there. Dependencies write `catalog:effected`; peers write `catalog:effected:peers`, the same split this repo's manifests use. The generated merge lets a consumer's own entries win. The twins were once hidden; that made consumers spell peers `catalog:effected`, which packs the family's exact version. `__test__/catalog.test.ts` pins this against the built `dist/prod/npm/pkg/pnpmfile.mjs`. Why → `@./okf/decisions/consumer-catalog-fold.md`, `@./okf/decisions/one-declared-effected-catalog.md`, `@./okf/decisions/build-chain-catalog-fold.md`.

**The served `effected` catalog names each Effect-family member at its exact literal version** (`effect: 4.<minor>.<patch>`): the literal is exact, so there is no freeze step. That consumer `catalog:effected` value is the only lock on the `effect` the kit runs against, because pnpm never applies an override to a peer edge and every kit package peers `effect`. A consumer's own local `catalogs.effected` block still wins. Why → `@./okf/decisions/effect-family-lock.md`.

**`pnpm pack` writes a `catalog:` specifier as the served catalog's value**, so a consumer peer written as `catalog:effected` publishes the exact Effect-family pin and a peer written as `catalog:effected:peers` publishes the floored `~4.<minor>.0`. Do not try to rewrite peers in a hook; the peers twin is the answer.

## What it declares: one catalog, three groups

`lib/build/pnpm-config.plugin.ts` **declares** one catalog, `effected`, with a `:peers` twin: the Effect family first, then the kit, then the build chain. **Do not split it again, and never widen the families**: the Effect family is locked and nothing else is, and the `families` block's `members` / `exclude` globs are what draw that line (see Overrides). `__test__/catalog.test.ts` asserts the catalog holds nothing but the family, the kit and the build chain, that no family covers a build-chain entry, and that no override ever targets an `@effected/*` or build-chain package.

This repository does not run the hook on itself. `pnpm:export` writes `effected` and `effected:peers` into the root `pnpm-workspace.yaml`, so this repo's manifests use the consumer's names, `catalog:effected` (dev) and `catalog:effected:peers` (peer), the build chain included, and the kit's published `effect` peer stays floored. **`pnpm:export` keeps catalogs the plugin no longer declares**: delete a removed one from `pnpm-workspace.yaml` by hand → `@./okf/gotchas/export-keeps-removed-catalogs.md`.

**Every `effect`-family entry is EXACT: `dependency: "4.<minor>.<patch>"` at `effect`'s own version, `peer: { value: "~4.<minor>.0", strategy: "lock-minor" }`.** They form the `effect` family (`members: ["effect", "@effect/*"]`, `exclude: ["@effect/tsgo"]`, `owners: ["@effected/*"]`); `@effect/tsgo` is exact on its own 0.x line (`peer: "^0.<minor>.0"`) in a one-member `tsgo` family with no owners. **A family member moves only through `upgrade --family effect` (or `--family tsgo`), the user's `pnpm:up`; never hand-write a range on one.** A range fails the build, and a moving family is how the unattended sync once took Effect 4.1.0 under a kit built on 4.0.7, which died at import (`does not provide an export named 'Crypto'`). `__test__/catalog.test.ts` reads the families off the literal and requires every member exact at `effect`'s version with the floored peer. Why → `@./okf/decisions/effect-family-lock.md`, `@./okf/incidents/catalog-crossed-effect-minor.md`. Every Effect move, patch or minor, arrives only through `okf/runbooks/advance-the-effect-pin.md`.

The kit half: object form, `strategy: "lock-minor"`, `source: "workspace"`, each package at its **next release** version. The `sync` block's `members.scope: "@effected/*"` counts only `@effected/*` names as membership, discovered under `packages/*`. Four properties are load-bearing ([reasoning](../../okf/models/effected-catalog-literal.md)):

- **`@effected/pnpm-plugin-effected` is deliberately absent from its own catalog, and must stay absent.** Catalogue it and every rewrite bumps the plugin, invalidating the catalog and writing another changeset — a release loop with no termination condition. `__test__/catalog.test.ts` pins it; [its Decision](../../okf/decisions/plugin-never-in-its-own-catalog.md).
- **Publishability is `publishConfig.access === "public"`, never `private === false`.** A membership check written against `private` classifies the whole kit as unpublishable and silently emits an empty catalog.
- **The literal must stay inline at the `PnpmConfigPlugin(...)` call site** — the `upgrade` CLI finds it by statically walking that call argument; hoisting it into an exported `const` makes it invisible to the rewriter.
- **`lock-minor` floors peer patches**, so a first sync normalizing `^0.11.1` down to `^0.11.0` is correct, not drift.

The build-chain group: npm entries in no family, each with a `peer: { value, strategy }` (`lock` or `lock-minor`). `upgrade` moves them through the user-run `pnpm:up`; the sync never does, and no override is generated for them. The `sync` block declares no `local` gate: the `sync --local` default skips `effected` and its `:peers` and `:exact` twins, which lag the yaml by design, and no other catalog is served. Why → `@./okf/decisions/build-chain-catalog-fold.md`.

The Effect **v3** interop catalogs (`effect3` / `effect3:peers`) and the camelCase `effectPeers` alias are retired. Do not reintroduce them.

## Overrides

The `effect` family's `owners: ["@effected/*"]` generates one `"@effected/*><member>:prod": "<version>"` override per member: it pins the kit's own regular edges on the family, and **nothing graph-wide**, so an unrelated package's own `effect` copy is left alone. The `tsgo` family has no owners and generates none. The globs are `*`-does-not-cross-`/`, so no `@effected/*` entry joins a family; a member glob that matches nothing fails the build. Never hand-write them; they move with the family. **The plugin authors no `overrides`**: the two release-candidate `platform-node-shared` entries were removed, and `__test__/catalog.test.ts` asserts the served overrides are the owner-scoped family pins and nothing else. Why → `@./okf/decisions/effect-family-lock.md`.

**`allowedVersionsFromCatalogs` is removed; do not restore it.** The locked family serves every satellite at `effect`'s own version, which is what its derived rules accepted. The plugin declares no `peerDependencyRules` at all: the one authored rule, `tsdown>typescript`, was deleted when the catalog reached stable TypeScript 7.1, which tsdown's own peer admits, and the test asserts that no rule is served and the source names none. There is no generator script and no checked-in table; do not restore `allowed-versions.gen.ts` or its test.

## Two script classes — do not merge them

**User-run only. Agents must not invoke these**; they rewrite this package's `lib/build/pnpm-config.plugin.ts` and the root `pnpm-workspace.yaml`, which moves every resolved version on the next install. Surface the command and let the user run it:

- `pnpm pnpm:up` → `rolldown-pnpm-config upgrade lib/build/pnpm-config.plugin.ts`, interactively; `pnpm pnpm:up --yes --family effect` moves the Effect family to its newest `4.x` (a new minor included), and a patch-only move is a version picked in the table.
- `pnpm pnpm:preview` → print the generated catalogs without writing.
- `pnpm pnpm:export` → write the catalogs and the family overrides into the root `pnpm-workspace.yaml`, and surface drift.

**Agents may run** the root `pnpm catalog:check` (read-only gate) and `pnpm catalog:sync`, both `rolldown-pnpm-config sync` over this config's `sync` block (aliased through this package's own `catalog:*` scripts, since the bin is this package's devDependency). The sync rewrites only this package's `lib/build/pnpm-config.plugin.ts`, the running-list changeset, the derived breaking-floor changesets and a gitignored commit-message file. It moves only `source: "workspace"` entries, the kit: the Effect family is locked and never moves on the release PR, and the build chain moves only through `pnpm:up`. The Savvy Web bot syncs when it builds the changesets release PR; no workflow here does. The offline pre-push gate is `sync --local`; never pass `--local` through `catalog:check` (exit 64). Mechanics → `@./okf/interfaces/catalog-sync-cli.md` — Load when: touching the sync scripts or the catalog literal.

**Builds must never write the catalog** — an earlier seam rewrote it from the build's freeze path, making every local and CI build mutate the repo.

## Peer discipline this package exists to hold

Root `pnpm-workspace.yaml` sets exactly one resolver-relevant key: `autoInstallPeers: true`. There is no `dedupeDirectDeps` key, no `dedupePeerDependents` key and no `.npmrc` in this repo. Do not reintroduce any of them. **`okf/gotchas/expected-peers-check-occupant.md` is the authority on the live expected `pnpm peers check` state.**

**This package declares no `effect` and no `@effect/vitest` devDependency, and that absence is deliberate.** It ships and tests no `effect`-importing code — `catalog.test.ts` is plain vitest over the file system and the built pnpmfile. An `effect` devDependency here once steered the resolver; once `rolldown-pnpm-config` carried its own `effect`, the steering leaked the importer's newer `effect` into the tool's published `@effected/*` peers and crashed `pnpm:up` / `pnpm:export` / `catalog:check` at import. Do not reintroduce it.

## Hazards

- **After renaming this package (or any workspace package), the next `pnpm run` installs first** → `okf/gotchas/verify-deps-before-run.md`.
- **Always check the lockfile diff after an install** — a plain install once stripped turbo / biome / tsgo platform binaries from it.
- Never set `"private": false` — the build's `publishConfig` transform produces the publishable manifest.
- Never write to `.repos/effect` (read-only vendored Effect source).
