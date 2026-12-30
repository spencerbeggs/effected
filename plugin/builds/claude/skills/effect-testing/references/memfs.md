# `@effected/memfs` — picking the form, seeding, faults and traps

Loaded from [effect-testing](../SKILL.md). The case: a test needs a filesystem. The
house rule is `@effected/memfs`, never `FileSystem.layerNoop` or a hand-rolled
port stub — the volume implements the whole service and answers an unseeded
path with a typed `NotFound`, where a stub answering `""` ships a silent false
green. This file is about using it well: which constructor, where the
assertion runs, how to fault it, and the traps that make a memfs test lie.

## Pick the form by where you assert

| Situation | Form |
| --- | --- |
| Assert inside the Effect under test | `MemoryFileSystem.layerWith(seed, options)` + `yield* MemoryFileSystem.Volume` |
| Assert after the run, or across several programs | `MemoryFileSystem.makeHandle(seed, options)` (in `Effect`) or `MemoryFileSystem.makeSync(seed, options)` (at describe scope), provide `handle.layer`, assert on `handle.volume` |
| Code takes an injected sync `node:fs` port | `handle.sync` (or `MemoryFileSystem.syncFileSystem(volume)`) |
| Code takes an injected async `fs/promises` walker | `handle.promises` (or `MemoryFileSystem.promisesFileSystem(volume)`) |
| A failure mid-run | `options.faults` on any seeded constructor; `handle.withFaults` for the ports |
| Count or record calls without changing them | `options.spies` — void observers that always delegate |
| Fail writes (or reads) on an opened handle | an `open` fault in factory form returning `MemoryFileSystem.wrapFile(file, overrides)` |
| A path that changes between two calls, such as a file that becomes a link | `MemoryFileSystem.makeInterleave(run, { path })` as the fault of the call it must land beside |
| Drive watch events yourself | `watchEvents: "manual"` on `makeHandle`/`makeSync`, then `handle.emit(path, event)`; `handle.watcherCount()` |
| A port driven by a win32 path implementation | `syncFileSystem(volume, { pathStyle: "win32" })` (or `promisesFileSystem`); seed under `/C:/…` |
| The code also needs `Path` | `MemoryFileSystem.layerWithPath(seed, options)` — `layerWith` plus core's `Path.layer` |
| Code must read the REAL disk under `Effect.runSync` | `NodeSyncFileSystem.layer` from `@effected/memfs/node` — production code, not a double |

Every memory layer (`layer`, `layerWith`, `handle.layer`) publishes
`MemoryFileSystem.Volume` beside `FileSystem`, so there is no separate
"inspectable" constructor to remember. The extra service is harmless where only
`FileSystem` is needed: a layer providing more is still assignable to
`Layer.Layer<FileSystem.FileSystem>`.

Assert inside the program — resolve `Volume` under the SAME provide the code
runs under:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { assert, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";

const Volume = MemoryFileSystem.layerWith({ "/a.txt": "a" });

it.effect("writes b next to a", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.writeFileString("/b.txt", "b");
    const volume = yield* MemoryFileSystem.Volume;
    assert.deepStrictEqual(volume.paths(), ["/a.txt", "/b.txt"]);
  }).pipe(Effect.provide(Volume)),
);
```

Assert after the run — the handle pins ONE volume, and `handle.layer` is
stable across provides:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { assert, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";

it.effect("two programs, one volume", () =>
  Effect.gen(function* () {
    const handle = yield* MemoryFileSystem.makeHandle();
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString("/w.txt", "w");
    }).pipe(Effect.provide(handle.layer));
    assert.strictEqual(handle.volume.text("/w.txt"), "w"); // the SAME volume the program wrote to
  }),
);
```

`makeSync` is the same handle built synchronously — the form for a Promise-style
suite that builds its fixture at `describe` scope and never imports `Effect`
beyond what the code under test needs. It runs on the real clock, so its writes
do not follow `TestClock`.

The ports serve code that takes an injected filesystem instead of requiring
`FileSystem`. An async walker adapter over `handle.promises` is one line per
member (from a real adoption):

