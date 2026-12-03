---
type: Measurement
title: effect-tsgo over the kit reported 25,117 findings, 22,383 of them unstableApiUsage, and plain tsc checks all 56 packages in 11.5 seconds
description: "On 2026-12-02, @effect/tsgo 0.74.3 run over all 56 packages: plain tsc 11.5 s cold, effect-tsgo tsc 17.6 s, tsrs 11.4 s with identical diagnostics, Oxlint with the Effect rules 5.5 s in one process. The default rules report 25,117 findings (37 errors); a platform package unpacks to 284-357 MB; an unsupported installed TypeScript falls back to 7.0.2 with no message."
status: draft
stale_after: 2027-03-02T00:00:00Z
x-okfit-justifies:
  - ../decisions/effect-language-service.md
tags:
  - dx
  - performance
  - deps
sources:
  - id: tsgo-package
    resource: npm:@effect/tsgo@0.74.3
    last_modified: 2026-12-02T00:00:00Z
  - id: tsgo-readme
    resource: https://github.com/Effect-TS/tsgo#readme
  - id: ecma-preset
    resource: ../../packages/plugin/public/tsconfig/ecma.json
  - id: issue-1484
    resource: https://github.com/spencerbeggs/effected/issues/1484
generated:
  by: "okfit/claude-code"
  at: 2026-12-03T04:42:29Z
x-okfit-integrity:
  generated:
    body: fb6615cfe73d2c2a
---

# effect-tsgo over the kit reported 25,117 findings, 22,383 of them unstableApiUsage, and plain tsc checks all 56 packages in 11.5 seconds

## Inputs

`@effect/tsgo@0.74.3`, installed outside the repository and never patched into `node_modules`.[^tsgo-package] The kit at commit `d7da2b060` on Effect 4.2.0 and `typescript@7.1.0-beta`, 56 packages, on an Apple-silicon Mac; measured 2026-12-02 for issue 1484.[^issue-1484] Oxlint 1.96.0 with `oxlint-tsgolint` 7.0.2009; tsrs `7.1.0-beta.tsrs7`, the build the release runs when no tsrs is installed.

## Method

Each tool ran once per package, serially, in the package directory, against a temporary config that extends the package's `tsconfig.json` with `incremental: false` and, where a row says so, a `plugins` entry named `@effect/language-service`. Times are wall time summed over the 56 runs, so they include each process start. Findings were counted from the tools' text output by rule and severity. Oxlint ran once over `packages/` from outside the repository, so its ignore patterns did not apply and test fixtures were linted too. The turbo rows are `pnpm typecheck` as the repository runs it.

## Results

### Time

| Run | Wall time |
| --- | --- |
| `tsc --noEmit`, 56 packages serially, no build info | 11.5 s (two runs) |
| `effect-tsgo tsc --noEmit`, no plugin block | 16.6 s |
| `effect-tsgo tsc --noEmit`, plugin block, default rules | 17.6 s |
| `effect-tsgo tsrs --noEmit`, no plugin block | 11.4 s |
| `effect-tsgo tsrs --noEmit`, plugin block | 12.0 s |
| `effect-tsgo oxlint --type-aware`, Effect `recommended` preset, one process | 5.5 s |
| `effect-tsgo oxlint --type-aware`, Oxlint's default rules only | 3.3 s |
| `pnpm lint` (Biome, 2,934 files) | 0.9 s |
| `pnpm typecheck`, every task cached | 0.6 to 0.8 s |
| `pnpm typecheck --force`, build info warm | 8.5 s |

The `effect-tsgo` launcher is a Node script: ten `effect-tsgo tsc -v` runs took 1.4 s against 0.45 s for ten `tsc -v`, about 0.1 s more per process and about 5 s over 56 packages. That is the whole gap between `effect-tsgo tsc` and plain `tsc`; the Effect rules themselves added about 1 s.

### Findings under the default rules

