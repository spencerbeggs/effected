---
type: Convention
title: Never hand-edit the construct index — regenerate it
description: The construct-index tables under plugin/skills/effected-packages/references/constructs/ and their copies in plugin/builds/ are generated output; edit construct-annotations.json, rerun the generator and rebuild instead of touching a table directly.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - dx
sources:
  - id: generate-constructs-mts
    resource: ../../plugin/scripts/generate-constructs.mts
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-28T00:36:12Z
x-okfit-integrity:
  generated:
    body: 112d4da129aa7a9f
---

# Never hand-edit the construct index — regenerate it

The tables under
`plugin/skills/effected-packages/references/constructs/<pkg>.md`
are generated output, joined from each package's api-extractor doc model
and the authored intent annotations in
[construct-annotations.json](../models/construct-annotations.md). Never
edit one of these tables by hand: the next regeneration silently
overwrites it, and a hand-edit that adds an intent string or a
cross-reference outside the annotations sidecar has nowhere durable to
live.

To change what the index says:

1. Build the target package if its doc model is missing or stale: `pnpm
   build --filter @effected/<pkg>`.
2. Edit the intent keywords, the `implements` link or a namespace's
   `purpose` in `plugin/scripts/construct-annotations.json`. A member of a
   namespace is keyed by its dotted name, `File.read`.
3. Regenerate, naming the packages you changed:
   `pnpm constructs:generate --only <pkg,...>` (the root script runs
   `node plugin/scripts/generate-constructs.mts generate`). `--only`
   leaves every other table byte-identical, so a stale local build of an
   unrelated package cannot rewrite its rows. A bare `generate` reads every package's model and exits 3,
   naming the package, when any model is older than its `src/`; rebuild
   that package, or add `--force` to the build if turbo replayed a cache
   hit onto an unchanged model.
4. Confirm coverage with `pnpm constructs:check --only <pkg,...>` (`check
   --require-intent`), naming the packages you changed. It fails naming any
   Class, Function or Variable construct, or namespace holding a value,
   still missing an intent annotation, and any namespace or member with no
   purpose. Without `--only` it needs every package's model fresh, so
   mid-branch it exits 3 on packages you never touched; run it unscoped only
   after a full build.
5. Rebuild the plugin with `pnpm build --filter @effected/ai-plugins`,
   which copies the regenerated tables into both committed builds under
   `plugin/builds/`, and commit the source and builds together.

`plugin/__test__/construct-index-repo.bats`'s drift test
regenerates the committed index into a temp directory and diffs it
against the committed one — a hand-edit that has drifted from what the
generator would produce fails that test rather than merging quietly.
