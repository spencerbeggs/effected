---
"@effected/ai-plugins": patch
---

## Documentation

* The `telemetry` skill teaches `TelemetryRedaction.layer` for exporting a failed span's and a logged cause's error as its name alone, and states that the kit records no filesystem location in span attributes
* The `telemetry` skill covers the CLI run span `effected.cli_kit.CliRuntime.main` and its `error.type`, loading an exporter only when an endpoint is set through `CliRuntime.main`'s effect form, the `loggers` option of `ProcessTelemetry` and `McpTelemetry`, and that `Otlp.layerFromConfig` dies on a malformed `OTEL_*` value, with the `Layer.catchCause` fallback for a CLI and a server
* The `effect-testing` skill covers the isolated real-git fixture, the recording `Git.layerTest`, the scoped `GitFixture.recorder({ members })`, `GitFixture.envOver` with `strict`, `MemoryFileSystem.gate` with its `calls`, `peak` and `arrivedWhileHolding` record, `MemoryFileSystem.layerDying`, and `SourceBoundary` import allowlists, forms and folded relative specifiers
* The package references, span indexes and construct tables for `kit`, `git`, `memfs`, `npm`, `templates`, `files`, `config-file` and `workspaces` match the new APIs and the removed span attributes
* The `effect` skill explains how to ask whether a fiber has finished (`fiber.pollUnsafe()`, `Fiber.await`, `Fiber.join`), that `Context.getOption` answers a `Context.Reference`'s default when the key is absent, so it cannot tell provided from defaulted, that a run of `yield*` steps is preemptible under the scheduler's op budget so only one `Effect.sync` body is atomic, and that `Option.fromNullishOr` exists where `Option.fromNullable` does not
* The `effect-testing` skill names the package that ships `SpanCapture` as a devDependency of any package whose tests import it, and records the house style of one `Effect.provideService` on the whole test body
* The `effect-cli-and-mcp` skill notes that the first turbo run after linking an unreleased build through a `file:` override must be forced
* The `upgrade` skill's ledger adds five entries: the removed filesystem-location span attributes in `git`, `npm`, `templates` and `config-file`; the `EncryptedCodec` security fix; the `SourceBoundary` rule changes; the `CliRuntime.main` root span; and the new redaction, logger and test-double surfaces to adopt
