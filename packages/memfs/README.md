# @effected/memfs

[![npm](https://img.shields.io/npm/v/@effected%2Fmemfs?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/memfs)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

In-memory implementation of Effect's `FileSystem` service: an isolated virtual POSIX volume — files, directories, symlinks, hard links, open descriptors, temp resources, globbing, watching — behind the standard `FileSystem.FileSystem` key. Provide `MemoryFileSystem.layer` (or `layerWith` a seed) in place of a host-backed filesystem and any program requiring `FileSystem` runs against it unchanged. The same volume is inspectable synchronously, reachable through `node:fs`-shaped sync and promises ports, and injectable with faults.

The founding contract is honest absence: reading a path nothing seeded fails typed with `NotFound` — it never fabricates content.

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

## Install

```bash
npm install --save-dev @effected/memfs effect
```

```bash
pnpm add -D @effected/memfs effect
```

Requires Node.js >=24.11.0. `effect` v4 is a peer dependency; the package itself adds no other runtime dependencies. A dev dependency is the usual placement, since the volume is most often a test double — install it as a regular dependency when a shipped dry-run mode runs a program against it.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

`MemoryFileSystem` is a module: take it as a namespace from `@effected/memfs`, as the examples below do, or take its members from `@effected/memfs/MemoryFileSystem`. Its types are `MemoryFileSystem.Seed`, `MemoryFileSystem.Handle` and so on. Rolldown drops the members you do not use from a root import. Under esbuild, import the module subpath: a root import keeps every member.

## Seeding

A seed maps absolute paths to entries. Plain `string`/`Uint8Array` values are file contents; the tagged helpers let one literal describe a whole tree — empty directories, symlinks, initial permission modes and owners:

```ts
import { MemoryFileSystem } from "@effected/memfs";

const Volume = MemoryFileSystem.layerWith({
  "/repo/package.json": `{ "name": "fixture" }`,
  "/repo/tools/build.sh": MemoryFileSystem.file("#!/bin/sh\n", { mode: 0o755 }),
  "/repo/.cache": MemoryFileSystem.directory(),
  "/repo/latest": MemoryFileSystem.symlink("/repo/package.json"),
});
```

Parent directories are created recursively, so a seed only names the paths you care about. The seed is optional everywhere it is accepted: `MemoryFileSystem.layer` is the empty volume, and `layerWith(undefined, options)` sets options on an empty one. A contradictory seed — a file where another entry needs a directory — **dies** inside `layerWith` as a wiring bug; `MemoryFileSystem.makeWith(seed, options)` is the `Effect` form that fails it typed instead.

Seeded entries all take the volume's clock at seed time, so a seed alone cannot express "this file is older than that one". `MemoryFileSystem.file(content, { mtime })` pins an entry's modification time in epoch milliseconds, which is what a test needs to exercise a signature or cache-invalidation scheme that fingerprints a tree by modification time. Two traps come with it: the volume stamps writes from the Effect `Clock`, so under `it.effect` every write lands at the epoch until `TestClock` is advanced, and `FileSystem.utimes` reads a bare number as Unix *seconds*, so pass a `Date` when you mean milliseconds.

Layer memoization is per-build: every `Effect.provide` of a layer value — even the same bound `const` — builds and re-seeds a fresh volume. To share one volume across several effects, run them under a single provide of one composed layer graph (e.g. `Layer.provideMerge` to expose both the service under test and `FileSystem`), or build a [handle](#the-handle) and provide its pinned `layer`. `Layer.fresh`'s only role is giving one consumer *inside* that graph its own volume — across separate provides there is nothing to isolate. [Sharing a volume across tests](#sharing-a-volume-across-tests) shows what that means under `@effect/vitest`.

`FileSystem` and `Path` are almost always consumed together, so `MemoryFileSystem.layerWithPath(seed?, options?)` is `layerWith` with core's `Path.layer` merged in — one layer instead of a `Layer.mergeAll` at every call site:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem, Path } from "effect";

const Volume = MemoryFileSystem.layerWithPath({ "/repo/a.txt": "a" });

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(path.join("/repo", "a.txt"));
}).pipe(Effect.provide(Volume));
```

## Options

Every seeded constructor — `makeWith`, `layerWith`, `makeHandle`, `makeSync` — takes one options bag:

| Option | Meaning |
| --- | --- |
| `root` | An absolute directory the seed is rooted at: seed keys become relative to it, `""` addresses the root itself, and the root is created even for an empty seed. Normalized lexically (`/ws/`, `/ws/../ws` and `/ws` are one root). It is a **join base, not a jail**: a key joins it as `path.posix.join` would, so `"../extra-dir/a.ts"` under `root: "/ws/repo"` lands at `/ws/extra-dir/a.ts`. A handle's mutators join relative paths to it too, but unnormalized: `.` and `..` resolve after links are followed, as `writeFileSync` does, so `write("link/../x")` lands beside the link's target. A relative root, or an absolute key alongside a root, is a typed `BadArgument` naming the offending value (`makeSync` throws `EINVAL` with it in the path slot). |
| `caseSensitive` | `true` by default. `false` models a case-insensitive, case-preserving volume — see [Case-insensitive volumes](#case-insensitive-volumes). |
| `normalizationSensitive` | `true` by default. `false` treats canonically equivalent Unicode spellings (`é` composed and decomposed) as one name, as APFS does — see [Normalization-insensitive volumes](#normalization-insensitive-volumes). |
| `faults` | Faults injected into the built `FileSystem` — see [Fault injection](#fault-injection). The seed is written beneath the faults, never through them. |
| `spies` | Observers on the built `FileSystem` that always delegate — see [Spying on calls](#spying-on-calls). |
| `watchEvents` | `"automatic"` (the default) or `"manual"`, which stops the volume's own mutations from publishing watch events — see [Driving watch events](#driving-watch-events). |

```ts
const Workspace = MemoryFileSystem.layerWith({ "a.json": "{}", "": MemoryFileSystem.directory() }, { root: "/ws" });
// "/ws/a.json" exists; "/ws" is a directory
```

## Inspecting a volume

Every memory layer — `layer`, `layerWith` and a handle's `layer` — also publishes `MemoryFileSystem.Volume`, a view over the same volume, so a test asserts on what a program *wrote* without routing every assertion back through an `Effect` read. The view is synchronous, read-only and live: it reads the volume's state at call time, so a read after a write observes the write and a removal disappears. The extra service costs nothing where only `FileSystem` is needed — a layer providing more is still assignable to `Layer<FileSystem.FileSystem>`.

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem } from "effect";

const Volume = MemoryFileSystem.layerWith({
  "/repo/package.json": `{ "name": "root" }`,
  "/repo/packages": MemoryFileSystem.directory(),
});

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString("/repo/packages/a.json", "{}");

  const volume = yield* MemoryFileSystem.Volume;
  volume.readDirectory("/repo");
  // ["package.json", "packages"] — names, sorted, not paths
  volume.readDirectory("/repo/packages");
  // ["a.json"] — the write is visible immediately
  volume.isDirectory("/repo/packages");
  // true
  volume.text("/repo/nothing.json");
  // undefined — nothing there, never ""
}).pipe(Effect.provide(Volume));
```

`snapshot()`, `text(path)`, `bytes(path)`, `has(path)` and `paths()` cover file contents; `readDirectory(path)`, `isDirectory(path)`, `mtime(path)`, `readLink(path)` and `lstat(path)` cover structure and timing. All of them are **literal**: a symbolic link is listed by its own name and never followed — not even in the middle of a path — so a link pointing at a directory answers `isDirectory` with `false`, a deliberate divergence from `statSync(p).isDirectory()`, which resolves the link first. A point query costs one lookup per path component; only `snapshot()` and `paths()` walk the tree.

`lstat(path)` also reports `dev` and `ino`, the numbers the `FileSystem` service's `stat` reports. An inode number belongs to the entry rather than to its path: a rename and a write keep it, a hard link shares it, and a file created where another was removed gets a new one, never reused in the volume. `dev` is one constant, so it does not tell two volumes apart.

Absence is reported as `undefined` rather than an empty value, and the distinction is the point: `[]` is a genuinely empty directory, `0` is a file modified at the epoch, and a signature built over mtimes must not read an absent file as one modified in 1970.

## The handle

A layer re-seeds per provide, so an assertion that runs *after* the program under test would read a different volume than the one it wrote to. A handle pins the identity: it is every view over ONE volume.

```ts
const handle = yield* MemoryFileSystem.makeHandle({ "/a.txt": "a" });
yield* handle.fileSystem.writeFileString("/b.txt", "b");
handle.volume.paths();
// ["/a.txt", "/b.txt"]
handle.sync.readFile("/b.txt");
// "b"
handle.write("/c/d.txt", "d"); // creates /c
yield* handle.fileSystem.readFileString("/c/d.txt");
// "d"
```

`handle.layer` provides `FileSystem`, `MemoryFileSystem.Volume` and `Path` over that one volume and is stable across provides — two programs provided with it see one volume. `handle.sync` and `handle.promises` are the two read-only ports below, and `write`, `mkdir`, `remove` and `symlink` are synchronous setup mutators that throw node-shaped errors (`code`, `syscall`, and the path *you* passed). A relative mutator path joins `handle.root` — the normalized `options.root`, or `undefined` — or `/` without one; for `symlink` only the link's own path joins, and the target text is stored verbatim:

```ts
const vol = MemoryFileSystem.makeSync({ "a.ts": "x" }, { root: "/r/" });
vol.root;
// "/r"
vol.write("rel.ts", "y"); // lands at /r/rel.ts
vol.symlink("../target/text", "sub/link"); // link at /r/sub/link, target verbatim
```

Seed keys and mutator paths join the root differently, on purpose. A seed key is plain data and joins **lexically**: `"../x"` under `/ws/repo` is `/ws/x`, whatever links exist. A mutator path is a filesystem call and resolves `..` **after following links**, POSIX-style: with `/r/link` pointing at `/elsewhere/dir`, `write("link/../x")` lands at `/elsewhere/x`, exactly as `write("/r/link/../x")` and the host's `writeFileSync` do.

With `options.faults`, `handle.fileSystem` and `handle.layer` are faulted while the view, the ports and the mutators work beneath the faults: they are setup and inspection, not the code under test. `options.faults` is `FileSystem`-scoped and never reaches `handle.sync` or `handle.promises`; to fault the ports, `handle.withFaults({ sync?, promises? })` returns a fresh `{ sync, promises }` pair over the same volume with those faults (same machinery as the port constructors, unknown-key `RangeError` and async rejection included), leaving the handle's own ports untouched.

`MemoryFileSystem.makeSync(seed, options)` builds the same handle **synchronously**, for Promise-style suites that construct their volume at `describe` scope and never touch `Effect`:

```ts
const vol = MemoryFileSystem.makeSync({ "package.json": "{}" }, { root: "/ws-1/repo" });
vol.volume.text("/ws-1/repo/package.json");
// "{}"
vol.sync.exists("/ws-1/repo/package.json");
// true
```

A contradictory seed throws synchronously with node's error shape, carrying the syscall of the failing seed step (`mkdir`, `open`, `symlink`, `chmod`, `chown`, `utime`); an invalid `root` is `EINVAL` with syscall `seed`, since no node call corresponds to it. The mutators create a missing parent only when it is *absent*, so their failures match the single node call they stand in for: writing under a parent that is a file fails `ENOTDIR` (as `writeFileSync` does), while `mkdir` — recursive, like `mkdirSync(p, { recursive: true })` — over an existing file fails `EEXIST`. `makeSync` runs on the real clock, so its writes do not follow `TestClock`.

## Sharing a volume across tests

Whether two effects see one volume is decided by how many times the layer is *built*, and that is decided by how it is provided. Get it wrong and a test either cannot observe the writes it is asserting on, or inherits another test's writes.

- **`Effect.provide(layer)` builds per provide.** Each `it.effect` that provides the layer gets a freshly seeded volume, even when every test provides the same bound `const`. Two `Effect.runPromise` calls, each providing it, are two volumes: a test that writes in one run and reads in the next reads the seed. Fold the write and the read into one program under one provide.
- **`@effect/vitest`'s `layer(L)` builds once per group.** Every test inside the `layer(L)(...)` block shares ONE volume, in run order: what an earlier test wrote, a later one sees, and a `failTimes` fault is consumed by whichever test reaches it first. Use it for a read-only fixture, or for a sequence whose order is the point.
- **A handle pins the volume explicitly.** `makeHandle`/`makeSync` build once, and `handle.layer` is stable across every provide — the tool for assertions that run after the program under test, and for Promise-style suites that run several programs.

```ts
import { assert, it, layer } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem } from "effect";

const Fixture = MemoryFileSystem.layerWith({ "/config.json": "{}" });

// One volume for the group: the second test sees the first test's write.
layer(Fixture)("shared volume", (it) => {
  it.effect("writes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString("/out.txt", "x");
    }),
  );
  it.effect("reads it back", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      assert.strictEqual(yield* fs.readFileString("/out.txt"), "x");
    }),
  );
});

// A fresh volume per provide: "/out.txt" is absent here.
it.effect("isolated", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    assert.isFalse(yield* fs.exists("/out.txt"));
  }).pipe(Effect.provide(Fixture)),
);
```

## The synchronous port

Some code takes an injected sync filesystem port instead of requiring `FileSystem` — a config-time hook that cannot await is the usual reason. `MemoryFileSystem.syncFileSystem(volume)` (also `handle.sync`) adapts the inspection view to the `node:fs` sync subset those ports ask for: `exists`, `readFile`, `readDirectory`, `isDirectory`, `stat` and `lstat`. A pure function over a volume: no service, no layer, no `Effect`.

```ts
const program = Effect.gen(function* () {
  const { volume } = yield* MemoryFileSystem.makeHandle({
    "/repo/package.json": `{ "name": "root" }`,
    "/repo/packages": MemoryFileSystem.directory(),
  });

  const sync = MemoryFileSystem.syncFileSystem(volume);
  sync.readDirectory("/repo");
  // ["package.json", "packages"]
  sync.readFile("/repo/nothing.json");
  // throws: "ENOENT: no such file or directory, open '/repo/nothing.json'"
});
```

`stat` and `lstat` carry `dev` and `ino`, so a check that a path still names the file it opened can run against a volume: rename another file over the path and the inode changes.

Port members are standalone functions, not methods: pass `sync.readFile` as a callback without binding.

`readDirectory(path, { withFileTypes: true })` answers the directory's entries as dirents, as `readdirSync(p, { withFileTypes: true })` does and with the same literal kinds as the [promises port](#the-promises-port)'s `readdir`: the directory is reached through links, while a link *inside* it reports `isSymbolicLink()`, never its target's kind. Map it to a consumer's own entry shape, for example the optional `readDirectoryWithTypes` fast path of `@effected/workspaces`' `SyncFileSystem`:

```ts
const readDirectoryWithTypes = (p: string) =>
  sync.readDirectory(p, { withFileTypes: true }).map((d) => ({
    name: d.name,
    isDirectory: d.isDirectory(),
    isSymbolicLink: d.isSymbolicLink(),
  }));
```

Unlike the inspection view it is built on, the port **follows symbolic links**, because the operations it stands in for are defined in `stat` terms: a link to a directory is a directory, a link is read through to its target, and a dangling link is absent exactly as `existsSync` reports it. Answering literally here would silently drop symlinked package directories from any consumer enumerating a workspace, which is the failure the port most needs to avoid.

Absence throws, because a synchronous non-`Effect` signature has no other failure channel. The thrown error is what the `node:fs` binding would raise — the same `code`, `syscall` and `path`, and node's exact message — so a consumer written against the builtin reads it unchanged: `ENOENT` absent, `ENOTDIR` for a component under a file or for listing a non-directory, `ELOOP` for a link cycle, and `EISDIR` with syscall `read` and *no* `path` for reading a directory as a file, as node reports it. It is never papered over with `""` or `[]`.

The shape is structural, so `@effected/workspaces`' `SyncFileSystem` — and anything else asking for a subset of these operations — is satisfied with neither package importing the other.

A port takes faults too. A handler receives the real arguments and may throw an errno built with `MemoryFileSystem.errno`, return a replacement, or return `undefined` to delegate:

```ts
const sync = MemoryFileSystem.syncFileSystem(volume, {
  faults: {
    readFile: (path) => {
      if (path.endsWith("file.txt")) throw MemoryFileSystem.errno("EACCES", "open", path);
      return undefined;
    },
  },
});
sync.readFile("/r/file.txt");
// throws: code "EACCES", syscall "open"
sync.readFile("/r/dir/inner.txt");
// "x" — other paths delegate
```

### Windows path spellings

Code driven by a win32 path implementation (`node:path/win32`) hands a port spellings like `C:\repo\a.json`. Both ports take `pathStyle: "win32"`, a spelling adapter in front of the port: backslashes become slashes and a drive-letter root `C:` maps onto the volume's top-level `/C:` directory. Seed the volume under `/C:/…`:

```ts
const { volume } = yield* MemoryFileSystem.makeHandle({ "/C:/repo/package.json": "{}" });
const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
sync.readFile("C:\\repo\\package.json");
// "{}"
sync.readFile("C:\\repo\\absent.json");
// throws: "ENOENT: no such file or directory, open 'C:\repo\absent.json'"
```

Only the spelling is translated. Errors carry the caller's own spelling in `path` and the message, and fault handlers receive the arguments as given. The volume stays POSIX: drive letters are not case-folded, UNC paths are not modelled, and the `FileSystem` service is unaffected. Two edges follow from that: a drive-relative `C:foo` has no root to map and stays the relative volume path `C:foo`, and a UNC `\\server\share` becomes `//server/share`, a volume path under `/server`. A respelled error is rebuilt from its `code` and `syscall`, so any other field the original carried is dropped.

`realPath` is the one member whose answer is a path, so it answers in win32 spelling (`C:\repo\link` resolves to `C:\repo\target`). It also follows node's win32 `realpath` in folding `.` and `..` lexically, in the path and in each link target: `C:\repo\link\..` is `C:\repo` wherever `link` points. The default POSIX port walks them as node's POSIX `realpath` does instead: `..` takes the parent of the path resolved so far, so `/repo/link/..` is the parent of the link's target and `/repo/missing/..` throws `ENOENT`.

This is deliberately not a general escape hatch from the `FileSystem` service. Code that calls `node:fs` directly still does not see the volume; only code that accepts an injected port does. Where the call site can be changed, taking `FileSystem` from the environment remains the better answer, and it buys typed errors and the rest of the service's contract along the way.

## The promises port

`MemoryFileSystem.promisesFileSystem(volume)` (also `handle.promises`) is the async twin — the read-only `node:fs/promises` subset an injected async walker needs: `readdir` (with `withFileTypes`), `stat`, `lstat` and `readFile`, with the sync port's resolution, link-following and errors surfaced as rejections.

```ts
const fsp = MemoryFileSystem.promisesFileSystem(volume);
const dirents = yield* Effect.promise(() => fsp.readdir("/r", { withFileTypes: true }));
const link = dirents.find((d) => d.name === "to-dir");
link?.isSymbolicLink();
// true — dirents are literal, as node's are
link?.isDirectory();
// false
```

`readFile` has node's overloads: without an encoding it resolves the raw bytes (`Uint8Array`), and with `"utf8"`, `"utf-8"` or `{ encoding: "utf8" }` a string. A fault handler that throws synchronously makes the call **reject**, as a real `fs/promises` call does; it never throws at the call site.

## Fault injection

Pass `faults` to a seeded constructor to get a volume whose `FileSystem` misbehaves on cue. Injection is delegate-by-default: only registered methods are intercepted, handlers receive the real call arguments, and a handler that returns `undefined` declines, letting the call reach the volume. The opposite of `FileSystem.layerNoop`'s deny-by-default. `MemoryFileSystem.Volume` inspects the raw volume beneath the faults, so a test can inject a failure and still assert on what actually landed:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem, PlatformError } from "effect";

const denied = (path: string) =>
  PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "writeFile", pathOrDescriptor: path });

