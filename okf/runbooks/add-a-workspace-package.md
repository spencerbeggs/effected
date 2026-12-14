---
type: Runbook
title: Add a workspace package
description: The ordered scaffold procedure for a new packages/X library, with the stub-entrypoint-before-install step that keeps a half-scaffolded package from breaking every pnpm run in the repo.
status: stable
tags:
  - dx
sources:
  - id: pnpm-workspace
    resource: ../../pnpm-workspace.yaml
generated:
  by: "okfit/claude-code"
  at: 2026-12-14T19:23:05Z
x-okfit-integrity:
  generated:
    body: af68917b02c4b245
---

# Add a workspace package

## Trigger

A new `@effected/X` library is ready to be scaffolded, following
[the package manifest and scaffold convention](../conventions/package-manifest-and-scaffold.md).

## Steps

1. Create `packages/X/{src,__test__}` and every file the manifest
   convention lists, **including a stub `src/index.ts`** — an empty file
   or a single `export {}` is enough, since it only has to resolve. Copy
   `tsdoc.json`, `tsconfig.src.json` and `LICENSE` verbatim from a sibling;
   set `name`,
   `homepage` and `repository.directory` to `X`.

   **Do not stop halfway with a manifest and no entrypoint.** Once
   `packages/X/package.json` exists, the `packages/*` glob in
   `pnpm-workspace.yaml` makes it a workspace member immediately, and a
   `pnpm build` or a typecheck that reaches it fails until the stub exists.

2. Run `pnpm install`, then check `git diff pnpm-lock.yaml`. A plain
   install has once stripped optional platform binaries (turbo, biome)
   from the lockfile; confirm the diff is only the new importer, not mass
   `optional: true` deletions.
3. Write the real modules.
4. Verify: `pnpm --filter @effected/X run types:check` (sources and tests; the build waits only on `types:check:src`, which reads no test); `pnpm build --filter @effected/X` with a zero-warning `dist/prod/issues.json`; Biome and tests green.

## End state

`packages/X` builds cleanly through `pnpm build --filter @effected/X`,
typechecks, passes its tests, and no other package's `pnpm run` was ever
broken by its presence on disk. Placing it in a layer of
`lib/configs/layers.json`, adding it to the `effected` catalog literal,
adding its row to the package table in [the Project concept](../project.md)
and the `effected-packages` skill, raising the package counts in the root
`CLAUDE.md`, and generating its span index are the next steps, covered by
[add a kit package](add-a-kit-package.md). Until it has a layer, the
layering check fails on any edge into it. From the moment
`packages/X/package.json` exists, the root `__test__/package-counts.test.ts`
fails until the root `CLAUDE.md` and the Project concept count it, and
once its source holds a span, metric or log annotation, `pnpm spans:check`
fails until `pnpm spans:generate` writes its index.
