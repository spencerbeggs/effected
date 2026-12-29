---
type: Module
title: "@effected/telemetry"
description: Telemetry helpers every kit package shares, with effect as the only peer and no node imports — a pipeable that keeps a span's success value out of the exit the span ends with, the veil that hides a success and a failure, the subprocess metric family's recording rule, and the guarded reads of an error's type and message.
status: draft
x-okfit-kind: package
resource: ../../packages/telemetry
x-okfit-layer: L1
tags:
  - architecture
  - observability
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1818
    title: "Strip the success value from the span exits the kit records"
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-26T00:00:00Z
  - id: decision
    resource: ../decisions/shared-telemetry-package.md
  - id: span-seal
    resource: ../../packages/telemetry/src/SpanSeal.ts
  - id: span-veil
    resource: ../../packages/telemetry/src/SpanVeil.ts
  - id: spawn-metrics
    resource: ../../packages/telemetry/src/SpawnMetrics.ts
  - id: core-effect
    resource: npm:effect@4.2.2
    title: "src/internal/effect.ts: withSpanAndFrame ends a span with its effect's exit; endSpanUnsafe returns early on a span whose status is Ended"
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T01:39:52Z
x-okfit-integrity:
  generated:
    body: 3930b594b1f35038
---

# `@effected/telemetry`

`@effected/telemetry` holds the telemetry helpers that were copied from package to package: how a span's exit is kept free of live values, how a subprocess is counted, and how an error is named and read. It ships pipeables and pure helpers only. It opens no span, names no span, declares no metric instrument and wraps neither `Effect.fn` nor `Effect.withSpan`, so every span site keeps its literal name where the scanner and grep read it.[^owner][^decision]

## Dependencies and IO

No IO, and nothing in `R` that the wrapped effect did not already need. `effect` is its only peer and it has no dependency. There is no `node:` import and no `process` read, so `jwt`, `s3` and `http` keep running on Cloudflare workerd through it; the entrypoint test walks every reachable module for both. It sits in the lowest kit layer beside [`source`](source.md).

