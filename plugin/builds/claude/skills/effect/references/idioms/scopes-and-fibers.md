# Scopes and fibers — the leaks and the lifetimes

The two scope traps that leak or die far from their cause, what the scheduler
leaves atomic, and how long a forked fiber really lives.

## Clearing a reference and closing its scope is two steps, not one

An interrupt that lands between `Ref.set(current, Option.none())` and
`Scope.close(scope, Exit.void)` leaves the scope open and unreachable: its
finalizers never run, and whatever it held (a permit, a mounted view, a
forked tick) leaks. Make the pair one uninterruptible step:

```ts
Effect.uninterruptible(Effect.andThen(Ref.set(current, Option.none()), Scope.close(scope, Exit.void)))
```

A low `Scheduler.MaxOpsBeforeYield` in a test is how to prove the window
exists — the [effect-testing](../../../effect-testing/SKILL.md) skill covers that test.

## Only the body of one `Effect.sync` is atomic

A `yield*` inside `Effect.gen` is a preemption point, whatever it yields. The
fiber run loop counts operations and, once the count reaches
`Scheduler.MaxOpsBeforeYield` (`defaultMaxOpsBeforeYield` is 2048 in
`internal/fiberCachedKeys.ts`), hands the thread to the scheduler before the
next one (`runLoop` in `internal/effect.ts`). Other fibers run there, and an
interrupt they send lands there too, before your next step. An invariant written as
"these synchronous effects run back to back" holds in a short test and breaks
under load, when the budget runs out mid-sequence:

```ts
// NOT atomic: another fiber can read `state` between the two steps
yield* Effect.sync(() => state.pending.delete(id))
yield* Effect.sync(() => state.done.add(id))

// atomic: one synchronous block, no operation boundary inside it
yield* Effect.sync(() => {
  state.pending.delete(id)
  state.done.add(id)
})
```

- **One `Effect.sync` (or `Ref.modify`, `Ref.update`) is the atomic unit.** No
  other fiber runs and no interrupt lands while its function runs.
- **`Effect.uninterruptible` stops interrupts, not interleaving.** The
  scheduler still yields inside an uninterruptible region, so other fibers run
  between its steps; it makes the steps all-or-nothing against interruption
  only. A region that must exclude other fibers too is one `Effect.sync`, a
  `Semaphore` held by every party, or a `TxRef` transaction.
- **`Scheduler.PreventSchedulerYield` is not a fix.** It disables the budget
  check for the whole fiber and lets it monopolize the thread.

A low budget in a test makes the window open on every run:
`Effect.provideService(program, Scheduler.MaxOpsBeforeYield, 16)`. Two fibers
of fifty `Effect.sync` steps each run back to back under the default budget
and interleave under a budget of 16, with or without `Effect.uninterruptible`.

## `FileSystem.makeTempDirectoryScoped`'s release is `Effect.orDie`

The Node implementation releases with
`Effect.orDie(remove(directory, { recursive: true }))` (the
`makeTempDirectoryScoped` member of `@effect/platform-node-shared`'s
`NodeFileSystem`; `makeTempFileScoped` is the same), so when the work already
deleted or renamed the directory, the scope's close **dies** with the
`NotFound` — a defect no `Effect.catch` reaches, surfacing far from the code
that removed the directory. When the directory may be gone by release time,
acquire it yourself:

```ts
const dir = yield* Effect.acquireRelease(fs.makeTempDirectory(), (path) =>
  fs.remove(path, { recursive: true }).pipe(Effect.ignore),
)
```

## A child forked by a helper outlives the helper

`Effect.forkChild` attaches to the **caller's** fiber. A helper is not a fiber,
so a child it forks (a timeout timer, a heartbeat) keeps running after the
helper returns, until the calling fiber itself ends (`Effect.ts:9298`, the
`forkChild` doc: "attached to the parent fiber's scope"). A helper that forks
must `Fiber.interrupt` its children before it returns, or use
`Effect.forkScoped` under a scope it closes.

## Keep-alive is built in

A fiber suspended on `Deferred.await` keeps the process alive without
`runMain` — the core runtime has a reference-counted keep-alive timer.
`runMain` (from the platform packages) is still the recommendation for
SIGINT/SIGTERM handling, exit codes, and unhandled-error reporting, but it is
no longer what keeps the event loop from draining.

## Asking whether a fiber has finished

There is no `Fiber.poll`. To ask without waiting, call the fiber's own member:
`fiber.pollUnsafe()` answers the fiber's `Exit`, or `undefined` while it is still
running. To wait for the end, `yield* Fiber.await(fiber)` gives the `Exit` and
`yield* Fiber.join(fiber)` gives the value or fails with the fiber's error.

- `pollUnsafe` reads the state at the moment of the call. A fiber forked a line
  earlier has usually not run yet, so in a test let it reach the point in
  question first: hold it at a latch it signals (a `Deferred` it completes),
  or yield a few turns with `Effect.yieldNow`, before asserting it is still
  running.
- For work you did not fork yourself, have it complete a `Deferred` and read
  `Deferred.isDone`.
