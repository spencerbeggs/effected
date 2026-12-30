---
type: Decision
title: "types:check is effect-tsgo tsc, with the compiler pair pinned by the catalog"
description: "Every package's types:check is effect-tsgo tsc --noEmit under the rule profile @effected/plugin/tsconfig/effect.json. @effected/plugin peers @effect/tsgo and pnpm-plugin-effected hoists it; the catalog serves it and typescript as an exact pair and a root test refuses a pair the release does not ship. No patch, no project references, no tsrs, and Biome stays."
status: stable
x-okfit-supersedes: tsc-not-tsgo.md
tags:
  - dx
  - deps
sources:
  - id: issue-1484
    resource: https://github.com/spencerbeggs/effected/issues/1484
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-02T00:00:00Z
  - id: catalog-plugin
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
  - id: plugin-manifest
    resource: ../../packages/plugin/package.json
  - id: compiler-test
    resource: ../../__test__/effect-tsgo-compiler.test.ts
  - id: profile
    resource: ../../packages/plugin/public/tsconfig/effect.json
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T22:38:03Z
verified:
  - by: human:spencer
    at: 2026-12-03T04:40:51Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-20T22:46:36Z
  - by: human:spencer
    at: 2026-12-30T16:14:23Z
x-okfit-integrity:
  generated:
    body: c75de62b94a12b9e
  verified:
    by: human:spencer
    at: 2026-12-30T16:14:23Z
    content: beff4b00095df52b
---

# types:check is effect-tsgo tsc, with the compiler pair pinned by the catalog

It replaces [the typechecker: tsc, not tsgo](tsc-not-tsgo.md).

## Context

Issue 1484 asked whether `@effect/tsgo`, tsrs and Oxlint belong in the kit, and whether the TypeScript 7.1 tsconfig setup is right.[^issue-1484] The numbers are in [the kit sweep](../measurements/effect-tsgo-kit-sweep.md).

One finding weighed against using `effect-tsgo tsc` as the typecheck: when the installed `typescript` is not a version the installed `@effect/tsgo` ships a build of, it runs TypeScript 7.0.2, prints nothing and exits as usual. The owner's answer is that the kit's canonical install does not leave that pair to chance: `pnpm-plugin-effected` serves both `typescript` and `@effect/tsgo` exactly and hoists them, so a consumer on the catalog has the pair the kit released.[^owner] The mismatch can then only be published by this repository, and this repository can test for it.

## Decision

1. **Every package's `types:check` is `effect-tsgo tsc --noEmit`,** and the build's typecheck gate is the same compiler under the same rule profile over the package's program without `__test__` (`types:check:src`, [one build target](one-build-target-from-source-links.md#two-typechecks-and-the-build-waits-on-the-source-one)). One run is the typecheck and the Effect check.
2. **The rules are a preset of their own,** `@effected/plugin/tsconfig/effect.json`, which every package's `tsconfig.json` extends after `ecma.json`.[^profile] It is not folded into `ecma.json`, because `plugins` replaces on `extends`. It turns `unstableApiUsage` and `experimentalApiUsage` off, since the kit is built on modules those rules flag; hides suggestions from `tsc`; lets a warning pass and an error fail; and in tests turns off the rules that restate a type error. Its override patterns are rooted (`/**/__test__/**`): an override resolves from the directory of the file that declares it, so a relative pattern in a preset matches no consumer file.
3. **`@effected/plugin` peers `@effect/tsgo`, and `pnpm-plugin-effected` hoists it** beside `typescript`, so `effect-tsgo` is at a consumer's workspace root.[^plugin-manifest][^catalog-plugin] No kit package lists it; the workspace root does.
4. **The pair moves together.** `__test__/effect-tsgo-compiler.test.ts` fails when `effect-tsgo tsc -v` does not name the installed `typescript`.[^compiler-test] A TypeScript advance therefore waits for an `@effect/tsgo` release that ships it. That is accepted: the alternative is a gate that changes compiler without a word.
5. **Nothing is patched.** The tools run through `effect-tsgo`, which starts the builds the package ships.
6. **`pnpm lint:effect` stays as the backlog view.** It counts findings by rule across the kit and exits 0; turbo hides a passing task's warnings, so this is where they are read.
7. **A plugin skill page documents the setup** and the language server (`effect-tsgo tsc --lsp --stdio`), naming no version, and an upgrade-ledger entry tells consumers to extend the profile and switch their typecheck in their next round. The entry does not tell them to change their language server: in a Claude Code session with silk enabled, silk's Biome server holds `.ts` and no second server for it is used, so the typecheck is the carrier until that is understood.
8. **The tsconfig layout stays:** no composite projects, no references, links to `src`.
9. **tsrs is not adopted.** It agreed with `tsc` on every diagnostic and is faster, but it is on a `7.1.0-beta.tsrsN` line. Look again when it has a stable release. As of 2026-12-20 tsrs has a stable 7.1.0 release and `@effect/tsgo` 0.79.0, the release the catalog now serves, supports it; the second look has not been taken, so tsrs is still not adopted.
10. **Biome stays, and no replacement is proposed to silk.** Oxlint is the fastest carrier for the Effect rules across a whole repository and is the route to take if one compiler run per package ever proves too slow.

## Alternatives rejected

- **Plain `tsc` as the gate, with the Effect rules as a separate report.** No coupling between TypeScript and `@effect/tsgo`, but two typechecks, and a report nobody is made to read. The catalog already removes the coupling's risk for a consumer.
- **`@effect/tsgo` as an opt-in devDependency.** A consumer would have to pick a release that ships their TypeScript, which is the mismatch the catalog exists to prevent.
- **`effect-tsgo patch`.** It rewrites files in `node_modules`, which upstream says not to do with a shared package store such as pnpm's. VS Code's integration depends on it, so VS Code shows no Effect findings in the kit.
- **The rules inside `ecma.json`.** All or nothing for a consumer with plugins of their own.
- **Project references and `tsc -b`.** They read a sibling's emitted declarations, which brings back the dev build the kit removed, to save part of a forced run that takes seconds.

## Consequences

- Every consumer of `@effected/plugin` installs a platform package of about 300 MB.
- A consumer who pins `typescript` or `@effect/tsgo` outside the catalog can land on the silent fallback. The skill page and the ledger entry tell them to check `effect-tsgo tsc -v`.
- `@effected/plugin`'s `typescript` peer range admits versions no `@effect/tsgo` release ships yet. The catalog decides what a consumer gets; the range only says what the bundler can run on.
- An Effect error fails a build. The kit's 19 were cleared when this landed, and its 143 warnings were then cleared or, where deliberate, silenced at the site with a reason.
- A consumer on Alpine or another musl system can use the `tsc` build and not the tsrs or Oxlint ones.
- Passing a plain literal where a kit function takes a Schema class of options (`Yaml.stringify(value, { indent: 2 })`) is a warning in a consumer's own code. The documented form is `Yaml.StringifyOptions.make({ indent: 2 })`.
- The launcher adds about 0.1 s to each package's typecheck.

[^issue-1484]: `issue 1484`
[^owner]: conversation with the repository owner, 2026-12-02
[^catalog-plugin]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^plugin-manifest]: `packages/plugin/package.json`
[^compiler-test]: `__test__/effect-tsgo-compiler.test.ts`
[^profile]: `packages/plugin/public/tsconfig/effect.json`
