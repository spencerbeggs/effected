---
"@effected/mcp-kit": patch
---

## Bug Fixes

* `ToolReplay` logs a failed lookup or store with the cause as the log call's own cause argument and the tool name as a log annotation, instead of nesting both inside the message, so a `TelemetryRedaction` layer's redaction reaches the cause
