---
"@effected/plugin": minor
---

## Features

- `SpanCapture.runForked` in `@effected/plugin/testing` runs an effect on its own fiber and gives `onEnd` an `interrupt()`, so a test can interrupt the effect as a chosen span ends
