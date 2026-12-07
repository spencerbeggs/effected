---
"@effected/ai-plugins": patch
---

## Documentation

* The `telemetry` skill teaches `TelemetryRedaction.layer` for exporting a failed span's and a logged cause's error as its name alone, and states that the kit records no filesystem location in span attributes
* The `effect-testing` skill covers the isolated real-git fixture, the recording `Git.layerTest`, `MemoryFileSystem.gate` and `MemoryFileSystem.layerDying`
* The package references, span indexes and construct tables for `kit`, `git`, `memfs`, `npm` and `templates` match the new APIs and the removed span attributes
