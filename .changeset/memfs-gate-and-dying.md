---
"@effected/memfs": minor
---

## Features

### `MemoryFileSystem.gate`

A gated fault holds a matching call until the test opens it, then runs the real member. It is the latch an interleaving test stages instead of counting `Effect.yieldNow` turns or sleeping. Register it as the fault of any `Effect`-returning member; a held call completes `arrived` and waits for `release`.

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

A gate also observes every call to the member it is registered on, held or not, so an interleaving test can assert on it without a loop of `Effect.yieldNow` turns or a hand-written slow double:

* `calls` counts the calls that reached the member
* `callsTo(path)` counts the ones with `path` among their path arguments, so a test reads it before and after an event for that event's share
* `peak` is the most calls in flight at once, each counted from its arrival to the end of the member it runs: `1` for calls that must run one at a time
* `arrivedWhileHolding` copies every call that arrived while the gate held another, oldest first

These belong to the gate value, so they add up over every member and build it is registered on and nothing resets them: build a fresh gate per test. Assert a floor on `calls` beside the other two, since `peak` and `arrivedWhileHolding` also hold when the later calls never reached the member. Fork the second caller with `Effect.forkChild(effect, { startImmediately: true })`, or an empty `arrivedWhileHolding` can pass before the second call has had its chance to start.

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

`path`, `when` and `times` choose which calls are held. A gate on a core member also holds its derived members, so gating `readFile` holds `readFileString`. A gate on `stream`, `sink` or `watch` is rejected at the type level and with a `RangeError`; gate `open` instead. The `MemoryFileSystemGate` and `MemoryFileSystemGateOptions` types are exported.

### `MemoryFileSystem.layerDying`

A `FileSystem` whose every member dies, for proving that a program touches no file at all. The die message names the member and the call's path arguments, and a defect cannot be swallowed by a defensive `Effect.catch` in the code under test. Unlike `FileSystem.layerNoop({})`, no member passes silently: `exists` and `remove` succeed there.
