---
type: Runbook
title: Add a kit package
description: The end-to-end cycle for adding a new @effected library — design as an okf Module concept first, then scaffold, build, test, document and advance the package roster.
status: stable
tags:
  - dx
  - architecture
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-28T23:24:56Z
x-okfit-integrity:
  generated:
    body: e2a923fb6db2753c
---

# Add a kit package

## Trigger

A consumer survey or roadmap decision scopes a new `@effected/*` library
that does not yet exist.

## Steps

1. **Analyze** the target surface — API, dependencies, IO boundaries —
   from the consumer survey that scoped the package.
2. **Design.** Write the package's `okf/modules/<pkg>.md` Module concept
   before building anything, stating its
   [module-shaped](../conventions/module-shape.md) API, its layer in `lib/configs/layers.json` and its dependencies
   (see [the dependency policy](../conventions/dependency-policy.md)), with the module-per-concept layout described
   in [module layout is module-per-concept](../conventions/module-per-concept-layout.md).
   Any durable choice with rejected alternatives that the design surfaces
   becomes its own Decision concept at this step, not prose buried in the
   Module.
3. **Build** against Effect v4.
4. **Test** with `@effect/vitest`, following the `__test__/` convention
   (tests never co-located in `src/`) and sibling suites.
5. **Document** — the package's README, `CLAUDE.md` and TSDoc. Write no
   website docs pages or nav entries: the website is frozen and will move
   to its own repo.
6. **Distill** lessons into plugin skills. This is the point of the
   cycle: best practices that emerge from a build get recorded in the
   "effected" agent plugin's source under `plugin/` — see
   [the ai-plugin Module](../modules/ai-plugin.md).
7. **Advance** — add the package's row to the package table in the
   [Project concept](../project.md).
   Add its router row and reference file to the `effected-packages` skill
   in the same step — `plugin/skills/effected-packages/SKILL.md` and
   `references/<pkg>.md` — and raise the package count that skill states
   (in the body and in the frontmatter description). `plugin/__test__/effected-packages-index.bats`
   fails on a publishable package with no row, a row with no reference file
   and a count that disagrees with the packages on disk, so it goes red at
   scaffold time if this is left for later.
   Add its row to
   `plugin/skills/effected-packages/references/using-the-kit/package-table.md`
   too, the table that says what each package contains and when to reach
   for it.
   Then raise the hard-coded counts in the root `CLAUDE.md` (the workspace
   and publishable counts under "Repository Layout" and the roster count
   under "Package context files") and the roster count in the Project
   concept. The root `__test__/package-counts.test.ts` (for `CLAUDE.md`) and
   `package-counts-okf.test.ts` (for the concept, run by `pnpm ci:okf`)
   fail until they agree with `packages/` on disk. Grep for the old number before you
   finish (`grep -rn "<old count> \(workspace \|publishable \)\?packages"
   --include=*.md . | grep -v node_modules`): a prose count elsewhere has
   no test, and dated records under `okf/log.md`, `okf/incidents/` and
   `okf/measurements/` keep the number they recorded.
8. **Wire it into the workspace checks.**
   - Place the package in a layer of `lib/configs/layers.json`, below
     every package it depends on and above every package that depends on
     it. Once another package depends on it, an edge into a package missing
     from that file fails the layering check as `intoUnclassified`, and an
     edge into one placed too high fails it as `upward` or `sameLayer`.
   - Add its entry to the `effected` catalog literal at the
     `PnpmConfigPlugin(...)` call site in
     `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`, and
     its `package.json` to that package's `turbo.json` inputs. `catalog:sync`
     refuses a membership gap rather than guessing the first range, so
     this is written by hand. Write a `@effected/pnpm-plugin-effected`
     changeset for the new catalog entry.
   - Check that the package is in the scratchpad roster: `"@effected/X":
     "workspace:*"` in `dependencies` of `scratchpad/package.json`. The root
     `__test__/scratchpad-roster.test.ts` fails until every published package
     is there. [Add a workspace package](add-a-workspace-package.md) adds it at
     scaffold time.
   - Run `pnpm spans:generate` before `pnpm spans:check`. The check
     compares a fresh scan with the committed index under
     `plugin/skills/effected-packages/references/spans/`, so a new package
     fails it as `<pkg>.md: missing; run pnpm spans:generate` until its
     index file is written. A package with no span, metric or log
     annotation gets no file, and the private `testing` package is skipped.
     Never hand-edit the generated file.

Step 2's mechanical half — creating the workspace package skeleton — is
[add a workspace package](add-a-workspace-package.md), the ordered
scaffold procedure. This runbook covers the end-to-end cycle around it;
that one covers the package skeleton itself.

## Fixtures carry a provenance README

When a package commits fixtures, it commits a `README.md` beside them —
see [fixtures carry a provenance README](../conventions/fixtures-carry-provenance-readme.md)
for what that file must state.

## End state

The package has a Module concept in `okf/modules/`, a working
`packages/X` directory that builds and tests cleanly, a wired
api-extractor model, any durable design lessons distilled into plugin
skills, a row in the Project concept's package table, a router row in the
`effected-packages` skill and a row in its package table, package counts in
the root `CLAUDE.md` and the Project concept that match `packages/`, a
generated span index that `pnpm spans:check` accepts, an entry in the
scratchpad roster, a place in
`lib/configs/layers.json`, and an `effected` catalog entry that
`pnpm catalog:check` reports in sync.
