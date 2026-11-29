---
"@effected/config-file": minor
---

## Breaking Changes

### `ConfigSaveError` gains `ConfigFileReadError`

`ConfigSaveError` is now `ConfigWriteError | ConfigDefaultPathMissingError | ConfigFileReadError`, so `save` and `update` can fail with a read error. It arises only under `MergeStrategy.overlay` with `saveTarget` `"source"`, where `save` reads every file the chain finds to learn which file each key lives in; a codec parse failure there arrives as the codec's own error. An exhaustive match over the save errors must handle the new member.

## Features

### `MergeStrategy.overlay`

`MergeStrategy.overlay` deep-merges every source's raw document, higher priority winning, and decodes the result once, so a higher-priority file may be partial. It is the shape for a git-ignored `app.local.toml` beside a committed `app.toml`: the local file can hold one key of a table the committed file declares, which `layeredMerge` rejects because it decodes each file alone. Tables merge key by key; arrays and every other value are atomic.

Saving under the default `saveTarget` writes each key back to the file it came from, rewriting only the files whose keys changed. A key no file has yet goes to a file that has its parent table, chosen by `MergeStrategy.overlay({ newKeys })`: `"highest"` (the default) puts it in the highest-priority such file, so a new top-level key lands in the local file; `"lowest"` puts it in the lowest, so the local file only ever holds keys it already overrides. A new key under a table only one file declares goes to that file under either setting. A new `MergeStrategy.decode` field (`"each"` or `"merged"`) says when the pipeline decodes, and `MergeStrategy.newKeys` carries the setting.

### Name the file a bad value came from

Under `MergeStrategy.overlay`, `ConfigValidationError.path` is the file of the first issue, and the new `ConfigValidationError.origins` lists one `ConfigIssueOrigin` per issue with its document `path`, the `file` that supplied the value and `missing`, true when no file supplied it (a missing required key, attributed to the highest-priority file).

### `ConfigResolver.localOverlay`

`ConfigResolver.localOverlay(resolver, { infix? })` resolves the `*.local.*` sibling of the file `resolver` finds: `/repo/app.toml` gives `/repo/app.local.toml`, when it exists. The sibling is found beside whatever the wrapped resolver found, so a stray local file in a parent directory never overlays the wrong project. Put it ahead of the resolver it wraps.

```ts
import { ConfigResolver, MergeStrategy } from "@effected/config-file";

const project = ConfigResolver.upwardWalk({ filename: "app.toml" });
const resolvers = [ConfigResolver.localOverlay(project), project];
const strategy = MergeStrategy.overlay<{ readonly port: number }>({ newKeys: "lowest" });
```
