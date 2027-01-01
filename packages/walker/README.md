# @effected/walker

[![npm](https://img.shields.io/npm/v/@effected%2Fwalker?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/walker)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Path traversal as Effect primitives. `Walker.ascend` gives you the directory chain from a starting path to the filesystem root; `Walker.findUpward` returns the nearest existing file among per-directory candidates; `Walker.firstMatch` returns the nearest directory a marker predicate accepts. Every probe absorbs its own failure, so a single unreadable ancestor cannot hide a valid `.git` or `pnpm-workspace.yaml` above it. Going the other way, `Descend.descend` expands a compiled [`@effected/glob`](https://www.npmjs.com/package/@effected/glob) pattern under a directory into the matching file paths — sorted, symlink-safe, and typed about unreadable subtrees instead of silently swallowing them. `FileSystem` and `Path` arrive from `effect` core, so no platform package is pulled in — not even in tests.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on stable
> Effect v4 (`effect` `~4.1.0`) and still in `0.x` development. Stable Effect
> makes a kit `1.0.0` possible, not automatic. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version — even a
> package marked *stable* before `1.0.0` can introduce a breaking change by
> accident, and an exact pin turns that into a type-check error rather than a
> runtime surprise. Full policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/walker

Walking up a directory tree looks like four lines of code until you meet the edges, and the edges are where the hand-rolled version quietly gets it wrong. If a probe on one ancestor fails — an `EACCES` on a directory you had no business reading anyway — the naive loop propagates that error and the whole search fails, so an unreadable directory hides the workspace root sitting one level above it. Walker absorbs each probe individually: a failed probe means "this candidate did not match", never "abort the scan". Every upward error channel is `never` as a result, and the trade is stated up front rather than discovered later — not-found and cannot-look are deliberately indistinguishable, because discovery is best-effort. The downward walk makes the opposite call on purpose: an unreadable subtree during glob expansion fails typed by default, because "no matches there" would be a wrong answer dressed as an empty one.

The other edges get the same treatment. Absorption uses `Effect.catch`, which catches failures and not defects, so a predicate that *throws* is still programmer error and still surfaces. `findUpward` scans directory-major — every candidate in the nearest directory is exhausted before ascending — so a distant ancestor's `.apprc` can never beat a nearer `config/.apprc`. `maxDepth` must be a positive integer: `NaN`, `2.5` and `0` are defects rather than a silently empty chain, which is the failure mode that looks exactly like "nothing found". And `start` is required — walker never reads `process.cwd()` on your behalf.

## Install

```bash
npm install @effected/walker effect
```

```bash
pnpm add @effected/walker effect
```

Requires Node.js >=24.11.0. `effect` v4 and `@effected/glob` are peer dependencies — walker's one runtime dependency is `@effected/telemetry` (which itself depends only on `effect`), and the glob peer is consumed as types plus `matches()` calls only.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

`Path` and `FileSystem` come from `effect` core, not from a platform package, so a consumer provides them once at the edge (`@effect/platform-node` on Node, `@effect/platform-bun` on Bun) and a test provides core's `Path.layer` plus an in-memory volume from `@effected/memfs` — no platform package installed.

## Quick start

Ascend from a directory, then look for a file in each rung of the chain:

```ts
import { Walker } from "@effected/walker";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { Effect, Layer, Option, Path } from "effect";

const findConfig = Effect.gen(function* () {
  const path = yield* Path.Path;
  const dirs = yield* Walker.ascend(process.cwd());
  return yield* Walker.findUpward(dirs, (dir) => [path.join(dir, ".apprc")]);
});

const PlatformLive = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

Effect.runPromise(findConfig.pipe(Effect.provide(PlatformLive))).then((found) => console.log(Option.getOrNull(found)));
// the path of the nearest ".apprc" at or above the cwd, e.g. "/home/you/project/.apprc"
// null when no ancestor had one — or when the one that did could not be read
```

`firstMatch` is the same loop over the directories themselves, with a marker predicate instead of a filename:

```ts
import { Walker } from "@effected/walker";
import { Effect, FileSystem, Path } from "effect";

const findGitRoot = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dirs = yield* Walker.ascend(process.cwd());
  return yield* Walker.firstMatch(dirs, (dir) => fs.exists(path.join(dir, ".git")));
});
// Effect<Option<string>, never, FileSystem | Path> — the predicate's failures are absorbed per directory
```

The same shape finds a repository root another user cannot have planted, without running git, by comparing owners. `FileSystem.lstat` describes a link itself, where `stat` would answer the owner of whatever it points at:

```ts
import { Walker } from "@effected/walker";
import { Effect, FileSystem, Option, Path } from "effect";

const ownedBy = (uid: number) => (dir: string, marker: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.stat(dir);
    const entry = yield* fs.lstat(path.join(dir, marker));
    return entry.type !== "SymbolicLink" && [directory, entry].every((info) => Option.contains(info.uid, uid));
  });

// `uid` is `process.getuid()`, which Windows does not have.
const findOwnRoot = (start: string, uid: number) =>
  Effect.gen(function* () {
    const dirs = yield* Walker.ascend(start);
    return yield* Walker.firstMatch(dirs, (dir) => ownedBy(uid)(dir, ".git"));
  });
```

It checks ownership only: it reads no git configuration, so it does not honour `safe.directory`, and it climbs past a repository it refuses, where git stops with an error.

The predicate can be expensive — reading and parsing a `package.json` to decide whether a directory is a workspace root, say — because the scan short-circuits at the first match and never probes the rest.

## Features

Every export is a namespace: the upward walk is `Walker`, the downward walk is `Descend`, with `DescendSync` for a caller with no Effect runtime, and there is no `Walker.descend`.

```ts
import { Confine, ConfineByRegion, Descend, Expand, PosixPath, Walker } from "@effected/walker";
import { NodeSyncPort } from "@effected/walker/node";
```

Each module of the root is also a subpath of the same name, such as `@effected/walker/PosixPath`. Under esbuild, import the subpath to drop the members you do not use: esbuild keeps every member of a namespace it reaches through the root. `@effected/walker/node` is the one entry that imports `node:` modules. Its `NodeSyncPort` holds `fileSystem`, `path` and both as `ops`, the port every `*Sync` form takes; a module behind `./node` has no subpath.

- `Walker.ascend(start, options?)` — the directory chain from `start` toward the filesystem root, nearest first. `stopAt` halts the ascent inclusively — it must be absolute, and is matched in normalized form, so a trailing separator or a `.`/`..` segment still stops where it names; a relative ceiling is a defect rather than being resolved against the working directory, exactly as an invalid `maxDepth` is. `maxDepth` (default 256) caps the chain. Lexical, not physical: `Path.dirname` does not resolve symlinks, so ascending out of a symlinked directory follows the path you were given.
- `Walker.ascendWithin(start, ceiling, options?)` — `ascend` bounded by a physical ceiling, passed as an `Option<string>` so an unbounded walk is only ever asked for explicitly (`Option.none()` behaves exactly like `ascend(start)`, the answer outside any repository): it stops at the nearest directory whose real path is the ceiling's real path. Reach for it when the ceiling resolves symlinks — `Git.repoRoot` does — because `ascend`'s lexical `stopAt` never matches such a ceiling from a start reached through a symlink (every macOS tmpdir, any symlinked checkout), and the ascent runs to the filesystem root. The chain stays lexical; a ceiling the chain already spells costs no I/O, and an ancestor whose `realPath` fails is absorbed as "not the ceiling".
- `Walker.ascendToMarker(start, markers, options?)` — `ascend` stopped at the nearest directory holding any of `markers` (entry names such as `.git`, of any kind), inclusive. With no marker anywhere the chain runs to the filesystem root. `options.accept` judges each marker found, `(dir, marker) => Effect<boolean, E, R>`: one it refuses does not stop the walk, the refused directory stays in the chain, and a directory counts as refused only when every marker it holds is. The predicate's own failure is not absorbed; it fails the walk. When every marker is refused the chain runs to the root too, so use `firstMatch` with the same predicate to learn *which* directory was accepted. `Walker.ascendToMarkerSync` takes the same option with a plain `boolean` answer.
- `Walker.firstMatch(candidates, predicate)` — the first candidate the predicate accepts. Absorbs each predicate failure individually and short-circuits at the first match. Over the directories `ascend` gives, it answers the nearest one that is a root.
- `Walker.findUpward(dirs, candidatesFor)` — the first existing path, directory-major: every candidate in the nearest directory is tried before ascending.
- `Descend.descend(pattern, options)` — the file paths a compiled `@effected/glob` pattern selects under `cwd`, POSIX separators, sorted. `onUnreadable` decides what an unreadable directory mid-walk means: `"fail"` (the default) raises a typed `Descend.DescendError`, `"skip"` continues past it and forgets it, and `"record"` continues past it and returns a `Descend.Result` — `{ matches, unreadable, links }`, where each `Descend.UnreadableDirectory` carries the directory's `cwd`-relative `path` and the `PlatformError` it failed with, so a report never has to re-read the directory to learn why. The walk base records as `path: ""`, and a directory that vanished mid-walk (`NotFound`) is a benign race, never recorded. `followSymlinks` (default `false`) decides symlinked directories: by default they are never entered (cycle safety); under `true` they are descended under `@actions/glob`'s `traversalChain` cycle guard — a directory is a cycle only when its real path is already an ancestor of the current branch, so link loops terminate while two sibling links resolving to the same target both enumerate; a link whose real path cannot be resolved is never entered, and that failure follows `onUnreadable` exactly as an unreadable directory does — matching `@actions/glob`'s default `followSymbolicLinks: true` (Node's recursive `readdir` also follows links, but keeps no traversal chain and recurses without bound on a loop).
- `Descend.descend` reads only the directories a match can lie in. Without a globstar it never reads deeper than the pattern's segments can reach, so `packages/*/README.md` reads `packages` and each `packages/<name>` and nothing below them; and under `dot: false` it never enters a hidden directory unless a segment of the pattern names one. Neither bound changes what matches, and `maxDepth` applies only to directories the walk actually reads.
- `Walker.findUpwardSyncWith(dirs, accept, options?)` — the nearest directory in `dirs` that `accept` takes (`accept` answers an `Option`), with the value it answered, or `Option.none()`. It searches upward and validates what it finds, synchronously: an `accept` that reads and parses `package.json` and answers `Option.none()` for one that is missing or malformed finds the nearest *valid* manifest. Take `dirs` from `ascendSync`, `ascendWithinSync` or `ascendToMarkerSync`, so it stops where they stop. `options.cache` (a `Map<string, Option<A>>`, or anything with its `get` and `set`) memoizes each directory's answer, rejections included, so a hot path asks about each ancestor once; invalidating it is the caller's job.
- `Walker.findUpwardWith(dirs, accept, options?)` — `findUpwardSyncWith` with an effectful `accept` (`dir => Effect<Option<A>, E, R>`), over the chains `ascend`, `ascendWithin` and `ascendToMarker` give. Same scan, same `options.cache`. A failure of `accept` fails the search and caches nothing for that directory; recover inside `accept` to treat a failed read as "not valid".
- `SyncPort.FileSystem.readFile(path)` — the sync port reads files too, as UTF-8 text (`readFileSync(path, "utf8")` in `NodeSyncPort.fileSystem`, and what an `@effected/memfs` handle's `sync` port answers), so code that walks and then reads what it found needs one port.
- `PosixPath` — POSIX path arithmetic as plain synchronous functions that never read the working directory: `join`, `normalize`, `relative`, `dirname`, `basename`, `extname`, `isAbsolute` and `sep`, ported from the POSIX implementation behind core's `Path.layer` and giving its answers. There is no `resolve`. `relative` answers two absolute paths as core does, and two relative paths whenever the answer does not depend on the working directory's name; otherwise it throws. Every member takes POSIX paths only: `PosixPath.fromPlatform(path, sep)` converts a platform path given the platform's separator (`Path.sep`), unchanged under `"/"` and with every backslash turned into `/` under `"\\"`, and it throws for a drive-relative `C:foo`. `relative` throws when either path is spelled as a Windows absolute path (`C:\proj`, `C:/proj`, `\\server\share`) instead of answering a broken path, so compute the relative path between two platform paths with `Path.relative` and convert its answer. Reach for it in pure code that cannot put `Path` in `R`; keep `Path` in `R` wherever the platform should choose POSIX or win32.
- `Expand.compileAndExpand(pattern, options)` — `Descend.descend` from a glob **string**: compiles it with `@effected/glob` (`options.glob`) and expands it, failing typed with `Expand.GlobExpansionError` when the pattern does not compile.
- `Confine.relativeResult(base, candidate)` — keep an untrusted relative path (an archive entry, a manifest's asset path) under `base`, synchronously, as a `Result<string, Confine.PathEscapeError>`. Both `/` and `\` are separators; a NUL character, an absolute form (POSIX `/x`, UNC `\\server\share`, win32 `C:\x` or `C:x`), a `..` that climbs above `base` after normalisation (`og/../x` is fine, `og/../../x` is not) a path naming `base` itself (`""`, `.`, `og/..`), and a segment win32 reserves (a `:` such as an alternate data stream, dots and spaces only, a device name such as `CON` or `nul.txt`) are refused, with the reason on the error. Lexical and IO-free, with no percent-decoding; the success value is `base` joined with the normalised path. Symlinks are out of scope: the check is lexical. `Confine.relative(base, candidate)` is the `Effect` twin. Both take `{ allowBase: true }` as a third argument to accept a candidate naming `base` itself (answering `base`) instead of refusing it as `empty`; `Confine.real` and `Confine.realSync` take the same option.
- `ConfineByRegion.confineByRegion(target, { regions })` — resolve an absolute path, refusing it when a link on the way leads out of the directory tree that stores the link. Name the trees you do not trust as much as your own, such as repositories mounted inside a project, as `regions: [{ name, real }]`, each `real` being the directory's absolute path. A region is recognised by device and inode, so another case, a link on the way to it, a macOS firmlink or a bind mount does not hide it. Not recognised are a second view with a device or numbers of its own (a network share, an overlay, FUSE, macOS's `/.vol`), a directory inside a region that is mounted elsewhere too, and a region bind-mounted into itself and given by the inner path. A region's link that leaves is also accepted when it ends in another directory that agrees with the region in device, inode, name and parent, as a snapshot can. Only the owner or an administrator can set any of these up. Where the platform reports no device and inode, the path decides: a spelling that differs in case or normalization alone is refused, and a firmlink or a bind mount is not seen. A region that is itself a link refuses every call (`"unresolvable"`), and so does one whose entry cannot be read (`"unreadable"`); one with no directory at its path holds nothing. A link stored in a region must end inside the innermost region that holds it; a link stored in none is yours and may lead anywhere. It answers `{ real, exists, within }`, `within` naming the regions that contain `real`, outermost first, or fails with `ConfineByRegion.RegionEscapeError`, whose `region`, `link` and `reason` (`"leaves"`, `"unresolvable"` or `"unreadable"`) say what stopped it; no `region` means the failure is in your own part of the filesystem. `Confine.real` asks the other question, whether the path ends inside one base. `ConfineByRegion.confineByRegionSync(target, { regions }, ops)` is the synchronous twin, as a `Result`. A link swapped in between the check and the use is not covered.

## License

[MIT](LICENSE)
