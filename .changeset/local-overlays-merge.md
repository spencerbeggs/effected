---
"@effected/config-file": minor
---

## Breaking Changes

### `ConfigSaveError` gains `ConfigFileReadError`

`ConfigSaveError` is now `ConfigWriteError | ConfigDefaultPathMissingError | ConfigFileReadError`, so `save` and `update` can fail with a read error. It arises only under `MergeStrategy.overlay` with `saveTarget` `"source"`, where `save` reads every file the chain finds to learn which file each key lives in; a codec parse failure there arrives as the codec's own error. An exhaustive match over the save errors must handle the new member.

### Merges keep `__proto__`, `constructor` and `prototype` keys

`ConfigMerge.deep`, `MergeStrategy.layeredMerge` and `MergeStrategy.overlay` now keep an own key named `__proto__`, `constructor` or `prototype` like any other key. Before, they dropped it wherever two documents merged, so a `[checkouts.constructor]` table loaded from one file vanished as soon as a second file merged over it. Every key is still written as an own data property, so neither input can reach `Object.prototype` or replace the result's prototype. `ConfigMerge.originOf` now answers `Some` for a path through such a key, and an overlay `save` writes it back to its own file.

Migration: code that relied on the drop, for example to strip those keys from untrusted input, must remove them itself. Test for one with `Object.hasOwn`, never `in` or a truthiness check, which find the inherited member. Do not copy a merge result with `Object.assign` or `target[key] = value`: on an ordinary target that runs the `__proto__` setter.

```ts
import { ConfigMerge } from "@effected/config-file";

const merged = ConfigMerge.deep(
  { checkouts: { constructor: { repo: "a/b" } } },
  { checkouts: { other: { repo: "c/d" } } },
) as { checkouts: Record<string, unknown> };
Object.hasOwn(merged.checkouts, "constructor"); // true
```

### `TomlCodec` refuses a lone surrogate

With the `@effected/toml` release that refuses a lone UTF-16 surrogate, `TomlCodec.stringify` fails with a `ConfigCodecError` (`operation: "stringify"`) whose `cause` is a `TomlStringifyError` with code `LoneSurrogate`, where it used to write U+FFFD. Every write or encode through `TomlCodec` surfaces it. Remove lone surrogates from untrusted strings before saving.

## Features

### `MergeStrategy.overlay`

`MergeStrategy.overlay` deep-merges every source's raw document, higher priority winning, and decodes the result once, so a higher-priority file may be partial. It is the shape for a git-ignored `app.local.toml` beside a committed `app.toml`: the local file can hold one key of a table the committed file declares, which `layeredMerge` rejects because it decodes each file alone. Tables merge key by key; arrays and every other value are atomic.

Saving under the default `saveTarget` writes each key back to the file it came from, rewriting only the files whose keys changed. Values compare by structure, so a file holding an array (or a TOML date) that the save left alone is not rewritten and keeps its comments. A key no file has yet goes to a file that has its parent table, chosen by `MergeStrategy.overlay({ newKeys })`: `"highest"` (the default) puts it in the highest-priority such file, so a new top-level key lands in the local file; `"lowest"` puts it in the lowest, so the local file only ever holds keys it already overrides. A new key under a table only one file declares goes to that file under either setting. A new `MergeStrategy.decode` field (`"each"` or `"merged"`) says when the pipeline decodes, and `MergeStrategy.newKeys` carries the setting.

### Name the file a bad value came from

Under `MergeStrategy.overlay`, `ConfigValidationError.path` is the file of the first issue, and the new `ConfigValidationError.origins` lists one `ConfigIssueOrigin` per issue with its document `path`, the `file` that supplied the value and `missing`, true when no file supplied it (a missing required key, attributed to the highest-priority file).

### See what each file contributed

Under `MergeStrategy.overlay`, every `ConfigSource` now carries `document`, the file's own parsed document, beside the merged `value`. `ConfigMerge.originOf(documents, path)` answers which file's value took effect at a path, as `Option<number>` indexing the documents (pass them highest priority first, the order sources arrive in). It is the same function that fills `ConfigValidationError.origins`, so it follows the merge's rules: a key a higher file's scalar or array shadows names no file, a path below an array names the file whose array won, a `__proto__` key in a table only one file holds names that file, and one in a table two files merge names none. Keys are read as own properties only, so an untrusted key never resolves to an inherited member.

```ts
import { ConfigMerge } from "@effected/config-file";

const documents = [{ checkouts: { shared: { access: "read" } } }, { checkouts: { shared: { repo: "a/b" } } }];
ConfigMerge.originOf(documents, ["checkouts", "shared", "repo"]); // Option.some(1)
```

### `ConfigFile.readAll`

`ConfigFile.readAll(paths, { schema, codec, strategy })` reads an ordered list of known paths, highest priority first, and combines them under a merge strategy without a service or a layer. It returns `{ value, sources }`. A path that does not exist is skipped; when none exists it fails with `ConfigFileNotFoundError` naming the paths. Under `overlay` a decode failure names the file the bad value came from, as it does through the service. The codec is explicit, as for `ConfigFile.read`, and it needs `Path` beside `FileSystem`.

### `ConfigResolver.localOverlay`

`ConfigResolver.localOverlay(resolver, { infix? })` resolves the `*.local.*` sibling of the file `resolver` finds: `/repo/app.toml` gives `/repo/app.local.toml`, when it exists. The sibling is found beside whatever the wrapped resolver found, so a stray local file in a parent directory never overlays the wrong project. Put it ahead of the resolver it wraps. Pass `{ localPath }` instead of `{ infix }` for your own naming rule, a function from the found path to the local path (`/repo/x.cfg` to `/repo/x.cfg.local.toml`); the two options are exclusive, and a relative result is taken against the found file's directory.

```ts
import { ConfigResolver, MergeStrategy } from "@effected/config-file";

const project = ConfigResolver.upwardWalk({ filename: "app.toml" });
const resolvers = [ConfigResolver.localOverlay(project), project];
const strategy = MergeStrategy.overlay<{ readonly port: number }>({ newKeys: "lowest" });
```

## Documentation

- `ConfigValidationError.issue` now says how to report each failure as a path and a message. Narrow it with `SchemaIssue.isIssue` and call core's `SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues`, which returns `{ message, path? }` entries. Under `MergeStrategy.overlay` those entries line up with `origins` for a plain field failure.
