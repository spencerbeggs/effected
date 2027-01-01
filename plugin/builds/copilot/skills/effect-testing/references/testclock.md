# Time-dependent logic — `TestClock`

Loaded from [effect-testing](../SKILL.md).

**`it.effect` ALWAYS installs a virtual `TestClock`. This is not opt-in.**

## The hang: a small REAL delay anywhere under the test, usually in `src`

The expensive failure is not in the test file. It is a test with **no
`TestClock` reference at all**, quietly relying on a 1–10ms real delay, which
stops advancing under `it.effect` and hangs to the vitest timeout with no
message pointing at the clock. In one conversion every hang came from a file
that never mentions `TestClock` — and **in three of four cases the sleep lived
in `src`, not the test**.

**Any `Effect.sleep`, retry schedule, timeout or polling interval anywhere under
the test — however small — needs either a driven clock or `it.live`.** Grep the
implementation, not only the test:

```text
Effect\.sleep|Effect\.timeout|Schedule\.|Effect\.retry|Effect\.repeat|baseDelay|intervalMs|setTimeout\(
```

If a test hangs for exactly five seconds, suspect wall-clock time first.

**A hang can also come from the test double.** A fake `fetch` that records
`String(init.body)` mangles a byte body into `123,34,…`, which throws in
`JSON.parse`, surfaces as a *transport fault*, gets retried, and hangs the
virtual clock — once as **ten unrelated timeouts**. Decode with
`new Response(init.body).text()`.

## Real async I/O in the effect under test desyncs the drain loop — use `it.live`

Driving the clock only works when everything the effect awaits is *scheduled on
that clock*. An effect that interleaves **real filesystem I/O** with sleeps —
`fs.open` → real await → retry `Effect.sleep` — races `TestClock.adjust`: the
sleep created *after* resuming from the real await is not yet registered when
`adjust`'s drain loop re-checks, so the test hangs or flakes depending on how
the real I/O lands (hit live in a two-latch concurrency test over real file
locks). This is not fixable by adjusting harder:
virtual time cannot know when un-clocked real work will complete. The escape
hatch is **`it.live` for exactly those tests** — real clock, real I/O, one
timeline — placed **outside** the `layer()` block per the `MethodsNonLive`
shape (see [providing-layers.md](./providing-layers.md)). Keep the rest of the suite on `it.effect`; the hatch is per-test,
not per-file.

The sharpest form of it: an effect wrapped in **`Effect.timeout` around real,
uninterruptible I/O** (a libuv filesystem call), driven by a burst of
`TestClock.adjust`. The burst fires the timeout while the disk call is still in
flight. The interruption has to wait for that call, because a libuv request
cannot be cancelled, so the retry's next `Effect.sleep` registers only after
the last adjustment, and nothing advances it. `adjust` yielding a real
event-loop turn per call does not save it: the I/O is still running when the
burst ends. It passes on a fast disk and hangs to the vitest timeout on a slow
CI one. Either keep the effect off the real disk (provide `@effected/memfs`, so
every wait is on the virtual clock) or run it `it.live`. A burst helper should
fail fast when the fiber is still running after its last adjustment, rather
than hang.

## Macrotask order is not a contract outside an I/O callback

A test of work scheduled on the real event loop must not depend on whether
`setImmediate` runs before `setTimeout(fn, 0)`. Node runs the immediate first
only when both are scheduled inside an I/O callback. Scheduled from the main
module, or from a timer, their order varies from run to run. Wait on the
event the test needs, such as a `Deferred`, a latch or the fiber's own result,
rather than on one more turn of either queue.

