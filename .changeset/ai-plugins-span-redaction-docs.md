---
"@effected/ai-plugins": patch
---

## Documentation

* The `telemetry` skill teaches `TelemetryRedaction.layer` for exporting a failed span's and a logged cause's error as its name alone, and states that the kit records no filesystem location in span attributes
* The `effect-testing` skill covers the isolated real-git fixture, the recording `Git.layerTest`, `MemoryFileSystem.gate` and `MemoryFileSystem.layerDying`
* The package references, span indexes and construct tables for `kit`, `git`, `memfs`, `npm` and `templates` match the new APIs and the removed span attributes
* The `effect` skill explains how to ask whether a fiber has finished (`fiber.pollUnsafe()`, `Fiber.await`, `Fiber.join`), and that `Context.getOption` answers a `Context.Reference`'s default when the key is absent, so it cannot tell provided from defaulted
