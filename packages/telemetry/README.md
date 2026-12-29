# @effected/telemetry

[![npm](https://img.shields.io/npm/v/@effected%2Ftelemetry?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/telemetry)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)

Telemetry helpers for a library that opens its own spans and declares its own metrics. `SpanSeal.seal` keeps an effect's success value out of the span around it, and `SpanVeil.veil` keeps the error out too. `SpawnMetrics.observeSpawn` and `SpawnMetrics.observeExit` record subprocess metrics on instruments you declare. `CauseMessage.fromUnknown` and `ErrorType.fromCause` read an error without throwing. Nothing here opens a span, names one or wraps `Effect.fn`. It has no `node:` import, so the same code runs on Node, Bun, Deno, browsers and Cloudflare Workers.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on
> stable Effect v4 and still in `0.x` development. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/telemetry

A span ends with the exit of the effect it wraps. A tracer is handed that exit whole, so a function that returns a token hands the token to every tracer that records or serializes exits, whatever attributes you set. Core has no option that ends a span without its value. Reach for this package when you write a library whose callers choose the tracer, and what your functions return is not yours to publish.

## Install

```bash
npm install @effected/telemetry effect
```

```bash
pnpm add @effected/telemetry effect
```

On Node, requires Node.js >=24.11.0. `effect` v4 is the only peer, and there are no runtime dependencies. All `@effected/*` packages are ESM-only.

## Modules

The package is five modules, each a namespace of plain functions: `CauseMessage`, `ErrorType`, `SpanSeal`, `SpanVeil` and `SpawnMetrics`. Import a module by its subpath, as below. The root exports the same five namespaces (`import { SpanSeal } from "@effected/telemetry"`); under esbuild, import the subpath to leave the members you do not use out of your bundle.

## Keep a success value out of a span

```ts
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import { Effect } from "effect";

export const mintToken = Effect.fn("Tokens.mint")(function* (subject: string) {
  yield* Effect.annotateCurrentSpan("tokens.kind", "session");
  return { subject, token: `token for ${subject}` };
}, SpanSeal.seal);

export const readToken = Effect.succeed("a stored token").pipe(SpanSeal.seal, Effect.withSpan("Tokens.read"));
```

Put it last inside the span. The caller receives the real value and the span ends with an empty success. A failure, a defect or an interruption reaches the span as it is. `SpanSeal.seal` changes what the span is ended with and never ends it, so timing, status, attributes and events stay as they were. It covers the span it runs in: a span that encloses this one ends with its own value and needs its own seal.

## Keep the error out too

```ts
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import { Effect, Schema } from "effect";

export class ReplyError extends Schema.TaggedError<ReplyError>()("ReplyError", {
  status: Schema.Number,
  body: Schema.optionalKey(Schema.String),
}) {}

const withoutBody = (error: unknown): unknown =>
  error instanceof ReplyError ? ReplyError.make({ status: error.status }) : error;

export const exchange = SpanVeil.unveiled(
  Effect.fn("Session.exchange")(function* (code: string) {
    if (code === "") return yield* ReplyError.make({ status: 400, body: "the code was empty" });
    return { token: `token for ${code}` };
  }, SpanVeil.veil(withoutBody)),
);
```

`SpanVeil.veil` goes inside the span and `SpanVeil.unveiled` (or `SpanVeil.unveil`, for a piped effect) outside it. The span ends with an empty token in place of the value, and with whatever `withoutBody` returns in place of an error. The caller receives the very objects your code produced. The function is given defects as well as failures, because a failure can arrive as a defect when a finalizer dies beside it. For a span over a command run with `@effected/commands`, use its `OutputVeil`, which already knows that package's errors.

## Count subprocesses

```ts
import * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";
import { Clock, Effect, Metric } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const spawns = {
  count: Metric.counter("myapp.spawn.count", { attributes: { unit: "{process}" }, incremental: true }),
  duration: Metric.histogram("myapp.spawn.duration", {
    attributes: { unit: "s" },
    boundaries: [0.1, 1, 10, 60],
  }),
} satisfies SpawnMetrics.Instruments;

export const exitCodeOf = (command: ChildProcess.Command) =>
  Effect.scoped(
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const start = yield* Clock.currentTimeNanos;
      const handle = yield* SpawnMetrics.observeSpawn(spawns, spawner.spawn(command));
      return yield* SpawnMetrics.observeExit(spawns, handle, start);
    }),
  );
```

`count` is tagged `exit_class`: `zero`, `nonzero`, `signal`, `cancelled` for a wait that was interrupted, and `spawn_failed` for a spawn that produced no process. `duration` holds one sample for each process that ended. `SpawnMetrics.observeExitStatus` does the same over a handle's `exitStatus`.

## Read an error

```ts
import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as ErrorType from "@effected/telemetry/ErrorType";
import { Cause } from "effect";

const failure = new Error("Failed to execute statement", { cause: new Error("SQLITE_BUSY: database is locked") });

export const text = CauseMessage.fromUnknown(failure);
// "Failed to execute statement: SQLITE_BUSY: database is locked"
export const type = ErrorType.fromCause(Cause.fail(failure));
// "Error"
```

`CauseMessage.fromUnknown` joins every distinct message along the `cause` chain, nearest first, and answers `undefined` when there is none. `ErrorType.fromCause` answers a value for the `error.type` attribute: a `_tag` or a class name, never a message, and `undefined` for an interruption. Neither throws, whatever was thrown at you.

## License

[MIT](./LICENSE)
