---
type: Runbook
title: Merge a package into another
description: The ordered procedure for folding one @effected package into another, from the move commit and the names that change with it through the catalog, the lockfile check, the counts, the pending changesets and the ledger's renames map.
status: draft
tags:
  - architecture
  - release
  - dx
sources:
  - id: convert
    resource: convert-a-package.md
  - id: module-shape
    resource: ../conventions/module-shape.md
  - id: ledger-model
    resource: ../models/renovate-ledger-entry.md
  - id: catalog
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
  - id: counts
    resource: ../../__test__/package-counts.test.ts
  - id: counts-okf
    resource: ../../__test__/package-counts-okf.test.ts
  - id: merge-entry
    resource: ../../plugin/skills/upgrade/references/ledger/0229-breaking-oidc-merges-into-jwt.md
  - id: lint-entry
    resource: ../../plugin/skills/upgrade/references/ledger/0238-breaking-markdown-lint-merges-into-markdown.md
  - id: lint-calls-entry
    resource: ../../plugin/skills/upgrade/references/ledger/0240-breaking-markdown-lint-calls-in-untyped-files.md
  - id: lint-decision
    resource: ../decisions/markdown-lint-in-markdown.md
  - id: lint-gate
    resource: ../../packages/markdown/__test__/lint/rules-metadata.test.ts
  - id: lint-numbers
    resource: ../measurements/markdown-conversion.md
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T05:52:40Z
x-okfit-integrity:
  generated:
    body: d3478c78b25c8053
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:39Z
    content: dae94730b47bacaf
verified:
  - by: human:spencer
    at: 2026-12-31T23:03:39Z
---

# Merge a package into another

## Trigger

A package is folded into another. `oidc` went into `jwt`, `markdown-lint` into `markdown` and `github-references` into `github`. Below, the removed package is `<old>` and the one that takes its modules is `<new>`.

## Steps

Run every command from the repository root. The merge is one commit and the conversion of `<new>` comes after it, so that a reviewer can tell a moved line from a renamed one. A merge writes no changeset of its own.

1. List what moves and what names it carries: the modules and tests of `packages/<old>`, its entries and special entries, its dependencies and peers, and every name that says `<old>`. Those are service key strings, span names, attribute keys in its `Attr` registry, metric names and any class identifier that spells the package. Find the importers with `git grep -nE '@effected/<old>|packages/<old>' -- packages plugin/skills plugin/scripts __test__ lib scratchpad .github turbo.json`. The second pattern finds the tests of a sibling that read a fixture or a `node_modules` of `<old>` by path.

   Expected: a list of files and of names.

2. Move `packages/<old>/src/*` and its tests into `packages/<new>`, and export the modules from the index of `<new>` as `<old>` exported them. Rename nothing inside the files but what the merge itself changes: the package segment of each service key, span name and attribute key, the attribute keys moving into the registry of `<new>`. `pnpm spans:check` derives the segment from the package. Keep a service key, span or tag that does not spell the package. An internal file whose name `<new>` already has goes into a folder of its own, `src/internal/<topic>/`, with its siblings, and the moved tests into `__test__/<topic>/`.

   A special entry of `<old>` that only re-exports, such as a `./rules` barrel, does not survive: `module-re-exports` lets a module file alone re-export, and only from `src/internal/`. Make it a module that re-exports each part by name. A class that only holds statics fails the no-statics test of `<new>`'s `surface.test.ts`; list it there as an exception until step 11 removes it. Keep every reach guarantee `<old>` gave, as a test over the new subpath: `jwt`'s `IdentityToken` still reaches only `effect`.[^module-shape] A reach test reads every import specifier of the module, type-only, bare and dynamic imports included, not only its `from` clauses.

   The package boundary also held the other direction, and it is gone. Add a test that no module of `<new>` outside the moved ones imports a moved module, by its public path, its internal path or the index. The one for `markdown-lint` first looked at the internal folders alone, and an import of the public `LintRules` module passed it.[^lint-gate]

   Expected: each name the merge changes is in a list for step 8.