```ts
import { MemoryFileSystem } from "@effected/memfs";

const handle = MemoryFileSystem.makeSync({ "src/a.ts": "" }, { root: "/ws/repo" });
const walker = {
  readDirectory: (dir: string) => handle.promises.readdir(dir, { withFileTypes: true }),
  statEntry: (path: string) => handle.promises.stat(path),
};
const entries = await walker.readDirectory("/ws/repo/src"); // hand `walker` to the code under test
```

The sync port answers `realPath` (as the JS `realpathSync` does: every link
resolved, and `..` applied to the path resolved so far, so `link/..` is the
parent of the link's target, `missing/..` throws `ENOENT`, and `a -> sub/../b`
with `sub` a link lands beside `sub`'s target; a failure is
`ENOENT`/`ENOTDIR`/`ELOOP` from the `lstat` or `stat` it failed in, naming that
prefix rather than your path), so code that canonicalizes through an injected
sync port runs on the volume unchanged. Under `pathStyle: "win32"` it folds `.`
and `..` lexically first, as node's win32 `realpathSync` does.

Port members are standalone functions, not methods: pass `handle.sync.readFile`
as a callback without binding. The promises `readFile` has node's overloads —
bytes without an encoding, a string with `"utf8"` — so pass the encoding when
the code under test expects text.

## Seeds

A seed maps paths to entries: `string`/`Uint8Array` file contents, or the
tagged `MemoryFileSystem.file(content, { mode, uid, gid, mtime })`,
`MemoryFileSystem.directory({ mode, uid, gid })` (the only way to express an EMPTY directory)
and `MemoryFileSystem.symlink(target)` (stored verbatim; may dangle). Parents
are created for you.

An entry's owner is recorded and never enforced: `stat` reports the seeded
`uid` and `gid` (`0` when unset) and `chown` changes them. Test code that
refuses a file owned by another user by seeding one,
`MemoryFileSystem.file(text, { uid: 1234 })`, not through an injected
ownership check.

With `options.root`, keys are relative to it and `""` is the root itself; the
root exists even for an empty seed. The root is a **join base, not a jail**:
keys join it lexically, as `path.posix.join` does, so a sibling of the
workspace stays declarative:

```ts
import { MemoryFileSystem } from "@effected/memfs";

const handle = MemoryFileSystem.makeSync(
  { "package.json": "{}", "../extra-dir/__test__/index.test.ts": "" },
  { root: "/ws/repo" },
);
handle.volume.paths(); // ["/ws/extra-dir/__test__/index.test.ts", "/ws/repo/package.json"]
```

A relative root, or an absolute key alongside a root, is a typed `BadArgument`
naming the value (`makeSync` throws `EINVAL` with it in the path slot). A
contradictory seed dies inside `layerWith` — a wiring bug — while `makeWith`
and `makeHandle` keep it typed. When code under test caches by root path, give
each test its own root (`/ws-1/repo`, `/ws-2/repo`): two tests seeding the same
tree at the same path produce identical signatures.

## Mutating between calls

The handle's `write`, `mkdir`, `remove` and `symlink` are synchronous setup
mutators. A relative path joins `handle.root` (or `/` without one); for
`symlink` only the link's own path joins — the target text is stored verbatim.
They throw node's error (`code`, `syscall`, and the path you passed), never a
`FiberFailure`:

```ts
import { MemoryFileSystem } from "@effected/memfs";

const handle = MemoryFileSystem.makeSync({ "a.ts": "x" }, { root: "/r" });
handle.write("rel.ts", "y"); // lands at /r/rel.ts
handle.mkdir("sub/deep");
handle.symlink("../target/text", "sub/link"); // link at /r/sub/link, target verbatim
handle.remove("rel.ts");
```

A missing parent is created; a parent that is a file makes `write` fail
`ENOTDIR` (as `writeFileSync` does), while `mkdir` over a file fails `EEXIST`.
A parent that is a dangling link fails `ENOENT`, a looping one `ELOOP` — never
a directory made over the link.

## Faults

Inject misbehaviour as a fault on the real volume, never as a stub body.
`options.faults` wraps the built `FileSystem` delegate-by-default: a handler
gets the real arguments, returns a replacement `Effect`, or returns
`undefined` to let the call through. The seed lands beneath the faults and
`Volume` inspects the raw volume, so a test can inject a failure and still
assert on what landed:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { assert, it } from "@effect/vitest";
import { Effect, FileSystem, PlatformError } from "effect";

