---
type: Decision
title: The kit has one build target, and workspace links point at package roots
description: "dist/dev disappears: every workspace link resolves to a package root whose exports already name ./src/index.ts, so no sibling is built for typecheck or test, while dist/prod/<group>/{pkg,meta}, targets.json and issues.json stay byte-stable because silk-release-action hardcodes dist/prod. No source exports condition is added."
status: stable
tags:
  - architecture
  - dx
  - release
sources:
  - id: spec
    resource: ../../docs/superpowers/specs/2026-11-06-bundler-research.md
    title: "The bundler research report and the owner's rulings"
  - id: plan
    resource: ../../docs/superpowers/plans/2026-11-06-bundler-branch.md
    title: "Decisions this plan takes, items 1 and 3"
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T00:17:15Z
x-okfit-integrity:
  generated:
    body: '54e4572256833024'
  verified:
    by: human:spencer
    at: 2026-12-28T16:40:22Z
    content: 03c40579b5c878fb
verified:
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-28T16:40:22Z
---

# The kit has one build target, and workspace links point at package roots

## Context

The pipeline had two targets running the same passes, and the dev target existed for one reason: pnpm linking. `publishConfig.directory: dist/dev/pkg` with `linkDirectory: true` made every sibling link resolve to built output, which is why every package carried a `prepare` build, why `types:check` depended on `^build:dev`, why the vitest setup built before tests, and why an unbuilt sibling was a dangling symlink.[^spec]

## Decision

- **One target.** There is no `dist/dev`. With no `publishConfig.directory` and no `linkDirectory`, every workspace link points at the package root, which is all the dev build ever did.
- **Source manifests keep `"exports": { ".": "./src/index.ts" }`** as they do today. tsgo, vitest, rolldown and API Extractor's bundled TypeScript 6 resolve a `.ts` export target natively, so none of them needs a setting.[^plan]
- **[`dist/prod/<group>/{pkg,meta}`, `dist/prod/targets.json` and `dist/prod/issues.json`](../interfaces/build-artifacts.md) stayed byte-stable through the switch.** At the switch the kit's own releases ran through `silk-release-action`, which hardcodes `dist/prod`, and tsdoctor reads the meta directory.
- **Turbo `build` depends on a typecheck (`types:check:src`, below) and not on `^build`**, so the kit builds in parallel. The spike took this path for the declaration pass: it held from source at 1.03 times the `dist/dev` time, and API Extractor held for cli-kit under `ci: true` and was byte-identical across the kit under `ci: false`, so neither showed a need for the `paths` fallback or `^build`. The numbers and their limits are in [the module's spike section](../modules/bundler.md#source-sibling-spike).[^plan] **The one exception is a consumer that inlines a sibling's types:** tsgo cannot declare a sibling's source, so `bundledPackages` naming one reads the sibling's built declarations through a `paths` map, and that package's own `turbo.json` adds `dependsOn: ["^build"]`. No kit package does this, and the build names the sibling when its declarations are absent.

**The typecheck a build waits on depends on its dependencies' own.** Linked source means a package's typecheck reads its siblings' files, but turbo hashes only a task's own package. Without the chain, a sibling's signature change replays a cached pass, and `build` inherits the gap through its own dependency. The chain moves each task's hash with every sibling it depends on, and it builds nothing, so `build` still needs no `^build`.

## Two typechecks, and the build waits on the source one

The gate was first the whole `types:check`, sources and tests, chained over `^types:check`. A type error in one package's test file then failed the build of every package that depends on it, though no build reads a test. The gate is now split:

- **`types:check:src`** is `effect-tsgo tsc --noEmit -p tsconfig.src.json`: the package's program without `__test__`, which is what it ships and what its build reads (`src`, `lib` and the root config files). `build` depends on it, and it depends on `^types:check:src`, so it is the task that carries the chain above. Each package's `tsconfig.src.json` extends its own `tsconfig.json` and then `lib/configs/tsconfig.src.json`, which replaces the excludes and names a build info file of its own (`dist/.tsbuildinfo.src`), so the two typechecks never overwrite each other's incremental state.
- **`types:check`** is unchanged: the whole program under the same compiler and rules. `pnpm typecheck` runs it, and the commit hook runs it for the packages that own a staged TypeScript file; no CI job runs it (read from the run logs of 2026-12-27). It depends on its own `types:check:src` and on `^types:check:src`.

**The full typecheck depends on the source task of its dependencies, not on their full typecheck.** It reads their sources through the links and never their tests, so the source task's hash is exactly what it must move with. Depending on `^types:check` would be correct too, and looser: a sibling's test edit would miss this package's cache, and a sibling's broken test would stop this package's typecheck from running. The edge onto its own `types:check:src` reports a source error once, from the source task, where two independent tasks would print it twice.

**Neither `build` nor `types:check:src` hashes `__test__`.** Both name `!__test__/**` in their inputs, so a test edit moves no build's hash, in the package or in a dependent. Both hash `lib/configs/tsconfig.src.json`, and both typechecks hash the presets under `packages/plugin/public/tsconfig`.

**The cost is a second typecheck of the sources in a run that asks for the full one.** `pnpm typecheck` over the whole workspace is 113 tasks where it was 57, and about 14 s cold where the 57 take about 7 s, measured on one machine on 2026-12-05. A tests-only program would not save it: a typecheck of a test checks every source file the test imports, and the source program alone costs about 85 to 90 percent of the full one (0.50 s of 0.57 s for `semver`, 0.70 s of 0.82 s for `git`). A build's own graph is the same size as before, 56 gate tasks.

**Every package's source config is the same file.** `__test__/typecheck-gate.test.ts` holds each `tsconfig.src.json` to the standard two-line `extends` and pins the task graph above. The source program is stricter than the full one in one way: a type a package's exports infer must be nameable through what its sources import, where the full program can also name it through a test's import. `cli` found this: its commands inferred `@effected/jsonl` and `@effected/schemastore` errors that only its tests imported (TS2883), and its published `makeRootCommand` was `any`. Its commands are now annotated, naming those errors through `@effected/engine`, which re-exports them as types.

## Alternatives rejected

- **A `source` exports condition.** The probe showed a custom condition lets raw Node run a sibling's source, and that tsgo and vitest honour it once configured.[^spec] The owner first ruled the name would be `source` or `development`. The condition still does not earn its place: the kit's source imports its own files as `./x.js`, which Node's type stripping does not rewrite, so raw Node cannot run the kit's source either way. It would add dist paths to 47 manifests and a conditions setting to four tools, for no consumer.[^plan]
- **Keeping the dev target beside prod.** That keeps every cost above, and in-workspace resolution would keep hiding what a consumer sees. The packed-install e2e is where consumer behaviour is proven.
- **Collapsing to `dist/<group>` in the same switch.** The owner floated it and it remains the likely end state, but it moves a path three external readers depend on. It is a follow-up sequenced with `silk-release-action`.

## Related

- [The bundler bootstraps from source](bundler-bootstraps-from-source.md) depends on these links.
- [`@effected/bundler`](../modules/bundler.md) emits the outputs this Decision holds stable.
- [The workspace module](../modules/workspace.md) and [build through turbo](../conventions/build-through-turbo-only.md) describe the pipeline this leaves.

[^spec]: `docs/superpowers/specs/2026-11-06-bundler-research.md`, sections 2, 4, 5 and 12.
[^plan]: `docs/superpowers/plans/2026-11-06-bundler-branch.md`, the section "Decisions this plan takes".
