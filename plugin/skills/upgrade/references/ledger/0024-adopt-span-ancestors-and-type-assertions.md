---
id: "0024"
title: "plugin/testing: SpanCapture.ancestors and assertSame replace hand-written helpers"
kind: adopt
shows: typed
applies:
  "@effected/plugin": ">=0.10.0"
detect: ["ancestorNames|ancestors\\(", "type (Same|Equals|Exact)<|assertTrue<|assertType<", "CapturedSpan"]
exclude: ["*.md", "src/**", "packages/*/src/**"]
changesets: ["sharp-plugin-asserts-spans"]
closes: [1621, 1622]
---

`@effected/plugin/testing` ships two helpers that tests were writing by hand.

**A span's ancestor chain.** `SpanCapture.ancestors(spans, span, options?)` returns a captured span's ancestors, nearest first and root last, matched by id; `SpanCapture.ancestorNames` returns their names. `{ until: name }` stops at the first ancestor with that name. Replace a hand-written walk over `parent`:

- "X is under Y" is `assert.include(SpanCapture.ancestorNames(spans, x), "Y")`.
- "X's root is Y" is `assert.strictEqual(SpanCapture.ancestorNames(spans, x).at(-1), "Y")`.
- A walk that matched parents by name gave a wrong chain when two spans shared a name. This one does not.

`CapturedSpan` gained `spanId`, `parentSpanId` and `kind`. `kind` is the span's `Tracer.SpanKind` (`"internal"` unless the span was started with another kind), so a test asserts a server or client span from the capture instead of reading `Effect.currentSpan` inside the program. **A test that builds a `CapturedSpan` object by hand stops compiling until it sets all three**; that is the one typed change here. A helper over OTLP spans received from a child process is not covered: this reads the in-process capture only.

**A type-equality assertion.** `assertSame<A, B>()` and `assertNotSame<A, B>()` are no-op calls the typecheck enforces, strict in the way `Types.Equals` from `effect` is: `any` differs from `unknown`, a readonly or optional property differs from its plain twin. Replace a local `Same` / `Equals` type with its `assertTrue` or `assertType`, and pin a negative with `// @ts-expect-error` on the `assertSame` line. A local helper written as mutual `extends` lets `any` through, so moving to `assertSame` can surface a real difference: read it before loosening the pin. A file holding only type assertions still needs one runtime test for vitest to collect it.

Check each shape against the installed `.d.ts`.
