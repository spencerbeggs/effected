# @effected/memfs

## 0.38.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.38.1

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.38.0

### Breaking Changes

#### `dev` and `ino` are required on stats

- `MemoryFileSystemPortStats` and `MemoryFileSystemVolumeStat` have the required fields `dev` and `ino`.

- **Migration:** code that builds either type by hand, such as a test double for a port, must add both.

#### A directory opens for reading

- `open` of a directory with flag `r` now succeeds, as on a real filesystem, where it failed `EISDIR` before. `stat` and `sync` work on the handle. A read of it fails `EISDIR`, a write `EBADF` and a truncate `EINVAL`. A flag that asks to write still fails `EISDIR` at `open`.

- `fs.stream` of a directory still fails, and its error now names the method `readAlloc` rather than `open`.

- **Migration:** code or tests that expected the `open` itself to fail must expect the failure from the first read instead.

### Features

- `stat`, the inspection view and the ports report the same `dev` and `ino`. Equal values mean the same entry: it keeps its `ino` across a rename or a write, hard links share it, and a volume never reuses one [#1819][#1819]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

## 0.37.0

### Features

- `MemoryFileSystem.marker` and `onEveryCall` run an `interleave` before the first call after a chosen point in the program, so a test can change a file between two steps without counting calls [#1789][#1789]
- `MemoryFileSystem.file`, `directory` and `special` accept `uid` and `gid`, which `stat` reports, so a test can seed a file that belongs to another user. Ownership is recorded and never enforced
- `NodeDirectorySeed.read` copies the owners of a real fixture with `owners: true` [#1787][#1787]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

[#1789]: https://github.com/spencerbeggs/effected/pull/1789

## 0.36.0

### Features

#### Change a path between two calls with `MemoryFileSystem.interleave`

- `MemoryFileSystem.interleave(run, options)` is a fault value that changes the file system right before or right after one real call, as another process could. It stages "this path became a link after it was checked" without a second fiber:

```ts
const swap = MemoryFileSystem.interleave(
  (fs) => fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md"))),
  { path: "/root/a.md" },
);
const Volume = MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } });
```

- `at` picks the side of the call, `when` arms it, `nth` starts at a later matching call, and `times` raises the one run it makes by default. Assert `swap.ran`, so a race that was never staged cannot pass. With `layerFaulty` it works over a real directory too.

#### `wrapFile` keeps the descriptor

- `MemoryFileSystem.wrapFile` forwards the `fd` a file carries, so code that looks for a descriptor finds it on a wrapped file. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.35.0

### Features

- `MemoryFileSystemFaultHandlers` is a new type: a fault map of handlers only, assignable to `MemoryFileSystemFaults`, so it is accepted wherever a fault map is
- `MemoryFileSystem.directoryWritePermission` now answers `MemoryFileSystemFaultHandlers` instead of `MemoryFileSystemFaults`. Every member is a function, so a fault of your own on a member it also checks can fall back to the rule by calling it: `{ ...rule, remove: (path, options) => (path === "/busy" ? Effect.fail(busy) : rule.remove?.(path, options)) }` [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.34.0

### Features

#### Directory write permission as a ready-made fault

- `MemoryFileSystem.directoryWritePermission` is a fault factory that applies POSIX's directory rule: an entry is added to or removed from a directory only when the directory's owner write bit is set. Anything else fails `PermissionDenied` with errno `EACCES`, as the kernel answers. Pass it as `faults` to test code that must remove a tree a build left read-only, such as a Go module cache, without hand-walking the tree in a fault handler.

```ts
const layer = MemoryFileSystem.layerWith(
  { "/cache/pkg/mod/go.mod": "module x", "/cache/pkg/mod": MemoryFileSystem.directory({ mode: 0o555 }) },
  { faults: MemoryFileSystem.directoryWritePermission },
);
```

- It checks `remove` (every non-empty directory of a recursive tree too), `rename`, `makeDirectory`, a creating `writeFile` or `open`, `symlink`, `link`, `copyFile` and the `makeTemp*` members, and each case is also run against the real filesystem. It is opt-in: a volume without it still enforces no mode. [#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.33.0

### Features

#### `MemoryFileSystem.gate`

- A gated fault holds a matching call until the test opens it, then runs the real member. It is the latch an interleaving test stages instead of counting `Effect.yieldNow` turns or sleeping. Register it as the fault of any `Effect`-returning member; a held call completes `arrived` and waits for `release`.

```ts
import { assert, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem } from "effect";

it.effect("a read parked at the gate has not finished", () => {
  const gate = MemoryFileSystem.gate({ path: "/a.txt" });
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const read = yield* Effect.forkChild(fs.readFileString("/a.txt"));
    yield* Deferred.await(gate.arrived);
    assert.isUndefined(read.pollUnsafe());
    yield* Deferred.succeed(gate.release, undefined);
    assert.strictEqual(yield* Fiber.join(read), "a");
  }).pipe(Effect.provide(MemoryFileSystem.layerWith({ "/a.txt": "a" }, { faults: { readFile: gate } })));
});
```

- A gate also observes every call to the member it is registered on, held or not, so an interleaving test can assert on it without a loop of `Effect.yieldNow` turns or a hand-written slow double:

- `calls` counts the calls that reached the member

- `callsTo(path)` counts the ones with `path` among their path arguments, so a test reads it before and after an event for that event's share

- `peak` is the most calls in flight at once, each counted from its arrival to the end of the member it runs: `1` for calls that must run one at a time

- `arrivedWhileHolding` copies every call that arrived while the gate held another, oldest first

- These belong to the gate value, so they add up over every member and build it is registered on and nothing resets them: build a fresh gate per test. Assert a floor on `calls` beside the other two, since `peak` and `arrivedWhileHolding` also hold when the later calls never reached the member. Fork the second caller with `Effect.forkChild(effect, { startImmediately: true })`, or an empty `arrivedWhileHolding` can pass before the second call has had its chance to start.

```ts
import { assert, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem, Semaphore } from "effect";

it.effect("two lookups never overlap", () => {
  const gate = MemoryFileSystem.gate({ times: 1 });
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const lock = yield* Semaphore.make(1);
    const lookup = lock.withPermits(1)(fs.realPath("/a.txt"));
    const first = yield* Effect.forkChild(lookup, { startImmediately: true });
    const second = yield* Effect.forkChild(lookup, { startImmediately: true });
    yield* Deferred.succeed(gate.release, undefined);
    yield* Fiber.joinAll([first, second]);
    assert.deepStrictEqual(gate.arrivedWhileHolding, []);
    assert.strictEqual(gate.peak, 1);
    assert.strictEqual(gate.calls, 2);
  }).pipe(Effect.provide(MemoryFileSystem.layerWith({ "/a.txt": "a" }, { faults: { realPath: gate } })));
});
```

- `path`, `when` and `times` choose which calls are held. A gate on a core member also holds its derived members, so gating `readFile` holds `readFileString`. A gate on `stream`, `sink` or `watch` is rejected at the type level and with a `RangeError`; gate `open` instead. The `MemoryFileSystemGate` and `MemoryFileSystemGateOptions` types are exported.

#### `MemoryFileSystem.layerDying`

- A `FileSystem` whose every member dies, for proving that a program touches no file at all. The die message names the member and the call's path arguments, and a defect cannot be swallowed by a defensive `Effect.catch` in the code under test. Unlike `FileSystem.layerNoop({})`, no member passes silently: `exists` and `remove` succeed there. [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.32.0

### Breaking Changes

#### `realPath` walks `.` and `..` over the resolved path

- `realPath`, on the `FileSystem` service and on the sync port, now matches the current JS `fs.realpath` walk on POSIX. It no longer folds the path lexically. `.` is skipped, and `..` takes the parent of the path resolved so far, after any link before it. A relative link target is appended to the link's directory unfolded, so its own `..` applies after the links in it resolve.

- `missing/..` fails `NotFound` (`ENOENT`, `syscall: "lstat"` on the sync port) instead of answering the parent

- `file/x/..` fails `BadResource` (`ENOTDIR`) instead of answering `file`

- `link/..` is the parent of the link's target, not the directory holding the link

- `a -> sub/../b`, with `sub` a link to `deep/inner`, resolves to `deep/b`, not the `b` beside `a`

- `file/..` and `file/.` still succeed, as on the host

- A sync port built with `pathStyle: "win32"` keeps folding `.` and `..` lexically, in the path and in each link target, as node's win32 `realpath` does.

- **Migration:** a test that expected `realPath` to collapse `..` through a missing entry, a file or a link must now expect the host's answer. Where code needs the lexical parent, normalize the path with `Path.normalize` before you call `realPath`. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.31.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

#### Directory removal and ENOTEMPTY follow the node adapter

- The node adapter changed with Effect 4.2.0, and the volume follows it, as every errno-backed failure does:

- `remove` of a directory without `recursive` now removes an empty directory (with or without `force`, or a trailing slash) instead of failing `Unknown` with `ERR_FS_EISDIR`. A non-empty directory fails `DirectoryNotEmpty` with `ENOTEMPTY`, and a `.` leaf on a directory fails `Unknown` with `EINVAL` (a `..` leaf fails `DirectoryNotEmpty` with `ENOTEMPTY`, as on Linux).

- `ENOTEMPTY` maps to the new `DirectoryNotEmpty` tag everywhere, so renaming a directory onto a non-empty one fails `DirectoryNotEmpty`, not `Unknown`.

- Code that matched `Unknown` or `ERR_FS_EISDIR` for these cases, or relied on `remove` refusing an empty directory, sees the new shape against the volume and against the real disk alike.

#### The recorder reads a glob's PathFilter input

- `FileSystem.glob` takes a `PathFilter.Input`. A recorded `glob` call's `paths` now holds the input's pattern strings (the input itself when it is a string, the strings of an array input, none for a built `PathFilter`) and then `options.root` when given.

### Features

- `normalizationSensitive: false` models a volume that treats canonically equivalent Unicode spellings as one name while keeping the spelling a name was created with, as APFS does; combined with `caseSensitive: false` it is default APFS.

## 0.30.1

### Documentation

- Corrected the TSDoc: an exclusive create onto a special entry fails with `EEXIST`, and a host-parity test now pins that behaviour

## 0.30.0

### Features

#### One hook on every `FileSystem` member

- `MemoryFileSystem.spiesWith(onCall)` returns a spy for every `FileSystem` member, each running the same callback with the member's name, its path arguments and its raw arguments. The result is a complete spies record that needs no cast, so it fits `options.spies`, `MemoryFileSystem.makeSpied` or `MemoryFileSystem.layerSpied` directly. Use it to change the disk at a chosen call.

```ts
import { MemoryFileSystem } from "@effected/memfs";

const seen: Array<string> = [];
const spies = MemoryFileSystem.spiesWith((method, paths) => {
  seen.push(`${method} ${paths.join(" ")}`);
});
// observes whatever FileSystem is provided beneath it
const Hooked = MemoryFileSystem.layerSpied(spies);
```

- `MemoryFileSystem.recorder` also takes an optional `{ onCall }`, which runs before each call is recorded, for a test that needs both the hook and the trace. The new types are `MemoryFileSystemOnCall` and `MemoryFileSystemRecorderOptions`.

## 0.29.0

### Features

#### Record a call trace over any FileSystem

- `MemoryFileSystem.recorder()` returns a trace that spies on every `FileSystem` member, recording each call's `method`, real `args` and path arguments as `paths`. It exposes `calls`, `paths(...methods)` and `clear()`.
- `MemoryFileSystem.makeSpied(base, spies)` and `MemoryFileSystem.layerSpied(spies)` apply spies to any other `FileSystem`, such as the node adapter over a real temp directory, so a test can prove a path was never touched against real files and symlinks.
- New types `MemoryFileSystemCall` and `MemoryFileSystemRecorder`.

```ts
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { MemoryFileSystem } from "@effected/memfs";
import { Layer } from "effect";

const recorder = MemoryFileSystem.recorder();
const OnDisk = MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(NodeFileSystem.layer));
// on the volume instead: MemoryFileSystem.layerWith(seed, { spies: recorder.spies })
```

### Maintenance

- The fault and spy wrapper's member tables are now complete mapped types, so a `FileSystem` member added upstream fails typecheck instead of silently escaping faults and spies.

## 0.28.0

### Breaking Changes

- `MemoryFileSystemSeedEntry` gains `MemoryFileSystemSeedSpecial`, and `MemoryFileSystemVolumeStat.kind` gains `"special"`. An exhaustive `switch` over either stops compiling until it handles the new member
- `MemoryFileSystemPortStats` and `MemoryFileSystemDirent` gain four required predicates. Code that builds one by hand must add them

### Features

#### Seed character devices, block devices, FIFOs and sockets

- `MemoryFileSystem.special(type, { mode, mtime })` seeds a `"CharacterDevice"`, `"BlockDevice"`, `"FIFO"` or `"Socket"` entry, so a test can build a link such as `notes.md -> /dev/null` without faking `stat`.

- `stat` and `lstat` report the entry's `File.Type` with size `0`; directory listings and links resolve it like any other entry, and rename, remove, hard link, `chmod` and `utimes` work on it

- Every content operation (`open` with any flag, `readFile`, `writeFile` and append, `truncate`, `copyFile` from or onto it, `copy` of it) fails typed with errno `ENXIO`. Nothing is fabricated, so this deliberately differs from a real host for devices and FIFOs: a host's `/dev/null` reads empty and accepts writes, and opening a FIFO blocks. `ENXIO` matches the host only for opening a socket on Linux (macOS answers errno 102). Code under test that reads or writes a seeded device or FIFO fails here; give it a regular file, or answer it with an `open` fault

- The sync and promises ports' stats and dirents gain `isCharacterDevice()`, `isBlockDevice()`, `isFIFO()` and `isSocket()`

- `NodeDirectorySeed.read` maps a FIFO, socket or device in a fixture to a special seed entry instead of throwing, without opening it

## 0.27.0

### Features

- `MemoryFileSystem.syncFileSystem` gains `readLink`, with `readlinkSync`'s contract: the final link's stored target, parent links resolved, and node's exact `EINVAL` for a non-link and `ENOENT`, `ENOTDIR` or `ELOOP` for an unreachable path; a memfs handle now gives `@effected/walker`'s sync walk full link reporting

## 0.26.2

### Bug Fixes

- Copying onto `dir/.` or `dir/..` now fails the way `node:fs` does
- Renaming a path involving `/` now fails with the `node:fs` error
- The synchronous `realPath` on win32 reports the same error path as `node:fs`
- `realPath` folds a link target's `..` segments lexically, matching `node:fs`
- A symbolic link with an empty target no longer resolves to its parent directory: `stat`, `realPath`, `readDirectory` and `exists` through it fail `NotFound`, as `node:fs` does
- Copying onto a missing `dir/.` remains a recorded divergence from `node:fs`

## 0.26.1

### Bug Fixes

- A `.` or `..` leaf on a directory now fails with node's errno where it failed `InvalidData` (#1327). `remove` fails `ERR_FS_EISDIR`, or `EINVAL` with `recursive`, and removes nothing. `rename` fails `EBUSY` on either side, which is Linux's errno. `symlink` and `link` fail `EEXIST`.
- The sync port's `realPath` now throws what the JS `realpathSync` throws (#1328). A component that is missing, or sits under a file, fails with `syscall: "lstat"`. A link that does not resolve fails with `syscall: "stat"`. In both cases `path` names the prefix it examined, and `realpath` never appears.

## 0.26.0

### Bug Fixes

#### Paths through a file or a symlinked directory fail as node does

- `remove`, `rename`, `symlink` and `link` fail `ENOTDIR` or `ENOENT` where they failed `InvalidData`

- The ports fail `ENOTDIR` on `file/.` instead of answering the file

- `realPath` folds `.` and `..` lexically first, as `fs.realpath` does

- A caller that matched on `InvalidData` for these cases matches the `PlatformError` reason for the errno instead.

## 0.25.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.24.0

### Bug Fixes

- `NodeSyncFileSystem.layerWithPath` (#1173) now provides the host's own `Path` rather than core's POSIX-only one, so a program using both services reads Windows paths correctly beside the real filesystem. This is not yet exercised on Windows. [#1239][#1239]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.23.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.22.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### readDirectoryEntries and core's glob

- The memory volume and `@effected/memfs/node-sync` implement `FileSystem.readDirectoryEntries`, and the volume's `glob` is now core's derived one; memfs's own matcher is gone. On a case-insensitive volume (`caseSensitive: false`), a wildcard segment matches stored names case-sensitively, so `*.JSON` no longer finds `docs.json`, while a literal segment still folds and keeps the queried spelling. A fault injected on `readDirectoryEntries` now also fails `glob`; a fault on `readDirectory` does not, so a test that must fail every listing faults both. On a case-sensitive volume, check any test asserting a glob's exact result order. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.21.0

### Breaking Changes

- `NodeDirectorySeed` now refuses a symlink that leaves and re-enters the fixture (such as `../fixture/a.txt`), not only one that ends outside it. Rewrite such a link to a path inside the fixture.

### Features

- `NodeDirectorySeed.read` on the `node-sync` subpath seeds a volume from a real fixture directory: sync and byte-exact, absolute under `mountAt` or relative for the `root` option. Symlinks are copied as links, modes only on request, files are capped with `EFBIG`, and FIFOs, sockets and devices are refused (#1125).
- The win32 port answers `realPath` in win32 spelling instead of the POSIX `/C:/repo` form.

### Bug Fixes

#### Security

- `NodeDirectorySeed` closes two escape paths. A link's target is resolved one segment at a time against the real filesystem, following every link on the way, so a dangling link can no longer escape through a lexical check (`sub/up -> ..`, `sub/out -> up/../nope`); a link that leaves the fixture throws `ERR_SEED_SYMLINK_ESCAPE`. A file is read through `O_NOFOLLOW` and checked by `fstat` against the walk's `lstat` (device and inode), so a file swapped for a link or grown past `maxFileBytes` between the check and the read throws `ERR_SEED_CHANGED`.
- `NodeDirectorySeed.read` re-checks a directory before listing it, so a directory swapped for a link (or for another directory) between the walk's check and its listing throws `ERR_SEED_CHANGED`; `mountAt` is trimmed in linear time. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.20.0

### Features

- The sync interface gains `realPath`, which resolves links and throws `ENOENT`, `ENOTDIR` or `ELOOP` with `syscall: "realpath"`. A memfs handle now satisfies walker's sync port directly. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.19.0

### Features

- Closes #901.

#### `layerWithPath`

- `MemoryFileSystem.layerWithPath(seed?, options?)` is `layerWith` with core's `Path.layer` merged in, so one layer provides both `FileSystem` and `Path`. It is available on both layers.

#### Spies

- A new `spies` option takes the same keys as `faults`, but each handler only observes: the call always goes ahead and anything the spy returns is discarded. A spy on a core member also sees the members derived from it, so a `writeFile` spy records `writeFileString` calls too. A spy must not throw; inject failures through `faults`.

```ts
const reads: Array<string> = [];
const Volume = MemoryFileSystem.layerWith(
  { "/config.json": "{}" },
  { spies: { readFile: (path) => void reads.push(path) } },
);
```

#### `wrapFile`

- `MemoryFileSystem.wrapFile(file, overrides)` decorates a `File` returned by `open`, forwarding every member and letting a handler replace one, on the same terms as a fault. Return it from an `open` fault to decorate every handle the filesystem opens.

#### Manual watch events

- `watchEvents: "manual"` stops the volume's own mutations from publishing watch events. The handle's `emit(path, event)` then delivers exactly the events a test chooses, and `watcherCount()` reports how many watchers are subscribed.

#### Sync `readDirectory` with file types

- The sync port's `readDirectory(path, { withFileTypes: true })` returns dirents, matching `readdirSync`. A symlink inside the directory reports `isSymbolicLink()` rather than its target's kind.

#### Windows path spellings on the ports

- Both ports accept `pathStyle: "win32"`. Backslashes become slashes and a drive root `C:` maps onto the volume's `/C:` directory. Errors keep the caller's own spelling.

### Documentation

- The README explains how volume sharing follows layer builds (`Effect.provide`, `@effect/vitest`'s `layer`, and handles) and lists what to expect when migrating a suite from temp directories or hand-rolled doubles. [#1098][#1098]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.18.0

### Features

#### `lstat`

- Every memory filesystem now implements `FileSystem.lstat`, which Effect 4.0.6 requires of a `FileSystem`. It reports a final symbolic link itself (`type: "SymbolicLink"`, a dangling link included) and still follows links earlier in the path, as Node's `lstat` does. `NodeSyncFileSystem` implements it with `lstatSync`, and a fault registered for `lstat` now fires.

### Bug Fixes

- An `EPERM` failure, such as hard-linking a directory, now reports `PermissionDenied` instead of `Unknown`, matching the Node adapter. Code that matched `Unknown` for these failures needs to match `PermissionDenied`. [#1039][#1039]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.17.0

### Breaking Changes

#### File metadata counts are `bigint`

- `stat` now reports `dev`, `ino`, `rdev`, `nlink` and `blocks` as `bigint`, matching core's `FileSystem.File.Info`. `dev` is a `bigint`, and the others are `Option<bigint>`. `mode`, `uid` and `gid` stay `number`. Compare with bigint literals, such as `info.nlink.value === 2n`.

- The `node-sync` adapter now reads these fields from Node as unsigned 64-bit values, the way core's Node adapter does. A device or inode number at or above 2^63 comes back exact. It no longer fails or drops.

### Bug Fixes

#### `watch` calls `onReady`

- `watch` now calls `WatchOptions.onReady` once its subscription is registered, as core requires of a custom watch backend. Code that waits on `onReady` before writing no longer hangs under memfs. A write made after `onReady` is always delivered, and a watch on a missing path fails without calling it. [#1019][#1019]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.16.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.15.0

### Features

- `FileSystem.open` honours `noFollow`: a final-component symlink fails with `BadResource` (`ELOOP`), matching Node. `wx` on a link stays `EEXIST`, and parent links are still followed.
- `File.read` and `File.readAlloc` honour `{ position }`: they read at the offset and leave the cursor untouched. A negative position fails with `BadArgument`.

### Tests

- 13 new differential cases run against the real Node layer. [#1000][#1000]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.14.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.14.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.13.1

### Bug Fixes

- Recursive `makeDirectory` through a dangling or looping symlink component now fails with Node's errno instead of `EEXIST`: `ENOENT` or `ELOOP` for the final component, and `ENOTDIR` for a dangling intermediate component, matching `@effect/platform-node`'s async `mkdir`.
- `MemoryFileSystemHandle.mkdir` now matches `mkdirSync`, reporting `ENOENT` for a dangling intermediate component.
- Handle write and symlink parent-directory creation now reports Node's error when the parent path runs through a dangling symlink. [#902][#902]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#902]: https://github.com/spencerbeggs/effected/pull/902

## 0.13.0

### Breaking Changes

- The constructor family collapsed onto one options bag, `{ root, caseSensitive, faults }`. Every memory layer now also provides `MemoryFileSystem.Volume`, and the seed is optional. This is a `0.x` minor with deliberate DX breaks; every "before" below is the published `0.12.0`.

| Before (`0.12.0`) | After |
| :-- | :-- |
| `layerFaultyWith(seed, faults)` | `layerWith(seed, { faults })` |
| `layerInspectable` | `layer` (it now provides `Volume` too) |
| `layerInspectableWith(seed)` | `layerWith(seed)` |
| `makeInspectable` (a value) | `makeHandle()` |
| `makeInspectableWith(seed)` | `makeHandle(seed)`; `{ fileSystem, volume }` destructuring is unchanged |
| type `MemoryFileSystemInspectable` | type `MemoryFileSystemHandle` |
| `layer` / `layerWith` typed `Layer<FileSystem>` | typed `Layer<FileSystem \| MemoryFileSystemVolume>`; still assignable to `Layer<FileSystem>` |
| an unknown fault key was silently ignored | throws `RangeError` naming the key at construction (a layer build dies) |
| `makeFaulty` / `layerFaulty` accepted a base whose methods live on its prototype | fault keys must be own enumerable function members of the base, so a class-instance base throws; wrap it in `FileSystem.make({ ... })` first |
| sync-port errors read `ENOENT: readFile '/x'`, with syscall `readFile` or `readDirectory` | node's exact message (`ENOENT: no such file or directory, open '/x'`) and syscall (`open`, `read`, `scandir`); update any matcher on `message` or `syscall` |
| reading a directory through the sync port threw `EISDIR: readFile '<path>'` with `path` set | `EISDIR: illegal operation on a directory, read`, with no `path`, byte-identical to node |
| a sync-port path through a regular file failed `ENOENT` (`/file/child`) or resolved as if the file were a directory (`/file/..`, `/file/`) | fails `ENOTDIR`, as node does; `exists` is `false` |
| a symbolic-link cycle through the sync port failed `ENOENT` | fails `ELOOP` (`exists` stays `false`) |
| `MemoryFileSystemSyncFileSystem` had four members | it also requires `stat` and `lstat`; a hand-implemented object no longer typechecks |
| `MemoryFileSystemVolume` had no `lstat` | it requires `lstat`; a hand-implemented object no longer typechecks |

```ts
// before
MemoryFileSystem.layerFaultyWith(seed, faults);
// after
MemoryFileSystem.layerWith(seed, { faults });
```

### Features

#### Options bag and handles

- `makeSync` and `makeHandle` return a handle carrying the filesystem, the volume, the sync and promises ports, and a ready-made layer. Its `write`, `mkdir`, `remove` and `symlink` mutators resolve relative paths against `options.root`, `handle.root` exposes it, and `handle.withFaults` returns faulted ports over the same volume. `root` is a join base: relative seed keys, including `..` keys, join it.

#### Case-insensitive, case-preserving volumes

- `caseSensitive: false` models a case-insensitive, case-preserving filesystem, checked against APFS on a real host. Closes #874.

#### Sync and promises ports

- `syncFileSystem` gains `stat`, `lstat` and faults, and there is a new `promisesFileSystem` port
- `volume.lstat` inspects a path without following links
- `MemoryFileSystem.errno` builds node-shaped errno errors
- Port errors carry node-exact messages and syscalls

#### `@effected/memfs/node-sync`

- New subpath exporting `NodeSyncFileSystem`, a read-only synchronous Node `FileSystem` for running an Effect program under `Effect.runSync` from a synchronous host API, such as a bundler config. Its read members match `@effect/platform-node` value for value and failure for failure; every other member is a defect. Closes #532.

- Closes #887, #874, #532. [#890][#890]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#890]: https://github.com/spencerbeggs/effected/pull/890

## 0.12.0

### Features

- `MemoryFileSystem.die(defect)` is a fault handler that fails a member as a defect, which `Effect.catch` cannot absorb.
- `makeFaulty`, `layerFaulty` and `layerFaultyWith` accept a `(base) => faults` factory as well as a fault map. `base` is the unfaulted volume, so a handler can rewrite arguments and delegate to it. The factory type is exported as `MemoryFileSystemFaultsFactory`. [#882][#882]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#882]: https://github.com/spencerbeggs/effected/pull/882

## 0.11.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.10.0

### Breaking Changes

- Every failure the volume raises now matches the shape `@effect/platform-node`
  gives it: node's errno rides on `reason.cause.code`, and the `_tag` is
  derived from that code by the node adapter's own mapping (`ENOENT` →
  `NotFound`, `EEXIST` → `AlreadyExists`, `EISDIR`/`ENOTDIR`/`ELOOP` →
  `BadResource`, everything else — `EINVAL`, `ENOTEMPTY`, `EBADF`, `EPERM` and
  more — `Unknown`). Several tags change as a result, and several outcomes
  that used to fail now succeed:

- `readLink` on a non-link now fails `Unknown`/`EINVAL`, not `BadResource`.

- `link` targeting a directory now fails `Unknown`/`EPERM`, not
  `PermissionDenied`.

- `mkdir` through a path that passes through a file now fails
  `BadResource`, not `AlreadyExists`.

- A closed or wrong-mode file handle now fails `Unknown`/`EBADF` or
  `Unknown`/`EINVAL`, not `BadResource`.

- Removing an empty directory without `recursive` now **fails**
  (`Unknown`/`ERR_FS_EISDIR`) where it used to succeed, and removing a
  non-empty one without `recursive` fails the same way, not `BadResource`
  ("directory is not empty").

- `copy` of a file onto itself, or onto its own hard link, now fails
  `Unknown`/`ERR_FS_CP_EINVAL` whatever `overwrite` says. The same-entry
  check now outranks the `overwrite: false` refusal, so a default
  `copy(f, f)` that used to fail `AlreadyExists` now fails
  `ERR_FS_CP_EINVAL`, and with `overwrite: true`, which used to succeed as a
  no-op, it now **fails**. A directory copied onto or into itself fails the
  same code, not `BadResource`.

- A `copy` kind mismatch (a directory onto a file, a file onto a directory,
  at the top or anywhere in the tree) now fails `Unknown` with
  `ERR_FS_CP_DIR_TO_NON_DIR` or `ERR_FS_CP_NON_DIR_TO_DIR` whatever
  `overwrite` says: it outranks the `overwrite: false` refusal, so the
  mismatch is reported where `AlreadyExists` used to be, and it replaces
  the `BadResource` an overwriting copy used to fail with.

- A non-recursive `mkdir("/")` now fails `AlreadyExists`/`EEXIST`, not
  `BadResource`.

- Renaming or removing a path written with a trailing `dir/`, a recursive
  `mkdir("/")`, a `glob` from a bad root (now matches `[]` instead of
  failing) and a negative `truncate` (now clamped instead of failing) now
  **succeed** where they used to fail.

- `utimes`' error `method` is now `"utime"`, matching the real platform.

- A NUL byte in a path now fails `BadArgument`.

- A test asserting on the old tags or outcomes needs updating; a test that
  already only checks the volume's behaviour against `@effect/platform-node`
  directly is unaffected. [#840][#840]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#840]: https://github.com/spencerbeggs/effected/pull/840

## 0.9.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.8.1

### Documentation

- `MemoryFileSystem.layerInspectableWith` now documents the per-provide re-seed consequence for write assertions: resolving `Volume` under a second `Effect.provide` of the same layer value observes a fresh volume holding only the seed, so a post-run "nothing was written" assertion passes vacuously. Resolve `Volume` inside the provided program, or pin identity with `MemoryFileSystem.makeInspectableWith`.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.8.0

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

## 0.7.1

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.7.0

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
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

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
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.5.0

### Features

- ### Sync inspection of directories and modification times
  `MemoryFileSystemVolume` gains three members for inspecting a seeded volume without going through the `FileSystem` service:
  - `readDirectory(path)` — the entry names directly inside a directory, or `undefined` when nothing is there
  - `isDirectory(path)` — whether `path` holds a directory
  - `mtime(path)` — the entry's modification time as epoch milliseconds, or `undefined` when nothing is there

  All three are literal: a symbolic link is never followed, even one pointing at a directory. Absence is always `undefined`, never a fabricated `[]` or `0` — those are legitimate answers (an empty directory, the epoch) that must not be confused with "nothing here."
  ### A synchronous `node:fs`-shaped adapter
  `MemoryFileSystem.syncFileSystem(volume)` adapts a volume to the `node:fs` synchronous subset (`exists`, `readFile`, `readDirectory`, `isDirectory`) for code that takes an *injected* sync filesystem port instead of requiring `FileSystem` from the environment:
  ```ts
  const volume = yield* MemoryFileSystem.Volume;
  const sync = MemoryFileSystem.syncFileSystem(volume);
  sync.readDirectory("/repo"); // => ["package.json", "packages"]
  ```
  Because the shape is satisfied structurally, this adapter works anywhere the same four operations are expected — including `@effected/workspaces`'s `SyncFileSystem` — with no import in either direction. Unlike the inspection view, absence here throws (carrying `code`, `syscall` and `path`), since a synchronous signature has no other failure channel. This is not a general escape hatch: code that calls `node:fs` directly still doesn't see the volume.
  ### Seeding a modification time
  `MemoryFileSystem.file(content, { mode, mtime })` now accepts an `mtime` option (epoch milliseconds) to give a seeded entry an explicit modification time, for tests that need one file to read as older than another.

  Two behaviors are easy to trip on:
  - `FileSystem.utimes` reads a bare number as Unix **seconds** (matching `fs.utimesSync`), while the seed option is milliseconds — seeding converts through a `Date` internally.
  - The volume stamps writes from the Effect `Clock`, so every write under `it.effect` reads as mtime `0` until the clock is advanced with `TestClock`.

### Bug Fixes

- `MemoryFileSystemVolume.has("/")` incorrectly answered `false` for the volume root, which always exists. `has`, `isDirectory`, `readDirectory` and `mtime` now all agree on `/`. [#445][#445]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#445]: https://github.com/spencerbeggs/effected/pull/445

## 0.4.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.3.0

### Features

- ### Volume inspection for write-path test assertions
  `MemoryFileSystem.layerInspectable` and `layerInspectableWith(seed)` provide the standard `FileSystem` service together with a new `MemoryFileSystem.Volume` service inspecting the same volume instance — within one build, a write through the filesystem is immediately visible to the volume view. The existing constructors are unchanged and never carry the extra service.

  `Volume` exposes pure synchronous reads over live state — `snapshot()` (every regular file as path → bytes), `text(path)`, `bytes(path)`, `has(path)` and `paths()` — so an assertion reads content back without threading an Effect. Honest absence carries to the sync view: `text`/`bytes` answer `undefined` for a path holding no regular file, and `""` only ever means a genuinely empty file. Symbolic links are never followed in the view; returned byte arrays are defensive copies.

  `makeInspectable` and `makeInspectableWith(seed)` build the `{ fileSystem, volume }` pair value-level — the form for tests that assert after the effect runs: build the pair once, wrap the filesystem in `Layer.succeed` (optionally decorated by `makeFaulty` first), and let assertions read the pinned volume. To inspect under fault injection at the layer level, compose `layerFaulty(faults).pipe(Layer.provideMerge(inspectable))`.

### Documentation

- `layerFaulty` now points at `layerFaultyWith({}, faults)` for the no-seed case (which needs no base `FileSystem` in `R`) and documents delegate-by-default as a supported spy pattern [#386][#386]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#386]: https://github.com/spencerbeggs/effected/pull/386

## 0.2.0

### Features

- ### Fault injection over a real volume
  `MemoryFileSystem.layerFaulty(faults)` wraps whatever `FileSystem` is provided beneath it — compose as `layerFaulty({...}).pipe(Layer.provide(volume))` — and delegates every call by default: a handler returning `undefined` falls through to the real filesystem, so a test names only the operation it wants to fail while everything else runs against the volume. Handlers receive the real call arguments, letting predicates key on path or mode, and injected faults are type-constrained to each method's own `PlatformError` channel, so a bare `Error` does not compile.

  Every function member of the `FileSystem` service is interceptable, including the derived members (`exists`, `readFileString`, `writeFileString`, `stream`, `sink`) — a fault on a core method like `open` or `readFile` propagates coherently into the members derived from it, and each derived member also intercepts directly. `makeFaulty(base, faults)` is the pure wrapper over any filesystem value; `layerFaultyWith(seed, faults)` combines seeding and faults in one layer.
  ### Transient faults
  `MemoryFileSystem.failTimes(times, error)` fails the first `times` executions of a method, then delegates forever — the shape a retry-policy test needs. Dispatch is per execution, so `Effect.retry` attempts consume failures; counters arm per volume build, so `Layer.fresh` re-arms them.
  ### Seeds for directories, symlinks and modes
  Seed entries widen beyond file contents: `MemoryFileSystem.directory({ mode })` expresses an empty directory, `MemoryFileSystem.symlink(target)` a symlink (dangling targets allowed), and `MemoryFileSystem.file(content, { mode })` a file with an initial mode — one seed literal describes a whole tree. Plain `string`/`Uint8Array` entries behave exactly as before.

### Documentation

- States explicitly that permission modes are recorded and readable via `stat` but never enforced on any operation; fault injection is the intended way to exercise permission-failure paths
- Corrects the `layerWith` memoization guidance: volume sharing is per build, not per layer value — two separate `Effect.provide` calls re-seed independently; sharing a volume across effects takes one provide over one composed program, and `Layer.fresh` isolates consumers within a single build graph [#382][#382]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#382]: https://github.com/spencerbeggs/effected/pull/382

## 0.1.0

### Features

- ### `@effected/memfs` — an in-memory `FileSystem`
  First release. `MemoryFileSystem` is an in-memory implementation of core Effect's `FileSystem` service: an isolated virtual POSIX volume — files, directories, symlinks, hard links, open descriptors, globbing, watching — behind the standard `FileSystem.FileSystem` key, for tests and dry-run programs that need filesystem behavior without host filesystem IO.
  ```ts
  import { MemoryFileSystem } from "@effected/memfs";
  import { Effect, FileSystem } from "effect";

  const program = Effect.gen(function* () {
  	const fs = yield* FileSystem.FileSystem;
  	return yield* fs.readFileString("/repo/package.json");
  });

  const SeededFs = MemoryFileSystem.layerWith({
  	"/repo/package.json": `{ "name": "fixture" }`,
  });

  program.pipe(Effect.provide(SeededFs));
  ```
  `MemoryFileSystem.layer` / `.make` build an empty volume; `.layerWith(seed)` / `.makeWith(seed)` pre-populate one from a `path → content` map. The founding contract is **honest absence**: reading, statting, or opening (without a create flag) a path nothing seeded fails typed with a `NotFound` `SystemError` — the volume never fabricates content.

  The engine is a vendored port, with attribution, of Effect-TS/effect PR #6573 (pinned `c0528bd5`) and the conformance suite of PR #6555 — carrying a documented sunset for whenever core ships its own in-memory backend. It has zero `@effected/*` dependencies (`effect` is the only peer), so any package in the kit — this one included — can devDepend on it for tests without creating a cycle. [#366][#366]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#366]: https://github.com/spencerbeggs/effected/pull/366
