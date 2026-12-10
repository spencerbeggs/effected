# Asserting what a span's exit holds

Load when: a test must prove that a value never reaches what a span records. The value may be a child's output, a token or a path.

`SpanCapture` answers each span's `outcome`, never the exit the span ended with. An exporter may inspect or serialize that exit object, not only render its message. So a test that proves nothing leaked reads the exit itself. This is the one case for a recording `Tracer.make`. For names, parents and attributes, use `SpanCapture`.

```ts
import { inspect } from "node:util";
import { assert, it } from "@effect/vitest";
import { Cause, Effect, Exit, Tracer } from "effect";

const SECRET = "s3cret-value";

it.effect("the span's exit holds none of the output", () =>
  Effect.gen(function* () {
    const started: Array<Tracer.NativeSpan> = [];
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        started.push(span);
        return span;
      },
    });
    const error = yield* Effect.flip(program.pipe(Effect.withTracer(tracer)));
    const span = started.find((candidate) => candidate.name === "Pkg.operation");
    if (span === undefined || span.status._tag !== "Ended") return assert.fail("the span did not end");
    const exit = span.status.exit;
    // The control: the caller holds the output, and the span ended as a failure.
    assert.include(error.stderr, SECRET);
    if (Exit.isSuccess(exit)) return assert.fail("the span ended as a success");
    assert.notInclude(inspect(exit, { depth: null, showHidden: true }), SECRET);
    assert.notInclude(JSON.stringify(exit), SECRET);
    assert.notInclude(Cause.pretty(exit.cause), SECRET);
  }),
);
```

- **A span's status is `Ended` only once it finished.** `span.status.exit` is the exit the exporter receives. A `Started` status means the program did not end the span. Fail the test then, rather than read nothing.
- **Search every rendering, not one.** `util.inspect` with `depth: null` and `showHidden: true`, `JSON.stringify`, and `Cause.pretty` each show different fields, and `span.attributes` and `span.events` are separate places a value can land. A message check alone passes while the exit's fields hold the value.
- **Run the control in the same test.** Assert that the caller's own value or error holds the secret and that the exit's rendering is not empty. A search that finds nothing in an empty rendering, or in a span that never ended, passes without proving anything.
- **Match the span by name.** A program that opens other spans leaves them in `started`; `find` the one under test.
- **Test the defect path too.** A failure beside a dying finalizer reaches the span as a `Die`, not a `Fail`, and a stand-in that only `mapError` applied never touches it. Wrap the double so the operation's scope holds one more finalizer that dies, and run the same search over that exit:

  ```ts
  const dying = Layer.effect(
    ChildProcessSpawner.ChildProcessSpawner,
    Effect.map(ChildProcessSpawner.ChildProcessSpawner, (inner) =>
      ChildProcessSpawner.make((command) =>
        Effect.andThen(Effect.addFinalizer(() => Effect.die("finalizer defect")), inner.spawn(command)),
      ),
    ),
  ).pipe(Layer.provide(ScriptedSpawner.make(() => ({ stdout: SECRET, signal: "SIGKILL" })).layer));
  ```

  The caller's own cause then holds the defect: read it from `exit.cause.reasons`, not with `Effect.flip`, which a defect escapes.

- **Then add an interruption pending at that moment.** Core runs no recovery handler of an interruptible region once an interruption is pending, so a stand-in applied by a plain `catchCause` is skipped and the span gets the raw value. `OutputVeil.catchCauseAlways` from `@effected/commands` is the `catchCause` an interruption cannot skip. Hold the finalizer at a `Deferred` gate, interrupt the program there, then release it, so the interruption is pending when the finalizer dies, and no clock is read. In the kit, `SpawnFaults.dyingFinalizer(spawner, { before })` from the private `@effected/testing` runs `before` in that finalizer:

  ```ts
  const closing = yield* Deferred.make<void>();
  const release = yield* Deferred.make<void>();
  const gate = Effect.andThen(Deferred.succeed(closing, undefined), Deferred.await(release));
  const fiber = yield* Effect.forkChild(program.pipe(Effect.provide(dyingWith(gate)), Effect.withTracer(tracer)));
  yield* Deferred.await(closing);
  fiber.interruptUnsafe();
  yield* Deferred.succeed(release, undefined);
  const exit = yield* Fiber.await(fiber);
  ```

  Search the span's exit and the caller's `exit` the same way, and run both controls beside it: the dying finalizer without the interruption, and the interruption with a finalizer that only gates. The program's own `Effect.exit` would be skipped too, so read the caller's exit with `Fiber.await`, outside the interrupted fiber.