const denied = (path: string) =>
  PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "writeFile", pathOrDescriptor: path });

const Locked = MemoryFileSystem.layerWith(
  { "/locked-seed.txt": "seeded" },
  { faults: { writeFile: (path) => (path.startsWith("/locked") ? Effect.fail(denied(path)) : undefined) } },
);

it.effect("a denied write never lands", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const error = yield* Effect.flip(fs.writeFileString("/locked.txt", "x"));
    assert.strictEqual(error.reason._tag, "PermissionDenied");
    const volume = yield* MemoryFileSystem.Volume;
    assert.isUndefined(volume.text("/locked.txt"));
    assert.strictEqual(volume.text("/locked-seed.txt"), "seeded");
  }).pipe(Effect.provide(Locked)),
);
```

A permission failure on the real disk is not portable. `chmod 000` denies an
ordinary user but not root, and CI containers often run as root, so a test
that relies on it passes on a laptop and fails, or proves nothing, in CI. Inject
`PermissionDenied` as a fault as above. When a test must stay on the real
disk, stage a failure that holds for every user, such as a path whose parent
is a file or input the code under test refuses by its own rules, and skip a
mode-based case under root (`process.getuid?.() === 0`) instead of letting it
pass.

When the failure is a read-only directory (a build left a tree `0555`, and
code under test must still remove it), do not hand-walk the tree in a fault
handler. Seed the modes and pass `faults: MemoryFileSystem.directoryWritePermission`:
an entry added to or removed from a directory without its owner write bit fails
`PermissionDenied`/`EACCES`, as the kernel does, so the test fails until the
code restores owner write. It is opt-in: a volume without it still enforces no
mode at all. To combine it with your own faults, spread it in a factory,
`(base) => ({ ...MemoryFileSystem.directoryWritePermission(base), rename: … })`;
your key replaces its key. To keep its rule on a member you also fault, call
through `MemoryFileSystem.makeFaulty(base, MemoryFileSystem.directoryWritePermission)`.

```ts
const Locked = MemoryFileSystem.layerWith(
  { "/cache/go/pkg/mod/go.mod": "module x", "/cache/go/pkg/mod": MemoryFileSystem.directory({ mode: 0o555 }) },
  { faults: MemoryFileSystem.directoryWritePermission },
);
```

`MemoryFileSystem.failTimes(n, error)` fails `n` executions then delegates (so
`Effect.retry` outlasts it). `MemoryFileSystem.die(defect)` fails a member as a
**defect**, which a caller's `Effect.catch` cannot absorb — the shape
`FileSystem.layerNoop` gives its `make*` members; inject a typed
`Effect.fail(...)` when the code is supposed to recover, `die` when it must
not. A factory `(base) => faults` receives the unfaulted filesystem, so a
handler can rewrite arguments and delegate without re-entering its own fault.
`MemoryFileSystem.layerFaulty(faults)` / `makeFaulty(base, faults)` apply the
same injection to ANY `FileSystem` (the node adapter, a hand-built double).

**A fault on `remove` does not reach `makeTempDirectoryScoped`'s release**: memfs's release removes through the volume directly. To test a failed scoped cleanup, fault `makeTempDirectoryScoped` itself in the factory form, returning an `Effect.acquireRelease` over `base.makeTempDirectory(options)` whose release fails.

**A fault key that names no member throws `RangeError` at construction** (a
layer build dies), naming the key — so a typo like `readFileSting` fails the
test instead of leaving the fault silently unarmed.

A **spy** is `options.spies`, not a declining fault: same keys, but each
handler returns nothing and the call always proceeds — its return value is
discarded, so a spy can never replace a call. It runs at each execution (never
when the effect is built, which retires the eager-recorder trap), before any
fault on the same member, and composes with `faults` in one options bag:

```ts
const reads: Array<string> = [];
const Spied = MemoryFileSystem.layerWith({ "/a.txt": "a" }, { spies: { readFile: (path) => void reads.push(path) } });
```

To fault an **opened file**, wrap the handle `open` returns. A memfs `File` is
a class instance, so `{ ...file }` copies none of its members and a `Proxy` is
not needed;
`MemoryFileSystem.wrapFile(file, overrides)` forwards them all and takes
delegate-by-default handlers (or `failTimes`) per member. Use the factory form
so the `open` fault reaches the unfaulted `open`; core's derived `sink` writes
through the wrapped `writeAll`:

```ts
const Full = MemoryFileSystem.layerWith(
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

The same wrapper reaches every other member of the handle: fault `sync` to
fail an fsync after a write that succeeded (`{ sync: () => Effect.fail(…) }`),
or `writeAll` and `sync` together to tell an atomic writer's steps apart. A
file-level `writeFile` fault never touches a writer that opens a handle.

`options.faults` never reaches the handle's ports. Fault a port with
`handle.withFaults({ sync, promises })`, which returns faulted ports over the
same volume; throw an errno built with `MemoryFileSystem.errno` — a handler
that throws on the promises port REJECTS, as `fs/promises` does:

```ts
import { MemoryFileSystem } from "@effected/memfs";

const handle = MemoryFileSystem.makeSync({ "/r/file.txt": "hello", "/r/dir/inner.txt": "x" });
const { sync } = handle.withFaults({
  sync: {
    readFile: (path) => {
      if (path.endsWith("file.txt")) throw MemoryFileSystem.errno("EACCES", "open", path);
      return undefined; // every other path delegates
    },
  },
});
sync.readFile("/r/dir/inner.txt"); // "x"
```

Never hand-throw `Object.assign(new Error(...), { code })` from a port stub:
`MemoryFileSystem.errno` builds node's exact error, message and all.

## Recording, holding and forbidding calls

**A recording layer is two calls.** `MemoryFileSystem.makeRecorder()` is a spy on
every member that keeps `{ method, args, paths }` per execution; hang its
`spies` on the filesystem with `layerWith(seed, { spies: recorder.spies })`, or
`MemoryFileSystem.layerSpied(recorder.spies)` over any other `FileSystem` (the
node adapter included). To run code at each call rather than keep a trace,
pass `MemoryFileSystem.spiesWith((method, paths, args) => …)` in the same
place. Write no recording wrapper of your own.

Read `recorder.calls` after the run, and never destructure it: it is a getter
that answers a copy, so `const { calls, spies } = MemoryFileSystem.makeRecorder()`
keeps the empty list from before the first call, and an assertion that
something was *not* called then passes whatever the code did.

What one call leaves in the trace is pinned in memfs's own suite: a derived
member records itself, then the core member it runs through, and a core member
records itself alone, whatever the implementation does beneath it.

| Call | Trace |
| --- | --- |
| `readFileString(p)` | `readFileString p`, `readFile p` |
| `readFile(p)` | `readFile p` (never `open`) |
| `exists(p)` | `exists p`, `access p` |
| `writeFileString(p, s)` | `writeFileString p`, `writeFile p` |
| `stream(p)`, `sink(p)` | `stream p` or `sink p` when called, `open p` when run |
| `glob(pattern, { root })` | `glob pattern root`, then a `readDirectoryEntries` per directory it lists and a `stat` per symbolic link it meets |
| `copy`, `realPath`, `makeTempDirectoryScoped`, … | the member alone; a scoped temp directory's removal at scope close is no `remove` |

**Hold a call mid-flight with `MemoryFileSystem.makeGate`**, never a count of
`Effect.yieldNow` turns or a faulted `Effect.sleep`. A gate is a fault value:
register it under the member to hold, and a matching call completes
`gate.arrived`, waits for `gate.release`, then runs the real member. Options
narrow what it holds: `path` (a call naming that path), `when(paths, args)`
(read at each execution, so a flag the test flips arms it after setup) and
`times` (at most that many calls per build; `times: 1` parks one and lets an
overlapping second through). A spy on the same member fires on arrival, the
released call runs through any fault beneath it, and gating `readFile` also
holds `readFileString`. Only `Effect`-returning members take one: gate `open`
to hold `stream` or `sink`.

```ts
import { assert, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem } from "effect";

it.effect("the second read does not wait for the first", () => {
  const gate = MemoryFileSystem.makeGate({ path: "/repo/a.txt" });
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const first = yield* Effect.forkChild(fs.readFileString("/repo/a.txt"));
    yield* Deferred.await(gate.arrived); // the first read is parked now
    assert.strictEqual(yield* fs.readFileString("/repo/b.txt"), "b");
    assert.isUndefined(first.pollUnsafe()); // still unfinished
    yield* Deferred.succeed(gate.release, undefined);
    assert.strictEqual(yield* Fiber.join(first), "a");
  }).pipe(
    Effect.provide(
      MemoryFileSystem.layerWith({ "/repo/a.txt": "a", "/repo/b.txt": "b" }, { faults: { readFile: gate } }),
    ),
  );
});
```

**Assert concurrency with the gate's own record, not a hand-written slow
double.** A gate observes every call to its member, held or not:
`gate.peak` is the most calls in flight at once (each counted from arrival to
the end of the member it runs, its time parked included), and
`gate.arrivedWhileHolding` lists each call that arrived while the gate held
another, and `gate.calls` counts every call that reached the member. The
record is per call, not per caller: code that calls the member twice adds
two entries, so assert an exact length only when each caller calls once.
`times: 0` holds nothing and only observes. All three belong to the gate
value and never reset, so build one gate per test.

A clean `peak` and an empty `arrivedWhileHolding` also hold when the later
calls never reached the gated member at all, so assert a floor on
`gate.calls` beside them. `calls` counts every call to the member on any
path, so a floor on it cannot show that each of several callers reached
it. `gate.callsTo(path)` counts one path's calls. Both are live, so read
one before and after each event to show that the event added at least
one. For the order or arguments of the calls, keep
`MemoryFileSystem.makeRecorder()` beside the gate.

An empty `arrivedWhileHolding` proves "the second call did not start while the
first was held" only if the second call ran before the release. A plain
`Effect.forkChild` may not have started by then, so the empty record passes
with the lock broken. Fork each call with `{ startImmediately: true }`: the
fork returns only once the fiber has parked at the gate or blocked on the
code's own lock, so no `Effect.yieldNow` loop is needed.

```ts
import { assert, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem, Semaphore } from "effect";

it.effect("two lookups never overlap", () => {
  const gate = MemoryFileSystem.makeGate({ times: 1 });
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const lock = yield* Semaphore.make(1);
    const lookup = lock.withPermits(1)(fs.realPath("/a.txt"));
    const first = yield* Effect.forkChild(lookup, { startImmediately: true }); // parked at the gate
    const second = yield* Effect.forkChild(lookup, { startImmediately: true }); // blocked on the lock
    yield* Deferred.succeed(gate.release, undefined);
    yield* Fiber.joinAll([first, second]);
    assert.deepStrictEqual(gate.arrivedWhileHolding, []); // one realPath call without the lock
    assert.strictEqual(gate.peak, 1); // 2 without the lock
    assert.strictEqual(gate.calls, 2); // both lookups did reach realPath
  }).pipe(Effect.provide(MemoryFileSystem.layerWith({ "/a.txt": "a" }, { faults: { realPath: gate } })));
});
```

`fiber.pollUnsafe()` is how a test asks whether a fiber has finished: there is
no `Fiber.poll`. It answers the fiber's `Exit`, or `undefined` while it runs
(the `pollUnsafe` member of the `Fiber` interface in `Fiber.ts`; the migration
notes map `Fiber.poll` to it). Wrap it in `Effect.sync` when the read must be
sequenced as an effect. For work you did not fork yourself, complete a
`Deferred` where it ends and read `Deferred.isDone`.

**Change a path between two calls with `MemoryFileSystem.makeInterleave`**, for
code that checks a path and then uses it. It is a fault value too: register it
under the call the change must land beside. `at: "before"` (the default) lands
it after everything the code did earlier, so the call itself meets the change,
and `at: "after"` lands it once the call has answered. The call always runs for
real, and the change needs no second fiber.

```ts
import { assert, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem } from "effect";

it.effect("a link swapped in after the check is what gets read", () => {
  const swap = MemoryFileSystem.makeInterleave(
    (fs) => fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md"))),
    { path: "/root/a.md" },
  );
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    assert.strictEqual((yield* fs.lstat("/root/a.md")).type, "File"); // the check passes
    assert.strictEqual(yield* fs.readFileString("/root/a.md"), "OUTSIDE");
    assert.strictEqual(swap.ran, 1); // the race was staged
  }).pipe(
    Effect.provide(
      MemoryFileSystem.layerWith({ "/root/a.md": "a", "/outside/a.md": "OUTSIDE" }, { faults: { readFile: swap } }),
    ),
  );
});
```

Assert `ran`. A path spelled another way, or code that reads through `open`
where you faulted `readFile`, never meets the change, and a test that expects
success then passes with no race in it. The same holds for a mutation: one that
swaps the code's `open` for `readFile` (or back) moves it off the faulted call,
so the mutant is judged with no race staged, and only `ran` says so. `when: () => armed` keeps it off until
the setup is done, and `nth: 2` starts at the second matching call, for code
that opens the same path more than once. Over a real directory, hang it on the node adapter, and let
`run` use the host's own `fs` if that is simpler:
`MemoryFileSystem.layerFaulty({ rename: swap }).pipe(Layer.provide(NodeFileSystem.layer))`.

**Arm the change at a point in the program with `MemoryFileSystem.makeMarker()`**
when it belongs after a phase ("right after the plan") and the test cannot name
the call that comes next. Never count calls across members with a `when`.

```ts
const planned = MemoryFileSystem.makeMarker();
const swap = MemoryFileSystem.makeInterleave(change, { after: { marker: planned } });
const layer = MemoryFileSystem.layerWith(seed, { faults: MemoryFileSystem.onEveryCall(swap) });
```

Call `planned.mark()` where the phase ends: between two effects of the test, in
a callback of the code under test, or as its span ends, from the `onEnd` of
`SpanCapture.run`. `swap` then runs once, before the first call after that
mark, whichever member it is, because with `after` the `nth` and `times` count
over all members together. `after: { marker, mark: 2 }` waits for the second
mark. Without `after`, `onEveryCall` runs the change once beside each member.

An interleave runs beside a `FileSystem` call, never beside a member of an open
`File`: one registered under `stat` or `readFile` does not see `file.stat` or
`file.read`, and `at: "after"` on `open` lands before the handle's own `stat`.
To change a file between a handle's `stat` and its first `read`, wrap the
handle as above and make the change in the `read` override before it delegates.

**Prove a program touches no file with `MemoryFileSystem.layerDying`.** Every
member, the derived ones and `watch` included, dies with a defect naming the
member and its paths (`FileSystem.readFileString was called with "/a.txt"`),
and a defensive `Effect.catch` in the code under test cannot absorb a defect.
Never use `FileSystem.layerNoop({})` for "touches nothing": `exists` answers
`false` and `remove` succeeds there, and every other member fails a typed
`NotFound` that the code may catch, so a program that probes, reads and
deletes still passes. To allow some members and forbid the rest, fault the
forbidden ones on a memory volume with `MemoryFileSystem.die(defect)`.

## Case-insensitive volumes

The default is case-sensitive, so a test for code that must survive default
APFS or NTFS passes on memfs while the real bug ships. When the code under test
probes, lists or compares paths that a user could spell differently, build the
volume with `caseSensitive: false`:

```ts
import { MemoryFileSystem } from "@effected/memfs";
import { assert, it } from "@effect/vitest";
import { Effect } from "effect";

it.effect("any spelling finds the stored entry", () =>
  Effect.gen(function* () {
    const { volume } = yield* MemoryFileSystem.makeHandle({ "/Repo/Docs.json": "{}" }, { caseSensitive: false });
    assert.strictEqual(volume.text("/repo/docs.JSON"), "{}");
    assert.deepStrictEqual(volume.readDirectory("/repo"), ["Docs.json"]); // stored spelling
  }),
);
```

The semantics were measured on a real APFS volume. The two that surprise:
`realPath` keeps the **queried** spelling (only a link's target text supplies
its own), exactly as the node adapter's `realPath` does — never assert that it
canonicalizes; and rename/`copyFile` onto a differently-cased entry keep the
stored spelling while `copy` takes the requested one. Folding is `toLowerCase`
per UTF-16 unit with no Unicode normalization.

`glob` does **not** fold its wildcards. It is core's derived walk, as on the
host: a wildcard segment matches stored names case-sensitively (`*.JSON`
misses `docs.json` even on a case-insensitive volume), while a leading literal
segment is looked up, so it folds and keeps the queried spelling (`sub/*.ts`
finds `sub/A.ts` stored under `Sub/`). Code that must find a file however it
is spelled cannot rely on a glob pattern for that.

## Traps

- **Every provide re-seeds.** `Effect.provide(program, Volume)` then
  `Effect.provide(MemoryFileSystem.Volume, Volume)` inspects a FRESH volume
  holding only the seed, so "nothing was written" passes vacuously. Assert
  inside the one provide, or use a handle and its pinned `layer`.
- **A layer that resolves `FileSystem` when it is BUILT never sees a volume
  provided around a later call.** Some service layers read `FileSystem` (and
  `Path`) once, in their constructor, and hand the captured service to every
  member. `Git.layer` from `@effected/git` does this: its `R` is
  `ChildProcessSpawner | FileSystem | Path`, and every member's `R` is `never`.
  Wrapping one member call in `Effect.provide(memfsLayer)` changes nothing that
  member reads. It keeps using whatever `FileSystem` the layer was built with,
  and if that was the real disk, the test reads the real disk. Give the volume
  to the layer when the layer is built:

  ```ts
  const spawner = ScriptedSpawner.make(() => ({ stdout: "/repo/.git/info/exclude\n" }));
  const handle = MemoryFileSystem.makeSync({ "/repo/.git/info/exclude": "built/\n" });
  const TestGit = Git.layer.pipe(Layer.provide(Layer.mergeAll(spawner.layer, handle.layer)));

  // Under Effect.provide(TestGit), both calls answer ["built/"]: the second
  // call's provide of another memfs layer is ignored.
  git.infoExcludeList("/repo");
  git.infoExcludeList("/repo").pipe(Effect.provide(otherHandle.layer));
  ```

  Then assert on `handle.volume`. The tell is a member whose `R` is `never`
  while its implementation reads files. Read the layer's own `R` (and its
  TSDoc) for what it resolves at construction.