**Waiting for an `effect/reactivity` registry to drop a node nothing holds.**
Unmounting the last subscriber does not remove the node at once:
`scheduleNodeRemoval` (`reactivity/AtomRegistry.ts:572`) queues the removal on
the registry's async scheduler, and on Node that scheduler's primitive is
`setImmediate` (`setTimer`, `Scheduler.ts:156`). A test that awaits
`new Promise((r) => setTimeout(r, 0))` and then asserts the node is gone races
it: once a millisecond passes before the loop reaches its timers phase, as it
does on a loaded machine, the zero timer runs first and the node is still
there. The test passes on a quiet machine and fails under load. Wait on the
removal itself where you can: the registry's `onNodeRemoved` hook fires as the
node is removed, so resolve a promise from it. Otherwise use an ordered wait,
which runs after the registry's immediate because immediates run in the order
they were queued:

```ts
// after unmount(): the removal's immediate is already queued
await new Promise<void>((resolve) => setImmediate(resolve));
// or, from code that must start with a zero timer
await new Promise<void>((resolve) => setTimeout(() => setImmediate(resolve), 0));
```

The ordered wait covers only a removal queued before it. A registry made with
a `scheduleTask` option schedules on that function instead, and an atom with
an idle TTL is removed by a timer once the TTL expires (`removeNode`,
`reactivity/AtomRegistry.ts:580`), so neither wait above covers those.

## …and it starts at the EPOCH, so clock *reads* return 1970

The quiet half: `it.effect` starts the `TestClock` at time zero, so anything
that *reads* the clock computes against **1970-01-01T00:00:00.000Z**. The start
time is source-visible — the clock's implementation class declares
`currentTimestamp = 0` (`TestClock.ts:306`), and
the migration guide describes `TestClock.layer()` as creating an "epoch-based
test clock" — and the downstream consequence is directly observable
(`DateTime.now` inside a bare `it.effect` is exactly the epoch). A CLI
resolved **zero** Node versions because against a 1970 "now" every release was
still unreleased; any TTL or "newer than N days" check inverts. Set the clock
with `TestClock.setTime(...)` whenever the code under test reads time.

## Driving it

```ts
import { it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";

it.effect("a sleeping fiber wakes when the clock advances", () =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(Effect.sleep("1 second"));
    yield* TestClock.adjust("1 second");
    yield* Fiber.join(fiber);
  }),
);
```

- `TestClock.adjust(duration)` moves virtual time forward and runs everything
  scheduled up to the new time; `TestClock.setTime(timestamp)` jumps to an
  absolute time. Both return `Effect<void>`. All the time helpers live under the
  **`effect/testing`** subpath — `TestClock`, `TestConsole`, `TestSchema`
  (property generation is `Arbitrary`), not `@effect/vitest`.
- **A child process's `forceKillAfter` is not on `TestClock`.** The Node
  spawner times the wait between `killSignal` and `SIGKILL` with `Date.now`
  and `setTimeout`, so `TestClock.adjust` never brings the `SIGKILL` forward.
  A test of a child that ignores `SIGTERM` waits the real `forceKillAfter`, under
  `it.live`. A run through `@effected/commands`' `Run` bounds the child on the
  `Clock` instead: `Run.Options.timeout` runs from the spawn and
  `Run.Options.killGrace` holds the wait between the first signal and
  `SIGKILL`, so `TestClock.adjust` brings both forward. Pair them with
  `ScriptedSpawner`'s `hang: true` and `trap: ["SIGTERM"]` and assert on
  `ScriptedSpawner.SpawnRecord.kills` and `CommandFailedError.escalated`. What stays on native
  time is core's one-second wait on the child's process group after each
  signal, a command's own `forceKillAfter`, and the scope release when an
  outside interruption closes the run.
- **Do not manually provide `TestClock.layer()` under `it.effect`.** They
  compose — `Clock` is a `Context.Reference` (`Clock.ts:195`), `TestClock.layer()`
  provides it together with the clock's own `Scheduler` (`TestClock.ts:589`),
  and `adjust` (`:665`) resolves its clock through `testClockWith`, which reads
  whatever is ambient: `fiber.getRef(Clock.Clock) as TestClock`
  (`TestClock.ts:628`). Nothing breaks — a nested TestClock even resolves the
  real clock behind the outer one as its `liveClock` (`TestClock.ts:321`), so
  `withLive` (`:342`) still reads wall time — but the provide only shadows
  `it.effect`'s clock with a second, independent one. Drop it.