| Severity | Count | Largest rules |
| --- | --- | --- |
| warning | 22,701 | `unstableApiUsage` 22,383, `multipleEffectProvide` 127, `schemaClassObjectLiteral` 116, `globalErrorInEffectFailure` 39, `experimentalApiUsage` 16, `unknownInEffectCatch` 14 |
| suggestion | 2,379 | `schemaClassMissingBrand` 902, `schemaNumber` 453, `unnecessaryFailYieldableError` 346, `preferTypedSchemaDecoder` 286 |
| error | 37 | `missingReturnYieldStar` 17, `missingEffectError` 7, `missingLayerContext` 5, `floatingEffect` 5, `missingEffectContext` 2, `classSelfMismatch` 1 |

55 of 56 packages exit non-zero, because warnings count toward the exit code by default. Of the `unstableApiUsage` findings 17,127 name `@effect/vitest`, and 2,429 are in `src/`; the rest name modules the kit is built on (`effect/FileSystem` 1,077, `effect/Path` 860, `effect/PlatformError` 384, `effect/process/ChildProcess` 241, `effect/cli/Command` 184).

Eighteen of the 37 errors are in tests, most on a line under `@ts-expect-error`: the Effect rule restates the type error the test expects, and the directive does not silence it. Seventeen are `missingReturnYieldStar` in `@effected/github`, on request calls typed as never succeeding. One is `classSelfMismatch` at `packages/jsonl/src/Journal.ts` line 200 and one is `floatingEffect` at `packages/commands/src/Run.ts` line 740, where `yield* handle.unref` discards the re-reference effect on purpose.

### Two draft profiles

| Profile | Errors | Warnings | Suggestions | Packages failing |
| --- | --- | --- | --- | --- |
| Default rules | 37 | 22,701 | 2,379 | 55 |
| `unstableApiUsage` and `experimentalApiUsage` off | 37 | 302 | 2,379 | 26 |
| The same, suggestions hidden from `tsc`, and in `__test__/**` the three `missing*` rules, `floatingEffect`, `multipleEffectProvide` and `globalErrorInEffectFailure` off | 19 | 143 | 0 | 15 |

An override's `include` resolves from the directory of the file that declares it. The same override applied when written in the package's own config as `__test__/**/*.ts` and matched nothing when an extended file outside the package declared it, as `__test__/**/*.ts`, `**/__test__/**/*.ts` or `${configDir}/__test__/**/*.ts`; the rooted `/**/__test__/**/*.ts` matched from there. With the shipped profile and rooted patterns the kit reports 19 errors and 143 warnings, the third row.

A profile in its own file, added through array `extends` after the package's `tsconfig.json`, applied: one package went from 249 findings to 42. Stock `tsc` reads a config carrying the plugin block and exits 0. `effect-tsgo diagnostics --project tsconfig.json --lspconfig '<json>'` produced the same 42 findings from a `tsconfig.json` with no plugin block, as JSON, text or GitHub Actions annotations; with no plugin block and no `--lspconfig` it reports nothing.

### Version coupling

| Installed `typescript` | `effect-tsgo tsc -v` |
| --- | --- |
| `7.1.0-beta` | `7.1.0-beta+effect-tsgo.0.74.3` |
| `7.1.1-rc`, `7.1.0`, `7.2.0` (a stub manifest each) | `7.0.2+effect-tsgo.0.74.3` |
| none | `7.0.2+effect-tsgo.0.74.3` |

The fallback prints nothing and exits 0. It runs 7.0.2, older than the kit's floor, not the newest build the release ships. The release supports TypeScript `7.0.2`, `7.1.0-beta` and one `7.1.0-dev` nightly.[^tsgo-readme] The package published five versions between 2026-11-23 and 2026-12-02.

### Install cost

| Platform package | Unpacked size |
| --- | --- |
| `@effect/tsgo-linux-x64` | 357 MB |
| `@effect/tsgo-linux-arm64` | 357 MB |
| `@effect/tsgo-win32-x64` | 305 MB |
| `@effect/tsgo-darwin-arm64` | 284 MB |

