---
type: Module
title: "@effected/memfs"
description: An in-memory implementation of core Effect's FileSystem service — an isolated virtual POSIX volume the kit's tests use as their filesystem double.
status: stable
x-okfit-kind: package
resource: ../../packages/memfs
x-okfit-layer: L1
tags:
  - testing
  - architecture
sources:
  - id: package-json
    resource: ../../packages/memfs/package.json
  - id: claude-md
    resource: ../../packages/memfs/CLAUDE.md
  - id: volume-internal
    resource: ../../packages/memfs/src/internal/volume.ts
  - id: memory-filesystem
    resource: ../../packages/memfs/src/MemoryFileSystem.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-01T21:38:08Z
x-okfit-integrity:
  generated:
    body: 1047aae2428805ff
---

# @effected/memfs

`@effected/memfs` is an in-memory implementation of core Effect's
`FileSystem` service: an isolated virtual POSIX volume — files,
directories, symlinks, hard links, open descriptors, temp resources,
globbing, watching — behind the standard `FileSystem.FileSystem` key, so
any program or test that requires `FileSystem` in `R` runs against it
unchanged. It exists because core ships only `FileSystem.layerNoop`,
which is deny-by-default, so every hand stub encodes only what its
author remembered; one such stub answered an unarranged read with `""`
instead of failing and caused a silent-changeset-drop bug downstream
(effected#249).

The founding contract is **honest absence**: a read of a path nothing
seeded fails typed (`SystemError` reason `NotFound`), never fabricates
content. It recurs three times in this design — in the service, in the
[volume inspection view](#volume-inspection), and in
[the ports](#the-ports) — and each recurrence is
deliberate.

## The vendored port

The engine is a port with attribution of two unmerged upstream
contributions, pinned by SHA:

- **Engine**: Effect-TS/effect PR #6573 "feat: add MemoryFileSystem
  module" by lloydrichards, built on fubhy's design in effect-smol PR
  #456. Pinned head `c0528bd5cf12154aa95a7ceec243fd2045876853`. MIT,
  Effectful Technologies Inc.[^volume-internal]
- **Conformance suite**: Effect-TS/effect PR #6555 "test: add file
  system test suite" (`FileSystemTest.ts`, a contract suite
  parameterized over any `Layer<FileSystem, unknown>`), same author.
  Pinned head `2492ba9df1c0fd25a2119aace82dafb2b7b8e77c`.

Vendored rather than waited-for because both PRs sat unmerged for months
with neither queued, and the kit needed the capability immediately.
**Sunset clause**: the release in which core's `effect` ships a
`MemoryFileSystem` module, this package is deprecated in favor of it —
the module name `MemoryFileSystem` deliberately mirrors upstream so the
migration is an import-path change. **`NodeSyncFileSystem` needs re-homing,
not deletion**: it is not a memory filesystem, and its read-only sync
contract is independent of the engine.

The pins are the anti-drift record: re-evaluating against a newer
upstream head is a deliberate re-vendor with this document updated,
never an in-place edit. Every deliberate delta is listed in
[the adaptation ledger](#adaptation-ledger); anything else diverging
from `c0528bd5` is drift, not design.

## Dependencies and IO: a pure main entry plus one Node subpath, with a zero-@effected-edges law

**Pure main entry, one Node subpath.** The package stays minimal: `effect` is its only peer, zero runtime dependencies, zero `@effected/*` edges. The `./node` special entry (`src/node.ts`, listing the modules under `src/node/`, per [the module shape](../conventions/module-shape.md)) is the only place `node:*` may be imported, and nothing reachable from `src/index.ts` imports it. Verify with an import-specifier grep or a module-graph walk — a bare `node:` grep is vacuous, since it matches prose and the substring in `Inode:`.

The main entry performs no host IO — the volume is immutable in-memory
state (a `HashMap`-backed inode table) behind a one-permit semaphore —
and it *provides* `FileSystem` rather than requiring anything: the
layer's `R` is `never`. `effect` is the only peer; zero runtime
dependencies.[^package-json]

**No `@effected/*` edge, ever — runtime, peer or dev.** The package's
whole purpose is to be the filesystem double every kit package's tests
consume as a devDependency, `@effected/glob` included. Any edge from
`memfs` back into the kit creates the cycle this law exists to prevent.
The law costs nothing for `FileSystem.glob`: the engine implements
`readDirectoryEntries`, and `FileSystem.make` derives core's own `glob`
from it, so the engine carries no glob of its own and the volume answers
exactly what the node adapter's derived glob answers. Never import `@effected/glob`
to give `fs.glob` richer matching. `NodeSyncFileSystem` does not support
`glob`, because the derived one forks fibers. See
[the zero-edges decision](../decisions/memfs-zero-effected-edges.md) for
the full reasoning, including why no other candidate host package
worked.

`@effect/platform-node` is a devDependency only, confined to the
differential-oracle integration tests.

## Public surface

Two entry points. The main entry is pure — it imports nothing from
`node:*` — and holds one module, `MemoryFileSystem`, which is also the
`./MemoryFileSystem` subpath; it provides core's `FileSystem` service. The
`./node` entry holds the two modules that touch the real disk,
`NodeSyncFileSystem` and `NodeDirectorySeed` (see [the node
entry](#the-node-entry)). What the two Node modules share lives in
`src/node/internal/`.

Ten constructors, all in the main entry:

- `make` / `layer` — a fresh empty volume, as an `Effect` and a `Layer`
  (fresh per build). The upstream mirror; the ported engine's own `make`.
- `makeWith(seed?, options?)` / `layerWith(seed?, options?)` — a fresh
  volume pre-populated from a `path → MemoryFileSystem.SeedEntry` record;
  parents are created recursively, then each entry applied in the
  record's key order. The seed is optional.
- `layerWithPath(seed?, options?)` — `layerWith` with core's `Path.layer`
  merged in, because the two services are almost always consumed together.
- `makeHandle(seed?, options?)` — an `Effect<MemoryFileSystem.Handle,
  PlatformError>`; `makeSync(seed?, options?)` — the same handle built
  synchronously, throwing node-shaped errors.
- `makeFaulty(base, faults)` / `layerFaulty(faults)` — decorators over
  **any** `FileSystem`, not only this package's. `layerFaulty` is
  `Layer<FileSystem, never, FileSystem>`.
- `makeSpied(base, spies)` / `layerSpied(spies)` — the spies-only
  counterparts, and `makeRecorder()` — `{ spies, calls, paths(...methods),
  clear() }`, a call trace over any `FileSystem`, the node one included, so a
  test proves a path was never stat'ed, read or listed against a real disk with
  real symlinks (#1471). `spies` is the type `options.spies` takes, so one set
  of assertions runs over the volume or the disk. The recorder's path table and
  `wrapFaulty`'s member objects are complete mapped types: a `FileSystem`
  member core adds later fails typecheck instead of passing through unseen.
- `spiesWith(onCall)` — a complete `MemoryFileSystem.Spies` with one spy per
  member, each calling `onCall(method, paths, args)`, so a hook that changes
  the disk at a chosen call needs no cast or borrowed key list (#1481).
  `makeRecorder({ onCall })` runs the same callback before each call is recorded.
  Both are built on one internal `makeSpiesWith` over the recorder's path
  table, so they cannot disagree on which members they spy or which paths
  they report. `args` is `ReadonlyArray<unknown>`: a tuple union narrowing
  on `method` makes TypeScript reject callbacks with fewer than three
  parameters; `recorder.calls` narrows instead. Stacked spy layers see
  derived members differently: an outer `layerSpied` sees `glob`, a spy on
  the inner volume only the `readDirectoryEntries` it becomes. One call's
  entries are pinned in `__test__/Recorder.test.ts` (#1617): a derived member,
  then its core member (`readFileString` → `readFile`, `exists` → `access`,
  `writeFileString` → `writeFile`, `stream`/`sink` → `open`, `glob` →
  `readDirectoryEntries` per directory and `stat` per link); a core member
  alone (`readFile` is never `open`). A "recording layer" is the two-call
  recipe `makeRecorder()` + `layerSpied(recorder.spies)`, deliberately not a
  helper of its own.
- `layerDying` — a stateless `Layer<FileSystem>` whose every member, derived
  and lazy ones included, dies with an `Error` naming the member and its
  paths, for "touches no file" proofs (#1617). Built in `internal/dying.ts`
  over complete mapped types, and its test compares its members with
  `FileSystem.makeNoop({})`'s, so a member core adds cannot slip past.

`options` is `{ root?, caseSensitive?, faults?, spies?, watchEvents? }`. `root` is a lexical
**join base, not a jail**: a seed key joins it as `path.posix.join` does,
so a `..` key may normalize outside the root. A relative root, or an
absolute key alongside a root, is still a typed `BadArgument`. Seed-key
errors name the offending key or root; `makeSync` throws `EINVAL` with
that key in the path slot (`EINVAL: invalid argument, seed '/abs.txt'`),
not an empty one. `faults` faults the `FileSystem` service only, never the
handle's ports. One internal
`buildHandle(seed, options)` serves `makeWith`, `layer`, `layerWith`,
`makeHandle` and `makeSync`; the seed is written through the **raw**
filesystem, beneath any faults, so a fault can never break seeding. The
layer forms are parameterized factories: bind the result to a `const`. A
contradictory seed dies in the layer forms (wiring-bug posture); the
`make` forms keep seeding failures typed.

**`Volume` is always published.** Every memory layer (`layer`,
`layerWith`, `handle.layer`) provides `FileSystem | MemoryFileSystem.Volume`.
Under `faults`, `Volume` inspects the raw volume, not the faulted
service. Consumers that compose two memory layers with `Layer.merge` get
two `Volume`s and the last wins — as `FileSystem` already behaves.

Helpers: `file`, `directory`, `symlink` (seed entries), `failTimes`,
`die`, `makeGate`, `makeInterleave`, `makeMarker`, `onEveryCall`, `directoryWritePermission`, `wrapFile(file, overrides)`, `errno(code, syscall, path?)` and the
`Volume` key.

`watchEvents: "manual"` stops the volume's own mutations from publishing
watch events ([ledger entry 16](#adaptation-ledger)); the handle's
`emit(path, event)` delivers one through the same path matching, and
`watcherCount()` reports live subscriptions. `emit` works in either mode.

### Seed entries

A seed value is a `MemoryFileSystem.SeedEntry`: plain `string |
Uint8Array` contents, or one of four tagged entries built by module functions —
`file(content, { mode?, uid?, gid?, mtime? })`,
`directory({ mode?, uid?, gid? })`, `symlink(target)`, and
`special(type, { mode?, uid?, gid?, mtime? })` for a
stat-only character device, block device, FIFO or socket whose every
content operation fails `ENXIO` ([ledger entry 19](#adaptation-ledger)). One literal describes a whole tree: files (mode
`0o644` default), empty directories (`0o755` default; `directory()` is
the only way a seed expresses one) and symbolic links whose target is
stored verbatim and may dangle. A directory's mode is applied by a
post-`makeDirectory` `chmod`, so it lands even when the directory was
created implicitly as a parent.

`uid` and `gid` record the entry's owner (#1776), applied by a `chown` after
the entry exists, so they validate as `chown` does (an unsigned 32-bit
integer, else `BadArgument`) and also land on a directory created as a
parent. An id left out keeps its current value, `0` for a new entry. A
symlink entry takes none: the only setter is `chown`, which follows links.

`file`'s `mtime` pins a modification time in epoch milliseconds; without
it every entry takes the volume's clock at seed time. Two unit traps sit
around this, recorded in [ledger entry 9](#adaptation-ledger). `root`
seeds beneath a directory other than `/`.

### The handle

`makeHandle` / `makeSync` return a `MemoryFileSystem.Handle`: `fileSystem`,
`volume`, `layer` (FileSystem + Volume + `Path`, pinned to one volume and
stable across provides), `sync`, `promises`, `root` (the normalized
`options.root`, or `undefined`), `withFaults` and the mutators `write`,
`mkdir`, `remove`, `symlink`. The mutators throw node-shaped errors and
create a parent only when it is absent.

- **`withFaults({ sync?, promises? })`** returns `{ sync, promises }` —
  faulted ports over the same volume, through the same machinery as
  `syncFileSystem` / `promisesFileSystem` (unknown-key `RangeError`,
  async rejection of a synchronous throw). The handle's own `sync` and
  `promises` stay unfaulted.
- **Mutators join a relative path to `root`, or to `/` without one.** The
  joined path reaches the engine **unnormalized**, so `..` resolves after
  following links, POSIX-style, as node does (host-pinned: `link/../x`
  lands beside the link's target, not beside the link). Seed keys stay
  lexical — the one place the two differ. An absolute path is passed
  through unchanged. `symlink` joins only the link path; its target text is
  stored verbatim. Errors report the caller's own path.
- **The parent check uses the port's `lstat`**, which follows intermediate
  links but not the final component, so a dangling or looping parent link
  fails `ENOENT` or `ELOOP` like node rather than being `mkdir`'d over.

**Assertion timing chooses the
family:** the layer forms serve tests that resolve `Volume` and assert
*inside* the provided effect; when assertions run *after* it, build the
handle once, wrap `handle.fileSystem` in `Layer.succeed`, and assert on
`handle.volume` — a layer form builds and re-seeds a fresh volume per
provide, and a post-run assertion would read a volume nobody wrote to.

### Fault injection

A delegate-by-default wrapper. Faults arrive as `options.faults` on any
seeded constructor, or through `makeFaulty` / `layerFaulty` over an
arbitrary base:

- `failTimes(times, error)` — the first `times` intercepted calls fail,
  then delegation resumes. Armed per build; throws `RangeError` on a
  negative or non-integer count.
- `die(defect)` — fails the member as a **defect**, the arm
  `FileSystem.layerNoop` uses for its `make*` members. A caller's
  defensive `Effect.catch` absorbs a typed fault and cannot absorb a
  defect. Lazy members take their own type (`Stream.die`, `Sink.die`).
- `makeGate({ path?, when?, times? })` — a fault value that holds a matching
  call (completes `arrived`, awaits `release`) and then runs the member it
  intercepts, for staging an interleaving with latches (#1617). The method
  is the fault map's key, so it composes with spies (they fire on arrival),
  with faults beneath it, and with `layerFaulty`. An open gate holds and
  signals nothing; `times` counts per build like `failTimes`, the two
  Deferreds belong to the value. Effect-returning members only: the type
  excludes the lazy trio and `wrapFaulty` throws `RangeError` for one.
  The gate also observes every call to its member, held or not: `calls`
  (how many reached it, on any path), `peak` (the most in flight at once,
  time parked included) and `arrivedWhileHolding` (each call that arrived
  while another was held, oldest first), so an interleaving test needs no
  `Effect.yieldNow` loop or slow double. Like the Deferreds they belong to
  the value and never reset, so build a fresh gate per test, and `times: 0`
  makes a gate that only observes. Assert a floor on `calls` beside the
  other two, which also hold when the later calls never arrived, and fork
  the second caller with `startImmediately: true` so an empty
  `arrivedWhileHolding` means it ran before the release. `callsTo(path)`
  is the same count for one path, as the call spelled it; read it before
  and after an event for that event's share.
- `makeInterleave(run, { path?, when?, at?, nth?, times?, after? })` — a fault value that runs a
  change of the test's own right before or right after a matching call, which
  itself always runs for real: the double for a path that becomes a link
  between a check and the use. `run` gets the unfaulted base, so it never
  triggers a fault, and through `layerFaulty` it works over the node adapter
  on a real directory. It needs no second fiber, which is what separates it
  from `makeGate`; the two share one selection (`path`, `when`, `times` counted
  per build), but `times` defaults to 1 here, and `nth` starts at a later
  matching call, counted per build too. A `run` that fails is a defect
  and `ran` counts completed runs, because a race that was never staged must
  not pass. `at: "after"` runs after a typed failure too.
- `makeMarker()` and `onEveryCall(interleave)` — "before the first call after this
  point" (okfit's F14, which counted a dry run's calls across every member and
  swapped at the next one). `after: { marker, mark? }` matches only calls made
  once the marker has that many marks. With it one selection serves every
  member the value is registered on in a build, so `nth` and `times` count
  across them; without it they count per member, as they always have. `mark()`
  is synchronous, so a span-end callback can call it. `onEveryCall` lists every
  member the recorder knows except the six derived ones, which are reached
  through their own calls, and `watch`.
- **Declined: an interleave on a `File` member**, for a change between a
  handle's `stat` and its first `read`. `wrapFile` has no filesystem to give
  `run`, and its `read` override that makes the change and then calls
  `file.read` is already that in one line.
- `MemoryFileSystem.FaultsFactory` — `(base) => faults`, where `base` is
  the **unfaulted** filesystem, so a handler can rewrite arguments and
  delegate without re-entering its own fault.
- `directoryWritePermission` — a ready-made fault factory answering
  `MemoryFileSystem.FaultHandlers` (handlers only, so every member is
  callable and a caller's own fault falls back to the rule by calling it,
  effected#1718; assignable to `MemoryFileSystem.Faults`)
  (`src/internal/permissions.ts`, effected#1717) applying POSIX's directory
  write rule: an entry is added to or removed from a directory only when the
  directory's owner write bit (`0o200`) is set, else `PermissionDenied` with
  errno `EACCES`. It checks `remove` (the parent of an entry that is there;
  with `recursive`, every directory in the tree that holds an entry, links
  not followed, refused before anything is removed), `rename` (both
  parents), `makeDirectory` (the parent, or the deepest existing ancestor
  with `recursive`), a creating `writeFile`/`open`, `symlink`, `link`,
  `copyFile` (the new entry's parent, when the path is absent) and the four
  `makeTemp*` members (their `directory`, `/tmp` by default). An entry already
  there is never refused, so `EEXIST` still comes first; `copy`, file modes
  and read and search bits are unchecked; a malformed path passes through to
  the volume's own error. `DirectoryWriteContract.ts` runs every case against
  the volume with the factory (`DirectoryWritePermission.test.ts`) and the
  host with none (`integration/directory-write.int.test.ts`, skipped as
  root). It replaced the hand-written walk `@effected/github-actions`'
  `ToolInstaller.build.test.ts` carried. **Why a fault factory and not a
  volume option**: mode enforcement in the engine was declined (see
  [behavioral contracts](#behavioral-contracts)); this is the sanctioned
  injection written once, owner bit only, opt-in, and it composes with any
  other fault by spreading. A volume option would have meant a process
  identity in the engine and a second meaning for modes the default volume
  would have to keep ignoring.

Design decisions worth keeping:

- **`undefined` delegates**, and unregistered methods are never
  intercepted — the inverse of `layerNoop`'s deny-by-default.
- **Handlers receive the real call arguments**, so a fault keys on one
  specific call.
- **Faults are type-constrained to each method's channel**: an injected
  failure must be a genuine `PlatformError`; `die` is the one deliberate
  exit.
- **Unknown fault keys throw `RangeError`** naming the key, at
  construction (`makeFaulty`, the ports) or layer build (`options.faults`
  dies). Keys must be *own enumerable function members* of the target, so
  a class instance with prototype methods must be wrapped in
  `FileSystem.make` first. A typo used to be silently ignored — a green
  test proving nothing.
- **Every function-valued member is interceptable**: the wrapper rebuilds
  through `FileSystem.make` (a fault on a core method propagates into the
  derived ones) and re-intercepts the derived members on top, so a fault
  on `readFileString` is not discarded by re-derivation.
- **Effect-returning methods dispatch per execution** through
  `Effect.suspend`, so `Effect.retry` re-consults the handler; `watch`,
  `stream` and `sink` are handler-form and consulted at invocation.
- **`failTimes` counters arm per build**; `Layer.fresh` re-arms. Under
  `@effect/vitest`'s `layer(...)` one build serves the suite, so a
  `failTimes` there is consumed by whichever test runs first.
- **Spies ride the same wrapper.** `options.spies` maps a member to a
  void observer that runs before any fault on the same member, its return
  value discarded, so a spy can never replace a call. It shares the
  rebuild, so it fires per execution and propagates into derived members
  exactly as a fault does: a `writeFile` spy also sees `writeFileString`.
  Unknown spy keys throw `RangeError` like fault keys.
- **`wrapFile` decorates an opened `File`.** A memfs `File` is a class
  instance, so a spread copies none of its members; `wrapFile` forwards all
  eight by name and lets a handler (or `failTimes`) replace one. Members are
  intercepted independently — the wrapped file's own `writeAll` calls its
  own `write` — and the usual home is an `open` fault in factory form,
  which also reaches the derived `stream` and `sink`. A `faults.file` hook
  was rejected: a key that names no `FileSystem` member would break the
  unknown-key check every other fault key relies on. It also forwards `fd`,
  the descriptor the node adapter and memfs carry outside core's `File`, so
  `@effected/files`' `OpenFile` finds it on a wrapped file.
- **Fault both spellings of a write.** `writeFile` and `open` are separate
  members, neither derived from the other, so a fault on `writeFile` does
  not reach a write made through `open` (and its `sink`), nor the reverse. A
  test meant to make every write fail faults both.

### Volume inspection

A synchronous, read-only view of the volume the `FileSystem` writes to,
so a test asserts on what a program *wrote* without an `Effect` read.

- `MemoryFileSystem.Volume` — the context key,
  `Context.Service("@effected/memfs/MemoryFileSystemVolume")` in function
  form, deliberately copying `FileSystem.FileSystem`'s own key pattern so
  the sunset clause stays an import-path change.
- `MemoryFileSystem.Volume` — `snapshot()`, `text`, `bytes`, `has`,
  `paths`, `readDirectory`, `isDirectory`, `mtime`, `readLink` and
  `lstat`. Pure sync functions over the live state at call time, never a
  copy taken at build. Returned byte arrays are defensive copies.
- **Point queries are O(depth)**, answered by the engine's
  [`lookupLiteral`](#adaptation-ledger); only `snapshot`/`paths` walk the
  tree. Port path resolution and `readdir({ withFileTypes })` used to
  snapshot the whole tree per component.

Semantics, documented rather than incidental:

- **Regular files only** in `snapshot`/`paths`; `paths()` is exactly
  `snapshot()`'s key set, sorted lexicographically.
- **Symlinks are never followed anywhere in the view — not even
  mid-path.** `has` sees the link itself; `text`/`bytes` answer
  `undefined` for it; `isDirectory` is literal (a link to a directory is
  `false`), a deliberate divergence from `statSync(p).isDirectory()`.
  `readLink` and `lstat` are the literal probes.
- **`lstat` reports `dev` and `ino`**, the values `stat` puts in
  `File.Info`, as numbers; the ports' `stat` and `lstat` pass them on, so a
  check that a path still names an open file can be tested
  ([ledger entry 22](#adaptation-ledger)).
- **Hard links fan out**: one entry per directory entry.
- **Query paths normalize lexically only** (`//`, `.`, `..`, relative
  paths from `/`); normalization never touches the volume.
- **Absence is always `undefined`, never a plausible empty value** —
  `""` only ever means a genuinely empty file; `readDirectory` answers
  `undefined` rather than `[]`, `mtime` `undefined` rather than `0`.
- **`has("/tmp")` is `true` on an unseeded volume**: the engine
  pre-creates it.

### The ports

Two adapters over the view, for consumer code that accepts an
**injected** port rather than `FileSystem`. Neither is a service, layer
or `Effect`; both take `(volume, { faults?, pathStyle? })`.

- `syncFileSystem(volume)` — `exists`, `readFile`, `readDirectory` (with
  `withFileTypes`, the same literal dirents as the promises `readdir`),
  `isDirectory`, `stat`, `lstat`, `realPath`, `readLink`. `realPath` is
  the JS `realpathSync`: the canonical path, `..` applied to the prefix
  resolved so far and link targets appended unfolded (folded lexically
  under `pathStyle: "win32"`), throwing `ENOENT`, `ENOTDIR` or `ELOOP` from the `lstat` or
  `stat` it failed in, naming that prefix ([ledger entry 18](#adaptation-ledger)).
  `readLink` is `readlinkSync`: the stored target text verbatim, the parent
  reached through links and the final link not followed, throwing `EINVAL`
  for a non-link and `ENOENT`, `ENOTDIR` or `ELOOP` for an unreachable path,
  all with `syscall: "readlink"` and the caller's path; it is stored text,
  not a volume path, so a win32 port does not respell it. With both the
  sync port satisfies [walker](walker.md)'s `SyncPort.FileSystem`
  structurally, so `DescendSync.descendSync` runs on a memfs handle directly and its
  record mode reports `links`.
- `promisesFileSystem(volume)` — `readdir` (with `withFileTypes`), `stat`,
  `lstat` and `readFile` with node's overloads: a `Uint8Array` without an
  encoding, a `string` with `"utf8"`, `"utf-8"` or `{ encoding }`.
  A handler that throws synchronously **rejects**.

Shared contract:

- **Structural, importing nothing.** `syncFileSystem` satisfies
  `@effected/workspaces`'s `SyncFileSystem` because the shapes agree; the
  zero-edges law forced the route and it serves anything asking for those
  operations.
- **Absence throws or rejects node's exact error**, message included
  (`"<CODE>: <description>, <syscall> '<path>'"`); a descriptor syscall
  (`read` of a directory) carries no path, as node's does. Answering `""`
  or `[]` would be the effected#249 fabrication in a new costume. Honest
  absence's third home.
- **They follow symbolic links, and the view underneath does not.** A
  port stands in for `stat`-defined operations, so a link to a directory
  IS a directory and a dangling link is absent. A literal port would make
  symlinked package directories invisible to workspace enumeration.
  Resolution is per component with an `ELOOP`-style hop cap.
- **Standalone members are unbound-safe.**
- **Not an escape hatch from the service.** Code calling `node:fs`
  directly still does not see the volume. See
  [provenance and refusals](#provenance-and-refusals).
- **`pathStyle: "win32"` is a spelling adapter only**, in front of the
  port and behind its faults: backslashes become slashes and a drive root
  `C:` maps onto the top-level `/C:` directory. Errors and fault handlers
  keep the caller's spelling, except a `realPath` error, which names the
  failing prefix respelled (`C:\repo\absent`), as node's win32
  `realpathSync` does. The one answer that is a path, the sync
  port's `realPath`, is respelled back (`/C:/repo` → `C:\repo`, the drive
  root → `C:\`), the drive letter cased as the caller gave it unless an
  absolute link target replaced the prefix, as node's win32 `realpath`
  answers. Names, dirents and stats carry no path. No drive-letter
  folding, no UNC; the `FileSystem` service stays POSIX.

### Case-insensitive volumes

`caseSensitive: false` folds every name lookup the way APFS does. Ledger
entry 11 holds the engine rules; the limits are stated here so a test
does not over-trust it. Folding is `toLowerCase` **per UTF-16 unit**, so
characters whose case mapping changes length or is locale-specific (`İ`
U+0130, `ß`/`ẞ`) do not fold as a regex `i` flag would. APFS's case fold
is fuller than that (measured: `ß`/`ss`, `ﬁ`/`fi` and `σ`/`ς` fold on
default APFS); memfs does not model it. Listings, `paths()` and
`snapshot()` keep stored spellings.

`normalizationSensitive: false` (ledger entry 20) folds canonically
equivalent Unicode spellings the way APFS does, on either of its variants;
set it beside `caseSensitive: false` to model default APFS.

### The node entry

`@effected/memfs/node` exports `NodeSyncFileSystem.fileSystem` (a
`FileSystem` **value**, not an Effect; renamed from `make` before any
release), `NodeSyncFileSystem.layer`, and `NodeSyncFileSystem.layerWithPath`
(the same with the host's own synchronous `Path`, built from `node:path`, merged in).

- The read members — `access`/`exists`, `stat`, `readFile`/`readFileString`,
  `readDirectory` (including `recursive`), `readLink`, `realPath` — run on
  synchronous `node:fs`, so they work under `Effect.runSync`. They agree
  with `@effect/platform-node`'s `NodeFileSystem` value for value and
  failure for failure.
- Adapter quirks are copied on purpose: JS `realpathSync`, never
  `.native`; `readDirectory` argument errors are `Unknown` /
  `ERR_INVALID_ARG_*` while every other member says `BadArgument`; a
  non-string `readFile` path fails `Unknown` / `ERR_INVALID_ARG_TYPE`
  without calling `readFileSync`, which would read the number as a file
  descriptor. Do not "fix" them.
- Every other member is a **defect** — `FileSystem.makeNoop` fails typed
  instead of dying, so it is not spread.
- **Proof is a differential, not `ErrnoParityContract`**:
  `integration/node-sync.int.test.ts` runs 67 cases (NUL and non-string
  arguments included) against `@effect/platform-node`. It does not run
  `errnoSuite`, which includes write cases that would die against a
  read-only adapter; an earlier design's claim that it does was wrong.

### Seeding from a real directory

`NodeDirectorySeed.read(directory, { mountAt?, modes?, owners?, maxFileBytes? })`
is the second module on `./node`
(`packages/memfs/src/node/NodeDirectorySeed.ts`). The seed types its
signature names are the main entry's, `MemoryFileSystem.Seed` and its
entries; `./node` does not re-export them. It turns a fixture tree checked into a
repository into a `MemoryFileSystem.Seed`, replacing the recursive
`readdirSync` copier consumers had hand-rolled (okfit had two, effected#1125).
It is synchronous because its caller is a suite building a volume at
`describe` scope with `makeSync`, and it throws node-shaped errors (`code`,
`path`) for the same reason `makeSync` does.

- **Bytes exact.** Every file is read as bytes and copied into its own
  `Uint8Array`: no decoding, no line-ending change, and no aliasing of node's
  pooled `Buffer`.
- **Keys.** With `mountAt` (absolute) the keys are absolute; without it they
  are relative to the directory, with `""` for the directory itself, which is
  exactly what `layerWith(seed, { root })` joins. Every directory becomes a
  directory entry, so empty directories survive, and entries are listed
  parent first in code-unit order, so a read is deterministic.
- **Symlinks are never followed.** A link is copied as a link with its
  target text verbatim, so no link is followed to read content. A link
  that would leave the fixture throws `ERR_SEED_SYMLINK_ESCAPE`: an absolute
  target (a host path the volume would resolve against itself), or a
  relative one whose resolution steps outside the fixture at ANY point.
  Containment resolves the target one segment at a time on the host,
  following every link on the way (an ELOOP-style 40-hop budget; a cycle
  is accepted, it resolves nowhere in either place), and refuses the moment
  a step leaves the root — even `../fixture/a` that comes back in, because
  the volume mounts the fixture alone. Past a component the host cannot
  resolve, the remaining segments are read lexically; past a link that
  resolves nowhere, lexically from the root. Fails closed. Neither
  `realpathSync.native` (answers nothing for a dangling link, so
  `sub/out -> up/../nope` beside `sub/up -> ..` fell to a lexical check
  that read it as inside — the security-review finding the integration test
  pins) nor the JS `realpathSync` (it answers only where the whole path
  resolves, and folded link targets lexically before node 26.14.0) is
  enough.
- **Modes, owners, mtimes, size.** Modes are copied only with `modes: true`,
  because a checkout's bits follow the host's umask, and owners only with
  `owners: true`, because a checkout belongs to whoever made it; mtimes
  never are.
  `maxFileBytes` (16 MiB by default) throws `EFBIG`. A FIFO, socket or
  device becomes a stat-only `special` entry, from the walk's `lstat`
  alone (never opened; ledger entry 19). The walk is an explicit stack,
  not recursion.
- **The read is one descriptor.** The walk's `lstat` and the read are two
  calls, so a file is opened `O_NOFOLLOW` (where the host defines it; a
  link swapped in fails `ELOOP`) and `O_NONBLOCK` (a swapped-in FIFO cannot
  block), its `fstat` must match the `lstat`'s device and inode or it
  throws `ERR_SEED_CHANGED`, `maxFileBytes` is checked against the `fstat`
  size, and the read is bounded by it (a shrink mid-read is
  `ERR_SEED_CHANGED` too). The internal `readSeedFile` carries this and is
  what the swap tests drive.
- **A directory is re-checked when it is listed.** The internal
  `readSeedDirectory` checks it before and after `readdirSync`: still a
  directory with the walk's `lstat` device and inode, and its
  `realpathSync.native` still the real root joined with its relative path,
  or it throws `ERR_SEED_CHANGED`. The real-path half catches the same
  directory moved outside the fixture and reached through a parent swapped
  for a link, which the device and inode cannot. The root, whose argument
  may be a link, is checked by `stat` rather than `lstat`. Node has no
  `openat`, so every entry is still reached by path from the caller's
  spelling: a swap made and undone between two checks is not seen. That is
  the honest bound of the guarantee, which is for fixture trees and not for
  a tree an adversary rewrites mid-read. `mountAt`'s trailing slashes are
  trimmed with a loop, because an end-anchored `/\/+$/` is quadratic on a
  run of slashes that is not trailing (CodeQL #39).

## What the volume does not see

See [what the volume does not see](../limitations/memfs-what-the-volume-does-not-see.md)
for the full limitation this bounds.

## Internals

The internal engine lives in `src/internal/volume.ts` (adapted from
upstream's `internal/memoryFileSystem.ts`); `src/MemoryFileSystem.ts` is
the facade carrying the kit extensions; `src/index.ts` and `src/node.ts`
are the only re-exporting modules, each holding `export * as` lines alone.

## Behavioral contracts

- **Honest absence** — the effected#249 contract: reading, statting or
  opening (without a create flag) any unseeded path fails typed with
  reason `NotFound`; nothing in the package can fabricate content for a
  path nothing arranged.
- **`lstat` reports a final symbolic link itself**, as node's does: a
  link (dangling included) answers `type: "SymbolicLink"`, while links
  earlier in the path are still followed. The volume, `NodeSyncFileSystem`
  (`lstatSync`) and the fault wrapper all carry it, so a fault keyed on
  `lstat` fires; the shared contract pins it against the node adapter.
- **Error normalization**: every failure is core's `PlatformError` —
  `systemError` with a truthful `_tag`/`method`/`pathOrDescriptor`, or
  `badArgument` for malformed caller input. Malformed input never
  defects. The only `Effect.die` sites are genuine internal-invariant
  violations inherited from upstream.
- **Errno fidelity with the node adapter** ([ledger entry 10](#adaptation-ledger)):
  every failure the real platform raises carries node's errno as
  `reason.cause.code`, and the `_tag` is derived from that code by the
  switch `@effect/platform-node`'s `handleErrnoException` uses —
  `ENOENT` → `NotFound`, `EACCES`/`EPERM` → `PermissionDenied`,
  `EEXIST` → `AlreadyExists`, `EISDIR`/`ENOTDIR`/`ELOOP` → `BadResource`,
  `EBUSY` → `Busy`, `ENOTEMPTY` → `DirectoryNotEmpty`, anything else
  → `Unknown`. When the adapter's switch
  moves, `errnoTag` moves with it, and the node run of the errno-parity
  contract is what notices.
  A site names the errno node raises, never a tag, so tag parity holds
  by construction. Unlike node's `ErrnoException`, the `cause` carries
  only `code` (and `path` for a path operation) — no `errno` number, no
  `syscall`, no `dest` — and `reason.syscall` is never set on an Effect
  failure; only the synchronous port's thrown errors carry `syscall`.
  Where Linux and macOS
  disagree, the Linux errno is modelled. Limits of the in-memory model
  (nesting depth, allocation, position range) fail `BadResource` with no
  `cause`: no real errno corresponds to them.
- **Isolation**: each `make`/layer *build* is one volume. Layer
  memoization is per-build, not per-value: every `Effect.provide` of a
  layer value — even the same bound `const` — builds and re-seeds a
  fresh volume (and re-arms `failTimes` counters). Sharing one volume
  across several effects requires one provide of one composed layer
  graph; `Layer.fresh`'s only role is opting a consumer *inside* that
  graph back out into its own volume. Under `@effect/vitest`,
  `layer(...)` memoizes one build for the whole suite, so a `failTimes`
  fault declared there is consumed by whichever test runs first and
  later tests silently see it exhausted.
- **Modes are metadata, never enforced.** Modes set by seeding, `chmod`,
  `makeDirectory` or `writeFile` are recorded faithfully and readable
  via `stat`, but no operation checks them: the volume models no
  process identity (no current user, no umask), so nothing ever fails
  `PermissionDenied` on its own — a write to a `0o444` file succeeds.
  This is intended rather than a gap: modeling process identity is a
  large feature that fault injection replaces more cheaply, and
  injecting the failure is the sanctioned way to exercise a
  permission-failure path. `directoryWritePermission` is that injection,
  ready-made for read-only directories. `access` ignoring its `readable`/`writable`/`ok`
  options is the same contract, not a separate quirk.
- **Ownership is metadata too.** Every entry has a `uid` and `gid`, `0`
  until a seed entry or `chown` sets them, and `stat` reports them; nothing
  checks them. That is what lets a test seed a file owned by another user
  (#1776).
- **POSIX semantics** as the vendored engine defines them: bounded
  symlink traversal (40, exceeding → typed `BadResource`), root-clamped
  `..` (no escape), unlink-while-open keeps the inode until the last
  descriptor closes, no hard links to directories, relative paths
  resolve from `/` (the `FileSystem` contract has no cwd).

## Adaptation ledger

Deliberate deltas from the pinned upstream. Every delta is also recorded
in the engine file's port-notes header; this document is the
authoritative list.

1. **`watch` honors `options?.recursive`.** Upstream's adapter ignores
   the `WatchOptions` parameter and infers recursion from the target
   being a directory; the `FileSystem` interface passes the option, so
   the port honors it.
2. **Recursion surfaces are depth-guarded.** Upstream recurses unbounded
   in `containsDirectory`, `collectInodePaths`, `cloneInode`,
   `detachEntry`, `validateCopyDirectoryContents` and
   `findBraceExpansion`; a pathological tree would stack-overflow as a
   defect. Guarded at `MAX_NESTING_DEPTH = 256`,[^volume-internal]
   failing typed, guard-consistent with the format packages' own
   [input-hardening standards](../conventions/input-hardening-standards.md).
3. **The seeding API** (`makeWith`/`layerWith`/`makeHandle`/`makeSync` and the
   `MemoryFileSystem.SeedEntry` union) is a kit extension; upstream has
   none.
4. **`access` ignores its `readable`/`writable`/`ok` options** —
   inherited upstream posture, since there is no virtual process
   identity; kept, and stated as the general mode-non-enforcement
   contract rather than an `access`-local footnote.
5. **Mechanical adaptations**: relative `../X.ts` imports → `"effect"`
   package imports with `.js` extensions, house formatting, TSDoc
   release tags, `assert.*` in tests.
6. **Upstream bug fixed** (worth reporting on PR #6573): `copy` with
   `overwrite: false` onto an existing destination reported the
   *source* path on its `AlreadyExists` error while every sibling
   conflict arm reports the destination; the port reports the
   destination, and the vendored contract suite's conditional assertion
   is adjusted to match (the node adapter never enters that branch —
   node's `fs.cp` with `force: false` silently preserves the
   destination).
7. **The fault-injection API** (`makeFaulty`/`layerFaulty`/`options.faults`/`failTimes`/`die`)
   is a kit extension; upstream has none. It lives in the facade, never
   in the ported engine — it wraps *any* `FileSystem`, so re-vendoring
   the engine cannot disturb it, and it is the piece that would need
   re-homing (not deleting) if the sunset clause fires.
8. **Volume-inspection hooks** — the one kit extension that does reach
   into the ported engine, in clearly fenced blocks — three here, with entries 11 and 12 adding more (the
   attribution header itself is untouched):
   - `Volume.currentState()` — a synchronous read of the committed
     state. Safe because the engine's `State` is immutable and each
     transition swaps the reference under the volume's one-permit lock:
     a sync read observes one consistent state and can never see a
     half-applied transition.
   - `make` re-expressed as `makeReadyVolume` (build + pre-create
     `/tmp`) composed with `toFileSystem(volume)`, so the handle
     derives both halves from one volume. The exported name
     and type are identical — a re-vendor re-applies the split, it does
     not fight it.
   - `VolumeEntrySnapshot` + `collectEntrySnapshots` (an iterative
     sorted DFS over the inode tree, matching the port's iterative-walker
     posture and its depth discipline) and the internal
     `InspectableFileSystem` (its `makeInspectable` constructor was later
     removed; see entry 12). The public view is built on top; the engine
     exposes no interpretation of its own.
9. **Entry modification time on the inspection snapshot** —
   `VolumeEntrySnapshot` carries an `mtime` field (epoch milliseconds),
   populated in `collectEntrySnapshots` from the inode's `mtime:
   DateTime.Utc` via `DateTime.toEpochMillis`. The engine tracked mtime
   all along and `stat` already reported it, so nothing new is computed
   and no transition changes — only the snapshot carries what the inode
   already held. `collectEntrySnapshots` also emits the **root** entry
   itself: a walk reporting only descendants leaves `/` in no snapshot,
   and `has("/")` then answers `false` for a directory that always
   exists. Emitting it from real inode state — rather than synthesizing
   a stand-in in the facade, which would have had no honest `mtime` to
   report — makes `has`/`isDirectory`/`readDirectory`/`mtime` uniform for
   `/`; `snapshot`/`paths` filter on `data` and are unaffected, and the
   facade's `readDirectory` excludes the queried path itself so `/` does
   not list itself as an empty-named child.

   Two unit traps sit around this, recorded because each silently
   produces wrong *times* rather than an error. First, the seed option
   is epoch milliseconds while `FileSystem.utimes` reads a bare `number`
   as Unix seconds (matching `fs.utimesSync`), so seeding converts
   through a `Date` — passing the number through multiplies every seeded
   time by 1000. Second, the volume stamps writes from the Effect
   `Clock`, which is what makes mtime drivable with `TestClock` — and is
   also why every write under `it.effect` reads as `0` unless the clock
   is advanced, so a seeded time appears to be in the future.

10. **Errno fidelity** — engine errors are built by `errnoError`
    from a node errno code, with the tag derived by node's own mapping
    and the code carried on an `Error` cause (`code`, `path`). The
    upstream engine hand-picked tags, and code tested against it
    misread the real adapter: `readLink` on a regular file failed
    `BadResource` where node fails `Unknown`/`EINVAL`, which
    `@effected/workspaces`' `binProvenance` had to tolerate both ways.
    An audit ran every failure site against both implementations and
    against raw `node:fs` on macOS and Linux (node 24, Docker). The
    per-site mapping, with the platform splits:

    | Operation | Before | After (= node) | Platform notes |
    | --- | --- | --- | --- |
    | `readLink` on a non-link | `BadResource` | `Unknown` `EINVAL` | |
    | `remove` a directory without `recursive` (empty, non-empty, `force`, trailing slash) | `BadResource`, or success when empty | success when empty; `DirectoryNotEmpty` `ENOTEMPTY` when not | from Effect 4.2 the adapter retries node's `ERR_FS_EISDIR` refusal with `rmdir`; before it, `Unknown` `ERR_FS_EISDIR` for every directory. A `.` leaf is `Unknown` `EINVAL`; a `..` leaf is `DirectoryNotEmpty` `ENOTEMPTY` on Linux (modelled) and `EINVAL` on macOS |
    | `makeDirectory` beneath a file (plain or recursive) | `AlreadyExists` | `BadResource` `ENOTDIR` | |
    | `makeDirectory("/")` | `BadResource` | `AlreadyExists` `EEXIST`; recursive succeeds | |
    | `rename` a directory into itself | `BadResource` | `Unknown` `EINVAL` | |
    | `rename` onto a non-empty directory | `BadResource` | `DirectoryNotEmpty` `ENOTEMPTY` | errno 66 macOS, 39 Linux; the code is the same. `Unknown` before Effect 4.2 added the tag |
    | `rename`/`copyFile`/`link`/`symlink` other kind conflicts | `BadResource` | `BadResource` + `ENOTDIR`/`EISDIR` | a file onto `dir/` is `ENOTDIR` on Linux, `EISDIR` on macOS; `EISDIR` modelled |
    | `link` to a directory | `PermissionDenied` | `PermissionDenied` `EPERM` | the adapter mapped `EPERM` to `Unknown` until it joined `EACCES` |
    | `copy` onto itself or its own hard link | success no-op, or `AlreadyExists`/`BadResource` | `Unknown` `ERR_FS_CP_EINVAL` | checked before `overwrite` |
    | `copy` into itself | `BadResource` | `Unknown` `ERR_FS_CP_EINVAL` | |
    | `copy` kind mismatch (top-level or nested, any `overwrite`) | `AlreadyExists`/`BadResource` | `Unknown` `ERR_FS_CP_DIR_TO_NON_DIR`/`ERR_FS_CP_NON_DIR_TO_DIR` | |
    | handle ops on a closed handle, or `read`/`write` on the wrong mode | `BadResource` | `Unknown` `EBADF` | |
    | `truncate` a read-only handle | `BadResource` | `Unknown` `EINVAL` | `ftruncate` is `EINVAL` on both platforms |
    | NUL byte in a path | `NotFound`/`BadResource` | `BadArgument` | node validates before any syscall |
    | trailing slash on an existing directory | `BadResource` | addressed as the directory (so `rename dir/`, `remove dir/ recursive` succeed) | |
    | trailing slash on a missing path | `BadResource` | `NotFound` `ENOENT`; creating a file there `BadResource` `EISDIR`; renaming a file there `BadResource` `ENOTDIR` | Linux modelled; macOS reports `ENOENT` for the last two |
    | `copyFile` from a directory | `BadResource` | `BadResource` `EISDIR` | Linux modelled; macOS `Unknown` `ENOTSUP` |
    | `glob` from a missing, non-directory or looping root | `NotFound`/`BadResource` | success, `[]` | |
    | `truncate` to a negative length (path or handle) | `BadArgument` | success, clamped to 0 | |
    | `utimes` failures | method `utimes` | method `utime` | the node adapter's method name |
    | every other errno site (`ENOENT`, `EEXIST`, `ENOTDIR`, `EISDIR`, `ELOOP`) | tag already right, no cause | same tag, plus `cause.code` | |

    Kept divergences, pinned by the differential suite rather than
    disclaimed: `copy` without `overwrite` fails `AlreadyExists` where
    `fs.cp` silently keeps the destination and merges into an existing
    directory; `copy` does not create a missing destination parent;
    a
    two-path operation reports the path the conflict concerns where
    the node adapter always reports its first argument; `description`
    stays set where node's is undefined. The upstream memory-specific
    test pinning `truncate(-1)` as `BadArgument` was amended, since
    node clamps it.

    **The errno move.** `errnoError`, `ErrnoException`, `errnoTag` (the
    node adapter's `handleErrnoException` switch, case for case),
    `errnoMessages` and `nodeErrno` left `volume.ts` for
    `src/internal/errno.ts`; the engine, both ports, the handle and
    `NodeSyncFileSystem` all import them. `errnoCodeForTag` became
    `fallbackErrnoForTag` — it is **not** the inverse of `errnoTag`, which
    is many-to-one. `nodeErrno` produces node's exact message, and
    `MemoryFileSystem.ErrnoError.path` is optional because a descriptor
    syscall carries none. `integration/ports.int.test.ts` pins message and
    path equality against real `node:fs`.

11. **Case folding** — a fenced `KIT EXTENSION (case folding — adaptation
    ledger entry 11)` in `volume.ts`, plus one port-notes header line; the
    attribution text is untouched. `State.caseSensitive` is fixed at build.
    `lookupEntry(state, dir, name)` returns `[storedKey, inode]`, trying an
    exact match then (when not case-sensitive) a `toLowerCase` scan;
    `findEntry` derives from it, and every former exact-name check uses the
    folded one. Every mutation of an *existing* entry keys on the **stored**
    name. Rules, each measured on a case-insensitive APFS host:
    - **`realPath` keeps the queried spelling**, because the real adapter
      wraps JS `fs.realpath`, which builds the answer from the queried
      components and never canonicalizes case (unlike `realpathSync.native`). Only a link's target text
      supplies its own spelling.
    - **`rename`**: the no-op guard compares the queried source leaf (a
      byte-identical rename keeps the stored spelling); a case-only rename
      rekeys the same inode under the requested name with children attached;
      a replace-rename onto a folded-equal entry keeps the destination's
      **stored** spelling.
    - **Spelling asymmetry**: `copyFile` onto a folded-equal entry keeps the
      stored spelling; `copy` with `overwrite` onto a folded-equal file takes
      the **requested** spelling (async `fs.cp` unlinks then creates); `copy`
      merging into a folded-equal directory keeps the directory's stored
      name while a replaced child takes the source spelling. Probe with async
      `fs/promises`; `cpSync` differs.
    - **`glob`** is core's derived one, as on the host: a wildcard segment
      matches stored names case-sensitively (`*.JSON` misses `docs.json`),
      while a literal segment is looked up, so it folds and keeps the
      queried spelling (`sub/*.ts` gives `sub/A.ts`). Probed on APFS with
      the node adapter: Effect 4.1.1 gives `[]` for `*.JSON`, where 4.0.7's
      glob gave `["docs.json"]`. The v4 option is `root`.
    - **Watch** compares folded paths when not case-sensitive; the delivered
      event keeps its own spelling. No host oracle exists, because
      `fs.watch` on macOS is nondeterministic — memfs tests pin it.
    - **Limits**: `toLowerCase` only, per UTF-16 unit (`İ`, `ß`/`ẞ` do not
      fold as a regex `i` flag would). Unicode normalization is entry 20's
      separate option.
    - **Proof**: `CaseInsensitiveContract.ts` (21 cases) runs against the
      host via `integration/case-insensitive.int.test.ts` (skipped on a
      case-sensitive tmpdir, so Linux CI runs only the memfs side) and
      against memfs via `CaseInsensitive.test.ts`.

12. **Inspection lookup** — a fenced `KIT EXTENSION (inspection lookup)`
    in `volume.ts`: `lookupLiteral(state, components)` walks components
    through `lookupEntry` (so it folds for free), never follows a symlink
    even mid-path, and is O(depth). `InspectableFileSystem` gains
    `lookup(path)` and `list(path)`; its `caseSensitive` field is gone
    because folding lives only in the engine. `internal/view.ts` answers
    point queries through it. The kit-only `internal.makeInspectable`
    export was removed; the ported `make` and `layer` are unchanged.
13. **Recursive `makeDirectory` through an unresolvable link** (#891) — a
    fenced `KIT EXTENSION (errno fidelity — adaptation ledger entry 13)`
    in `makeDirectory`. When a path component exists but does not resolve
    (a dangling or looping symbolic link), the engine failed
    `AlreadyExists` `EEXIST`; node's recursive mkdir answers the `EEXIST`
    with a `stat` and reports why that failed. Probed on macOS (node 26)
    and Linux (node 26, Docker), identical on both except the
    trailing-slash row:

    | `makeDirectory(path, { recursive: true })` where the component is | Before | After (= node adapter) |
    | --- | --- | --- |
    | a dangling link, final | `AlreadyExists` `EEXIST` | `NotFound` `ENOENT` |
    | a dangling link, earlier in the path | `AlreadyExists` `EEXIST` | `BadResource` `ENOTDIR` |
    | a dangling link named `link/` | `AlreadyExists` `EEXIST` | `NotFound` `ENOENT` (Linux modelled; macOS creates the link's target and succeeds) |
    | a symlink loop, final or earlier | `AlreadyExists` `EEXIST` | `BadResource` `ELOOP` |

    The earlier-in-path dangling row is the node adapter's, not
    `mkdirSync`'s: the adapter calls callback `fs.mkdir`, whose async
    walk reports `ENOTDIR` where `mkdirSync` reports `ENOENT` on both
    platforms. The ELOOP row needs no rewrite for the earlier case —
    the deeper mkdir syscall raises it directly. Without `recursive`
    nothing changed: a link as the final component is `EEXIST`, and a
    dangling link earlier in the path is `ENOENT`. Links to a file or a
    directory already agreed (`EEXIST` / `ENOTDIR`, and success through
    a directory link); all of these are pinned in
    `ErrnoParityContract.ts`.

    The handle needed two follow-ups in the facade, in the same fence.
    Its `mkdir` stands in for `mkdirSync`, not the adapter, so a
    dangling link earlier in the path is rewritten from the engine's
    `ENOTDIR` to `ENOENT` (the first unresolvable component answering
    `ENOENT` can only be a dangling link). And `ensureParent`, behind
    `write`/`symlink`, used to swallow only the `EEXIST` the engine
    raised over such a link; it now swallows any errno-backed mkdir
    failure, because the call that follows walks the same component and
    reports node's own errno and syscall. `integration/ports.int.test.ts`
    pins the handle's `mkdir` against real `mkdirSync`.
14. **`FileSystem` options the pinned upstream predates** (#996) — core's
    interface grew `open({ noFollow })` and `File.ReadOptions.position` on
    `read`/`readAlloc`. The engine's one-argument signatures still
    typechecked, so both were silently ignored: a positional read read at
    the cursor and advanced it, and `noFollow` followed the link. Both now
    match the node adapter, probed through the differential suite on
    macOS: `noFollow` refuses a symbolic link as the **final** component
    with `BadResource` `ELOOP` (dangling or not, with or without a create
    flag; `wx` is still `EEXIST` because O_EXCL is checked first) while a
    link earlier in the path is followed, and a positional read happens at
    the offset, leaves the cursor where it was, reads nothing at or past
    EOF, and fails `BadArgument` on a negative position (the adapter's own
    description, before the descriptor is consulted). The fenced
    `KIT EXTENSION (FileSystem.open noFollow)` lives in
    `openDescriptorUnlocked`; `readDescriptorUnlocked` takes the explicit
    position and skips the cursor update. `ErrnoParityContract.ts` pins
    both against the real layer, so a further option the interface grows
    shows up there first — re-diff the interface against `OpenOptions` and
    the handle on every Effect advance.
15. **`WatchOptions.onReady`**, which the pinned upstream predates — core
    grew the callback and requires a custom watch backend to call it once
    the watcher is installed and can buffer events. The engine calls it
    once, right after `acquireRelease` adds the subscription to
    `volume.watchers`: from there `pending` holds matching events until the
    stream's queue attaches, so a write made after `onReady` is never lost.
    A watch whose path fails to resolve never calls it. The fenced
    `KIT EXTENSION (watch onReady)` lives in `watch`; `WatchReady.test.ts`
    pins both halves. The ported tests and the kit helpers still order
    their mutations with `Effect.yieldNow`, which stays correct and keeps
    the ported bodies upstream's.
16. **Watch injection** — a fenced `KIT EXTENSION (watch injection)` in
    `volume.ts`, plus one port-notes header line. `EngineOptions` gains
    `automaticWatchEvents`; when `false`, `commitResult` publishes nothing.
    The delivery loop became a plain `deliverWatchEvents` function so the
    volume's `emit` can run it synchronously through the same
    `includesWatchPath` matching and case folding. `InspectableFileSystem`
    exposes `emit` and `watcherCount`, which the handle surfaces. Core's
    watch contract only promises a stream of events, so a volume that
    publishes none until told to is within it.
17. **Paths that walk through a non-directory** (#1284) — fenced
    `KIT EXTENSION (errno fidelity, #1284)` sites in `volume.ts` and
    `ports.ts`, plus `internal/lexical.ts`. A `.` or `..` after a file (or
    after a link to one) is a component under something that cannot hold
    one, and fails ENOTDIR as the kernel does, never as the lexically
    collapsed path. Three edits:
    - `resolveParent` validates the leaf name only after the parent
      resolves to a directory. So `remove`, `rename`, `symlink` and `link`
      at `file/.` or `file/x/..` fail ENOTDIR, and at `missing/.` ENOENT,
      where they answered `InvalidData` for the bad entry name.
    - The ports' `walk` checks `.` as it checked `..`. `stat`, `lstat`,
      `readFile` and `readdir` of `file.txt/.` (and `to-file/.`) fail
      ENOTDIR, where they answered the file.
    - `realPath` keeps the JS `fs.realpath` walk ([ledger entry
      18](#adaptation-ledger)), never the kernel's `realpathSync.native`.
      This entry first folded the path lexically, as node's POSIX walk
      did through node 26.13; node 26.14.0 rewrote it to walk `.` and
      `..` over the resolved prefix, so `file/x/..` is ENOTDIR and
      `missing/..` ENOENT again, while `file/..` still succeeds (`..`
      makes no syscall). `internal/lexical.ts` now serves only the win32
      port, whose node walk still folds lexically.
    `ErrnoParityContract.ts` carries the engine cases against both
    implementations, and `integration/ports.int.test.ts` the port cases and
    a `realPath` oracle against the JS `realpathSync`. A `.` or `..` leaf
    on a real directory is [ledger entry 18](#adaptation-ledger).
18. **Leaves that name no new entry, and `realpath`'s walk** (#1327,
    #1328, #1339) — fenced `KIT EXTENSION (errno fidelity, …)` sites in
    `volume.ts` and `ports.ts`, plus `internal/resolve.ts`. Every rule was
    probed on node 26, macOS and Linux:
    - A `.` or `..` leaf on a real directory names that directory or its
      parent: `remove`, `rename`, `symlink`, `link` and `makeDirectory`
      each refuse it with node's own errno (`rename` Linux `EBUSY`, macOS
      `EINVAL`). `copy` onto one stats it, as `fs.cp` does: a file source
      is `ERR_FS_CP_NON_DIR_TO_DIR` whatever `overwrite` says, a directory
      source merges (with `overwrite`; without it the kept `EEXIST`
      divergence), and a directory copied onto its own `dir/..` is
      `ERR_FS_CP_EINVAL`, because `fs.cp` walks the destination's lexical
      `dirname`. Onto `missing/.`, memfs answers `ENOENT`, where `fs.cp`
      makes `missing` and then fails `EISDIR` (file) or `EEXIST`
      (directory): a kept divergence.
    - `rename` with the root on either side is `EBUSY` once both parents
      resolve (macOS: `EISDIR`, or `EINVAL` for a directory onto `/`).
      Linux checks `EXDEV` first, so a host whose temp directory is its
      own mount answers `EXDEV`; the differential suite runs only the
      mount-independent shapes and `RenameRoot.test.ts` the rest.
    - `realPath`, engine and sync port alike, is node's JS `realpath` walk
      (`internal/resolve.ts` `realPathOf`, one implementation over any
      literal tree), read from node 26.14.0's `lib/fs.js` and host-run on
      macOS. POSIX: no up-front `path.resolve`; `.` and empty components
      are skipped, `..` takes the parent of the link-free prefix with no
      syscall, every other component is `lstat`ed at that prefix, a link
      gets a PHYSICAL `stat` and its target is prepended to the rest
      (absolute) or appended to the link's directory UNFOLDED, and the
      walk restarts from the root. So `link/..` is the target's parent and
      `a -> sub/../b`, `sub` a link to `deep/inner`, answers `deep/b`.
      win32 (`realPathOf(tree, path, true)`, the `pathStyle: "win32"` sync
      port): the path and each joined target are folded lexically first,
      so `a` answers the `b` beside it; its physical `stat` of a link is
      still the POSIX resolver's, which a Windows kernel might answer
      lexically. A port failure names the failing prefix and syscall,
      never the caller's path, and under `pathStyle: "win32"` that prefix
      is respelled. The win32 half is read from node's own
      `fs.realpathSync` source; no Windows host has run it.
    - Kept divergence: Linux `rm -r dir/..` empties the directory holding
      `dir` and answers success; memfs keeps macOS's `EINVAL`.
19. **Special entries** (#1437) — fenced `KIT EXTENSION (special entries)`
    sites in `volume.ts`, `view.ts`, `ports.ts` and `seed.ts`. A `Special`
    inode (character device, block device, FIFO, socket) the upstream
    engine does not model, created only by the seed: core `FileSystem` has
    no `mknod`, so the seed reaches the engine's `makeSpecial` directly
    (errors as `symlink`'s, `syscall: "mknod"` from `makeSync`). It is
    stat-only:
    - `stat`/`lstat` report its `File.Type` with size `0` and the kind's
      `S_IF*` type bits in `mode` (permissions default `0o644`);
      `readDirectoryEntries` reports the kind; links resolve to it
      through `stat` and `realPath`; rename, remove, link, chmod and
      utimes treat it as any non-directory.
    - Every content operation fails `errnoError(method, path, "ENXIO")`,
      tag `Unknown` by the node adapter's own mapping (ENXIO has no case
      there): `open` with any flag but an exclusive create (so
      `writeFile`), `readFile`,
      `truncate`, `copyFile` from or onto it, and `copy` of it, alone or
      inside a copied directory (the transition is atomic, nothing
      commits). Nothing is read or written, so nothing is fabricated.
    - An exclusive create (`wx`, through `open` or `writeFile`) onto it,
      or onto a link to it, fails `EEXIST` (`AlreadyExists`) before any
      `ENXIO`, as the host does: existence is checked first, so a FIFO is
      never opened. Host-diffed in `integration/special.int.test.ts`; an
      exclusive-create lock (`@effected/files`' `AtomicFile.update`) relies
      on it to see the entry as taken.
    - The view's `lstat` answers kind `"special"` with `special` naming
      the type; `snapshot`/`paths` stay regular-files-only. The ports'
      stats and dirents gain `isCharacterDevice`/`isBlockDevice`/
      `isFIFO`/`isSocket`, and their `readFile` throws `ENXIO`,
      `syscall: "open"`.
    - Host-probed (`integration/special.int.test.ts`, a real unix socket):
      Linux answers `ENXIO` for every one of those operations; **macOS
      answers errno 102 (`EOPNOTSUPP`), which libuv leaves unmapped as
      `"Unknown system error -102"`** — same tag and method. memfs models
      Linux's, as everywhere the two disagree. Kept divergence: `fs.cp` of
      a socket is `ERR_FS_CP_SOCKET` (a FIFO `ERR_FS_CP_FIFO_PIPE`, and a
      device is copied by reading it); memfs answers `ENXIO` for every
      special entry, consistent with its other content operations. The
      wider divergence is deliberate too: `ENXIO` is the host's answer only
      for opening a socket, while a host's `/dev/null` opens, reads empty
      and takes writes, and a FIFO open blocks. Code under test that does
      I/O on a seeded device or FIFO fails on memfs and succeeds on the
      host; the TSDoc says so, and an `open` fault is the escape hatch.
      Modelling those semantics would fabricate content. A
      FIFO is never opened on the host side — an open for reading blocks
      without a writer — so the differential compares its `stat` only.
    - Not in `ErrnoParityContract.ts`: its cases set up through
      `FileSystem` alone, and no `FileSystem` member creates a socket on
      either implementation.
    - `NodeDirectorySeed.read` maps a host FIFO, socket or device to this
      entry from the walk's `lstat`, never opening it (it threw
      `ERR_SEED_UNSUPPORTED_TYPE` before).

20. **Normalization folding** (#1509 follow-up) — a fenced `KIT EXTENSION
    (normalization folding)` in `volume.ts` beside entry 11's, plus one
    port-notes header line. `normalizationSensitive` (default `true`) is
    fixed at build in `State` and `EngineOptions`. Entry 11's `lookupEntry`
    now compares through one `foldKey(caseSensitive, normalizationSensitive)`:
    `toLowerCase` for case, `normalize("NFD")` for normalization, case first
    when both; watch matching folds paths with the same key. Nothing else
    changed: every entry-11 rule (stored-name mutation, queried-spelling
    `realPath`, rename and `copyFile` keeping the stored spelling, `copy`
    taking the requested one, `glob` wildcards byte for byte and literal
    segments folded) holds for normalization unchanged. Rules, measured on
    default APFS and on a "Case-sensitive APFS" disk image (`hdiutil
    create -fs "Case-sensitive APFS"`, attached under a scratch directory):
    - **Canonical, not compatibility.** `é` composed and decomposed, the
      Angstrom sign U+212B and `Å` U+00C5, the Ohm sign and `Ω`, a Hangul
      syllable and its jamo, and two combining marks in either order are one
      name; a circled digit `①` and `1`, a fullwidth `ａ` and `a`, are not.
      NFD is the key; NFC would give the same equivalence classes (a mutant
      swapping them survives because it is equivalent).
    - **The one variant-dependent rule: a spelling-only rename.** On
      case-insensitive APFS a rename between two normalization forms of
      one entry respells it, children kept (the case-only rename rule); on
      case-sensitive APFS it is a no-op and the stored spelling stays. The
      engine's `caseOnly` rekey therefore also requires
      `!state.caseSensitive`; on a case-sensitive, normalization-insensitive
      volume such a rename is a no-op.
    - **Composition.** On case-insensitive APFS `CAFÉ` decomposed finds
      `café` composed; on case-sensitive APFS a differently-cased equivalent
      is a different name.
    - **Watch** has no host oracle (entry 11's reason); memfs tests pin
      that a watch in one form sees a write in the other.
    - **Proof**: `NormalizationInsensitiveContract.ts` (14 cases) runs
      against the host via `integration/normalization-insensitive.int.test.ts`
      (default tmpdir; skipped where the host does not fold normalization,
      so Linux CI runs only the memfs side) and, when
      `EFFECTED_MEMFS_CS_NORMALIZATION_DIR` names a mounted case-sensitive
      APFS directory, a second time in its case-sensitive form; against
      memfs, both forms, via `NormalizationInsensitive.test.ts`.
      `@effected/git`'s `GitWouldOverwrite.test.ts` uses the option for its
      `core.precomposeunicode` case in place of an `lstat` fault.
21. **Directory descriptors** (#1809) — fenced `KIT EXTENSION (directory
    descriptors)` sites in `volume.ts`. The upstream engine refused a
    directory at `open`; the host opens one with flag `r`, which is how a
    program makes a rename durable (`open` the directory, `sync` it). So
    does the volume now: `stat`, `sync` (nothing to do), `seek` and an
    empty read succeed, `read`/`readAlloc` fail `EISDIR` (as does
    `stream`, on its first read), `write` `EBADF`, `truncate` `EINVAL`,
    and a flag that writes is still `EISDIR` at `open` (`EEXIST` when
    exclusive). A handle outlives its directory's removal. Every row runs
    against the host in `ErrnoParityContract.ts`. Windows, where syncing a
    directory opened for reading fails, is not modelled.
22. **File identity** (#1809) — fenced `KIT EXTENSION (file identity)`
    sites in `volume.ts`. The engine already put an inode in `File.Info`;
    the entry snapshot now carries it too, and one `VOLUME_DEVICE` constant
    feeds both, so the service, the view and the ports cannot disagree.
    - An inode belongs to the entry: rename and write keep it, hard links
      share it, a link has its own. The counter only grows, so a removed
      entry's number is never reused, where a host may reuse a freed one: a
      test cannot reproduce inode reuse.
    - `dev` is `0` in every volume, the value `File.Info` always had, so
      `dev` and `ino` do not tell two volumes apart.
    - **Proof**: `FileIdentity.test.ts`, and the same relations diffed
      against the host in `integration/file-identity.int.test.ts`.

## Superseded: opt-in `Volume`, no type widening

An earlier design published `Volume` only from a doubled family of
`…Inspectable` constructors, so that `layer`, `layerWith` and
`layerFaulty*` stayed typed `Layer<FileSystem>`, pinned by a test. That
is **superseded** (breaking change, approved under "breaking changes
allowed where they improve DX"). Every memory layer now publishes `Volume`
and is typed `Layer<FileSystem | MemoryFileSystem.Volume>`. The opt-in axis
doubled every constructor for a benefit — annotation stability — that
variance already gives: `Layer`'s `ROut` is contravariant, so a wider
layer is still assignable to `Layer<FileSystem>` and existing annotations
compile. `Constructors.test.ts` pins that assignability; the no-widening
test was deleted as superseded.

Migration from the removed names: `layerFaultyWith(seed, faults, o)` →
`layerWith(seed, { ...o, faults })`; `layerInspectable[With]` → `layer` /
`layerWith`; `makeInspectable[With]` → `makeHandle`; the
`MemoryFileSystemInspectable` type → `MemoryFileSystem.Handle`.
`promises.readFile(path)` now resolves a `Uint8Array`, as node's does.

## Provenance and refusals

The kit extensions above are not speculative API design — every one was
requested with a blocked call site by a downstream consumer or an
internal one. The refusals matter as much as the extensions, because
each is a standing decision rather than an unexplored corner:

- **An `fs.promises`-shaped facade was declined** and reshaped into
  [the ports](#the-ports). Reading the downstream call sites found that
  the shape actually wanted was the sync port `@effected/workspaces`
  already defines; neither side saw that from where it was standing. The
  refusal targeted a facade that legitimizes bypassing injection — code
  importing `node:fs/promises` still does not see the volume, and no
  adapter changes that. A **read-only adapter for an injected async port**
  (`promisesFileSystem`) is the class of call site the refusal itself said
  a port serves, so it shipped: an adapter for injected ports is in scope;
  a replacement for direct `node:fs` imports is not.
- **A trailing-slash seed key meaning an empty directory was declined**
  (#887 §8). `directory()` already expresses an empty directory, and
  key-syntax magic is what plain-data fixture tables trip over.
- **`seedFromDirectory` was withdrawn by the consumer** that asked for
  it, once its own survey found the only on-disk fixtures were
  subprocess-e2e trees a volume can never serve, and that every other
  fixture is composed inline as literals with no directory to seed
  from. It stays an [open question](#open-questions).
- **A lock module was declined as out of scope**: it is a cross-process
  lock exercised by two spawned processes, and a per-process volume
  gives a second process nothing to contend on.
- **Mode enforcement was declined** in favor of fault injection, as the
  behavioral contracts above record.

Downstream deliberately keeps some suites on real tmpdirs, where the
point is the kernel *enforcing* a mode — that is the honest boundary of
what fault injection substitutes for.

## In-kit adoption

The kit packages consuming the volume in tests are `walker`,
`tsconfig-json`, `xdg` (`AppDirs`), `workspaces`, `templates`, `npm` and
`github-actions`'s runner-file doubles. Each migration off a hand-rolled
`FileSystem.layerNoop` double was mutation-checked rather than declared
done on a green suite — see
[memfs over layerNoop](../decisions/memfs-over-layernoop.md) for the
general discipline and
[the testing standards](../conventions/testing-standards.md) for how
this generalizes across the kit.

The migration surfaced real defects, which is the whole return on it:

- `tsconfig-json`'s documented file-only divergence — it probes with
  `exists`, which is directory-true, where `tsc` uses a file-only
  `fileExists` — was invisible because map membership made directories
  not exist. A test asserting `None` had been passing for the wrong
  reason. Against the volume the directory exists, the divergence is
  observable, and the test now pins it.
- A second `tsconfig-json` fixture had seeded a file *and* a directory
  at one path, a contradiction only map membership permits, and had
  been silently skipping its test.
- `templates` requires `FileSystem` but deliberately not `Path`, so it
  cannot create a parent directory — meaning "the caller guarantees the
  directory exists" was an untested precondition. The `Map` accepted
  writes into directories that did not exist; the volume refuses them.
- `github-actions`'s runner-file doubles were re-implementing append
  (`flag: "a"`) by string concatenation — filesystem behavior
  hand-modelled inside the test of something else.

The pattern in all four: a stub agreed with the code under test because
the same person wrote both, and the agreement read as a passing test.

**`@effected/jsonl` is deliberately not a consumer.** Its
`__test__/helpers/memfs.ts` is a control harness, not storage: a write
gate with a vacuity guard, deterministic watch emission, a synchronous
`unlink`. Migrating it would trade determinism for storage it does not
need. The name collision is unfortunate and the distinction is the
point — a double that exists to control *timing* is a different
artifact from one that exists to hold *bytes*, and only the second is
this package's job.

Not yet migrated: `schemastore`, `app`, `xdg`'s `XdgConfig` suite, and
`jsonl`'s storage half.

## Test strategy: the differential oracle

Eight layers of proof, largest first:

1. **The vendored contract suite** (PR #6555's `FileSystemTest.ts`,
   adapted to house style) run against `MemoryFileSystem.layer`. It
   asserts `reason._tag`/`method`/`pathOrDescriptor` per operation, so
   it *is* the error-normalization oracle.
2. **The same suite against the real filesystem**: an integration test
   running the identical suite over `@effect/platform-node`'s
   `FileSystem` layer. Memory and disk passing one suite is the
   differential proof the port matches real semantics on this catalog
   pin — the same differential-oracle discipline named in
   [the testing standards](../conventions/testing-standards.md), with
   the platform layer as the reference implementation.
3. **Memory-specific and kit tests**: the upstream adapter tests
   (isolation, concurrent appends, watch events, hard-link fan-out,
   metadata) plus the seeding API, the honest-`NotFound` effected#249
   contract, per-build isolation and the watch-recursive adaptation.
4. **Fault-injection tests**: the chmod-relock scenario over a real
   recursing tree; empty-map passthrough and unregistered-method
   delegation; path-keyed faults; direct-fault coverage of every derived
   member, proving none is silently bypassed by the re-derivation,
   alongside core-to-derived propagation; `watch` replacement *and*
   delegation; `failTimes` under `Effect.retry`, its per-build re-arm
   across two provides of one bound `const`, and `RangeError` on bad
   counts; `die` surviving a caller's `Effect.catch`; factories receiving
   the unfaulted base and running once per build; and `@ts-expect-error`
   tests pinning the type enforcement.
5. **Errno-parity suite** (`__test__/ErrnoParityContract.ts`, kit-owned
   so the vendored suite stays unedited): one case per disputed failure
   from [ledger entry 10](#adaptation-ledger), run against both the
   volume and the node adapter, asserting `_tag`, `method` and
   `cause.code`. Platform-split cases carry `{ linux, darwin }`
   expectations (memfs asserts Linux; the node run asserts its host),
   and kept divergences carry `{ memory, node }` so a change on either
   side fails. Every fix was mutation-checked against it.
6. **Case-folding contract** (`CaseInsensitiveContract.ts`, 21 cases) run
   against the host and memfs, as ledger entry 11 records, and the
   normalization-folding contract (`NormalizationInsensitiveContract.ts`,
   14 cases per variant), as ledger entry 20 records.
7. **node-sync differential**: 67 cases against `@effect/platform-node`
   (`integration/node-sync.int.test.ts`); it is **not** proved by
   `ErrnoParityContract`, whose write cases would die against a read-only
   adapter.
8. **Volume-inspection tests**: the pairing invariant (a write through
   `FileSystem` is immediately visible to `Volume`, a removal
   likewise); per-build isolation across two provides; `Volume` published from every layer with `Layer<FileSystem>` assignability; seed parity across every entry kind; honest absence plus
   the `""` round-trip that distinguishes an empty file from an absent
   one; lexical query normalization; the defensive-copy mutation
   attempt; composition under fault injection via `Layer.provideMerge`;
   `/` answered as a real directory rather than a hole in the walk;
   `undefined` distinguished from `[]` and from `0`; and the ports throwing or rejecting node's exact error where the view
   answers `undefined`.
9. **Directory seeding** (`integration/node-directory-seed.int.test.ts`):
   real fixture trees under `os.tmpdir()` — every byte value and CRLF text
   round-tripping through the volume, empty directories, in-fixture links
   resolving in the volume, both key forms, modes on and off, a 200-deep
   tree, and each refusal (absolute, relative-escaping, kernel-resolved
   chain and lexically escaping dangling links; `EFBIG` at one byte over
   the cap; a FIFO; a missing directory and a file).

The contract suite roots every path it touches under
`makeTempDirectoryScoped({ prefix: "effect-filesystem-test-" })` with no
`directory` option, so the node oracle runs confined to the host's
`os.tmpdir()` and never touches the repository tree.

## Attribution

The house pattern: `src/internal/volume.ts` opens with a "Ported
from … / Copyright … / License: MIT / Port notes:" header naming both
PRs, both pinned SHAs, both authors (lloydrichards; fubhy for the
effect-smol#456 design), and the adaptation ledger in
brief.[^volume-internal] The adapted test suite carries the same header
for PR #6555. The README credits both PRs. Never edit the notice text.
Effect is MIT (Effectful Technologies Inc.), compatible with the kit's
MIT license.

## Open questions

- **`seedFromDirectory`** — building a seed by reading a real directory
  tree. Unbuilt, and deliberately not built on the one consumer that
  asked, since that consumer withdrew it. It needs a downstream with
  real on-disk fixture trees whose code under test does not spawn, and
  no such consumer has appeared. An `Effect`-returning form requiring
  `FileSystem` in `R` would satisfy the withdrawn ask; nothing has
  asked for a synchronous one.
- Whether a published `layerTest` should default to a fresh seeded
  volume instead of hard-providing `FileSystem.layerNoop`. Two follow-up
  requests carry the same question, owned by their own packages rather
  than this one, and both should be answered the same way — the shape
  of the answer is a kit convention, not a per-package taste.
- **A whole-volume case-insensitive mode** (effected issue 874) is
  closed: it is built as `caseSensitive: false`
  ([ledger entry 11](#adaptation-ledger)). The fault-factory
  member-by-member workaround is no longer the answer.

## Testing and build

Tests live in `__test__/`, use `@effect/vitest`, and assert with
`assert.*` — never `expect`, per
[the testing standards](../conventions/testing-standards.md). The bundler's default config carries
the narrow `_base` suppression documented in
[the API Extractor gotcha](../gotchas/api-extractor-forgotten-export-on-class-factories.md)
— never widen it. `package.json` stays `"private": true`.

[^package-json]: `packages/memfs/package.json` — `effect` as the only
    peer dependency, no runtime dependencies.
[^volume-internal]: `packages/memfs/src/internal/volume.ts:1-59` — the
    attribution header and `MAX_NESTING_DEPTH = 256`.