const Volume = MemoryFileSystem.layerWith(
  { "/locked-seed.txt": "seeded" },
  { faults: { writeFile: (path) => (path.startsWith("/locked") ? Effect.fail(denied(path)) : undefined) } },
);

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const volume = yield* MemoryFileSystem.Volume;
  yield* fs.writeFileString("/ok.txt", "ok"); // declines, delegates
  const error = yield* Effect.flip(fs.writeFileString("/locked.txt", "x"));
  error.reason._tag;
  // "PermissionDenied"
  volume.text("/locked.txt");
  // undefined — the faulted write never landed
  volume.text("/locked-seed.txt");
  // "seeded" — the seed is written beneath the faults
}).pipe(Effect.provide(Volume));
```

`MemoryFileSystem.failTimes(n, error)` is a transient fault — fail `n` intercepted calls, then delegate — for exercising retry policies (attempts are counted per execution, so `Effect.retry` outlasts it; the counter is armed once per build). Every method is interceptable, `stream`/`sink`/`watch` included (their handlers return replacement Streams/Sinks; `failTimes` is confined to the Effect-returning methods at the type level), and faults on core methods also propagate into the members derived from them (`access` → `exists`, `readFile` → `readFileString`, `writeFile` → `writeFileString`, `open` → `stream`/`sink`).

`MemoryFileSystem.die(defect)` fails a member as a **defect** instead of a typed `PlatformError`. That distinction matters: a caller's defensive `Effect.catch` absorbs a typed failure and cannot absorb a defect, which is how core's `FileSystem.layerNoop` answers its five `make*` members. A handler returning `Effect.succeed(...)` covers the third, silent-success shape (`layerNoop`'s `exists` → `false`).

Anywhere a fault map is accepted, a factory `(base) => faults` is too. It receives the unfaulted filesystem, so a handler can rewrite its arguments and delegate without re-entering its own fault:

```ts
const fs = yield* MemoryFileSystem.makeWith(
  { "/real.txt": "real" },
  { faults: (base) => ({ readFile: (path) => (path === "/alias.txt" ? base.readFile("/real.txt") : undefined) }) },
);
yield* fs.readFileString("/alias.txt");
// "real"
```

A fault key naming no member — a typo like `readFileSting` — is a wiring bug: it throws a `RangeError` naming the key at construction (a layer build dies), rather than being ignored while the test passes without its fault ever firing.

### Spying on calls

A spy records a call and lets it happen. `options.spies` takes the same keys as `faults`, but each handler returns nothing and the call *always* proceeds: whatever a spy returns is discarded, so a spy can never replace a call by accident, and the intent reads at the call site:

```ts
const reads: Array<string> = [];
const Volume = MemoryFileSystem.layerWith(
  { "/config.json": "{}" },
  { spies: { readFile: (path) => void reads.push(path) } },
);
```

A spy on an `Effect`-returning member runs when the effect *executes*, never when it is built, so a retried effect is recorded once per attempt; on `stream`, `sink` or `watch` it runs when the method is called. Spies run before any fault on the same member, so a spy observes a call the fault then fails, and `spies` and `faults` compose freely in one options bag.

A spy observes; it must not throw. A throw is not swallowed: on an `Effect`-returning member it surfaces as a defect and the real call never runs, and on `stream`, `sink` or `watch` it propagates synchronously out of the method call. Inject a failure through `faults`, never by throwing from a spy.

**Derived members are observed too.** Spies share the fault wrapper, which rebuilds the service through `FileSystem.make`, so a spy on a core member sees the members derived from it: a `writeFile` spy also records every `writeFileString` call, `readFile` sees `readFileString`, `access` sees `exists`, and `open` sees `stream` and `sink`. That is coherent — it is the call the volume actually received — but it differs from a hand-rolled wrapper that spread the service and overrode one member, which only saw *direct* calls. A count migrated from such a wrapper can rise; spy on the derived member itself when the direct call is what you mean to count.

### Recording a call trace, on the volume or a real disk

`MemoryFileSystem.makeRecorder()` is a spy on every member that appends each call — its `method`, real `args`, and the path arguments as `paths` — to one trace. Its `spies` go wherever spies do: `options.spies` on a memory volume, or `MemoryFileSystem.layerSpied(spies)` / `makeSpied(base, spies)` over any other `FileSystem`, so the same assertions run against the real disk with real symlinks:

```ts
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";