- **The view is literal; the ports follow links.** `volume.isDirectory` on a
  link to a directory is `false`, and `volume.has("/link/child")` is `false`
  even when the target holds `child` — the view never follows a link, not even
  mid-path. `handle.sync.isDirectory` follows it. Assert with the surface the
  code under test uses.
- **Mutator `..` resolves after links; seed keys do not.** A seed key is data
  and joins lexically. A mutator path is a filesystem call: with `/r/link` →
  `/elsewhere/dir`, `handle.write("link/../x")` lands at `/elsewhere/x`, as the
  host does.
- **mtime units.** `file(content, { mtime })` takes epoch **milliseconds**;
  `FileSystem.utimes` reads a bare number as **seconds** — pass a `Date`. Writes
  stamp the Effect `Clock`, so under `it.effect` a written file reads as `0`
  until `TestClock` advances.
- **`failTimes` under `layer(...)`.** A suite-boundary `layer(...)` builds once,
  so a transient fault declared there is consumed by the first test and every
  later test sees it exhausted. Declare it per test.
- **`layer(...)` shares one volume; `Effect.provide` does not.** Every test in
  a `layer(L)` group sees the writes earlier tests made, while each
  `Effect.provide` re-seeds. A test that writes under one `runPromise` and
  reads under another reads the seed: fold them into one program.
