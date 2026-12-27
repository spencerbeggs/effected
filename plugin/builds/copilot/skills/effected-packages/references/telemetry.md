# @effected/telemetry

Telemetry helpers for a library that opens its own spans and declares its own metrics. `sealSpan` keeps a success value out of the span around it, `veil` keeps the error out too, `observeSpawn` and `observeExit` record subprocess metrics on instruments you declare, and `causeMessage` and `errorTypeOf` read an error without throwing. Pure tier: `effect` the only peer, no dependency and no `node:` import, so it runs on Node, Bun, Deno, browsers and Cloudflare Workers. Take it as a regular dependency.

**It is no wrapper and no exporter.** It never opens or names a span: write `Effect.fn("name")` and `Effect.withSpan("name")` yourself. To wire an exporter into an application, use the `telemetry` skill. To strip values from every span a tracer records, whoever opened it, use `TelemetryRedaction` from [`@effected/kit`](kit.md); the CLI, MCP and Actions carriers apply it by default.

## Why it exists

A span ends with the exit of the effect it wraps, and a tracer is handed that exit whole. A function that returns a token hands the token to any tracer that records or serializes exits, whatever attributes you set. Core has no option that ends a span without its value.

**The rule to follow: a library span that can end with data applies `sealSpan`**, and one whose error can hold a secret, a response body or a child's output applies `veil`. Every span in the kit does one or the other, so sealing yours keeps the whole trace free of values. Put it last inside the span, in one of two forms: `Effect.fn("name")(body, sealSpan)` or `self.pipe(sealSpan, Effect.withSpan("name"))`.

## Import

```ts
import {
  catchCauseAlways,
  causeMessage,
  errorTypeOf,
  mapCauseValues,
  observeExit,
  observeExitStatus,
  observeSpawn,
  sealSpan,
  unveil,
  unveiled,
  veil,
} from "@effected/telemetry";
import type { SpawnExitClass, SpawnInstruments } from "@effected/telemetry";
```

## Core API

- **`sealSpan(self)`** → the same effect type. The span it runs in ends with `Exit.void` in place of a success, and with a failure, a defect or an interruption as it is. The caller keeps the real value. Put it last inside the span.
- **`veil(standIn)(self)`**, inside the span → the span ends with an empty token in place of the value, and with `standIn(value)` in place of each failure and defect. **`unveil(self)`**, outside the span, gives the caller the originals, and **`unveiled(fn)`** does it for a function such as an `Effect.fn`.
- **`mapCauseValues(cause, f)`** → the cause with every failure's error and every defect mapped, each reason keeping its kind and annotations, interruptions untouched. **`catchCauseAlways(self, f)`** is `Effect.catchCause` that a pending interruption cannot skip.
- **`SpawnInstruments`** — `{ count: Metric.Counter<number>, duration: Metric.Histogram<number> }`, yours to declare. **`observeSpawn(instruments, spawn)`** counts a spawn that produced no process as `spawn_failed`. **`observeExit(instruments, handle, start)`** awaits the handle's `exitCode`, and **`observeExitStatus`** its `exitStatus`; each counts the end as `zero`, `nonzero`, `signal` or `cancelled` under `exit_class` and times it from `start`, a `Clock.currentTimeNanos` read before the spawn.
- **`causeMessage(error)`** → `string | undefined`: every distinct message along the `cause` chain, nearest first, joined with a colon and a space. **`errorTypeOf(cause)`** → `string | undefined`: an `error.type` value for a `Cause`, a `_tag` or class name and never a message.

```ts
import { sealSpan, unveiled, veil } from "@effected/telemetry";
import { Effect } from "effect";

// Errors here hold nothing secret: strip the value alone.
export const mint = Effect.fn("Tokens.mint")(function* (subject: string) {
  return yield* Effect.succeed({ subject, token: "secret" });
}, sealSpan);

export const stored = Effect.succeed("secret").pipe(sealSpan, Effect.withSpan("Tokens.read"));

// The error can hold a secret as well: veil both.
export const exchange = unveiled(
  Effect.fn("Tokens.exchange")(function* (code: string) {
    return yield* Effect.fail({ _tag: "Refused", body: code });
  }, veil(() => ({ _tag: "Refused" }))),
);
```

## Traps

- **A seal does not hide a failure.** Where an error can hold a credential, a response body or a child's output, veil. For a span over a command run with [`@effected/commands`](commands.md), use its `OutputVeil`, which knows that package's errors.
- **It covers the span it runs in, and no other.** A span that encloses this one ends with its own value. At a site that opened no span, such as `Effect.fn(body, sealSpan)` with no name, the enclosing span is the one sealed.
- **`Effect.useSpan` hands you a span without making it current**, so `sealSpan` in that callback reaches it only where your code provides it: `self.pipe(sealSpan, Effect.provideService(Tracer.ParentSpan, span))`.
- **A tracer whose spans refuse a replaced `end` is not sealed, and says so.** `sealSpan` replaces the `end` of the tracer's own span object. A span that is frozen, or whose `end` is a read-only property, keeps its method, so the success value reaches that tracer. The first span of each such kind logs one warning annotated `effected.telemetry.span` with the span's name; `veil` the site, or strip exits in the tracer, when you see it.
- **Never use a `veil` without its `unveil`**: the caller would get the empty token. Pair them in one package, from one installed copy.
- **`unveiled` over a generic `Effect.fn` loses the type parameters.** Veil and unveil inside a generic function's body instead. `sealSpan` as the last argument of a generic `Effect.fn` keeps them.
- **An error's fields are the stand-in's to list.** `{ ...error }` copies what you meant to drop.
