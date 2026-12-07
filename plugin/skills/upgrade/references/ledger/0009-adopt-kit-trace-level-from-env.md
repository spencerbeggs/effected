---
id: "0009"
title: "kit: TraceLevel.layerFromEnv reads the trace level from an environment variable for any entry point"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.21.0"
  "@effected/cli-kit": ">=0.39.1"
detect: ["MinimumTraceLevel"]
exclude: ["*.md", "**/__test__/**"]
changesets: ["kit-process-telemetry-trace-level", "cli-kit-trace-level-kit"]
---

Where an MCP server, a Language Server or an action parses a trace-level variable by hand and provides `Tracer.MinimumTraceLevel` from it, provide `TraceLevel.layerFromEnv("<VAR>")` from `@effected/kit` instead. It accepts the spellings `CliRuntime.main`'s `env.trace.envVar` accepts (`all`, `trace`, `debug`, `info`, `warn` or `warning`, `error`, `fatal`, `none`, any case), leaves the ambient level when the variable is unset or empty, and ignores any other value with one warning on stderr. `CliRuntime.main` now reads `env.trace.envVar` through the same module, so give every entry point of one application the same variable.

Leave a fixed `Layer.succeed(Tracer.MinimumTraceLevel, …)` alone: it reads no variable. Check the installed `.d.ts` for the exact shape.
