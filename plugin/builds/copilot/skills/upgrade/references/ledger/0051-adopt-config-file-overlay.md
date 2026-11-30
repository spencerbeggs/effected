---
id: "0051"
title: "@effected/config-file: MergeStrategy.overlay and ConfigResolver.localOverlay load a partial *.local.* file over a committed one, ConfigMerge.originOf names the file a value came from, and ConfigFile.readAll reads a known list of paths"
kind: adopt
shows: none
applies:
  "@effected/config-file": ">=0.34.0"
detect: ["layeredMerge", "\\.local\\.(toml|json|jsonc|yaml|yml)", "ConfigMerge\\.deep", "ConfigFile\\.read[(]", "ConfigResolver\\.explicitPath"]
changesets: ["local-overlays-merge"]
---

`MergeStrategy.overlay({ newKeys? })` deep-merges every source's raw document, higher priority winning (tables key by key, arrays and other values atomic), and decodes the result once, so a higher-priority file may hold one key of a table another file declares, which `layeredMerge` rejects because it decodes each file alone. `ConfigResolver.localOverlay(resolver, { infix? })` resolves the `*.local.*` sibling of the file `resolver` finds (`app.toml` gives `app.local.toml`), beside that file and never by its own walk. Put it ahead of the resolver it wraps. For a naming the infix cannot spell, pass `{ localPath }` instead, a function from the found path to the local path (`/repo/x.cfg` to `/repo/x.cfg.local.toml`); the two options are exclusive, and a relative result is taken against the found file's directory.

- Find code that loaded a committed config and a git-ignored local override separately, merged them by hand or with `ConfigMerge.deep`, or made every key of a schema optional so a partial local file would decode under `layeredMerge`, and replace it with `resolvers: [ConfigResolver.localOverlay(project), project]` and `strategy: MergeStrategy.overlay({ newKeys: "lowest" })`.
- `save` and `update` under `overlay` write each key back to the file it came from and leave untouched files alone. `newKeys` picks where a brand-new key goes: `"highest"` (the default) the highest-priority file holding its parent table, `"lowest"` the lowest-priority one, so the local file only ever receives keys it already overrides. Use `"lowest"` for this recipe.
- A decode failure names the file a bad value came from: `ConfigValidationError.path` is the first issue's file, and the new `origins` lists one `ConfigIssueOrigin` (`path`, `file`, `missing`) per issue. Report those instead of the bare path.
- Under `overlay` every `ConfigSource` carries `document`, the file's own parsed document, beside the merged `value`. `ConfigMerge.originOf(documents, path)` answers which file's value took effect at a path, as an `Option` of an index into the documents (pass them highest priority first, the order sources arrive in). It follows the merge's rules: a key a higher file's scalar or array shadows names no file, and a path below an array names the file whose array won. Replace code that looked a key up in each file to say where it came from; that answers wrongly under shadowing.
- `ConfigFile.readAll(paths, { schema, codec, strategy })` reads an ordered list of known paths, highest priority first, under a strategy with no service or layer, and answers `{ value, sources }`. A missing path is skipped; none existing fails `ConfigFileNotFoundError`. It needs `Path` beside `FileSystem`. Replace a one-off `ConfigFile.Service` class built only to read a committed file and its local override once, or a loop of `ConfigFile.read` calls merged by hand.

Check the options and the `newKeys` values against the installed `.d.ts`.
