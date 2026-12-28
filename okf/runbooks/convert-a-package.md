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
  at: 2026-12-28T23:59:35Z
x-okfit-integrity:
  generated:
    body: b0daa22385c16fbe
---

# Convert a package to one namespace per module

## Trigger

A package is next in a conversion wave. It follows [the module shape](../conventions/module-shape.md) and [the naming ruleset](../conventions/naming-ruleset.md) once its manifest declares `"./*"`.[^module-shape]

## Steps

Run every command from the repository root. `<pkg>` is the directory name under `packages/`. A conversion writes no changeset: the migration's changesets are written once, at the end of the whole migration. Every step leaves the package compiling and its tests passing.

1. Read `packages/<pkg>/CLAUDE.md` and `okf/modules/<pkg>.md`. List the package's modules, its part files (`<Concept>Error.ts` and `<Concept>Result.ts`), its special entries, the modules that reach an optional peer or a heavy dependency, and its kit importers. List every other lowercase entry in its `exports` too. Then list what [the naming ruleset](../conventions/naming-ruleset.md) renames in it: members, modules, error classes and options types, reading every table there, with [the new names](../conventions/naming-ruleset.md#new-names-for-each-retired-name) and [the modules that collide with an Effect root name](../conventions/naming-ruleset.md#modules-that-collide-with-an-effect-root-name), and each public function that takes a boolean positional. Find importers with `git grep -nE '"@effected/<pkg>("|/)' -- packages plugin/skills __test__ lib scratchpad`, and also grep dependents' tests for the specifier as a string: a test that asserts an import graph names it and is not an import. Expected: a list of files and a list of old names with their new ones; nothing is edited.

2. Take the work the conversion carries. List each item's sites now, and make each change in the commit of the module it touches:

   - Swap hand-written helpers for Effect's: `Order.String`, `Predicate.isObject`, `Option.fromUndefinedOr`, `JsonPointer`, `RegExp.escape`, `Bytes`, `Number.clamp` and `Base64`.
   - Remove a function another kit package also has. Each moves to one owning module.
   - Give a pure decoder that has only an `Effect` form a `Result` twin.
   - Move test servers and spawners off the main entry, behind `./testing`.
   - Check every kit package in `peerDependencies`: an edge stays a peer only when an instance of a class or a service from the dependency crosses the package boundary at run time. Any other becomes a regular dependency.
   - For `yaml`, `toml`, `jsonc` and `glob`, write the evaluation against core's own module before converting anything.

   Expected: each item has a list of sites or the word none. A duplicate whose other copy sits in a package not yet converted may wait for that package's conversion; record it in the commit body.

