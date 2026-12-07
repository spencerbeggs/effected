---
id: "0010"
title: "mcp-kit: McpTelemetry's stderr reports now begin ProcessTelemetry:"
kind: behaviour
shows: behavioural
applies:
  "@effected/mcp-kit": ">=0.22.0"
detect: ["McpTelemetry: (flushing|releasing|this helper)"]
changesets: ["mcp-kit-telemetry-delegates"]
---

`McpTelemetry.make` now delegates to `@effected/kit`'s `ProcessTelemetry.make`, with the same contract. Two things a test can see changed:

- Its stderr reports read `ProcessTelemetry: flushing telemetry before exit failed` and `ProcessTelemetry: releasing the telemetry layer failed`, where they began `McpTelemetry:`.
- The defect from a second build of its layer begins `ProcessTelemetry:`. It still contains `McpTelemetry.make`, so an assertion on that name keeps passing.

Update any test that matches the old prefix.