- **Never call `TestClock.adjust` under `it.live`** — that `as TestClock` cast is
  unchecked, so it is undefined behavior, not a type error. And **a
  clock-driving test must not share a `layer()` group**: `adjust` is cumulative
  across the group's shared clock.
- **Read whether a fiber has finished with `fiber.pollUnsafe()`.** It answers the
  `Exit`, or `undefined` while the fiber runs. There is no `Fiber.poll`.

Or **restructure the test to need no time at all**. For an interrupt, prefer a
failing sibling over a timeout — `Effect.exit(Effect.all([subject,
Effect.fail("x")], { concurrency: 2 }))` interrupts the subject clock-free
(`Effect.never` is not clock-backed). Note what that reports: the **sibling's
`Fail`** on the aggregate cause, not the interrupt (`hasFails` true,
`hasInterrupts` false), so asserting `Cause.hasInterrupts` would pass for the
wrong reason. Assert on the *observable consequence* — that the interrupted
resource still works afterward.

**Stage an interleaving with latches, not sleeps** — a sleep under the virtual
clock hangs instead of interleaving — and a *leak* test needs **two** of them. A
single-latch test passes against a save/restore-a-shared-global implementation,
because save/restore is LIFO-correct whenever the overrides nest; the
discriminating shape forces one fiber to READ while the other's override is
applied and unrestored → [false-greens.md](./false-greens.md).

## Code that may never return: bound it from inside

`TestClock`, `Effect.timeout` and the Vitest test timeout all wait on the
event loop, and synchronous code that loops holds the loop. Wrapped in
`Effect.timeout("50 millis")`, a synchronous call that runs for 1.5 seconds
returns its value after 1.5 seconds and the timeout never fires. A test with a
100ms timeout around the same loop is reported as timed out only once the loop
ends. A loop that never ends hangs the worker and the run with it, with no
failure and no output, only silence.

Bound the code under test from inside. Give each function that could run for
ever, typically a callback or a recompute step the code calls back into, a run
counter and a cap. Past the cap it returns a value that ends the loop under the
code's own stop rule, and reads nothing, so it cannot feed the loop again. The
test asserts on the exact counts, so a runaway fails on its count instead of
hanging:

```ts
import { assert, it } from "@effect/vitest";
import { Effect } from "effect";

// fixpoint(f, start) is the code under test: it calls f until the value stops changing.
const counted = (cap: number) => {
  const runs = { f: 0 };
  const f = (x: number) => {
    runs.f += 1;
    if (runs.f > cap) return x; // past the cap: a value fixpoint stops on, read from nothing else
    return Math.min(x + 1, 3);
  };
  return { runs, f };
};

it.effect("converges in four steps", () =>
  Effect.sync(() => {
    const { runs, f } = counted(100);
    assert.strictEqual(fixpoint(f, 0), 3);
    assert.strictEqual(runs.f, 4); // a runaway fails here with 101, not a hang
  }),
);
```

Check that the capped value really ends the loop: a cap that returns a value
the code keeps iterating on bounds nothing. A loop that never calls a counted
function is not bounded this way either. Keep a short test timeout as a second
line for the asynchronous case only.

A probe of code you cannot bound from inside runs in a child process with a
hard timeout, never in the test worker: `spawnSync(process.execPath, [script],
{ timeout })` kills a child that never returns and reports `signal:
"SIGTERM"`, because the parent's own loop stays free. The same holds for
proving that a timing guard fires
([false-greens.md](./false-greens.md#a-timing-guard-cannot-catch-a-loop-that-never-returns)).