3. Convert the modules that break no kit importer, leaving the manifest alone. A call such as `X.member(...)` survives when the index line for `X` becomes `export * as X`, so such a module is one whose flat types and errors no other package imports, and whose used members the ruleset does not rename. For each:

   - In `packages/<pkg>/__test__/surface.test.ts`, deep-equal the sorted `Object.keys` of the module under its new names, run `pnpm vitest run packages/<pkg>/__test__/surface.test.ts` and see it fail on today's keys.
   - Turn each static into an export declared under its public name, with its annotation and TSDoc, and delete the static-only class. A boolean positional becomes a named field of an options object ([the rule](../conventions/naming-ruleset.md#boolean-positionals-become-option-bags)). A span keeps its name unless its module or operation is renamed; then the span takes the new name ([span names](../conventions/observability-standards.md#span-names)).
   - A service becomes a `Context.Service` class with an empty body, and its layers and helpers become exports beside it. `Git` is then reached as `Git.Git`, so every `yield* Git` changes: a package that uses the service is an importer to update, which puts the module in step 4 ([module files](../conventions/module-shape.md#module-files)).
   - A Schema or Data class stays a class. A static bound to the class stays on it, and every other static becomes an export of the module ([module files](../conventions/module-shape.md#module-files)).
   - Remove each computed member key of a public class except a well-known symbol such as `[Symbol.iterator]`, which no gate checks ([no computed member keys](../conventions/module-shape.md#no-computed-member-keys)).
   - In the same edit, change the module's lines in `src/index.ts` to one `export * as X from "./X.js"` with a doc comment, and rename its types, members, errors and module by the ruleset. An error's `_tag` changes with its class name, and a `catchTag` string is checked only where the error type is known, so grep the kit for the old tag as well. The old `export { X } from "./X.js"` no longer compiles.
   - Rename its keys in `plugin/scripts/construct-annotations.json` to `<Module>.<name>`, types included. Without the key rename and the doc comment, `constructs:check` fails.

   Run `pnpm vitest run packages/<pkg>/` and `pnpm turbo run types:check --filter "...@effected/<pkg>"`, then commit. Expected: every test passes and no dependent has a type error. A package with no such module goes straight to step 4.

4. Convert the rest of the package in one change and one commit: every remaining module, the manifest, the index and every kit importer. First extend the surface test with the remaining modules' keys, the index's keys, and an error that is one class whichever way it is reached, and see it fail. Then:

   - Convert the remaining modules as in step 3. Where a function in `internal/` has the public function's name, import it under an alias and assign it to an annotated `export const`, or the const refers to itself.
   - Move each part that `internal/` constructs under `src/internal/` and re-export it by name from its concept's module; the root gate `__test__/module-re-exports.test.ts` holds the rule. A re-export creates no local binding, so a module that uses a re-exported type in its own signatures imports it as well. Write TSDoc links in parts as `{@link <Module>.<Type>.<member>}`; the build resolves them.
   - For a special entry (`./node`, `./bun`, `./testing`), put each of its modules in `src/<entry>/<Module>.ts` and make `src/<entry>.ts` list them with `export * as` lines and nothing else. What those modules share goes in `src/internal/` or `src/<entry>/internal/`. Nothing else in `src/` imports the entry file or anything behind it. Follow [Special entries](../conventions/module-shape.md#special-entries) for the names, the `Node` and `Bun` prefixes and `./bun`'s parity with `./node`.
   - Judge every other lowercase entry. One that is a module or a list of modules retires: delete the file and the key, and record the new subpath in the ledger entry. `./node-sync` and `./node-bounded` become modules behind `./node`. Keep one only when it marks a program or asset boundary. Check [Decided for a later conversion](../conventions/module-shape.md#decided-for-a-later-conversion) for your package. No gate reports an entry left behind.
   - Leave a subpath-only module out of `src/index.ts`: one that reaches an optional peer or a heavy dependency, a guarded lazy `import()` included. Nothing the index lists may reach it, and its importers use the subpath. See [The index and the exports map](../conventions/module-shape.md#the-index-and-the-exports-map).
   - Flip the manifest (`".": "./src/index.ts"`, `"./*": "./src/*.ts"`, `"./internal/*": null`, one explicit key for each special entry) and rewrite `src/index.ts` as `export * as X` lines only. One wildcard publishes one extension: with `./src/*.ts`, a `src/View.tsx` is not published and no gate says so. Give such a module a `.ts` file, or an explicit key of its own name. Add no key that names a file of `src/internal/`.
   - Update every kit importer. Kit source imports a converted sibling by module subpath: `import * as X from "@effected/<pkg>/<Module>"`. A module behind a special entry has no subpath, though the workspace link resolves one: import its namespace from the entry, `import { NodeJournalWatcher } from "@effected/jsonl/node"`. Update a test that names the specifier as a string. Look at every exact-match reach check that names the package: an engine imported by module subpath is invisible to a list that matches the package name exactly, so such a list needs prefix matching.

   Run `pnpm vitest run packages/<pkg>/`, the dependents' tests, `pnpm turbo run types:check --filter "...@effected/<pkg>"`, `pnpm lint:effect <pkg> <dependents>` and `pnpm vitest run --project effected`. Expected: all pass and the `module-index` line counts one more converted package.

5. Regenerate what is derived from the package and update the prose. Run `pnpm build --filter @effected/<pkg>`, then `pnpm constructs:generate --only <pkg>`, `node plugin/scripts/generate-constructs.mts check --only <pkg> --require-intent` and `pnpm spans:generate && pnpm spans:check`. Expected: the only span names that change are those of the renamed modules and members. List them in the ledger entry, because dashboards query them. Update the package's README, `CLAUDE.md`, `okf/modules/<pkg>.md` and skill page to the new names, stating that an esbuild consumer imports the module subpath to drop unused members. That advice does not apply to a special entry, whose modules have no subpath: an esbuild consumer of `./node` ships every module of the entry. Re-derive skill anchors with `node plugin/scripts/rederive-anchors.mjs` (a report first, then `--write`). Run `pnpm build --filter @effected/ai-plugins`, then `pnpm --filter @effected/ai-plugins exec pluginfinity build --check`. Commit a skill page and the rebuilt `plugin/builds` together: the commit hook refuses a staged skill page without rebuilt builds.

   In a git worktree the bats skill-anchor tests cannot run, because `.repos/effect` is not there. Make a directory, outside the worktree, holding a symlink to each top-level entry of the worktree plus `.repos` linked to the main checkout's `.repos`. Link `.repos` only once, create nothing under `.repos/`, and run `node plugin/__test__/helpers/skill-anchors.mjs --repo <that directory> --skills <worktree>/plugin/skills --manifest <worktree>/plugin/__test__/helpers/skill-anchors.json`. Expected: `0 failures`. `rederive-anchors.mjs` takes the same three options.

6. Set the budgets. In `lib/configs/bundle-budgets.json` add two entries for a member a consumer is likely to import alone, one at the root and one at its subpath. Every key but `absent` is required and no other key is accepted:[^budget-schema]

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

   The root entry has `"entry": "."` and `"member": "<Module>.<name>"`. `marker` is a string literal of the member's own code, and each `absent` string is one from code the member does not use. The budget test fails on one the built package does not hold, so a renamed span is renamed here too. List `absent` per bundler: `rolldown` alone on the root entry, both on the subpath entry, because esbuild keeps every member of a namespace reached through an index ([the measurement](../measurements/files-pilot-conversion.md)).[^pilot] Start both sizes at 0 and run `pnpm bundle:budgets --write`, then `EFFECTED_TEST_TIER=e2e pnpm vitest run __test__/bundle-budgets.test.ts`. Expected: it passes. When a budget rises, put the reason in the commit body.

7. Write the ledger entry with `/effect-upgrade --record`, reading [the entry model](../models/renovate-ledger-entry.md) first. Check `ls .changeset` for a pending bump of the package before choosing `applies`. The body holds the rename table, the changed error tags, the changed span names and the new home of each retired subpath. The `detect` patterns find the old names in a consumer's import from the package, and each retired subpath has a pattern of its own. Prove them: `git grep -nIE '<pattern>' <base> -- packages ':!packages/<pkg>'` finds the kit's importers of the old names, and the same command at `HEAD` finds none. The patterns cannot see a namespace import of the root; the compiler reports that. Run `node plugin/skills/upgrade/scripts/applicable.mjs --check`. Expected: every entry is valid.

8. Test the built package, copying `packages/files/__test__/integration/built-package.int.test.ts` and its `__test__/fixtures/consumer/`.[^built-package-test] It asserts the published `exports` keys with `./internal/*` null, the JavaScript and the declaration file of every entry, one class per error across the root and module entries, and a consumer's emitted declarations naming the public modules with no `internal` path. Give the fixture one file that imports the namespace from the root and one that imports a function from a module subpath, neither with a return annotation. The copy is not generic: `consumer()` hard-codes the links to the builds of `source` and `telemetry`, and the module keys, the deleted declaration file, the error class and the emitted names asserted are `AtomicFile`'s and `OpenFile`'s. Edit each for the package. A subpath-only module has no root entry, so leave its errors out of the one-class check and check that its entry loads. That entry needs its optional engine, so link the engine into the scratch consumer first. Register the test in three places:[^test-builds] `BUILD_READING_TESTS` in `lib/scripts/test-tiers.ts`, the package in `READS_OWN_BUILD` in `lib/scripts/test-builds.ts`, and its kit dependencies in `READS_OTHER_BUILDS`, since the consumer installs their builds. Start the file with `// @module-tag int`. Run it, then `pnpm vitest run __test__/reads-own-build.test.ts __test__/test-builds.test.ts __test__/test-kinds.test.ts`. Expected: all pass.

9. Before the branch is pushed, run `pnpm vitest run --project effected`, `pnpm typecheck`, `pnpm test`, `pnpm constructs:check`, `pnpm spans:check`, `pnpm catalog:check`, `pnpm changeset:floors:check`, `pnpm exec okfit validate` and `pnpm test:bats`. In a git worktree the bats skill-anchor tests cannot run, so expect those in `skill-anchors.bats` to fail there and run `node plugin/__test__/helpers/skill-anchors.mjs` directly, as step 5 describes. Expected otherwise: all pass. `constructs:check` needs every package built.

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
- A test that reads the built package needs the registrations of step 8, or it passes locally on an old build and fails on a clean runner.

[^module-shape]: [The module shape](../conventions/module-shape.md): its rule and where it is stated.
[^pilot]: [The pilot's measurement](../measurements/files-pilot-conversion.md): the sizes and the esbuild reproduction.
[^budget-schema]: `lib/scripts/bundle-budgets.ts`: `Budgets` and `parseBudgets`.
[^built-package-test]: `packages/files/__test__/integration/built-package.int.test.ts`.
[^test-builds]: `lib/scripts/test-builds.ts`: its header.