const recorder = MemoryFileSystem.makeRecorder();
const OnDisk = MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(NodeFileSystem.layer));
// or, on the volume: MemoryFileSystem.layerWith(seed, { spies: recorder.spies })

// after the program ran:
assert.notInclude(recorder.paths("stat", "lstat", "readFile", "readDirectory"), `${root}/secret.txt`);
```

`calls` is a copy, `paths(...methods)` filters by member, and `clear()` forgets. Paths are recorded as the caller spelled them, never resolved (on macOS a temp directory's `/var/...` is not its `/private/var/...`). A derived member records itself and then the core member it runs through (`readFileString`, then `readFile`), as above.

### Changing a path between two calls

`MemoryFileSystem.makeInterleave(run, options)` is a fault value that changes the filesystem right before one real call, or right after it with `at: "after"`, as another process could. It stages a file that becomes a link after it was checked:

```ts
const swap = MemoryFileSystem.makeInterleave(
  (fs) => fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md"))),
  { path: "/root/a.md" },
);
const Volume = MemoryFileSystem.layerWith(
  { "/root/a.md": "a", "/outside/a.md": "OUTSIDE" },
  { faults: { readFile: swap } },
);
```

`run` gets the unfaulted filesystem. It runs once unless `times` says otherwise, and `swap.ran` counts it: assert it, so a race that was never staged cannot pass. Through `layerFaulty` it works over a real directory.

When the change belongs after a phase of the program and you cannot name the call that comes next, arm it with a marker. `onEveryCall` registers it on every member, and it still runs once:

```ts
const planned = MemoryFileSystem.makeMarker();
const swap = MemoryFileSystem.makeInterleave(change, { after: { marker: planned } });
const Volume = MemoryFileSystem.layerWith(seed, { faults: MemoryFileSystem.onEveryCall(swap) });
// planned.mark() where the phase ends: the next call, whatever it is, meets the change.
```

### Decorating opened files

A `File` that `open` returns is a class instance, so spreading it copies none of its members. `MemoryFileSystem.wrapFile(file, overrides)` forwards every member and lets a handler replace one, on the same terms as a fault: it receives the real arguments and returns a replacement `Effect` or `undefined` to delegate, and `failTimes` works on every member. Return the wrapped file from an `open` fault, in the factory form so the handler reaches the unfaulted `open`, to decorate every handle the filesystem opens — the derived `stream` and `sink` then write through it too:

```ts
const Volume = MemoryFileSystem.layerWith(
  { "/journal": MemoryFileSystem.directory() },
  {
    faults: (base) => ({
      open: (path, options) =>
        Effect.map(base.open(path, options), (file) =>
          MemoryFileSystem.wrapFile(file, { writeAll: () => Effect.fail(denied(path)) }),
        ),
    }),
  },
);
```

Members are intercepted independently: the wrapped file's own `writeAll` calls its own `write`, so a `write` override does not reach `writeAll`. Core's `sink` writes through `writeAll`. `stat` and `sync` are `Effect`-valued members rather than methods, so their handlers are thunks. An unknown override key throws `RangeError`.

### Faulting any filesystem

`MemoryFileSystem.layerFaulty(faults)` and `makeFaulty(base, faults)` apply the same injection to *any* `FileSystem` — the node adapter, a hand-built double — decorating whatever is provided (`layerFaulty` leaves `FileSystem` in `R`). Keys are checked against the target's own enumerable function members, so a class instance with prototype methods must be wrapped in `FileSystem.make({ ... })` first.

## Driving watch events

The volume's `watch` emits events on its own as mutations happen, which fights a test that means to drive watch events itself. Build the volume with `watchEvents: "manual"` and its mutations publish nothing; the handle's `emit(path, event)` delivers exactly the events the test chooses, through the same matching a real event takes (the watched path, a direct child of a watched directory, a descendant under `recursive`), and `watcherCount()` is the live number of subscribed watchers:

```ts
const handle = yield* MemoryFileSystem.makeHandle({ "/journal/mail.jsonl": "" }, { watchEvents: "manual" });
const events = yield* handle.fileSystem
  .watch("/journal", { onReady: () => handle.emit("/journal/mail.jsonl", "Update") })
  .pipe(Stream.take(1), Stream.runCollect);
