---
id: "0016"
title: "kit, mcp-kit, memfs, git, files: span redaction, server loggers and sharper test doubles"
kind: adopt
shows: typed
applies:
  "@effected/kit": ">=0.22.0"
  "@effected/mcp-kit": ">=0.23.0"
  "@effected/memfs": ">=0.33.0"
  "@effected/git": ">=0.44.0"
  "@effected/files": ">=0.13.0"
detect: ["Layer\\.provideMerge\\([^)]*Logger", "Effect\\.yieldNow", "startsWith\\(\"GIT_\"\\)", "_tag === \"NotFound\""]
exclude: ["*.md"]
changesets: ["kit-telemetry-redaction", "mcp-kit-tool-replay-cause-argument", "memfs-gate-and-dying", "git-no-filesystem-location-spans", "files-read-file-string-option"]
closes: [1611, 1614, 1617, 1618]
---

This release adds surfaces that replace patterns downstream projects have written by hand. Adopt each one where your code has the old pattern, and check every signature against the installed `.d.ts`:

- **`TelemetryRedaction.layer` (`@effected/kit`)** exports a failed span's error, and a logged cause's error, as its name alone, with no message. Provide it beside your exporter if your traces must not carry error text.
- **`loggers` on the process and MCP telemetry options** (`@effected/kit`, `@effected/mcp-kit`) keeps a server's own loggers beside OTLP export. It replaces a `Layer.provideMerge` of a logger layer over the telemetry layer.
- **`MemoryFileSystem.gate` (`@effected/memfs`)** holds one filesystem call at a latch. Its `peak`, `arrivedWhileHolding`, `calls` and `callsTo(path)` answer concurrency questions with no `Effect.yieldNow` loop and no hand-written slow double. Fork each call with `{ startImmediately: true }`. `calls` counts every call to the member and `callsTo(path)` one path's, so a recorder kept only to count one path's calls can go. `MemoryFileSystem.layerDying` is a filesystem whose every member dies naming itself.
- **`GitFixture.layerIsolated`, `GitFixture.recorder({ members })` and `GitFixture.envOver(base, { strict: true })` (`@effected/git/testing`)** give a real `Git` an isolated environment, a scoped recording double and a whole spawn environment. The strict form drops every inherited `GIT_*` and proxy variable, which replaces a hand-written filter over `process.env`.
- **`AtomicFile.readFileStringOption` (`@effected/files`)** reads a file that may not exist as `Option`. Only `NotFound` becomes `none`. It replaces an `Effect.result` plus a hand-matched `reason._tag === "NotFound"`. Its span is at `Debug`, so it is recorded at core's default level and dropped once an application sets `Tracer.MinimumTraceLevel` to `Info` or above.
