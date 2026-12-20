---
"@effected/plugin": minor
---

## Features

### `SpanCapture` runs a callback as a span ends

`SpanCapture.run(effect, options?)` takes `SpanCaptureOptions { onEnd?: (span: CapturedSpan) => void }`, a synchronous callback the capture runs inside every captured span's `end`, before it records that end. A test can land something at the instant a span ends, such as interrupting a fiber, without hand-writing a counting tracer. The callback receives the span as it stood just before this end, so `timesEnded` is the count before it and `outcome` is `"unended"` on a first end. If it throws, the end is still recorded and the error then propagates out of `end`.

```ts
let fiber: Fiber.Fiber<unknown, unknown> | undefined;
const { spans } = yield* SpanCapture.run(
  Effect.gen(function* () {
    fiber = yield* Effect.forkChild(Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run")));
    return yield* Fiber.await(fiber);
  }),
  { onEnd: (span) => (span.name === "Jobs.step" ? fiber?.interruptUnsafe() : undefined) },
);
```

A fiber the effect forks inherits the capture, so fork it inside the effect you pass to `run` and interrupt it from `onEnd`.

### `SpanCapture.layerWith(options)`

The layer form of the same options: `SpanCapture.layerWith({ onEnd })`. Each call makes a new layer, so bind the result to a `const` when more than one `provide` must see one capture.

`SpanCaptureOptions` is exported from `@effected/plugin/testing`. `run(effect)` and `layer` are unchanged.

Closes okfit ask A30.
