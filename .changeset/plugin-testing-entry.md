---
"@effected/plugin": minor
---

## Features

### `@effected/plugin/testing`

A new entry exports `SpanCapture` and `MetricSnapshot`, test helpers that capture spans and read the metric registry. They run on the consumer's own `effect`, since a capturing tracer and a metric registry see only the copy that created them.

## Maintenance

* `effect` moves from `dependencies` to `devDependencies`; it stays an optional peer
