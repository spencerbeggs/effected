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

`path`, `when` and `times` choose which calls are held. A gate on a core member also holds its derived members, so gating `readFile` holds `readFileString`. A gate on `stream`, `sink` or `watch` is rejected at the type level and with a `RangeError`; gate `open` instead. The `MemoryFileSystemGate` and `MemoryFileSystemGateOptions` types are exported.

### `MemoryFileSystem.layerDying`

A `FileSystem` whose every member dies, for proving that a program touches no file at all. The die message names the member and the call's path arguments, and a defect cannot be swallowed by a defensive `Effect.catch` in the code under test. Unlike `FileSystem.layerNoop({})`, no member passes silently: `exists` and `remove` succeed there.