3. Move the dependencies of `<old>` into the manifest of `<new>` by the peer rule: an edge is a peer only when an instance of a class or a service from the dependency crosses the package boundary at run time, and any other is a regular dependency. One exception: a package that only a subpath-only module of `<new>` reaches is an optional peer, so that a consumer of the rest installs nothing for it. `jsonc` and `yaml` were regular dependencies of `markdown-lint` and are optional peers of `markdown`, because `MarkdownlintConfigFile` is subpath-only and, of the moved code, alone reaches them; the subpath-only frontmatter codecs already had them as optional peers.[^lint-decision] Say so in that module's TSDoc header, which ships, and in the ledger entry, which must tell a consumer to install them. Delete `packages/<old>`, take `@effected/<old>` out of every manifest, and point each dependent at `@effected/<new>`. Take it out of `scratchpad/package.json` and `lib/configs/layers.json`, and out of `packages/pnpm-plugin-effected/turbo.json`, `lib/scripts/test-tiers.ts`, `lib/scripts/test-builds.ts`, `lib/scripts/test-shards.ts`, `lib/scripts/benchmark.ts`, `lib/benchmark/worker.mjs`, `.github/workflows/benchmark.yml`, the root `turbo.json`, `packages/testing/turbo.json`, `lib/configs/bundle-budgets.json` and `plugin/scripts/construct-annotations.json` where they name it. The annotations move under `<new>` with the module in the key (`<Module>.<name>`), and a subpath-only module keeps the bare name. `constructs:generate` leaves the old table of `<old>` in place: delete `constructs/<old>.md`. Fold its README into the README of `<new>`, and its CLAUDE.md too, by a patch if you may not edit one. Delete the untracked `node_modules`, `dist` and `.turbo` it leaves. Correct the paths that comments and recorded commands hold: the coverage command of `markdown-lint` kept its numbers but would have measured the parser too. Move its skill page's content into the page of `<new>` and delete it, with its router row and its package-table row.

4. Remove the member block of `@effected/<old>` from the `effected` catalog literal at the `PnpmConfigPlugin(...)` call in `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`.[^catalog] Membership is closed by hand, as [close a catalog membership gap](close-a-catalog-membership-gap.md) describes for an addition. A version that ripples from the change is closed by `catalog:sync` and is never hand-edited. Delete the three entries of `@effected/<old>` from the root `pnpm-workspace.yaml` by hand as well, since `pnpm install` leaves them: [the export keeps what the plugin no longer declares](../gotchas/export-keeps-removed-catalogs.md). The manifest of `<old>` is also a turbo input of the catalog package; its line in `packages/pnpm-plugin-effected/turbo.json` goes by step 3.

5. Run `pnpm install`, then compare the platform-binary lines of the lockfile before and after. The two counts must be equal:

   ```bash
   git show HEAD:pnpm-lock.yaml | grep -cE "^  '?@?(turbo|biomejs/cli|typescript/native-preview|effect/tsgo)[^:]*(darwin|linux|win32)"
   grep -cE "^  '?@?(turbo|biomejs/cli|typescript/native-preview|effect/tsgo)[^:]*(darwin|linux|win32)" pnpm-lock.yaml
   ```

   Read the lockfile diff as well. A published `@effected/<old>` that an external dependency of the build chain asks for stays in it.

6. Move every count that counts packages. Take each new number from `packages/` on disk, not from a plan:

   - the root `CLAUDE.md`: the workspace count, the publishable count and the roster count, held by `__test__/package-counts.test.ts`. Hand over a patch if you may not edit it, and expect that test red until it is applied.[^counts]
   - `okf/project.md`: the roster count, the breakdown beside it and the row of `<old>`, held by `__test__/package-counts-okf.test.ts`.[^counts-okf]
   - the package table of the root `README.md`, which no test reads: the row of `<old>`;
   - the `effected-packages` skill: the count in its frontmatter description and in its body, held by `plugin/__test__/effected-packages-index.bats`;
   - the floor in `__test__/effect-subpath-imports.test.ts`, and the convention that repeats it, [Effect modules by subpath](../conventions/effect-modules-by-subpath.md);
   - any other prose count: search for the old number outside `okf/log.md`, `okf/incidents/` and `okf/measurements/`, which keep the number they recorded.

7. Before retargeting anything, compare each pending changeset that names `@effected/<old>` with the pending changesets of `<new>`. One whose text `<new>` already has, word for word, is deleted, never retargeted, because the changelog would print each line twice; kit-wide changes write such a pair for every package. Retarget each of the others to `@effected/<new>` in its frontmatter, and correct an example in a body that imports from `<old>`. Delete a dependency-table changeset of `<old>` whose row `<new>` already shipped, since retargeting it would announce a change that is not one: compare with the manifest at the last release of `<new>`. A changeset that names a package no longer in the workspace fails `pnpm catalog:check`, `pnpm changeset status` and `pnpm changeset:floors:check`. Then run `pnpm catalog:sync`, which rewrites its running list.

8. Write a `breaking` ledger entry for the move, with a `renames` map from `@effected/<old>` to `@effected/<new>`, a `detect` pattern for the old specifier and a table of every old import and its new one.[^merge-entry] List `<new>` under `applies`, and `@effected/pnpm-plugin-effected` for the catalog member that left. Every name from step 2 that only a run shows, a service key, a span or an attribute, goes in a second entry with `shows: behavioural`.[^ledger-model]

   When step 11 ships in the same release, give the final names in these entries, once the conversion has them, so that a consumer edits each import once.[^lint-entry] A call that a JavaScript file makes is found by no typecheck: `markdown-lint`'s rules run from a `.markdownlint-cli2.mjs`, so its renamed calls have an entry of their own with a pattern for each.[^lint-calls-entry]

   `renames` is what selects a consumer of `<old>` alone: the version it had of `<old>` stands as its before version of `<new>`, and `<new>`'s thresholds are then crossed. Such a consumer is also shown the older entries of `<new>` between those two versions, which do not concern it. An unreleased entry that names `@effected/<old>` alone under `applies` no longer selects it, because that version never ships: add `<new>` with its threshold, as `0088` needed for `markdown-lint`. A released entry that applies to `<old>` alone needs the same when a consumer going straight to `<new>` still has its change to make: add `<new>` at the threshold of the merge entry, as `0049` did for the `github-references` merge. A consumer already past such a change is listed it again, with no hits. Run `node plugin/skills/upgrade/scripts/applicable.mjs --check`.

   The thresholds of these entries assume that `<new>` takes a minor in the release that carries the merge. The merge writes no changeset, so the changeset pass before that release writes a minor one for `<new>`, with a `## Breaking Changes` section, that the merge entry lists.

