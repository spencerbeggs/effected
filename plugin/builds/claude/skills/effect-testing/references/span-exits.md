# Asserting what a span's exit holds

Load when: a test must prove that a value never reaches what a span records. The value may be a child's output, a token or a path.

An exporter may inspect or serialize the exit a span ends with, not only render its message. So a test that proves nothing leaked reads the exit itself. Each span `SpanCapture` captures carries it: `exit` is an `Option<Exit>`, the same object an exporter is given, and `Option.none()` while the span is open. No hand-written `Tracer.make` is needed.

The short form:

```ts
const { spans } = yield* SpanCapture.run(program);
const span = spans.find((candidate) => candidate.name === "Pkg.operation");
if (span === undefined || Option.isNone(span.exit)) return assert.fail("the span did not end");
assert.notInclude(inspect(span.exit.value, { depth: null, showHidden: true }), SECRET);
```

`SpanCapture` comes from `@effected/plugin/testing`. To land an interruption at the instant a span ends, use `SpanCapture.runForked(effect, { onEnd: (span, interrupt) => ... })`: the effect runs on a fiber of its own, `interrupt()` asks it to stop, and the end in progress is still recorded. Assert on the returned `exit`, since an effect with no interruptible step left can still succeed.

The full form, with its controls:

```ts
import { inspect } from "node:util";
import { assert, it } from "@effect/vitest";
import { SpanCapture } from "@effected/plugin/testing";
import { Cause, Effect, Exit, Option } from "effect";

const SECRET = "s3cret-value";

it.effect("the span's exit holds none of the output", () =>
  Effect.gen(function* () {
    const { exit: ran, spans } = yield* SpanCapture.run(program);
    const error = yield* Effect.flip(ran);
    const span = spans.find((candidate) => candidate.name === "Pkg.operation");
    if (span === undefined || Option.isNone(span.exit)) return assert.fail("the span did not end");
    const exit = span.exit.value;
    // The control: the caller holds the output, and the span ended as a failure.
    assert.include(error.stderr, SECRET);
    if (Exit.isSuccess(exit)) return assert.fail("the span ended as a success");
    assert.notInclude(inspect(exit, { depth: null, showHidden: true }), SECRET);
    assert.notInclude(JSON.stringify(exit), SECRET);
    assert.notInclude(Cause.pretty(exit.cause), SECRET);
  }),
);
```

- **A span has an exit only once it ended.** `Option.none()` means the program did not end the span. Fail the test then, rather than read nothing.
- **Search every rendering, not one.** `util.inspect` with `depth: null` and `showHidden: true`, `JSON.stringify`, and `Cause.pretty` each show different fields, and `span.attributes` is a separate place a value can land. `SpanCapture` does not capture span events. A message check alone passes while the exit's fields hold the value.
- **Run the control in the same test.** Assert that the caller's own value or error holds the secret and that the exit's rendering is not empty. A search that finds nothing in an empty rendering, or in a span that never ended, passes without proving anything.
- **A success holds the value.** The exit of a span that succeeded carries what the effect produced, so a test that
  proves a secret stays out of spans reads the success exit too. The telemetry skill says
  [what a kit span's exit withholds](../../telemetry/references/reading.md#what-a-spans-exit-holds).
  `SpanCapture.run` records the exit as the span was handed it. A capture passed as a carrier's telemetry layer sees what the carrier hands
  any tracer: a success with no value, and a failure holding each error's name, message, stack and reason tag in place
  of the error.
- **Put a URL's secret in the path too.** `effect/http` replaces the value of a query parameter named in
  `UrlParams.CurrentRedactedNames` with `REDACTED` in `url.full`, `url.query` and its rendering of a request or an
  `HttpClientError`. The default names are `X-Amz-Signature`, `X-Amz-Credential`, `X-Amz-Security-Token`,
  `AWSAccessKeyId`, `Signature`, `sig` and `X-Goog-Signature`, matched case-insensitively. A test whose secret sits
  only in `?sig=` finds nothing in those renderings, while a secret under another name, or in the path, goes out as
  written. Use an address such as `https://host.test/hook/s3cret-value?sig=s3cret-value`.
  [OTLP export](../../effect/references/observability/otlp-export.md) covers the redaction list.
- **Match the span by name.** A program that opens other spans leaves them in `spans`; `find` the one under test.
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

- **Then add an interruption pending at that moment.** Core runs no recovery handler of an interruptible region once an interruption is pending, so a stand-in applied by a plain `catchCause` is skipped and the span gets the raw value. `SpanVeil.catchCauseAlways` from `@effected/telemetry` is the `catchCause` an interruption cannot skip. Hold the finalizer at a `Deferred` gate, interrupt the program there, then release it, so the interruption is pending when the finalizer dies, and no clock is read. In the kit, `SpawnFaults.dyingFinalizer(spawner, { before })` from the private `@effected/testing` runs `before` in that finalizer:

  ```ts
  const closing = yield* Deferred.make<void>();
  const release = yield* Deferred.make<void>();
  const gate = Effect.andThen(Deferred.succeed(closing, undefined), Deferred.await(release));
  const capture = yield* SpanCapture;
  const fiber = yield* Effect.forkChild(program.pipe(Effect.provide(dyingWith(gate))));
  yield* Deferred.await(closing);
  fiber.interruptUnsafe();
  yield* Deferred.succeed(release, undefined);
  const exit = yield* Fiber.await(fiber);
  ```

  Run this under `Effect.provide(SpanCapture.layer)` and read the span with `capture.find`. Search the span's exit and the caller's `exit` the same way, and run both controls beside it: the dying finalizer without the interruption, and the interruption with a finalizer that only gates. The program's own `Effect.exit` would be skipped too, so read the caller's exit with `Fiber.await`, outside the interrupted fiber.
