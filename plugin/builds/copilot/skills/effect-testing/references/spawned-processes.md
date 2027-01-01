# Testing a spawned bin: its environment, its telemetry and what it loaded

An end-to-end test starts the real bin, a CLI, an MCP server or a language server, as a child process and reads what
it did from outside. Three things go wrong there that an in-process test never meets: the child inherits the
developer's environment, its telemetry leaves through a socket the test does not own, and "this module was never
loaded" cannot be seen from the test process.

## Keep the child's environment hermetic

**Build the child's `env` from nothing: `PATH` plus what the test names.** Never spread `process.env` into it. A
developer who exports `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_EXPORTER` or `OTEL_SDK_DISABLED` in their shell
otherwise points the child at their own collector, switches its exporter on in a test that expects none, or off in
one that expects it. The test then passes on one machine and fails on the next, and CI, which sets none of them, sees
a third behaviour.

```ts
import { ChildProcess } from "effect/process";

const command = (env: Readonly<Record<string, string>>) =>
  ChildProcess.make(process.execPath, [BIN, "--stdio"], { env: { PATH: process.env.PATH ?? "", ...env } });
```

- **A packed-install test spawns a package manager, which needs more than `PATH`.** It reads `HOME` for its store and
  config. Point `HOME` at a temporary directory the test owns, so the developer's `.npmrc` stays out too. When you
  must start from the inherited environment, copy it and delete every key that starts with `OTEL_`, then set the ones
  the case needs:

  ```ts
  const hermetic = (extra: Readonly<Record<string, string>>): Record<string, string> => {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !key.startsWith("OTEL_")) env[key] = value;
    }
    return { ...env, ...extra };
  };
  ```

- **`ChildProcess.make`'s `env` replaces the inherited environment unless `extendEnv: true` is set.** With
  `extendEnv: true` the child inherits everything, and a key set to `undefined` in `env` is removed, so name every
  `OTEL_*` key you clear that way. A helper that merges `process.env` first brings the leak back as surely.
- **Prove the variable reached the child.** A case that expects no export sets none, and a sibling case sets
  `OTEL_EXPORTER_OTLP_ENDPOINT` and does see an export. Without that sibling, a child that never reads the variable
  passes both.

## Read a child's telemetry with `OtlpCollector`

A child exports over OTLP/HTTP, so the in-process `SpanCapture` never sees its spans. Point it at
`OtlpCollector` from `@effected/plugin/testing`: a real collector on a loopback port that answers the OTLP JSON
trace and log endpoints and keeps what arrives. Do not hand-roll an HTTP server for this.

```ts
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { OtlpCollector } from "@effected/plugin/testing";
import { Effect, Layer } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

it.live("the bin exports its command span under the run span", () =>
  Effect.gen(function* () {
    const collector = yield* OtlpCollector.make;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make(process.execPath, [BIN, "build"], {
        env: {
          PATH: process.env.PATH ?? "",
          OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint,
          OTEL_TRACES_EXPORTER: "otlp",
          OTEL_LOGS_EXPORTER: "otlp",
        },
      }),
    );
    assert.strictEqual(yield* child.exitCode, 0);
    const spans = yield* collector.spansUntil((spans) => spans.some((span) => span.name === "cli.build"), {
      timeout: "5 seconds",
    });
    const build = spans.find((span) => span.name === "cli.build");
    if (build === undefined) return assert.fail("no cli.build span");
    assert.include(OtlpCollector.ancestorNames(spans, build), "cli.run");
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeHttpServer.layerTest, NodeServices.layer))),
);
```

- **The collector serves on the `HttpServer` you provide.** `NodeHttpServer.layerTest` listens on `127.0.0.1` on a
  port the system picks, and its `HttpClient` already points at the server, for a test that posts to it directly.
  Give each collector its own server: it holds the server's one handler.
- **Merge `NodeServices.layer` in to spawn the child.** `layerTest` exposes `FileSystem` and `Path` but not
  `ChildProcessSpawner`. The merge builds nothing twice: `layerTest` is built over the same `NodeServices.layer`, and
  layers are memoised by reference. A test that only posts to the collector needs `layerTest` alone.
