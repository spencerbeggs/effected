# @effected/telemetry

Telemetry helpers for a library that opens its own spans and declares its own metrics. `SpanSeal.seal` keeps a success value out of the span around it, `SpanVeil.veil` keeps the error out too, `SpawnMetrics.observeSpawn` and `SpawnMetrics.observeExit` record subprocess metrics on instruments you declare, and `CauseMessage.fromUnknown` and `ErrorType.fromCause` read an error without throwing. `effect` the only peer, no dependency and no `node:` import, so it runs on Node, Bun, Deno, browsers and Cloudflare Workers. Take it as a regular dependency.

**It is no wrapper and no exporter.** It never opens or names a span: write `Effect.fn("name")` and `Effect.withSpan("name")` yourself. To wire an exporter into an application, use the `telemetry` skill. To strip values from every span a tracer records, whoever opened it, use `TelemetryRedaction` from [`@effected/kit`](kit.md); the CLI, MCP and Actions carriers apply it by default.

## Why it exists

A span ends with the exit of the effect it wraps, and a tracer is handed that exit whole. A function that returns a token hands the token to any tracer that records or serializes exits, whatever attributes you set. Core has no option that ends a span without its value.

**The rule to follow: a library span that can end with data applies `SpanSeal.seal`**, and one whose error can hold a secret, a response body or a child's output applies `SpanVeil.veil`. Every span in the kit does one or the other, so sealing yours keeps the whole trace free of values. Put it last inside the span, in one of two forms: `Effect.fn("name")(body, SpanSeal.seal)` or `self.pipe(SpanSeal.seal, Effect.withSpan("name"))`.

## Import

One namespace per module. Import a module by its subpath; under esbuild that also leaves the members you do not use out of your bundle.

```ts
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as ErrorType from "@effected/telemetry/ErrorType";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";
```

The root exports the same five namespaces: `import { SpanSeal } from "@effected/telemetry"`. The types of the spawn instruments are `SpawnMetrics.Instruments` and `SpawnMetrics.ExitClass`.

## Core API

- **`SpanSeal.seal(self)`** → the same effect type. The span it runs in ends with `Exit.void` in place of a success, and with a failure, a defect or an interruption as it is. The caller keeps the real value. Put it last inside the span.
- **`SpanVeil.veil(standIn)(self)`**, inside the span → the span ends with an empty token in place of the value, and with `standIn(value)` in place of each failure and defect. **`SpanVeil.unveil(self)`**, outside the span, gives the caller the originals, and **`SpanVeil.unveiled(fn)`** does it for a function such as an `Effect.fn`.
- **`SpanVeil.mapCauseValues(cause, f)`** → the cause with every failure's error and every defect mapped, each reason keeping its kind and annotations, interruptions untouched. **`SpanVeil.catchCauseAlways(self, f)`** is `Effect.catchCause` that a pending interruption cannot skip.
- **`SpawnMetrics.Instruments`** — `{ count: Metric.Counter<number>, duration: Metric.Histogram<number> }`, yours to declare. **`SpawnMetrics.observeSpawn(instruments, spawn)`** counts a spawn that produced no process as `spawn_failed`. **`SpawnMetrics.observeExit(instruments, handle, start)`** awaits the handle's `exitCode`, and **`SpawnMetrics.observeExitStatus`** its `exitStatus`; each counts the end as `zero`, `nonzero`, `signal` or `cancelled` under `exit_class` and times it from `start`, a `Clock.currentTimeNanos` read before the spawn.
- **`CauseMessage.fromUnknown(error)`** → `string | undefined`: every distinct message along the `cause` chain, nearest first, joined with a colon and a space. **`ErrorType.fromCause(cause)`** → `string | undefined`: an `error.type` value for a `Cause`, a `_tag` or class name and never a message.

```ts
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import { Effect } from "effect";

// Errors here hold nothing secret: strip the value alone.
export const mint = Effect.fn("Tokens.mint")(function* (subject: string) {
  return yield* Effect.succeed({ subject, token: "secret" });
}, SpanSeal.seal);

export const stored = Effect.succeed("secret").pipe(SpanSeal.seal, Effect.withSpan("Tokens.read"));

// The error can hold a secret as well: veil both.
export const exchange = SpanVeil.unveiled(
  Effect.fn("Tokens.exchange")(function* (code: string) {
    return yield* Effect.fail({ _tag: "Refused", body: code });
  }, SpanVeil.veil(() => ({ _tag: "Refused" }))),
);
```

## Traps

- **A seal does not hide a failure.** Where an error can hold a credential, a response body or a child's output, veil. For a span over a command run with [`@effected/commands`](commands.md), use its `OutputVeil`, which knows that package's errors.
- **It covers the span it runs in, and no other.** A span that encloses this one ends with its own value. At a site that opened no span, such as `Effect.fn(body, SpanSeal.seal)` with no name, the enclosing span is the one sealed.
- **`Effect.useSpan` hands you a span without making it current**, so `SpanSeal.seal` in that callback reaches it only where your code provides it: `self.pipe(SpanSeal.seal, Effect.provideService(Tracer.ParentSpan, span))`.
- **A tracer whose spans refuse a replaced `end` is not sealed, and says so.** `SpanSeal.seal` replaces the `end` of the tracer's own span object. A span that is frozen, or whose `end` is a read-only property, keeps its method, so the success value reaches that tracer. The first span of each such kind logs one warning annotated `effected.telemetry.span` with the span's name; `SpanVeil.veil` the site, or strip exits in the tracer, when you see it.
- **Never use a `SpanVeil.veil` without its `SpanVeil.unveil`**: the caller would get the empty token. Pair them in one package, from one installed copy.
- **`SpanVeil.unveiled` over a generic `Effect.fn` loses the type parameters.** Veil and unveil inside a generic function's body instead. `SpanSeal.seal` as the last argument of a generic `Effect.fn` keeps them.
- **An error's fields are the stand-in's to list.** `{ ...error }` copies what you meant to drop.
