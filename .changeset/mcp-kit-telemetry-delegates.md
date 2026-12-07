---
"@effected/mcp-kit": patch
---

## Refactoring

* `McpTelemetry.make` now delegates to `@effected/kit`'s carrier-neutral `ProcessTelemetry.make`, with the same contract. Its stderr reports now begin `ProcessTelemetry:` in place of `McpTelemetry:`, and its second-build defect names both helpers