9. Update the bundle. Delete `okf/modules/<old>.md` and fold its content into `okf/modules/<new>.md`. Where a Decision made `<old>` a package of its own, do not delete it: write a new Decision, `status: draft`, that supersedes it, and give the old one `superseded_by`. `x-okfit-supersedes` takes one path, so where the merge ends two Decisions, name the main one there and give both `superseded_by`. Setting `status: deprecated` on the old one is the owner's call. Then point each link to `modules/<old>.md` in the rest of the bundle, `consumers/` and superseded Decisions included, at the section of `<new>` that has the content.

10. Verify the merge commit: the tests of `<new>` and of every dependent, `pnpm turbo run types:check --filter "...@effected/<new>"`, `pnpm build`, `pnpm vitest run --project effected`, `pnpm spans:generate && pnpm spans:check`, `pnpm constructs:generate`, `pnpm constructs:check`, `pnpm ci:construct-index` (the one check that sees the table a removed package leaves), `pnpm bundle:budgets`, `pnpm build --filter @effected/ai-plugins`, `pnpm catalog:check`, `pnpm changeset:floors:check` and `pnpm exec okfit validate`. Commit with `!`: the removed package is a breaking change with no shim. `pnpm plugin:check` ends in a diff of `plugin/builds`, so it passes only after the commit: run it then.

    In a worktree, check the skill citations by hand before pushing. `plugin/__test__/skill-anchors.bats` needs `.repos`, which a worktree has none of. For each file the branch moved, edited or deleted that `plugin/__test__/helpers/skill-anchors.json` names as a `repo:` source, read every cited line again and correct the page and the manifest entry together.

11. Convert `<new>` by [convert a package](convert-a-package.md).[^convert] Its ledger entry for the namespaces gives the final names, so the table of step 8 points at it or gives them itself. A checkout made before the merge needs `pnpm install --frozen-lockfile` first: the moved tests of `markdown-lint` failed on `markdownlint/sync` until then. Remove the exception step 2 made in `surface.test.ts`. What the `markdown-lint` merge and its conversion changed in numbers is in [the `markdown` measurement](../measurements/markdown-conversion.md).[^lint-numbers]

12. Report what only the owner can do: deprecate `@effected/<old>` on npm, with a pointer to `@effected/<new>`, at the release; tell the known consumers of `<old>`; confirm the status of a superseded Decision; and correct `.repos/config.json` where a vendored repository's purpose names `@effected/<old>`, as `markdownlint`'s did.

## Observable end state

`packages/<old>` is gone, no manifest, catalog literal or pending changeset names it, the lockfile's platform-binary count is unchanged, every stated package count matches `packages/`, `pnpm catalog:check`, `pnpm changeset:floors:check`, `applicable.mjs --check`, `pnpm spans:check` and the `effected` root project pass, and the only mentions of `@effected/<old>` left are history: changelogs, `okf/log.md`, Decisions and the ledger.

[^convert]: [Convert a package to one namespace per module](convert-a-package.md).
[^module-shape]: [The module shape](../conventions/module-shape.md): a subpath per module.
[^ledger-model]: [The ledger entry model](../models/renovate-ledger-entry.md): `renames` and selection.
[^catalog]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`: the `effected` catalog literal.
[^counts]: `__test__/package-counts.test.ts`.
[^counts-okf]: `__test__/package-counts-okf.test.ts`.
[^merge-entry]: `plugin/skills/upgrade/references/ledger/0229-breaking-oidc-merges-into-jwt.md`: the entry for the `oidc` merge.
[^lint-entry]: `plugin/skills/upgrade/references/ledger/0238-breaking-markdown-lint-merges-into-markdown.md`: the entry for the `markdown-lint` merge.
[^lint-calls-entry]: `plugin/skills/upgrade/references/ledger/0240-breaking-markdown-lint-calls-in-untyped-files.md`: its renamed calls.
[^lint-decision]: [Markdown lint in markdown](../decisions/markdown-lint-in-markdown.md): the reader's optional peers.
[^lint-gate]: `packages/markdown/__test__/lint/rules-metadata.test.ts`: "the parser's side".
[^lint-numbers]: [The `markdown` measurement](../measurements/markdown-conversion.md): "The merge of markdown-lint".
