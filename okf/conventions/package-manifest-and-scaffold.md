---
type: Convention
title: Every package carries the same manifest shape and file set
description: A package that does no IO mirrors a sibling's file manifest and package.json shape byte-for-byte except for the fields that are load-bearing per-package.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
  - dx
sources:
  - id: semver-package-json
    resource: ../../packages/semver/package.json
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T18:52:35Z
x-okfit-integrity:
  generated:
    body: dcc5f5d5a714a1f0
---

# Every package carries the same manifest shape and file set

Copy a sibling package that does no IO and rename it rather than building a new
package from scratch. `packages/semver`, `packages/jsonc` and
`packages/yaml` are the canonical siblings to copy: their manifests and
supporting files are byte-identical except for the fields this convention
calls out as per-package.[^semver-package-json]

## File manifest

A package `packages/X` (npm name `@effected/X`) carries these files:

- `package.json` — see [the package.json shape](#packagejson-shape).
- `tsconfig.json` — `{ "$schema": "https://json.schemastore.org/tsconfig.json", "extends": ["@effected/plugin/tsconfig/ecma.json", "@effected/plugin/tsconfig/effect.json"] }`, identical across every package. The second preset is the Effect language service's rule profile; see [types:check is effect-tsgo tsc](../decisions/effect-language-service.md).
- `tsconfig.src.json` — `{ "$schema": "https://json.schemastore.org/tsconfig.json", "extends": ["./tsconfig.json", "../../lib/configs/tsconfig.src.json"] }`, identical across every package but `cli`. It is the program `types:check:src` reads: the package's own without `__test__`. `__test__/typecheck-gate.test.ts` fails on a package without it.
- `tsdoc.json` — copied verbatim from a sibling; the standard `supportForTags` allow-list, identical across packages.
- `effected.toml` — only when a package has something to say. Most have nothing: the root file sets the kit's build defaults, the bundler's own include the narrow `_base` suppression, and only three packages carry a file (`plugin`, `pnpm-plugin-effected` and the private `testing`).
- `LICENSE`, `CLAUDE.md`, `README.md` — copied or authored per-package; `CLAUDE.md` is where the package documents itself, and the root `CLAUDE.md` deliberately does not duplicate it.
- `src/index.ts` — the public entrypoint, re-exports only.
- `__test__/` — tests live here, never co-located in `src/`.

## package.json shape

Mirror a sibling's `package.json` and change only the package-specific
fields:

- `name` `@effected/X`, `version` `0.0.0` for a new package, `type` `module`, `sideEffects` `false` for libraries with no import-time side effect.
- `private: true` is deliberate: the bundler's `publishConfig`-driven transform produces the publishable manifest at build time. Never set `private: false` in source.
- `repository.directory` must be `packages/X` — easy to leave pointing at the copied sibling.
- `homepage` must be `https://github.com/effected-dev/effected/tree/main/packages/X#readme`. The `/tree/main/` segment is load-bearing: the shorter form without it 404s, because GitHub reads a bare `/packages/X` path as a repo route rather than a tree path.
- `exports`: `{ ".": "./src/index.ts", "./package.json": "./package.json" }` for a single-entrypoint package — see [a second published entrypoint](../decisions/second-published-entrypoint.md) for the two packages that add a subpath.
- `scripts`: `build` = `effected package build`, `types:check` = `effect-tsgo tsc --noEmit`, `types:check:src` = `effect-tsgo tsc --noEmit -p tsconfig.src.json`.[^semver-package-json] The build waits on the second, which reads no test ([one build target](../decisions/one-build-target-from-source-links.md#two-typechecks-and-the-build-waits-on-the-source-one)).
- `devDependencies`: `@effect/vitest` and `effect` at `catalog:effected`; `@types/node` and `typescript` at `catalog:effected` too. Do not add `@effect/tsgo`: it is the workspace root's devDependency, and its `effect-tsgo` bin reaches every package's scripts from there — see [types:check is effect-tsgo tsc](../decisions/effect-language-service.md).
- `peerDependencies`: `effect` at `catalog:effected:peers` — the peer declaration draws from the `effected:peers` catalog, whose floored range is distinct from the `catalog:effected` install range the `devDependencies` entry uses.
- Sibling `@effected/*` edges use `workspace:^`, whether dependencies or peers. The one exception is a `devDependency` that satisfies an auto-installed peer, which stays `workspace:*` because it is never published.
- `engines`: `node >=24.11.0`, matching every sibling and the root manifest.
- `publishConfig`: `{ access: "public", targets: { npm: true } }`.

## Cross-package build dependencies

There are none. A workspace `@effected/*` dependency links at the package root, and its `exports` name `./src/index.ts`, so a consumer imports the sibling's source with no build first. See [one build target](../decisions/one-build-target-from-source-links.md).

## Workspace wiring

Wiring is mostly automatic once the files exist:

- The `packages/*` glob in `pnpm-workspace.yaml` picks up the new package — no manual registration.
- `catalog:effected` and `catalog:effected:peers` live in `pnpm-workspace.yaml`, and the build chain is part of them: they supply `@types/node` and `typescript` too.
- **The `effected` catalog is not automatic.** A new publishable package must be added to the `effected` catalog literal in `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts` and to that package's `turbo.json` `build` `inputs` list. The plugin's catalog test asserts the catalog covers every package whose manifest has `publishConfig.access === "public"`, so skipping this turns a scaffold into a failing test suite.

[^semver-package-json]: `packages/semver/package.json` — a complete
    manifest matching every field described above.
