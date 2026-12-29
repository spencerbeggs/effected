# @effected/memfs

In-memory implementation of core Effect's `FileSystem` service: `MemoryFileSystem`, an isolated virtual POSIX volume — files, directories, symlinks, hard links, open descriptors, temporary resources, globbing, watching — behind the standard `FileSystem.FileSystem` key, plus the `@effected/memfs/node` subpath. `effect` is the only peer, zero runtime dependencies, zero `@effected/*` edges, and the memory layers' `R` is `never`. It exists because a hand-rolled `FileSystem.layerNoop` stub answering unarranged reads with `""` caused a real silent-changeset-drop bug (effected#249).

Choosing the form, seeding, faults and the traps that make a memfs test lie → [effect-testing](../../effect-testing/SKILL.md)'s `references/memfs.md`. This file is the surface.

## Import

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { NodeDirectorySeed, NodeSyncFileSystem } from "@effected/memfs/node"; // the real disk, sync
```

`MemoryFileSystem` is a module: its types are `MemoryFileSystem.Seed`, `MemoryFileSystem.Handle` and so on, and its members are also named exports of `@effected/memfs/MemoryFileSystem`. Rolldown drops the members you do not use from a root import. Under esbuild, import the module subpath: a root import keeps every member.

The main entry imports nothing from `node:*`; only the `./node` subpath does.

## Constructors

- **`MemoryFileSystem.make` / `MemoryFileSystem.layer`** — an empty volume as `Effect<FileSystem>` / `Layer<FileSystem | MemoryFileSystem.Volume>` (the upstream-mirroring pair).
- **`MemoryFileSystem.makeWith(seed?, options?)` / `layerWith(seed?, options?)`** — a seeded volume. `makeWith` keeps a contradictory seed in the typed error channel; `layerWith` dies with it (a wiring bug).
- **`MemoryFileSystem.layerWithPath(seed?, options?)`** — `layerWith` with core's `Path.layer` merged in (`FileSystem | MemoryFileSystem.Volume | Path`).
- **`MemoryFileSystem.makeHandle(seed?, options?)`** (`Effect`) / **`makeSync(seed?, options?)`** (synchronous; throws node-shaped errors) — a `MemoryFileSystem.Handle`: `fileSystem`, `volume`, a `layer` pinned to that one volume (`FileSystem | MemoryFileSystem.Volume | Path`, stable across provides), `sync` and `promises` ports, `root`, `withFaults({ sync?, promises? })`, `emit(path, event)` and `watcherCount()` for driving watch events, and setup mutators `write`/`mkdir`/`remove`/`symlink`.
- **`MemoryFileSystem.makeFaulty(base, faults)` / `layerFaulty(faults)`** — delegate-by-default fault injection over ANY `FileSystem`; `layerFaulty` leaves `FileSystem` in `R`.
- **`MemoryFileSystem.makeInterleave(run, { path?, when?, at?, nth?, times?, after? })`** — a fault value that changes the filesystem right before (`at: "before"`, the default) or right after one real call, as another process could: "this path becomes a link between the check and the read". `run` gets the unfaulted filesystem. It runs once, beside the first matching call, unless `nth` and `times` say otherwise, and `ran` counts it: assert that it is `1`. It works over the node adapter through `layerFaulty`. `Effect`-returning members only, one fault per member.
- **`MemoryFileSystem.makeMarker()`** and **`MemoryFileSystem.onEveryCall(interleave)`** — arm an interleave from a point in the program: call `marker.mark()` there, pass `after: { marker, mark? }` to `makeInterleave`, and register it on every `Effect`-returning member with `onEveryCall`. It runs once, before the first call after the mark, whichever member that is.
- **`MemoryFileSystem.wrapFile(file, overrides)`** — decorates an open `File`, replacing the members you name and forwarding the rest, its descriptor included.
- **`MemoryFileSystem.directoryWritePermission`** — a `(base) => faults` factory applying POSIX's directory write rule (owner bit only) for a test of a read-only tree; opt-in, so a volume without it enforces nothing.
- **`MemoryFileSystem.makeSpied(base, spies)` / `layerSpied(spies)`** — the same wrapping for spies alone: every call delegates, the spies only observe.

`options` is `{ root?, caseSensitive?, faults?, spies?, watchEvents? }`:

- `root` — seed keys are relative to it (`""` is the root itself; it exists even for an empty seed). A **join base, not a jail**: keys join lexically, so `"../x"` under `/ws/repo` is `/ws/x`. The handle's mutators join relative paths to it too, but unnormalized: `..` resolves after links are followed, as `writeFileSync` does. A relative root or an absolute key alongside it is a typed `BadArgument` naming the value.
- `caseSensitive` — `true` by default; `false` models a case-insensitive, case-preserving volume (default APFS), with semantics measured on a real APFS volume. `glob` is core's derived walk on either setting: wildcard segments match stored names case-sensitively, literal segments fold and keep the queried spelling, as `NodeFileSystem` does on APFS.
- `faults` — the fault map (or `(base) => faults` factory) wrapped around the built `FileSystem`. The seed lands beneath the faults; `Volume` inspects the raw volume. It does not reach a handle's ports.
- `spies` — void observers per member that always delegate (the return value is discarded), run per execution and before any fault; like faults they propagate into derived members (a `writeFile` spy sees `writeFileString`).
- `watchEvents` — `"automatic"` (default) or `"manual"`, which stops mutations from publishing watch events so only `handle.emit` delivers them.

**Every memory layer publishes `MemoryFileSystem.Volume`** beside `FileSystem`; `yield* MemoryFileSystem.Volume` resolves the synchronous, live, **literal** view (`snapshot`, `text`, `bytes`, `has`, `paths`, `readDirectory`, `isDirectory`, `mtime`, `readLink`, `lstat`). Literal means a link is never followed, not even mid-path; absence is `undefined`, never `""`, `[]` or `0`.

## Spies, makeRecorder and spiesWith

- **`MemoryFileSystem.makeRecorder({ onCall? })`** → `MemoryFileSystem.Recorder`: a spy on every `FileSystem` member that appends one `MemoryFileSystem.Call` (`{ method, args, paths }`, narrowing on `method`) per execution. Read `calls` (a copy, oldest first), `paths(...methods)` (the path arguments, from every member or the ones named) and `clear()`; hand `spies` to `options.spies`, `makeSpied` or `layerSpied`. It records over any `FileSystem`, the node adapter included. `onCall` runs on each call before it is appended, so a test can change the disk at a chosen call and still read the full trace afterwards.
- **`MemoryFileSystem.spiesWith(onCall)`** → `MemoryFileSystem.Spies`: a complete, typed spy record that runs one `MemoryFileSystem.OnCall` callback, `(method, paths, args) => void`, on every member — the hook without the trace, and no hand-built record or cast. `paths` is exactly what the recorder would record for that call, as the caller spelled it; `args` is untyped per member (read typed arguments from a recorder's `calls`). The member list is the recorder's own, so neither can miss a member. To hook and record at once, pass `{ onCall }` to `makeRecorder` instead.
- **One call's trace.** A derived member records itself, then the core member it runs through (`readFileString` then `readFile`, `exists` then `access`, `writeFileString` then `writeFile`, `stream` or `sink` then `open`, `glob` then a `readDirectoryEntries` per directory and a `stat` per link); a core member records itself alone, so a read never shows `open`. A recording layer is `makeRecorder()` plus `layerSpied(recorder.spies)`: two calls, no helper.

```ts
let realPaths = 0;
const spies = MemoryFileSystem.spiesWith((method, paths) => {
  if (method === "realPath" && ++realPaths === 3) {
    // swap paths[0] for a link before the third realPath runs
  }
});
const Hooked = MemoryFileSystem.layerSpied(spies);
```

Like every spy, `onCall` runs per execution and before the member's fault; its return is ignored and a throw is not swallowed.

## Ports

- **`MemoryFileSystem.syncFileSystem(volume, { faults?, pathStyle? })`** — the `node:fs` sync subset: `exists`, `readFile` (UTF-8 string), `readDirectory` (with `withFileTypes`, literal dirents), `isDirectory`, `stat`, `lstat`, `realPath` (`realpathSync`: every link resolved), `readLink` (`readlinkSync`: the final link's stored target, `EINVAL` for a non-link). Structurally satisfies `@effected/workspaces`' `SyncFileSystem` and `@effected/walker`'s `WalkerSyncFileSystem` with no import either way.
- **`MemoryFileSystem.promisesFileSystem(volume, { faults?, pathStyle? })`** — the `fs/promises` subset an async walker needs: `readdir` (with `withFileTypes`, literal dirents), `stat`, `lstat`, `readFile` with node's overloads (`Uint8Array` without an encoding, `string` with `"utf8"`).

Both follow symlinks (their operations are `stat`-defined) and fail with node's exact error — `code`, `syscall`, `path` and message; a `read` `EISDIR` carries no path, as node's does. The sync port throws; the promises port rejects, even when a fault handler throws synchronously. Members are standalone functions, safe to pass unbound. A fault key naming no member throws `RangeError` at construction. `pathStyle: "win32"` translates the spelling only (`C:\x` → `/C:/x`; errors and faults keep the caller's spelling, except a `realPath` error, which names the failing prefix respelled, as node's win32 `realpathSync` does) and respells the one path-valued answer, `realPath`, back (`C:\repo\link` → `C:\repo\target`, drive letter as the caller cased it); the volume stays POSIX.

## Helpers

`MemoryFileSystem.file(content, { mode, uid, gid, mtime })`, `directory({ mode, uid, gid })`, `symlink(target)`, `special(type, { mode, uid, gid, mtime })` (seed entries; `special` seeds a `"CharacterDevice"`, `"BlockDevice"`, `"FIFO"` or `"Socket"` that `stat`, `lstat`, listings and the ports report by type, while every content operation on it — `open`, `readFile`, `writeFile`, `truncate`, `copyFile`, `copy` — fails typed with errno `ENXIO` — on purpose, even where a host succeeds (`/dev/null` reads empty and takes writes on a real machine, a FIFO open blocks), so seed one only for code that stats or lists it — so a link like `notes.md -> /dev/null` is seeded honestly, never faked with a `stat` fault); `failTimes(n, error)` (a transient fault, counted per execution); `die(defect)` (a defect-arm fault, which `Effect.catch` cannot absorb); `makeGate({ path?, when?, times? })` (a latch fault on an `Effect`-returning member: a matching call completes `arrived`, waits for `release`, then runs the real member, so a test stages an interleaving without counting yields; `gate.peak` is the most calls to the member in flight at once and `gate.arrivedWhileHolding` each call that arrived while it held another, which proves "did not start while held" only when that call was forked with `{ startImmediately: true }`); `layerDying` (a `Layer<FileSystem>` whose every member dies naming itself and its paths, for "touches no file" proofs, never `FileSystem.layerNoop({})`); `wrapFile(file, overrides)` (decorates an opened `File` member by member — return it from an `open` fault); `errno(code, syscall, path?)` (the node-shaped error a port fault throws); `Volume` (the context key).

## The `./node` entry

`NodeSyncFileSystem.layer` / `NodeSyncFileSystem.layerWithPath` (plus the host's own `Path`, from `node:path`) / `NodeSyncFileSystem.fileSystem` (a value, not an `Effect`) — a read-only, synchronous `FileSystem` over `node:fs`, for programs that must run under `Effect.runSync`. Its read members (`access`/`exists`, `stat`, `readFile`/`readFileString`, `readDirectory`, `readLink`, `realPath`) agree with `@effect/platform-node`'s `NodeFileSystem` value for value and failure for failure, quirks included (`realPath` keeps the queried case; `readDirectory` reports argument errors as `Unknown`). Every other member is a **defect**. `exists` derives from `access`: only `NotFound` answers `false`, unlike `existsSync`, which swallows every error. Production code, not a test double.

`NodeDirectorySeed.read(directory, { mountAt?, modes?, owners?, maxFileBytes? })`, also on `./node`, reads a real fixture directory into a `MemoryFileSystem.Seed`, synchronously and byte for byte, for `layerWith` / `makeSync` — instead of a hand-rolled `readdirSync` copier. With `mountAt` the keys are absolute; without it they are relative (`""` is the directory) for `layerWith(seed, { root })`. Empty directories are kept; symlinks are copied as links, never followed, and one that leaves the fixture (an absolute target, or one whose host resolution, segment by segment through every link, steps outside it at any point; a dangling target is followed as far as the host can, then read lexically) throws `ERR_SEED_SYMLINK_ESCAPE`. Modes are copied only with `modes: true` (host umask varies) and owners only with `owners: true`, mtimes never; a file over `maxFileBytes` (16 MiB) throws `EFBIG`; a file swapped between the walk and the read (another file, or a link), or a directory swapped before it is listed (a link, another directory, or the same one moved outside behind a linked parent), throws `ERR_SEED_CHANGED`, though without `openat` a swap made and undone between checks is not seen; a FIFO, socket or device becomes a `special` seed entry, typed from the walk's `lstat` and never opened, with its mode and owner under the same two options.

## File identity and directory handles

- **`stat` reports `dev` and `ino`**, as do the `Volume` view and the ports. `ino` belongs to the entry, not the path: it survives a rename and a write, every hard link to a file shares it, an entry created where another was removed gets a new one, and a number is never reused within a volume (a real file system may reuse one). A symbolic link has its own. `dev` is `0` in every volume, so it does not tell entries of two volumes apart.
- **A directory opens with flag `r`**, as on a real disk: `stat` and `sync` work on its handle, so code that syncs a directory runs against the volume. A read fails `BadResource`/`EISDIR`, a write `Unknown`/`EBADF`, a truncate `Unknown`/`EINVAL`, and a flag that writes fails at `open` with `EISDIR`.

## The founding contract: honest absence

Any read, stat, or open-without-create of an unseeded path fails typed `NotFound` — the volume never fabricates content. That is the whole reason to reach for it over a `FileSystem.layerNoop` stub: a stub answering `""` produces a silent false green, where memfs fails typed and the test names the missing fixture.

## Usage

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem } from "effect";

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString("/repo/package.json");
});

const SeededFs = MemoryFileSystem.layerWith({ "/repo/package.json": `{ "name": "fixture" }` });

program.pipe(Effect.provide(SeededFs));
```

## Gotchas

- **Memoization is per-build, not per-value**: every `Effect.provide` of a layer value — even the same bound `const` — builds and re-seeds a fresh volume. A `Volume` resolved under a second provide inspects a fresh volume, so "nothing was written" passes vacuously. Assert inside the one provide, or use a handle (`makeHandle`/`makeSync`) and its pinned `layer`.
- **Failures take the Node adapter's shape.** The errno rides on `reason.cause.code`, and the `_tag` follows the node adapter's mapping: `ENOENT` → `NotFound`, `EEXIST` → `AlreadyExists`, `EISDIR`/`ENOTDIR`/`ELOOP` → `BadResource`, `EACCES`/`EPERM` → `PermissionDenied`, `EBUSY` → `Busy`, `ENOTEMPTY` → `DirectoryNotEmpty`, everything else → `Unknown` (so `readLink` on a non-link is `Unknown`/`EINVAL`). `remove` without `recursive` removes an empty directory and fails `DirectoryNotEmpty`/`ENOTEMPTY` for a non-empty one, as the adapter does. Match `_tag` + `cause.code` exactly as against `NodeFileSystem.layer`. Where Linux and macOS disagree, the Linux errno is modelled.
- **A fault reaches its member and the members derived from it, not a sibling core member.** `writeFileString` derives from `writeFile` and `stream`/`sink` from `open`, but `writeFile` and `open` are separate core methods: a `writeFile` fault never fires for code that writes through `open` (or a sink), and vice versa. When the code under test may take either path, fault both spellings, or the test passes vacuously.
- Permission modes are metadata, never enforced, and `access` checks existence only — inject a permission failure with `options.faults`. For "nothing under a `0555` directory can be unlinked or created", pass `faults: MemoryFileSystem.directoryWritePermission`: a ready-made fault factory that refuses an entry added to or removed from a directory without its owner write bit, `PermissionDenied`/`EACCES`, as the kernel does (every case is diffed against the host). It checks `remove` (the parent, and with `recursive` every non-empty directory in the tree), `rename`, `makeDirectory`, a creating `writeFile`/`open`, `symlink`, `link`, `copyFile` and the `makeTemp*` members; `copy`, file modes and read/search bits stay unchecked. Combine it by spreading: `(base) => ({ ...MemoryFileSystem.directoryWritePermission(base), readFile: … })`.
- Every entry has an owner, recorded and never enforced: `stat` reports `uid` and `gid` (`0` until set), a seed entry's `uid`/`gid` or `chown` sets them. To test an "owned by another user" branch, seed `MemoryFileSystem.file(text, { uid: 1234 })` instead of injecting an ownership seam.
- Relative paths resolve from `/`: the volume models no cwd. memfs virtualizes the filesystem, not the platform — code reading `process.platform` still takes the host branch.
- **Sizes are `ByteSize`, seeks are `bigint`, and a seek before the start fails.** `File.Info.size` is a `ByteSize.ByteSize` — read it with `ByteSize.toNumberUnsafe`/`toBigInt`, never `Number(info.size)`; a seek to a negative position fails `BadArgument` and leaves the cursor unchanged.
- The engine is a vendored port of Effect-TS/effect PR #6573 with PR #6555's conformance suite, run against both memfs and the real filesystem as a differential oracle, with a planned sunset when core ships its own in-memory `FileSystem` (the `./node` entry then needs a new home, not deletion). Do not "deduplicate" its embedded mini-glob with `@effected/glob`; the zero-edges law forbids the import.
