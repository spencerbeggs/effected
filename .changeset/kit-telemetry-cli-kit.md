---
"@effected/cli-kit": minor
---

## Features

### `CliRuntime.main` takes a `telemetry` layer

`MainOptions` has a new optional `telemetry` field: the application's tracer and any exporter behind it, such as an `Otlp` layer from `effect/observability` or an `@effect/opentelemetry` SDK layer. It is the one place a program on `main` installs its tracer; the kit's libraries emit spans through the ambient tracer and pick no exporter.

* The layer is built once per run over `platform`, before the program, and shares the platform's single build
* It is released after the program has finished and its failure has been reported, so the exporter's final flush runs before the process ends and every span the program opened has ended
* A failure building it is reported as a program failure is, through the same rendering and exit codes, and the program does not run
* A failure releasing it is logged at `Debug` and never changes the run's output or exit code
* A telemetry layer that adds a logger must merge with the CLI's own (`Logger.layer(loggers, { mergeWithExisting: true })`)

### `CliEnv` takes a `trace` level

`CliEnv` has a new optional `trace: { level?, envVar? }`. When set, `main` provides the level to the program as core's `Tracer.MinimumTraceLevel`, so spans below it (the kit's `Debug` detail spans, for example) are unsampled. `envVar` names an environment variable that sets the level at run time with the same spellings as `log.envVar`; `level` beats it. With neither set, the ambient level stays in force.