// [{ _tag: "Update", path: "/journal/mail.jsonl" }]
handle.watcherCount();
// 0 — the stream ended and released its watcher
```

`emit` is synchronous and changes nothing on the volume; it does not check that the path exists. A watcher that is registered but not yet pulling buffers the event, so an event emitted from `onReady` (or after it) is never lost. A relative path joins `handle.root`. `emit` also works under the default `"automatic"` mode, alongside the volume's own events. A layer built with `"manual"` never publishes; reach `emit` through `makeHandle` or `makeSync`.

## Case-insensitive volumes

`caseSensitive: false` models a case-insensitive, case-preserving volume such as default APFS. The semantics are measured on a real APFS volume, not assumed: a differential suite runs the same cases against the host.

```ts
const { volume } = yield* MemoryFileSystem.makeHandle({ "/Repo/Docs.json": "{}" }, { caseSensitive: false });
volume.text("/repo/docs.JSON");
// "{}" — any spelling finds the stored entry
volume.readDirectory("/repo");
// ["Docs.json"] — listings keep the stored spelling
volume.paths();
// ["/Repo/Docs.json"]
MemoryFileSystem.syncFileSystem(volume).readFile("/repo/docs.json");
// "{}"
```

- Lookups fold in every operation, through symlinked directories too, and a create under a differently-cased name overwrites the stored entry (an exclusive create or `makeDirectory` is `AlreadyExists`).
- A case-only rename (`Dir` → `dir`) rekeys the entry with its children; renaming onto the exact spelling already given (`dir` → `dir` over a stored `Dir`) is a no-op, as on the host.
- Renaming or `copyFile`-ing onto a differently-cased existing entry keeps the destination's stored spelling; `copy` with `overwrite` unlinks and recreates, so it takes the requested one.
- `realPath` keeps the **queried** spelling, as the node adapter's does (it never canonicalizes case); only a link's target text supplies its own.
- `glob` is core's, as on the host: a wildcard segment matches stored spellings exactly (`*.JSON` misses `docs.json`), while a literal segment folds and keeps the queried spelling. A watch in one spelling sees events in another.

Folding is `toLowerCase` per UTF-16 unit, so a character whose case mapping changes length or is locale-specific (`İ`, `ß`) does not fold as a regex `i` flag would. Names are not Unicode-normalized unless you also set `normalizationSensitive: false`.

## Normalization-insensitive volumes

`normalizationSensitive: false` treats canonically equivalent Unicode spellings as one name, keeping the spelling a name was created with, as APFS does. Set it with `caseSensitive: false` to model default APFS. The semantics are measured on default APFS and on case-sensitive APFS by the same kind of differential suite.

```ts
const nfc = "caf\u00e9";
const nfd = "cafe\u0301";
const { volume } = yield* MemoryFileSystem.makeHandle({ [`/repo/${nfc}`]: "x" }, { normalizationSensitive: false });
volume.text(`/repo/${nfd}`);
// "x" — the decomposed spelling finds the composed entry
volume.readDirectory("/repo");
// ["café"] — listings keep the stored, composed spelling
```

- Canonical equivalents fold: composed and decomposed accents, the Angstrom sign and `Å`, Hangul syllables and their jamo, combining marks in either order. Compatibility equivalents do not: `①` is not `1`, a fullwidth `ａ` is not `a`.
- Every case-insensitive rule above applies the same way: writes, `copyFile` and renames onto an equivalent entry keep its stored spelling, `copy` takes the requested one, `realPath` keeps the queried spelling, glob wildcards match stored spellings exactly while literal segments fold, and watch matching folds.
- A rename between two spellings of one entry respells it when `caseSensitive` is `false`, and is a no-op when it is `true`, as on APFS's two variants.

## Permission modes are metadata, never enforced

Modes set by seeding, `chmod`, `makeDirectory` or `writeFile` are recorded faithfully and readable via `stat`, but no operation checks them: the volume models no process identity (no current user, no umask), so nothing ever fails `PermissionDenied` on its own — `access` checks existence only. To exercise a permission-failure code path, inject the failure with `options.faults` instead of arranging modes.

Ownership works the same way: it is recorded and readable, and nothing enforces it. Every entry has a `uid` and a `gid`, both `0` until set, and `stat` reports them. Set them in the seed, on `file`, `directory` and `special` entries, or later with `chown`. That is enough to test code that refuses a file owned by someone else:

```ts
const Volume = MemoryFileSystem.layerWith({
  "/home/me/.config/app.toml": MemoryFileSystem.file("grants = []", { uid: 1234, gid: 5 }),
});
// fs.stat("/home/me/.config/app.toml") reports uid Some(1234), gid Some(5); reads and writes still succeed
```

An id must be an unsigned 32-bit integer; anything else fails the seed with a `BadArgument`, as an invalid mode does. A symbolic link's own owner cannot be seeded, since `chown` follows links.

## Errors look like the Node adapter's

A test that passes against the volume should pass against `NodeFileSystem.layer` for the same reason, so failures take the shape `@effect/platform-node` gives them. Every failure the real platform would raise carries node's errno as `reason.cause.code`, and the `_tag` is derived from that code by the node adapter's own mapping:

| `cause.code` | `_tag` |
| --- | --- |
| `ENOENT` | `NotFound` |
| `EEXIST` | `AlreadyExists` |
| `EACCES`, `EPERM` | `PermissionDenied` |
| `EISDIR`, `ENOTDIR`, `ELOOP` | `BadResource` |
| `EBUSY` | `Busy` |
| `ENOTEMPTY` | `DirectoryNotEmpty` |
| anything else — `EINVAL`, `EBADF`, `ERR_FS_EISDIR`, `ERR_FS_CP_*` | `Unknown` |

So `readLink` on a regular file fails `Unknown` with `EINVAL`, not `BadResource`; renaming onto a non-empty directory, or removing one without `recursive`, is `DirectoryNotEmpty`/`ENOTEMPTY`, while an empty directory is removed without `recursive`; a `.` leaf on a directory removed without `recursive` is `Unknown`/`EINVAL`; hard-linking a directory is `PermissionDenied`/`EPERM`; a closed or wrong-mode file handle is `Unknown`/`EBADF`. A NUL byte in a path is a `BadArgument`, and `glob` from a missing or non-directory root matches nothing rather than failing.

Where Linux and macOS disagree, the Linux errno is modelled: `copyFile` from a directory and creating a file at a new `path/` both fail `BadResource`/`EISDIR` (macOS: `Unknown`/`ENOTSUP` and `NotFound`/`ENOENT`). Unlike node's `ErrnoException`, the `cause` carries only `code` (and `path` for a path operation) — no `errno` number, no `syscall` and no `dest` — and `reason.syscall` is never set on an Effect failure; only the ports' and the handle's thrown errors carry `syscall`. A limit of the in-memory model itself (nesting depth, allocation) fails `BadResource` with no `cause`.

Two divergences are deliberate and pinned by the differential test: `copy` without `overwrite` fails `AlreadyExists` where node silently keeps the existing destination, and `copy` does not create a missing destination parent. A directory opens with flag `r`, as on a real disk: `stat` and `sync` answer for its handle, `sync` with nothing to do, while a read fails `BadResource`/`EISDIR`, a write `Unknown`/`EBADF` and a truncate `Unknown`/`EINVAL`. Any flag that writes fails at `open`. For a two-path operation (`rename`, `copy`, `copyFile`, `link`, `symlink`) node reports the first path as `pathOrDescriptor`, and memfs reports the path the conflict concerns.

## Migrating from temp directories or hand-rolled doubles

A suite moved onto memfs from `mkdtemp` directories or a hand-written `FileSystem` double usually turns up a few findings. They are expected, and they are the volume doing its job:

- **A missing `makeDirectory` surfaces.** A writer that never creates its output directory worked against `mkdtemp`, where the directory always existed, and against a double that created parents silently. On memfs it fails `NotFound`, as it would on a fresh machine. Either fix the writer, or seed the directory the program is entitled to assume (`"/out": MemoryFileSystem.directory()`). The old double's success was fabricated; the failure is not a memfs quirk.
- **A faulted path must exist in the seed.** A fault denying `exists`, `stat` or `access` on a path the seed never created can prove nothing: disarmed, the honest answer is `false` or `NotFound`, and code that folds every probe failure into "absent" (a discovery walk, an upward search) answers the same either way, so the test passes whether or not the fault fired. Seed the path as a real entry, then fault it, and check the test fails once the fault is removed.
- **Spy counts can rise.** A spy on a core member also sees the derived members built on it — see [Spying on calls](#spying-on-calls).
- **Separate provides are separate volumes.** Writes made under one `Effect.provide` are invisible to the next — see [Sharing a volume across tests](#sharing-a-volume-across-tests).
- **`NodeSyncFileSystem.exists` can fail.** Coming from an `existsSync`-based bridge, which swallows every error and answers `false`, note that `NodeSyncFileSystem` derives `exists` from `access`, exactly as core's `FileSystem.make` and the node adapter do: `NotFound` answers `false`, and any other error (`EACCES`, `ENOTDIR` through a file, a NUL byte) fails typed.

## What the volume does not see

memfs implements one thing: Effect's `FileSystem` service. It installs no hooks, patches no module registry and intercepts nothing globally, so the volume is visible to code that *asks for the service* and invisible to everything else. Five boundaries follow, and each is a property of the design rather than a gap to be closed:

- **Direct `node:fs` and `node:fs/promises` calls.** Code that imports the Node builtin reads and writes the real host filesystem, in the same process, while a volume sits unused beside it. No adapter changes that, deliberately: a filesystem-shaped facade would legitimize the bypass and grow a second, weaker sanctioned path. Bring such code under a volume by taking `FileSystem` from the environment, or by having it accept an injected port and passing it `syncFileSystem` or `promisesFileSystem`.
- **Anything a child process does.** A spawned command gets the host filesystem; nothing the parent provided travels across the process boundary. Test the command-running seam with a `ChildProcessSpawner` double, not with a volume.
- **Native-binding IO.** A native module that opens files through its own bindings — SQLite via `@effect/sql-sqlite-node` being the usual case — never touches the service, so a volume does nothing for it. Use an in-memory database (`:memory:`) for that shape of test; it is the right tool, not a workaround.
- **The current working directory.** The volume models no process cwd. Relative paths resolve from the virtual root `/`, so `"tmp/x"` means `/tmp/x` here and something else on a host filesystem. Seed and address paths absolutely, and pass the base directory into code under test rather than letting it read `process.cwd()`, which leaves the volume's model silently.
- **The platform.** memfs virtualizes the filesystem, not the platform: code reading `process.platform` (for example `@effected/xdg`'s `AppDirs`) still branches on the host; see `@effected/xdg`'s Testing section.

## Reading the real disk synchronously

`@effected/memfs/node` is the one entry in this package that touches the real disk, and the only one importing `node:*` — the main entry imports nothing from it. It holds two modules: `NodeSyncFileSystem`, and `NodeDirectorySeed`, whose `read(directory, options?)` copies a real fixture directory into a `MemoryFileSystem.Seed` for `layerWith` or `makeSync`. `NodeSyncFileSystem` is a read-only, synchronous `FileSystem` over `node:fs`'s sync API, for a program that must run under `Effect.runSync` — a config loader called from a synchronous entry point — yet still takes `FileSystem` from context:

```ts
import { NodeSyncFileSystem } from "@effected/memfs/node";
import { Effect, FileSystem } from "effect";

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString("package.json");
});

