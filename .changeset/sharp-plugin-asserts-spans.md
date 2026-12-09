---
"@effected/plugin": minor
---

## Features

### Span ancestry in `SpanCapture`

`@effected/plugin/testing` gains `SpanCapture.ancestors(spans, span, options?)` and `SpanCapture.ancestorNames(spans, span, options?)`: the ancestors of a captured span, nearest first and root last, found by span id so two spans of one name are never confused. Pass `{ until: "Name" }` to stop at the first ancestor with that name. The walk never fails and never includes the span itself; it ends at a root, at a parent not among the captured spans, or at a span it has already passed.

```ts
import { SpanCapture } from "@effected/plugin/testing";
import { Effect } from "effect";

const program = Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run"), Effect.withSpan("Cli.main"));

const names = Effect.gen(function* () {
  const { spans } = yield* SpanCapture.run(program);
  const step = spans.find((span) => span.name === "Jobs.step");
  return step === undefined ? [] : SpanCapture.ancestorNames(spans, step);
  // ["Jobs.run", "Cli.main"]
});
```

`CapturedSpan` gains `spanId`, `parentSpanId` and `kind`, the span's `Tracer.SpanKind`, so a test can assert a server or client span directly from `SpanCapture`. A `CapturedSpan` literal built by hand must now supply all three. The new `SpanAncestorsOptions` type is exported.

Closes #1621.

### Type assertions

`assertSame<A, B>()` compiles only when `A` and `B` are exactly the same type, and `assertNotSame<A, B>()` only when they are not. The typecheck enforces them and they do nothing at run time. Sameness is core's `Types.Equals`, stricter than mutual assignability: `any` differs from `unknown`, a `readonly` property differs from a mutable one, and an optional property differs from a required one typed `| undefined`. A mismatch names both types through the exported `TypesDiffer` and `TypesMatch`.

```ts
import { assertSame } from "@effected/plugin/testing";
import { Effect, FileSystem } from "effect";

const load = (path: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(path));

assertSame<Effect.Services<ReturnType<typeof load>>, FileSystem.FileSystem>();
```

Closes #1622.
