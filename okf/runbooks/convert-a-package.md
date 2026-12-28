---
type: Runbook
title: Convert a package to one namespace per module
description: The ordered procedure for moving one packages/X library to the module shape, from the surface test through the manifest flip, the generated indexes, the budgets, the upgrade-ledger entry and the built-package tests.
status: stable
tags:
  - architecture
  - dx
sources:
  - id: module-shape
    resource: ../conventions/module-shape.md
  - id: pilot
    resource: ../measurements/files-pilot-conversion.md
  - id: built-package-test
    resource: ../../packages/files/__test__/integration/built-package.int.test.ts
  - id: test-builds
    resource: ../../lib/scripts/test-builds.ts
  - id: budget-schema
    resource: ../../lib/scripts/bundle-budgets.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T23:07:34Z
x-okfit-integrity:
  generated:
    body: 9c21b27c6deca377
---

# Convert a package to one namespace per module

## Trigger

A package is next in a conversion wave. It follows [the module shape](../conventions/module-shape.md) and [the naming ruleset](../conventions/naming-ruleset.md) once its manifest declares `"./*"`.[^module-shape]

## Steps

Run every command from the repository root. `<pkg>` is the directory name under `packages/`. A conversion writes no changeset: the migration's changesets are written once, at the end of the whole migration. Every step leaves the package compiling and its tests passing.

1. Read `packages/<pkg>/CLAUDE.md` and `okf/modules/<pkg>.md`. List the package's modules, its part files (`<Concept>Error.ts` and `<Concept>Result.ts`), its special entries, the modules that reach an optional peer or a heavy dependency, and its kit importers. Find importers with `git grep -nE '"@effected/<pkg>("|/)' -- packages plugin/skills`, and also grep dependents' tests for the specifier as a string: a test that asserts an import graph names it and is not an import. Expected: a list of files; nothing is edited.

2. Convert the modules that break no kit importer, leaving the manifest alone. A call such as `X.member(...)` survives when the index line for `X` becomes `export * as X`, so such a module is one whose flat types and errors no other package imports. For each:

   - In `packages/<pkg>/__test__/surface.test.ts`, deep-equal the sorted `Object.keys` of the module, run `pnpm vitest run packages/<pkg>/__test__/surface.test.ts` and see it fail on today's keys.
   - Turn each static into an export declared under its public name, with its annotation and TSDoc, and delete the static-only class. Keep every span name.
   - In the same edit, change the module's lines in `src/index.ts` to one `export * as X from "./X.js"` with a doc comment, and rename its types by the ruleset. The old `export { X } from "./X.js"` no longer compiles.
   - Rename its keys in `plugin/scripts/construct-annotations.json` to `<Module>.<name>`, types included. Without the key rename and the doc comment, `constructs:check` fails.

   Run `pnpm vitest run packages/<pkg>/` and `pnpm turbo run types:check --filter "...@effected/<pkg>"`, then commit. Expected: every test passes and no dependent has a type error. A package with no such module goes straight to step 3.