A consumer takes it as a **regular dependency**, `workspace:^` (`workspace:*` in the `effected` tool's packages). Two pieces hold module-private state, and neither is a shared-instance contract:

- `SpanVeil.veil` and `SpanVeil.unveil` meet in a `WeakMap`. The pair is always applied by one package, around its own span, and a package resolves one copy of its dependency, so the two halves always share a map. A veil and an unveil from two installed copies do not meet: the caller would keep the empty token. No kit package hands a veiled effect across its boundary, so this cannot happen between kit packages, and it was equally true of the nine copies this replaced.
- `SpanSeal.seal` remembers the spans it sealed in a `WeakSet`. Two copies sealing one span each wrap its `end`, and the second wrap changes nothing.
- `SpanSeal.seal` replaces the `end` of the tracer's own span and reads the write back. A span that refuses it (frozen, or `end` read-only or behind an accessor) stays unsealed, and the first span of each such kind, by prototype, logs one warning annotated `effected.telemetry.span`. Owner's ruling, 2026-12-26: replace `end`, and make the refused case loud.

## Exports

One module per concern, each a namespace of plain functions, following the [module shape](../conventions/module-shape.md): `src/index.ts` is five `export * as` lines, and the manifest's `"./*"` publishes each module as a subpath. No function is collected into a class or a namespace object: a package that needs `CauseMessage.fromUnknown` alone must not carry the veil. Kit packages import the subpath. An application bundled with esbuild should too: a namespace imported from the root keeps every member of the module under esbuild, while a subpath import keeps only what it uses.

| Module | Exports | Responsibility |
| --- | --- | --- |
| `src/SpanSeal.ts` | `SpanSeal.seal` | a span ends with no success value; the caller's value, and a failure, are untouched |
| `src/SpanVeil.ts` | `SpanVeil.veil`, `SpanVeil.unveil`, `SpanVeil.unveiled`, `SpanVeil.mapCauseValues`, `SpanVeil.catchCauseAlways` | a span ends with neither the success value nor the error, and both come back outside it |
| `src/SpawnMetrics.ts` | `SpawnMetrics.observeSpawn`, `SpawnMetrics.observeExit`, `SpawnMetrics.observeExitStatus`, types `SpawnMetrics.Instruments` and `SpawnMetrics.ExitClass` | the subprocess family's recording rule, over instruments the caller declares |
| `src/CauseMessage.ts` | `CauseMessage.fromUnknown` | every distinct message along a cause chain, never throwing |
| `src/ErrorType.ts` | `ErrorType.fromCause` | the `error.type` value of a failure: a tag or class name, never a message |

## Sealing a span

A span ends with the exit of the effect it wraps, so a tracer that records exits keeps whatever the effect succeeded with.[^issue] `SpanSeal.seal` is a pipeable placed inside the span: `Effect.fn("name")(body, SpanSeal.seal)`, or `self.pipe(SpanSeal.seal, Effect.withSpan("name"))`. When the effect starts it replaces the current span's `end` with one that passes `Exit.void` in place of any success and every failure as it is.[^span-seal]

**It rewrites what the span is ended with, and never ends the span itself.** The other design ends the span early, inside it, and relies on core skipping its own end of a span whose status is `Ended`.[^core-effect] A probe of both rejected it:

| Case | Ending the span early | Rewriting what `end` receives |
| --- | --- | --- |
| the site opened no span (a bare `Effect.fn(body)`, a `useSpan` body) | ends the enclosing span while it is running, and its later attributes are lost | the enclosing span's own success value is dropped, and nothing else changes |
| something after it inside the span annotates | the attribute is lost | recorded |
| something after it inside the span fails | the span reads as a success | the span reads as the failure |
| a tracer whose span keeps no `Ended` status | the span ends twice, the second time with the live value | ends once, with no value |

Nothing inside a span can tell whether its own site opened that span: a site with none sees its caller's. So a helper that ends spans cannot be made safe without repeating the span's name at every site, and one that only changes what `end` receives needs no such check. It also depends on no order among the pipeables, though last is the house position. The span's end time, status, attributes, events and links are core's own.

The replacement is written on the span the application's tracer returned, the technique `kit`'s `TelemetryRedaction` already uses, because a wrapper object would be a second identity for the span's ids and children. A span is sealed once however often it is asked, so a misplaced seal in a loop does not nest. With no current span, an external parent, tracing disabled or a span already ended, it does nothing.

`SpanSeal.seal` and `SpanVeil.veil` answer different questions. A seal drops the success and lets the failure through, which is right where errors hold nothing secret. A veil hides both, for a span over a child's output or a response body, and must be paired outside the span.

## Veiling a span

The mechanism, and why the veil runs in an uninterruptible region while the unveil does not, are in the module's TSDoc.[^span-veil] `@effected/commands`' public `OutputVeil` is this veil with the two command errors' stand-in as its default, and stays there because that stand-in is `commands`' own.

## Counting a subprocess

`SpawnMetrics.Instruments` is the family (`count`, `duration`). A package declares the two instruments in its own `metrics.ts`, named `effected.<segment>.spawn.*`, and hands the pair to each function. The scanner lists the shared tags under each package by following a `satisfies SpawnMetrics.Instruments` literal, and refuses a member the recording module neither tags nor updates. The duration is updated with no tag, which the scanner accepts, so both members are required and a package writes `{ count: spawnCount, duration: spawnDuration } satisfies SpawnMetrics.Instruments`. `SpawnMetrics.observeExitStatus` awaits a handle's `exitStatus` and `SpawnMetrics.observeExit` its `exitCode`, which core fails on a signal; both classify an end the same way.[^spawn-metrics]

## What is not here

- `kit`'s `TelemetryRedaction` and `github-actions`' `spanResults`, the two carriers' rule over a whole tracer. The first stays in `kit`, and the root `span-results-copies` test still holds the second to it.
- `github-actions`' `causeReason`, which renders a log line's cause and is held to `kit`'s `ErrorText` by the root `log-cause-copies` test.
- `HttpMetrics` and `HttpTracing`, which are HTTP and live in [`http`](http.md).
- Any `Attr` registry or metric instrument: each package declares its own.

## Testing

`__test__/SpanSeal.test.ts` runs each site shape under `SpanCapture` and reads the recorded exit, with an unsealed control: a generator body, a generic body, `withSpan`, nested spans, a failure, a defect, an interruption, a finalizer that dies, a missing, disabled or external span, and a site that opened no span. `SpanVeil`, `SpawnMetrics`, `CauseMessage` and `ErrorType` each have a suite, moved from the packages that held the copies.

[^issue]: <https://github.com/spencerbeggs/effected/issues/1818>
[^owner]: conversation with the repository owner, 2026-12-26
[^decision]: [A shared telemetry package, and still no wrapper](../decisions/shared-telemetry-package.md)
[^span-seal]: `packages/telemetry/src/SpanSeal.ts`
[^span-veil]: `packages/telemetry/src/SpanVeil.ts`
[^spawn-metrics]: `packages/telemetry/src/SpawnMetrics.ts`
[^core-effect]: `effect`'s `src/internal/effect.ts` — `withSpanAndFrame`, `endSpanUnsafe`, `makeSpanUnsafe`
