---
"@effected/s3": patch
---

## Refactoring

* S3 requests now record their telemetry through the shared `@effected/http` helpers. Span names, attributes and metrics are unchanged
