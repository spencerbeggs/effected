# @effected/walker

## 0.41.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.41.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.41.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.40.0

### Features

#### `confineByRegion` holds a mounted tree's links to that tree

- `confineByRegion` and `confineByRegionSync` resolve a path and refuse it when a link on the way leads out of the directory tree that stores the link. Use them when a project mounts repositories it does not trust as much as itself: the owner's links may lead anywhere, and a mounted repository's links may not leave it.

```ts
import { confineByRegion } from "@effected/walker";

const checked = confineByRegion("/project/mounts/docs/guide.md", {
  regions: [{ name: "docs", real: "/project/mounts/docs" }],
});
// succeeds with { real, exists, within }, or fails with RegionEscapeError
```

- Regions may nest, and a link must end inside the innermost region that holds it
- `RegionEscapeError` names the `region`, the `link` and the `reason` (`leaves`, `unresolvable` or `unreadable`); without a `region`, the failure is in the caller's own part of the filesystem
- A region is recognised by its device and inode, so another case, a link on the way to it, a macOS firmlink or a bind mount does not hide it. Where the platform reports neither, the path decides, and a firmlink or a bind mount is not seen. The documentation of `confineByRegion` lists what is not recognised, such as a network share of a local directory
- A region that is itself a link refuses every call as `unresolvable`, and one whose entry cannot be read as `unreadable`. A region with no directory at its path holds nothing
- `WalkerSyncStats` has optional `dev` and `ino` fields, which `confineByRegionSync` reads. `nodeWalkerFileSystem.lstat` answers them as `bigint` where a `number` would be rounded [#1796][#1796]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1796]: https://github.com/spencerbeggs/effected/pull/1796

## 0.39.0

### Features

- `Walker.ascendToMarker` and `Walker.ascendToMarkerSync` take an `accept` option that judges each marker found. The walk goes on past a refused marker, so a `.git` another user planted in a shared parent directory does not have to end it. In the Effect form the predicate's error and requirements appear in the walk's type [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.38.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |

## 0.38.0

### Breaking Changes

- Requires `@effected/glob` 0.27.0 (`peerDependencies`: `^0.27.0`), a breaking release from 0.26.1. A consumer still on 0.26.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.27.0 in the same install as this release. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.37.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |

## 0.37.0

### Breaking Changes

- Requires `@effected/glob` 0.26.0 (`peerDependencies`: `^0.26.0`), a breaking release from 0.25.0. A consumer still on 0.25.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.26.0 in the same install as this release. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.36.0

### Breaking Changes

#### `PosixPath.relative` throws on a Windows absolute path

- A drive-letter path with a separator, or a UNC path, used to be read as one relative name and returned a broken path. It now throws.

- **Migration:** convert a platform path with `PosixPath.fromPlatform` first, and ask the `Path` service for a relative path between platform paths.

### Features

- `PosixPath.fromPlatform(path, sep)` converts a platform path (separator `"/"` or `"\\"`) to a POSIX path

- Closes #1567. [#1579][#1579]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.35.0

### Breaking Changes

#### Span names carry the `effected.walker` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.walker.Module.operation`: `Walker.confineRelative` is now `effected.walker.Walker.confineRelative`.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name.

### Features

- New metric `effected.walker.walk.entries`, the directory entries one top-level walk visited [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.34.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |

## 0.33.0

### Breaking Changes

- `PathEscapeReason` gains a new member, `"baseUnresolvable"`, and `"unresolvable"` now means only that the candidate failed to resolve. A `confineReal` or `confineRealSync` call whose trusted base could not be resolved (a permission error, a link loop, a dangling link) used to report `"unresolvable"`; it now reports `"baseUnresolvable"`, with the failure still in `cause`. A base that does not exist yet is not unresolvable and resolves lexically as before.

- Migration: an exhaustive `switch` over `PathEscapeReason` needs a `"baseUnresolvable"` case, and code that treated `"unresolvable"` as "something is wrong with the base or the candidate" should handle the two reasons separately. The base failing is the caller's own directory going wrong; the candidate failing is a path that cannot be verified.

```ts
import { confineReal } from "@effected/walker";
import { Effect } from "effect";

const checked = confineReal("/repo", candidate).pipe(
  Effect.catchTag("PathEscapeError", (error) =>
    error.reason === "baseUnresolvable"
      ? Effect.die(error) // the caller's own base is broken
      : Effect.fail(error), // the candidate could not be verified
  ),
);
```

### Features

#### Accept the base itself with `allowBase`

- New `ConfineOptions { allowBase?: boolean }` is accepted as a trailing argument by `confineRelativeResult`, `confineRelative`, `confineReal` and `confineRealSync` (after `ops` on the sync form). With `allowBase: true`, a candidate that names the base itself (`""`, `.`, `og/..`, or for `confineReal` any path whose real location is the base's) succeeds with the base instead of failing as `empty`. The default stays `false`. Turn it on for a read boundary a caller may name the root of.

## 0.32.0

### Breaking Changes

- `SkippedLink["kind"]` widens from `"directory" | "dangling"` to `"directory" | "dangling" | "special"`. An exhaustive `switch` over it stops compiling until it handles `"special"`
- Code that tests one kind and treats every other link as the remaining one (`if (link.kind === "dangling") … else` handled as a directory link) still compiles, and now sends every special link down that branch. Give `"special"` its own handling

### Features

#### Record mode reports links to devices, FIFOs and sockets

- Under `onUnreadable: "record"`, a symbolic link whose target is neither a regular file nor a directory (`notes.md -> /dev/null`, a FIFO, a socket) is now listed in `links` as a `SkippedLink` of kind `"special"`. It is reported for every such link in a directory the walk reads, whatever the pattern, so record mode now reports every link it neither enters nor matches. Such a link is still never matched or opened. To learn which kind of special file it is, `stat` the link's own path under `cwd`, which follows the link; never `stat` the raw `target` text, which may be relative to the link's directory.

## 0.31.0

### Breaking Changes

- `links` is a required field of `DescendResult` and `DescendEntriesResult`. Code that builds one of those values by hand must add `links: []`

### Features

#### Record mode reports the symbolic links a walk passes over

- Under `onUnreadable: "record"`, `descend`, `descendEntries` and their sync twins return `links`, a list of `SkippedLink` (`path`, the link's raw `target`, and `kind`):

- `"directory"`: a directory link the walk does not enter; with `followSymlinks`, only a link that closes a cycle

- `"dangling"`: a link that cannot be resolved

- Only directories the walk reads are seen, so nothing under a pruned, boundary or out-of-depth directory is reported, and the other modes do no extra work.

- `WalkerSyncFileSystem` gains an optional `readLink`; `nodeWalkerFileSystem` provides it. A sync port without it reports no links.

## 0.30.0

### Breaking Changes

- Requires `@effected/glob` 0.23.0 (`peerDependencies`: `^0.23.0`), a breaking release from 0.22.0. A consumer still on 0.22.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.23.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |

## 0.29.0

### Breaking Changes

- Requires `@effected/glob` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.22.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |

## 0.28.0

### Bug Fixes

#### Dot-segment spellings answer only when they resolve physically

- A level-0 magic walk answers through a spelling only if the path resolves on disk. `f.js/../*.js`, and `link/e/..` without `followSymlinks`, now answer nothing, where they answered through a file or an unfollowed link. Under `followSymlinks`, only a `..` after a link needs a real directory, so `link/./*.js` resolves through the link.

## 0.27.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.26.0

### Breaking Changes

#### `WalkerSyncFileSystem` requires `readFile`

- The sync port gains a required `readFile` member, which answers a file's text as UTF-8 with links followed. A missing path or a directory throws node-shaped `ENOENT` and `EISDIR` errors, like the port's other members.

- To migrate, add the member to a hand-written port. The compiler finds every site. `nodeWalkerFileSystem` and a `@effected/memfs` handle's `sync` port already carry it.

```ts
readFile: (path) => readFileSync(path, "utf8"),
```

#### `descend` reads only directories a match can lie in

- `descend`, `descendEntries`, `descendSync` and `descendEntriesSync` give the same matches and read fewer directories. A pattern with no globstar is never read below the depth its segments reach, and under `dot: false` a hidden directory is entered only when a segment names one, or when the pattern is one `matchBase` could match by basename (a slash-less pattern, one with a `..` segment, or one made only of `**` and `.` segments such as `**/**`), which is never pruned. A read the walk skips cannot fail it, which changes three things:

- `maxDepth` applies only to directories the walk reads, so `packages/*/README.md` under a cap of 1 succeeds on a deep tree. Going past the cap where a match could lie is still a typed `depthExceeded`. Rewrite a test or guard that expected `depthExceeded` from a bounded pattern

- An unreadable directory out of the pattern's reach does not fail the walk under `onUnreadable: "fail"`, and is not recorded under `"record"`. Move a test's unreadable fixture to where a match could lie

- A test that counts reads or spies on the port sees fewer of them. Update the expected list

### Features

#### `Walker.findUpwardSyncWith`

- Climbs to the nearest directory an `accept` function takes, such as the nearest *valid* `package.json`. It takes the directories to try, nearest first, from `ascendSync`, `ascendWithinSync` or `ascendToMarkerSync`, and `accept` answers an `Option` for each. The result is an `Option` of the accepted `dir` and its `value`. `options.cache`, a `Map` or anything with its `get` and `set`, memoizes each directory's answer for hot paths.

#### `PosixPath`

- A root export of synchronous POSIX path functions that never read the working directory, for pure code that cannot put `Path` in `R`: `sep`, `join`, `normalize`, `relative`, `dirname`, `basename`, `extname` and `isAbsolute`. There is no `resolve`, and `relative` throws on a question only a working directory could answer. [#1250][#1250]
- `Walker.findUpwardWith` is the Effect form of the upward search, taking the new `FindUpwardWithOptions`

### Bug Fixes

- Under `matchBase` every match is reachable, including `*.js` and `x/../*.js`
- The literal fast path stats the compiled path and refuses dot segments that pass through a file or symlink [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.25.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |

## 0.25.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.17.0 | 0.18.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.24.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.23.0

### Features

- Added `relativeWithin(base, absolute)` and `relativeWithinSync`, answering the posix base-relative path of an absolute path that physically lies inside `base` as an `Option` (`""` for the base itself, `None` when outside or unverifiable). A path that does not exist yet is resolved from its deepest existing ancestor by default; pass `{ missing: "refuse" }` to answer `None` for any path that does not exist. [#1162][#1162]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1162]: https://github.com/spencerbeggs/effected/pull/1162

## 0.22.0

### Breaking Changes

- `WalkerSyncPath` now needs `sep`, `dirname`, `resolve` and `isAbsolute` as well as `join`. `node:path` already satisfies it; hand-written doubles must add the three members.
- A relative `descend` `cwd` now dies (Effect form) or throws (sync form). Pass an absolute path, for example `path.resolve(cwd)`.
- `confineReal` now refuses every dangling symlink, including one that points back inside the root, because its target cannot be checked.

### Features

- `Walker.ascendToMarker` stops at the nearest directory holding a marker entry and probes nothing above it.

- `Walker.findUpwardAll` returns every hit in the nearest directory so a caller can report an ambiguity.

- Sync twins for every upward IO form and for `ascend`, built on one shared upward machine with the Effect forms.

- `descend` gains `match` (`file`, `directory` or `any`).

- `confineReal` and `confineRealSync` check containment physically, segment by segment, refusing symlink escapes and unresolvable paths. `PathEscapeReason` gains `outside` and `unresolvable`, and `PathEscapeError` gains an optional `cause`.

- Closes #1116, #1117, #1129, #1136.

### Bug Fixes

#### Security

- `confineReal` refuses dangling links, which a link swapped in after the check could otherwise redirect outside the root.
- Win32 drive-less rooted paths (`\repo`, `/repo`) are refused in the `descend` cwd, in `confineReal` base and candidate, in `stopAt`, and in the `ascendWithin` ceiling, instead of being read as inside the current drive's root. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.15.0 | 0.16.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.21.0

### Breaking Changes

- The sync entry field `stat` is renamed `info`.
- The four sync-only result types are gone. `descendSync` and `descendEntriesSync` return the shared `DescendResult` and `DescendEntry`.
- With `followSymlinks` off (the default), a symlinked walk base and a symlinked directory on a literal pattern's path are no longer entered. A literal that is itself a link to a file still matches.

### Features

- `boundaries` stops descent at marker files such as `package.json`, and `descendEntries` returns the stat info the walk already read.
- `@effected/walker/node-sync` provides the Node sync bindings; a memfs handle satisfies the sync port directly.

### Bug Fixes

- Brace-only patterns such as `src/{a,b}.test.ts` returned nothing. Each alternative is now walked from its own root, each directory is read once, and each match is returned once, spelled as the earliest alternative. [#1111][#1111]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.14.0 | 0.15.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.20.1

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.20.0

### Features

#### Confining untrusted relative paths

- `confineRelativeResult(base, candidate)` keeps an untrusted relative path, such as an archive entry or an asset path from a manifest, under `base`. It runs synchronously and returns a `Result<string, PathEscapeError>`. `confineRelative` is the `Effect` twin. Closes #592.

- Both `/` and `\` count as separators. The check refuses each of these and records why on `PathEscapeError` as a `PathEscapeReason`:

- a NUL character

- an absolute form: POSIX `/x`, UNC `\\server\share`, win32 `C:\x` or `C:x`

- a `..` that climbs above `base` after normalisation (`og/../x` is accepted, `og/../../x` is not)

- a path that names `base` itself (`""`, `.`, `og/..`)

- a segment win32 reserves: a `:`, a name made only of dots and spaces, or a device name such as `CON` or `nul.txt`

- On success the value is `base` joined with the normalised path. The check is lexical: it does no IO, does not percent-decode, and does not resolve symlinks. [#1098][#1098]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.19.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.12.0 | 0.13.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.11.0 | 0.12.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.10.1 | 0.11.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.15.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.10.0 | 0.10.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.15.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.14.1

### Documentation

- The README now shows tests providing core's `Path.layer` plus an in-memory `@effected/memfs` volume instead of `FileSystem.layerNoop`. [#902][#902]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#902]: https://github.com/spencerbeggs/effected/pull/902

## 0.14.0

### Features

- `Walker.ascendWithin(start, ceiling, options?)` ascends bounded by a physical ceiling: it stops at the nearest ancestor whose real path equals the ceiling's. `ceiling` is an `Option<string>`, and `Option.none()` ascends exactly as `Walker.ascend(start)` does. Use it with ceilings such as the answer from `Git.repoRoot`, which `ascend`'s lexical `stopAt` never matches when `start` is reached through a symlink, letting the walk run silently to the filesystem root.

### Documentation

- `AscendOptions.stopAt` now documents that it matches lexically, not physically.
- The README states that `descend` and `compileAndExpand` are free functions, not `Walker` statics. [#882][#882]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#882]: https://github.com/spencerbeggs/effected/pull/882

## 0.13.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.12.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.7.0 | 0.8.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.11.0

### Features

#### `descend` accepts `followSymlinks` to enter symlinked directories under a real-path cycle guard

- `DescendOptions.followSymlinks` (default `false`, preserving today's never-descend behaviour) makes `descend` enter symlinked directories. The cycle guard stays underneath the switch, in `@actions/glob`'s `traversalChain` semantics: each descended directory records its real path (`FileSystem.realPath`) on its own branch's ancestor chain, and a directory whose real path is already an ancestor of the current branch closes a cycle and is skipped — so link loops terminate while two sibling links resolving to the same target both enumerate. A link whose real path cannot be resolved is never entered, and the failure follows `onUnreadable` exactly as an unreadable directory does — `NotFound` is a benign race and stays silent, anything else fails typed by default, is recorded under `"record"`, and is forgotten under `"skip"` — so a subtree the walk could not identify is never silently missing from the answer. Following links matches `@actions/glob`'s default `followSymbolicLinks: true` and Node's `fs.promises.readdir(path, { recursive: true })`, so a file reachable only through a symlinked directory is no longer silently absent from the answer — but the cycle guard is `@actions/glob`'s alone: Node's recursive `readdir` keeps no traversal chain and recurses without bound on a link loop. [#781][#781]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#781]: https://github.com/spencerbeggs/effected/pull/781

## 0.10.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.6.1 | 0.7.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.9.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.6.0 | 0.6.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.9.0

### Breaking Changes

#### `descend`'s `onUnreadable: "record"` overload now carries the cause of each unreadable directory

- `DescendResult.unreadable` was `ReadonlyArray<string>`. It is now `ReadonlyArray<UnreadableDirectory>`, where `UnreadableDirectory` is `{ path: string; cause: PlatformError.PlatformError }` — the `readDirectory` failure the walk absorbed now travels with the entry, so a caller reporting why a directory was unreadable no longer needs a second syscall.

- Migrate a path-based check to match on the new shape's `path` field:

```ts
// before
if (result.unreadable.includes("")) { ... }

// after
if (result.unreadable.some((u) => u.path === "")) { ... }
```

- The walk base still records as `path: ""` when it is itself unreadable, and a `NotFound` mid-walk is still never recorded — both unchanged from before.

### Features

- New export `UnreadableDirectory`.

- Closes #648. [#693][#693]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#693]: https://github.com/spencerbeggs/effected/pull/693

## 0.8.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.5.0 | 0.6.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.7.0

### Features

#### `descend` gains an `onUnreadable: "record"` mode

- `descend` accepts a new `onUnreadable: "record"` option, resolving to a `DescendResult` — the matched file paths plus the `cwd`-relative path of every mid-walk directory whose `readDirectory` failed for a reason other than `NotFound` — instead of failing the whole walk (`"fail"`, the default) or silently discarding the unreadable directory (`"skip"`). The walk base itself is reported as the empty string `""` when it is the unreadable directory (#629).

```ts
const result = yield* descend(pattern, { cwd, onUnreadable: "record" });
// result.matches, result.unreadable
```

- Existing calls are unaffected: `descend` is now overloaded, and every call without `onUnreadable: "record"` still resolves to the plain match array it always did.

- The two modes are discriminated by two separate options types rather than by a literal, and `DescendRecordOptions` is exported alongside `DescendOptions` for that reason. `"record"` is deliberately not a member of `DescendOptions`: if it were, a value widened to that type — annotated as such, or passed through a function taking it — would select the array-returning overload at compile time while the walk resolved a `DescendResult` at runtime, and every array method on that result would fail with no type error anywhere. The same narrowing applies to `CompileAndExpandOptions`, which extends it, so `compileAndExpand` cannot be handed `"record"` under its array contract either. [#654][#654]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#654]: https://github.com/spencerbeggs/effected/pull/654

## 0.6.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.4.0 | 0.5.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.5.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.3.0 | 0.4.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.2.2 | 0.3.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.2.1 | 0.2.2 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.3.3

### Refactoring

- `Walker` is now a static class with a private constructor rather than an
  `as const` namespace object. Call syntax is unchanged (`Walker.ascend(...)`);
  each member's TSDoc now ships in the built `.d.ts`, where an `as const`
  object's inferred member types previously dropped it. [#180][#180]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.3.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.2.0 | 0.2.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.3.1

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.3.0

### Features

- ### `compileAndExpand`: compile a glob pattern and expand it against the filesystem, in one call
  ```ts
  import { compileAndExpand } from "@effected/walker";
  import { GlobPatternOptions } from "@effected/glob";

  const files = yield* compileAndExpand("packages/*/src/**/*.ts", {
  	cwd: "/repo",
  	glob: GlobPatternOptions.make({ dot: true }),
  });
  ```
  New `compileAndExpand(pattern, options)` returns `Effect<ReadonlyArray<string>, GlobExpansionError, FileSystem | Path>`, matching FILE paths relative to `options.cwd`. No package previously owned the "compile a pattern and expand it against the filesystem" seam, so a downstream consumer had written four differently-shaped variants of this recipe and ended up with two divergent `dot` semantics inside one package.

  The new `GlobExpansionError` is the single typed failure for the whole recipe: its `cause` is a discriminated union of `GlobPatternError | DescendError`, with a derived `stage` getter (`"compile" | "descend"`) for callers that only need the phase. `CompileAndExpandOptions` extends `DescendOptions` with one addition — `glob`, the options the pattern compiles under — and that field is **deliberately required**, so every call site states its own matching dialect instead of one site silently defaulting and drifting from another.

### Bug Fixes

- ### `Walker.ascend` normalizes `stopAt` before comparing, so an unnormalized ceiling no longer fails open
  `stopAt` matched the ceiling by raw string equality, so a ceiling that named a real ancestor in any form other than its exact resolved spelling matched nothing and the ascent ran silently past it to the filesystem root — the unbounded walk the option exists to prevent. There was no error and no warning; from the call site the bounded walk simply looked like it worked.

  `ascend` now compares each directory's `Path.resolve` form against the resolved ceiling. A trailing separator (`/repo/`), a `.` or `..` segment (`/repo/packages/..`) and a duplicated separator all stop where they name. Normalization is idempotent, so callers already resolving at the call site — `@effected/workspaces`' `WorkspaceRoot.find` does — are unaffected.

  Two points of the contract are unchanged and now pinned by tests: `stopAt` is still **inclusive**, and normalization governs the **comparison only** — the returned chain is still the lexical one derived from `start`, unrewritten, so `ascend` through a symlinked start still follows the path it was given.
  ### A relative `stopAt` is now rejected instead of resolved against the working directory
  `Walker.ascend` requires an **absolute** `stopAt` and rejects a relative one. Pass an absolute path:
  ```ts
  // Before: silently resolved against process.cwd()
  yield* Walker.ascend(start, { stopAt: "packages" });

  // Now: resolve at the call site, where the intended base is known
  yield* Walker.ascend(start, { stopAt: path.resolve("packages") });
  ```
  A cwd-relative ceiling has no fixed meaning: the same `stopAt` bounds the walk at a different directory in a lint-staged hook, in a CLI invoked from a package directory, and under a test runner — and the caller cannot see which one they got. That is the same fail-open failure the raw string comparison above produced, reached through a different door, so `ascend` refuses it rather than guessing. Rejecting costs one `path.resolve` at the site that knows the answer; resolving silently costs a wrong walk that cannot be detected. `ascend` consequently reads `process.cwd()` nowhere.

  The rejection is a **defect** (`Effect.die`), not a typed failure, so `ascend`'s error channel stays `never` and no call site needs to change its own signature. That follows the guard for an invalid `maxDepth` directly above it: a statically-wrong caller-supplied option is bad wiring, not a recoverable condition. It also has to be a defect to work at all — a typed failure would be absorbed by `@effected/config-file`'s resolver contract, which catches every failure into `Option.none()`, and would resurface as a clean-looking "no config file found". `Effect.catch` does not catch defects, so only a defect survives that absorption; a test reconstructs the absorbing caller and pins it.

  Only the **ceiling** is constrained. A relative `start` is still fine and still ascends to the relative root. Absoluteness is judged by the injected `Path` service, so the win32 layer accepts `C:\repo`. [#125][#125]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.1.2 | 0.2.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#125]: https://github.com/spencerbeggs/effected/pull/125

## 0.2.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.1.1 | 0.1.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.2.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.1.0 | 0.1.1 |

## 0.2.0

### Features

- ### Downward glob expansion — `descend`
  `@effected/walker` gains a second traversal primitive alongside the upward `Walker`: `descend(pattern, options)` expands a compiled `@effected/glob` `GlobPattern` under `options.cwd` and returns the matching file paths (POSIX-separated, relative to `cwd`, sorted).
  ```ts
  import { descend } from "@effected/walker";
  import { GlobPattern } from "@effected/glob";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const pattern = yield* GlobPattern.compile("src/**/*.ts");
  	return yield* descend(pattern, { cwd: "/repo" });
  });
  ```
  `DescendOptions` accepts `maxDepth` (default `256`), `prune` (directory names never descended into; defaults to `["node_modules", ".git"]`), and `onUnreadable` (`"fail"` by default, or `"skip"` to absorb an unreadable directory instead of failing).

  The walker is semantics-free — dotfile handling, case folding and every other matching option live on the compiled pattern, not on `descend` itself. Only files match; a symlinked directory is never descended into. An unreadable directory mid-walk or a walk past `maxDepth` fails typed as the new `DescendError`, distinct from the upward walker's per-candidate absorption: a swallowed subtree in a downward enumeration would silently understate membership, so the default is to fail rather than degrade.

  This adds a new peer dependency on `@effected/glob` (type-only: `descend` imports `GlobPattern` as a type and calls its `matches()` method). [#91][#91]

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/glob | peerDependency | added | — | 0.1.0 | [#91][#91] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#91]: https://github.com/spencerbeggs/effected/pull/91

## 0.1.0

### Features

- Upward path traversal as Effect primitives. Ascend the directory chain from a starting path to the filesystem root, find the nearest existing file among per-directory candidates, or find the nearest directory a marker predicate accepts. Every probe absorbs its own failure, so a single unreadable ancestor cannot hide a valid `.git` or `pnpm-workspace.yaml` above it — every public error channel is `never`. `FileSystem` and `Path` arrive from `effect` core through `R`, so no platform package is pulled in, not even in tests.
  ### Ascend and find
  Ascend from a directory, then look for a file in each rung of the chain. `findUpward` scans directory-major, so a nearer `config/.apprc` always beats a distant ancestor's.
  ```ts
  import { Walker } from "@effected/walker";
  import { NodeFileSystem, NodePath } from "@effect/platform-node";
  import { Effect, Layer, Option, Path } from "effect";

  const findConfig = Effect.gen(function* () {
    const path = yield* Path.Path;
    const dirs = yield* Walker.ascend(process.cwd());
    return yield* Walker.findUpward(dirs, (dir) => [path.join(dir, ".apprc")]);
  });

  const PlatformLive = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

  Effect.runPromise(findConfig.pipe(Effect.provide(PlatformLive))).then((found) =>
    console.log(Option.getOrNull(found)),
  );
  // the nearest ".apprc" at or above the cwd, or null when none is found or readable
  ```
  ### Find a root by marker
  `findRoot` is the same loop over the directories themselves, with a marker predicate instead of a filename. The predicate can be expensive — the scan short-circuits at the first match and never probes the rest.
  ```ts
  import { Walker } from "@effected/walker";
  import { Effect, FileSystem, Path } from "effect";

  const findGitRoot = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dirs = yield* Walker.ascend(process.cwd());
    return yield* Walker.findRoot(dirs, (dir) => fs.exists(path.join(dir, ".git")));
  });
  // Effect<Option<string>, never, FileSystem | Path>
  ```
  `Walker.ascend` accepts `stopAt` to halt the ascent inclusively and `maxDepth` (default 256) to cap it; `Walker.firstMatch` exposes the underlying absorbing, short-circuiting scan directly. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