- **Wait for the export; never sleep.** An exporter batches, so a span ends long before it is posted: at the export
  interval, at a flush, or when the telemetry layer is released at exit. `spansUntil` and `logsUntil` check their
  predicate at once and again on every request that arrives, and fail `OtlpCollectorTimeout` naming what did arrive.
  Their timeout is real time, so the test runs under `it.live`.
- **`spans` and `logs` read what arrived so far**, with every attribute flattened to its plain value: `name`,
  `spanId`, `parentSpanId`, `status`, `attributes` and `events` for a span, and `body`, `severityText` and
  `attributes` for a log record. `OtlpCollector.ancestors(spans, span, { until })` walks `parentSpanId` by id, as
  `SpanCapture.ancestors` does in process.
- **For an unreachable collector, provide `OtlpCollector.layerServer(NodeHttpServer.layerTest)`.** It provides all
  that `layerTest` does, so `make` and `with` work under it unchanged, and `OtlpCollector.refusingEndpoint()` then
  builds a server from the same layer and closes it, answering a URL whose connection is refused. Assert that the
  export failed, never which error code: the port is free again.
- **A body that is not JSON is answered `400` and kept nowhere.** Core's exporter speaks JSON. A gzip body is
  decompressed first.
- **To show a flush, stop interval exports.** A span that arrives proves the flush shipped it only when nothing else
  could have: set the child's export interval past the test's length, and keep a control case that kills the child
  with `SIGKILL` after the same work and collects nothing.

## Choose the moment of a crash, a signal or an exit

- **`McpProcess` and `LspProcess` instances expose `pid` and `kill(signal)`.** `kill` sends `SIGTERM` by default and waits for
  the exit, so a "flushes on `SIGTERM`" test needs no preload that writes a pid file. For a signal the child does not
  end on, call `process.kill(server.pid, signal)` from the test. `exitCode` fails for a process the signal itself
  ended, because it has no exit code; a server that handles the signal and exits has one.
- **A crash guard's injected crash at `"signal"` fires on `SIGUSR2`.** `ProcessGuard.parseInjectCrash("signal:unhandledRejection")`
  (or `McpGuard`'s) arms it. The test makes the request whose span it wants ended, then sends `SIGUSR2`, so the crash
  lands after that span and a policy that exits runs the guard's `beforeExit` flush end to end. `"connected"` fires
  on a timer right after the server starts serving, before any request: use it for the policy, never for a flush.
- **`connected` on an `LspProcess` is `true` once the server has answered `initialize`**, the first moment a client can see it
  serving. `handshake()` sends `initialize` and `initialized` for you.
- **`McpProcess.transcript` is everything the child wrote**, stdout and stderr, once both have ended. A "stdout stays
  JSON-RPC" test splits its `stdout` on newlines and checks every non-empty line, the ones a reader already consumed
  included.

## Prove a module was, or was not, loaded

"Telemetry is never imported without an endpoint" cannot be read from silence: a child that crashed early also
loaded nothing. Start the child with a load hook that records every module it resolves, and read the record.

```js
// record-loads.mjs: started with `node --import ./record-loads.mjs bin.js`; RECORD_LOG names the file to append to.
import { appendFileSync } from "node:fs";
import { registerHooks } from "node:module";

const log = process.env.RECORD_LOG;
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (log !== undefined) appendFileSync(log, `${resolved.url}\n`);
    return resolved;
  },
});
```

- **Run the positive control in the same file.** One case loads the module on purpose, such as with the endpoint set,
  and the record must name it. A recorder that saw nothing passes every negative case.
- **Assert the bin itself was recorded** before you read an absence as meaningful: the child got far enough to load
  the module it would have imported.
- **Match a path segment, not a bare name.** `/telemetry.js` also matches `/not-telemetry.js`. Anchor on the directory
  and the file name, and assert on the built file's URL, not the source path.
- **The hook runs in the child, so give it the log path through the child's environment**, which the hermetic rule
  above already builds by hand.