3. Convert the rest of the package in one change and one commit: every remaining module, the manifest, the index and every kit importer. First extend the surface test with the remaining modules' keys, the index's keys, and an error that is one class whichever way it is reached, and see it fail. Then:

   - Convert the remaining modules as in step 2. Where a function in `internal/` has the public function's name, import it under an alias and assign it to an annotated `export const`, or the const refers to itself.
   - Move each part that `internal/` constructs under `src/internal/` and re-export it by name from its concept's module; the root gate `__test__/module-re-exports.test.ts` holds the rule. A re-export creates no local binding, so a module that uses a re-exported type in its own signatures imports it as well. Write TSDoc links in parts as `{@link <Module>.<Type>.<member>}`; the build resolves them.
   - For a special entry (`./node`, `./bun`, `./testing`), put each of its modules in `src/<entry>/<Module>.ts` and make `src/<entry>.ts` list them with `export * as` lines and nothing else. Nothing in `src/` or `src/internal/` imports the entry file or anything behind it. Follow [Special entries](../conventions/module-shape.md#special-entries) for the names, the `Node` and `Bun` prefixes and `./bun`'s parity with `./node`.
   - Leave a subpath-only module out of `src/index.ts`: one that reaches an optional peer or a heavy dependency, a guarded lazy `import()` included. Nothing the index lists may reach it, and its importers use the subpath. See [The index and the exports map](../conventions/module-shape.md#the-index-and-the-exports-map).
   - Flip the manifest (`".": "./src/index.ts"`, `"./*": "./src/*.ts"`, `"./internal/*": null`, one explicit key for each special entry) and rewrite `src/index.ts` as `export * as X` lines only.
   - Update every kit importer. Kit source imports a converted sibling by module subpath: `import * as X from "@effected/<pkg>/<Module>"`. Update a test that names the specifier as a string. Look at every exact-match reach check that names the package: an engine imported by module subpath is invisible to a list that matches the package name exactly, so such a list needs prefix matching.

   Run `pnpm vitest run packages/<pkg>/`, the dependents' tests, `pnpm turbo run types:check --filter "...@effected/<pkg>"`, `pnpm lint:effect <pkg> <dependents>` and `pnpm vitest run --project effected`. Expected: all pass and the `module-index` line counts one more converted package.

4. Regenerate what is derived from the package and update the prose. Run `pnpm build --filter @effected/<pkg>`, then `pnpm constructs:generate --only <pkg>`, `node plugin/scripts/generate-constructs.mts check --only <pkg> --require-intent` and `pnpm spans:generate && pnpm spans:check`. Expected: no span name is added or removed. Update the package's README, `CLAUDE.md`, `okf/modules/<pkg>.md` and skill page to the new names, stating that an esbuild consumer imports the module subpath to drop unused members. Re-derive skill anchors with `node plugin/scripts/rederive-anchors.mjs` (a report first, then `--write`). Run `pnpm build --filter @effected/ai-plugins`, then `pnpm --filter @effected/ai-plugins exec pluginfinity build --check`. Commit a skill page and the rebuilt `plugin/builds` together: the commit hook refuses a staged skill page without rebuilt builds.

   In a git worktree the bats skill-anchor tests cannot run, because `.repos/effect` is not there. Make a directory, outside the worktree, holding a symlink to each top-level entry of the worktree plus `.repos` linked to the main checkout's `.repos`. Link `.repos` only once, create nothing under `.repos/`, and run `node plugin/__test__/helpers/skill-anchors.mjs --repo <that directory> --skills <worktree>/plugin/skills --manifest <worktree>/plugin/__test__/helpers/skill-anchors.json`. Expected: `0 failures`. `rederive-anchors.mjs` takes the same three options.

5. Set the budgets. In `lib/configs/bundle-budgets.json` add two entries for a member a consumer is likely to import alone, one at the root and one at its subpath. Every key but `absent` is required and no other key is accepted:[^budget-schema]

   ```json
   {
     "package": "@effected/<pkg>",
     "entry": "./<Module>",
     "member": "<name>",
     "marker": "effected.<pkg>.<Module>.<name>",
     "absent": {
       "rolldown": ["effected.<pkg>.<Module>.<unused>"],
       "esbuild": ["effected.<pkg>.<Module>.<unused>"]
     },
     "rolldown": 0,
     "esbuild": 0
   }
   ```

   The root entry has `"entry": "."` and `"member": "<Module>.<name>"`. `marker` is a string literal of the member's own code, and each `absent` string is one from code the member does not use. List `absent` per bundler: `rolldown` alone on the root entry, both on the subpath entry, because esbuild keeps every member of a namespace reached through an index ([the measurement](../measurements/files-pilot-conversion.md)).[^pilot] Start both sizes at 0 and run `pnpm bundle:budgets --write`, then `EFFECTED_TEST_TIER=e2e pnpm vitest run __test__/bundle-budgets.test.ts`. Expected: it passes. When a budget rises, put the reason in the commit body.

6. Write the ledger entry with `/effect-upgrade --record`, reading [the entry model](../models/renovate-ledger-entry.md) first. Check `ls .changeset` for a pending bump of the package before choosing `applies`. The body holds the rename table. The `detect` patterns find the old names in a consumer's import from the package. Prove them: `git grep -nIE '<pattern>' <base> -- packages ':!packages/<pkg>'` finds the kit's importers of the old names, and the same command at `HEAD` finds none. The patterns cannot see a namespace import of the root; the compiler reports that. Run `node plugin/skills/upgrade/scripts/applicable.mjs --check`. Expected: every entry is valid.

7. Test the built package, copying `packages/files/__test__/integration/built-package.int.test.ts` and its `__test__/fixtures/consumer/`.[^built-package-test] It asserts the published `exports` keys with `./internal/*` null, the JavaScript and the declaration file of every entry, one class per error across the root and module entries, and a consumer's emitted declarations naming the public modules with no `internal` path. Give the fixture one file that imports the namespace from the root and one that imports a function from a module subpath, neither with a return annotation. The copy is not generic: `consumer()` hard-codes the links to the builds of `source` and `telemetry`, and the module keys, the deleted declaration file, the error class and the emitted names asserted are `AtomicFile`'s and `OpenFile`'s. Edit each for the package. Register the test in three places:[^test-builds] `BUILD_READING_TESTS` in `lib/scripts/test-tiers.ts`, the package in `READS_OWN_BUILD` in `lib/scripts/test-builds.ts`, and its kit dependencies in `READS_OTHER_BUILDS`, since the consumer installs their builds. Start the file with `// @module-tag int`. Run it, then `pnpm vitest run __test__/reads-own-build.test.ts __test__/test-builds.test.ts __test__/test-kinds.test.ts`. Expected: all pass.

8. Before the branch is pushed, run `pnpm vitest run --project effected`, `pnpm typecheck`, `pnpm test`, `pnpm constructs:check`, `pnpm spans:check`, `pnpm catalog:check`, `pnpm changeset:floors:check`, `pnpm exec okfit validate` and `pnpm test:bats`. In a git worktree the bats skill-anchor tests cannot run, so expect those in `skill-anchors.bats` to fail there and run `node plugin/__test__/helpers/skill-anchors.mjs` directly, as step 4 describes. Expected otherwise: all pass. `constructs:check` needs every package built.

## Observable end state

The package's manifest has `"./*"`, every root gate passes, its budget entries carry `absent` markers, a ledger entry records its renames, and its built-package test passes.

## What the pilot found

The pilot converted `@effected/files`.

- The esbuild root import does not shrink, so `absent` is per bundler and the root esbuild budget rose.[^pilot]
- A part declared under a closed `./internal/*` and re-exported by its module builds with no forgotten-export error, and a consumer's inferred types name it through the module. Dropping that re-export from the built declarations fails the consumer with `TS2883`, so the fixture does catch it.
- The kit had 12 files importing a flat name and nine more importing only the class, which still compiled.
- Two dependents' tests named the old import specifier as a string.
- A skill page could not be committed apart from the plugin builds, so the page edit had to wait for the commit that rebuilt them.
- On macOS the fixture's scratch directory needs its real path: through the `/var` link the consumer's compile fails with `TS2883` naming `effect` itself.
- A test that reads the built package needs the registrations of step 7, or it passes locally on an old build and fails on a clean runner.

[^module-shape]: [The module shape](../conventions/module-shape.md): its rule and where it is stated.
[^pilot]: [The pilot's measurement](../measurements/files-pilot-conversion.md): the sizes and the esbuild reproduction.
[^budget-schema]: `lib/scripts/bundle-budgets.ts`: `Budgets` and `parseBudgets`.
[^built-package-test]: `packages/files/__test__/integration/built-package.int.test.ts`.
[^test-builds]: `lib/scripts/test-builds.ts`: its header.
