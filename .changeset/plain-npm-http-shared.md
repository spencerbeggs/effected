---
"@effected/npm": patch
---

## Refactoring

* Registry and tarball requests now record their telemetry through the shared `@effected/http` helpers. Span names, attributes and metrics are unchanged