- **Spies see derived members.** A `writeFile` spy also records every
  `writeFileString` call (`readFile` ↔ `readFileString`, `access` ↔ `exists`,
  `open` ↔ `stream`/`sink`), because the wrapper rebuilds the service through
  `FileSystem.make`. A count migrated from a spread wrapper, which only saw
  direct calls, can rise. Spy on the member the code actually calls.
- **A write has two spellings; fault both.** `writeFile` and `open` are
  separate core members: `writeFileString` derives from `writeFile`, while
  `sink` and an opened file's `write`/`writeAll` go through `open`. A fault on
  `writeFile` never reaches a `sink`-based writer, and a fault on `open` never
  reaches `writeFileString`. When the test means "the disk refuses writes",
  fault `writeFile` AND `open` (wrapping the handle with `wrapFile`), or the
  code under test survives by taking the other route.
- **Honest absence exposes a missing `makeDirectory`.** A writer that never
  creates its output directory passed on `mkdtemp` and on doubles that created
  parents silently; on memfs it fails `NotFound`. Fix the writer, or seed the
  directory it is entitled to assume — never fabricate the parent in a stub.
- **Watch events race the test.** The volume publishes an event for every
  mutation, so a test driving events explicitly sees the code's own writes
  too. Build with `watchEvents: "manual"` and deliver with `handle.emit`.
  `emit` routes as a real event does: a file's event also reaches its parent
  directory's watchers, and a directory's event reaches the watchers below it.
  A memfs watch does not end when its file is removed, and `watcherCount()`
  is volume-wide. A double that must route an event to exactly one target,
  end a file watch on unlink, or count watchers per path stays hand-built.