Each holds 704 files: the compiler for every supported TypeScript version with its library files, three tsrs builds, four Oxlint bindings and two `tsgolint` builds. The platform packages declare `os` and `cpu` and no `libc`, so on a musl system the Linux package installs and its tsrs and Oxlint builds, which upstream says do not support musl, are present and unusable.[^tsgo-readme] The kit's CI runs on `ubuntu-latest` and `node:24`, and its devcontainer on `devcontainers/base:ubuntu`: all glibc.

### tsrs and Oxlint

tsrs and `tsc` agreed: no TypeScript diagnostics from either, and the same count for every Effect rule. Oxlint's `recommended` Effect preset reported 25,229 findings over `packages/` with fixtures included, the same set as the `tsc` plugin. Oxlint's own default rules with type information reported about 400 warnings, led by `typescript/no-misused-spread` 130, `typescript/unbound-method` 59, `typescript/no-base-to-string` 58 and `eslint/no-control-regex` 28. Oxlint lists a rule for each Biome rule the repository names (`import/extensions`, `typescript/consistent-type-imports`, `unicorn/prefer-node-protocol`, `eslint/no-unused-vars`, `import/no-cycle`, `eslint/sort-imports`); whether each matches Biome's behaviour was not tested, and Oxlint is not a formatter.

### What a package's typecheck reads

Summed over the 56 programs, by file size: 24.7 MB of the package's own source, 86.3 MB of sibling packages' source reached through workspace links, and 715.6 MB of dependencies' declarations.[^ecma-preset] Eight packages read no sibling source; for `bun`, `plugin`, `mcp`, `cli`, `kit`, `lsp`, `sbom` and `engine` siblings are over 90% of the non-dependency source.

## After adoption

With `types:check` switched to `effect-tsgo tsc --noEmit` in all 56 packages, a warning passing and an error failing, `pnpm typecheck --force` took 13.9 s and passed. The 19 errors were cleared first: 16 `missingReturnYieldStar` by typing a bodiless GitHub response as `void` where upstream's route types say `never`, and three at their sites. That left 143 warnings, which were then worked through. 116 were `schemaClassObjectLiteral`: a plain object literal where the type is a Schema class, nearly all of them options passed in tests; each now goes through the class's `make`, which is the form the kit's documentation already teaches. Of the other 27, ten were rewritten with no change in behaviour (an `Effect.fn` called on the spot, a `try` that only died, a chained `provide`), eleven are deliberate and carry a directive with its reason, and six were a global `Error` in a failure channel: `bundler` and `config-file` each gained a tagged error (`TsconfigResolveError`, `ConfigVersionError`), and `cli-kit`'s Ink loader, which always died, now dies without a typed channel in between. Three test fixtures that must stay plain objects carry a directive too. The kit reports no warning.

## What it rules in or out

- The typecheck is not a bottleneck. Every package checks cold in 11.5 s serially and the turbo cache returns an unchanged run in under a second, so project references could save a few seconds of a forced run at most. Composite projects and `tsc -b` were not built or timed.
- Sibling source is 78% of the non-dependency source the programs read, but dependencies' declarations are 87% of everything read; references would not touch that part.
- The silent fallback means `effect-tsgo tsc` is a safe gate only where something pins the pair. The catalog does, and a root test now refuses a pair the release does not ship.
- The default rules are unusable on the kit as shipped; with the two stability rules off the remaining 2,718 findings are a backlog a person can read.
- tsrs is about twice as fast as `tsc` once the launcher's start is subtracted, and correct on this code. Its version line is a beta of a beta, three builds in one release.
- The declaration path was not run. The bundler names its own `typescript` module to `rolldown-plugin-dts` and never starts the `tsc` binary, and nothing here patches `node_modules`, so no measurement was needed to see that it is untouched.
- The language server started and answered over stdio (`effect-tsgo tsc --lsp --stdio`); no editor was pointed at it.

[^tsgo-package]: `npm:@effect/tsgo@0.74.3`
[^tsgo-readme]: <https://github.com/Effect-TS/tsgo#readme>
[^ecma-preset]: `packages/plugin/public/tsconfig/ecma.json`
[^issue-1484]: `issue 1484`
