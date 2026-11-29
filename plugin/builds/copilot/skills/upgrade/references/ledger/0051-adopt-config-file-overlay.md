---
id: "0051"
title: "@effected/config-file: MergeStrategy.overlay and ConfigResolver.localOverlay load a partial *.local.* file over a committed one"
kind: adopt
shows: none
applies:
  "@effected/config-file": ">=0.34.0"
detect: ["layeredMerge", "\\.local\\.(toml|json|jsonc|yaml|yml)", "ConfigMerge\\.deep"]
changesets: ["local-overlays-merge"]
---

`MergeStrategy.overlay({ newKeys? })` deep-merges every source's raw document, higher priority winning (tables key by key, arrays and other values atomic), and decodes the result once, so a higher-priority file may hold one key of a table another file declares, which `layeredMerge` rejects because it decodes each file alone. `ConfigResolver.localOverlay(resolver, { infix? })` resolves the `*.local.*` sibling of the file `resolver` finds (`app.toml` gives `app.local.toml`), beside that file and never by its own walk. Put it ahead of the resolver it wraps.

- Find code that loaded a committed config and a git-ignored local override separately, merged them by hand or with `ConfigMerge.deep`, or made every key of a schema optional so a partial local file would decode under `layeredMerge`, and replace it with `resolvers: [ConfigResolver.localOverlay(project), project]` and `strategy: MergeStrategy.overlay({ newKeys: "lowest" })`.
- `save` and `update` under `overlay` write each key back to the file it came from and leave untouched files alone. `newKeys` picks where a brand-new key goes: `"highest"` (the default) the highest-priority file holding its parent table, `"lowest"` the lowest-priority one, so the local file only ever receives keys it already overrides. Use `"lowest"` for this recipe.
- A decode failure names the file a bad value came from: `ConfigValidationError.path` is the first issue's file, and the new `origins` lists one `ConfigIssueOrigin` (`path`, `file`, `missing`) per issue. Report those instead of the bare path.

Check the options and the `newKeys` values against the installed `.d.ts`.
