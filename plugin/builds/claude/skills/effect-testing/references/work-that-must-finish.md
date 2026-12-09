# Work that must finish when its caller is interrupted

Loaded from [effect-testing](../SKILL.md).

Some work must run to the end even when the fiber that started it is
interrupted: a write that must not be left half done, or a shutdown step that
may itself close the scope its caller runs in. The shape is to fork the work
uninterruptible somewhere the caller does not own, then join it
interruptibly. `Fiber.join` (`Fiber.ts:342`) is interruptible, so an interrupt
stops the caller's wait and leaves the work running.

```ts
const run = Effect.gen(function* () {
  const fiber = yield* Effect.forkIn(work, appScope, { uninterruptible: true });
  return yield* Fiber.join(fiber); // interrupting the caller ends this wait, not the work
});
```

Where the fiber belongs decides what interrupting the caller and closing a
scope do to it:

| Fork | Interrupting the caller | Closing the scope |
| --- | --- | --- |
| `Effect.forkChild(work)` (`Effect.ts:9298`) | interrupts the work too | — |
| `Effect.forkChild(work, { uninterruptible: true })` | waits for the work to finish before the caller's interruption completes | — |
| `Effect.forkIn(work, scope, { uninterruptible: true })` (`Effect.ts:9369`) | ends the wait at once; the work runs on | waits for the work to finish, and the work's exit is a success, not an interrupt |
| `Effect.forkDetach(work, { uninterruptible: true })` (`Effect.ts:9498`) | ends the wait at once; the work runs on | neither waits for nor stops the work: no scope owns it |

So fork into a long-lived scope you own and close at shutdown, with
`Effect.forkIn`. Its close waits for the work, so shutdown cannot leave it half
done. A detached fiber belongs to no scope, and nothing that closes a scope
waits for it. Work that closes the scope it was forked into finishes normally:
that close neither interrupts nor waits for the fiber running it.

## Testing it

Stage the work with latches, never sleeps: the work signals that it started
and parks until the test lets it finish. Interrupt the caller while the work
is parked, assert that the caller ended interrupted and the work did not
finish, then release the work and assert that it finished. To prove the scope
waits, fork the close with `{ startImmediately: true }` and read
`pollUnsafe()` before the release. Include the plain `forkChild` case as the
control: there the work never finishes.

```ts
import { assert, it } from "@effect/vitest";
import { Deferred, Effect, Exit, Fiber, Scope } from "effect";

it.effect("an interrupt stops the wait; the scope's close waits for the work", () =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<void>();
    const state = { done: false };
    const work = Deferred.succeed(started, undefined).pipe(
      Effect.andThen(Deferred.await(finish)),
      Effect.andThen(Effect.sync(() => { state.done = true; })),
    );
    const appScope = yield* Scope.make();
    const caller = Effect.gen(function* () {
      const fiber = yield* Effect.forkIn(work, appScope, { uninterruptible: true });
      return yield* Fiber.join(fiber);
    });

    const callerFiber = yield* Effect.forkChild(caller, { startImmediately: true });
    yield* Deferred.await(started);
    yield* Fiber.interrupt(callerFiber); // returns while the work is still parked
    const callerExit = callerFiber.pollUnsafe();
    assert.isTrue(callerExit !== undefined && Exit.hasInterrupts(callerExit));
    assert.isFalse(state.done);

    const closing = yield* Effect.forkChild(Scope.close(appScope, Exit.void), { startImmediately: true });
    assert.isUndefined(closing.pollUnsafe()); // the close is waiting for the work
    yield* Deferred.succeed(finish, undefined);
    yield* Fiber.join(closing);
    assert.isTrue(state.done);
  }),
);
```