const text = Effect.runSync(program.pipe(Effect.provide(NodeSyncFileSystem.layer)));
```

The read members (`access`, `exists`, `stat`, `readFile`, `readFileString`, `readDirectory`, `readLink`, `realPath`) agree with `@effect/platform-node`'s `NodeFileSystem` value for value and failure for failure — a differential test holds them to it, down to copying the adapter's quirks (`realPath` keeps the queried case; `readDirectory` reports an invalid path argument as `Unknown` where the other members say `BadArgument`). Every other member — writes, `open` and the streams built on it, `glob`, `watch`, temp files — is a defect, not a typed failure: this filesystem never writes, and a caller that tries has a wiring bug `Effect.catch` must not absorb. `NodeSyncFileSystem.fileSystem` is the same filesystem as a plain value, and `NodeSyncFileSystem.layerWithPath` provides the host's own `Path` (`node:path`, so win32 rules on Windows) beside it.

`exists` is derived from `access`, as core's `FileSystem.make` derives it for every implementation: a `NotFound` answers `false`, and any other failure stays a typed failure. That differs from `existsSync`, which swallows every error, so a program migrated from an `existsSync`-based bridge can now see a permission or `ENOTDIR` failure where it used to see `false`.

## Credits

The engine is a vendored port with attribution of unmerged upstream work, MIT (Effectful Technologies Inc.):

- [Effect-TS/effect#6573](https://github.com/Effect-TS/effect/pull/6573) — `MemoryFileSystem` by lloydrichards, on [fubhy's effect-smol#456 design](https://github.com/Effect-TS/effect-smol/pull/456) (engine, pinned at `c0528bd5`).
- [Effect-TS/effect#6555](https://github.com/Effect-TS/effect/pull/6555) — the parameterized `FileSystem` conformance suite (pinned at `2492ba9d`).

This package is not deprecated. When upstream ships its own `MemoryFileSystem` module in core `effect`, the release that adopts it will deprecate this package in core's favor — the module name matches upstream so that migration is an import-path change.

## License

[MIT](LICENSE)