- **A faulted path must exist in the seed — when the consumer absorbs the
  failure.** A `PermissionDenied` fault is distinguishable from an unseeded
  path's `NotFound`/`false` only if the code under test surfaces it. Code that
  folds every probe failure into "absent" (a discovery walk, an upward search)
  answers the same with the fault armed or disarmed on an unseeded path, so the
  test cannot tell whether the fault fired. There, seed the denied path as a
  real file so disarming the fault visibly changes the answer. Either way,
  mutation-check by disarming the fault.

## What the volume cannot see

memfs implements Effect's `FileSystem` service and nothing else: no hooks, no
module patching. Code importing `node:fs` directly reads the real disk; a
spawned child process gets the real disk; a native binding (SQLite) never
touches the service; and the platform is the host's — code reading
`process.platform` (such as `@effected/xdg`'s `AppDirs`, through its
`CurrentPlatform` reference) still takes the host's branch unless the test pins
it (`Effect.provideService(CurrentPlatform, "linux")`). Relative paths resolve
from `/`: the volume models no cwd.

**A database layer is the sharpest case.** `@effected/store`'s `Store`/`SqlCache`
and `@effected/app`'s `AppStore`/`AppCache` open their file through
`node:sqlite`, which writes to the HOST disk whatever `FileSystem` is
provided. Two shapes follow:

- **Unit-testing the glue** (path guards, `location`, `subdir` creation): give
  memfs a `makeDirectory` fault of `MemoryFileSystem.die(...)`, so construction
  stops at `ensure*` before the binding could open a file on the host, and
  assert that the defect is not the one under test. `AppStore.location`
  creates nothing and needs only `AppDirs` and `Path`, so it runs over memfs
  untouched.
- **`AppTest.layer(options)` (from `@effected/app/testing`) is itself a memfs
  volume**: it provides
  `FileSystem`, `Path` and `MemoryFileSystem.Volume` beside the four
  control-plane services (`AppTestServices`), `options.files` seeds the
  volume, `AppDirs.ensure*` creates real directories on it, and
  `AppConfig.layer` composes over it with one `Layer.provide`. Its `Store`
  and `SqlCache` are the `:memory:` doubles, so never compose `AppStore.layer`
  or `AppCache.layer` over it: their `ensure*` succeeds on the volume, then
  the binding opens the same path on the HOST — a setup `StoreError` on the
  synthetic `/home/test` defaults, a database written to the host disk with
  real `paths`.
- **Testing the database end to end**: run against a temp-directory `HOME`
  (`mkdtemp`) on the real filesystem, drive the XDG variables through
  `ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME, XDG_STATE_HOME, … }))`
  rather than mutating `process.env`, and remove the directory in an
  `Effect.ensuring`. Assert on the file existing at the expected path, not on
  an echoed option.

`@effected/memfs/node` is the one entry that touches the real disk. Its
`NodeDirectorySeed.read(directory, options?)` copies a real fixture directory
into a `MemoryFileSystem.Seed` for `layerWith` or `makeSync`. Its
`NodeSyncFileSystem` is a read-only synchronous `FileSystem` whose read members agree with
`NodeFileSystem` value for value, and whose every other member is a **defect**,
not a typed failure — a program that tries to write under it has a wiring bug.
Its `exists` derives from `access`, as core's does: only `NotFound` answers
`false`, where an `existsSync`-based bridge swallowed every error. Use
`NodeSyncFileSystem.layerWithPath` when the program needs `Path` too.
