---
"@effected/ai-plugins": patch
---

## Documentation

- The telemetry guidance lists the credential requests that record no HTTP client span, and no longer lists `ResponseBody` reads among the spans that hold data
- The `npm`, `github`, `crypto` and `http` references and the publish pipeline page describe the credential-safe error and span behaviour, including `PublishError.messageWithOutput()`
