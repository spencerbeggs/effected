---
"@effected/http": patch
---

## Documentation

* `HttpTracing.withoutPropagation` says that a `retry` inside the client it wraps repeats the finished request, and does not run the request's own effect again
* `ResponseBody.readLimited` says that a `"declared"` refusal leaves the response open, and how to end it
