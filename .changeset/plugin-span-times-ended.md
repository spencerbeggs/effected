---
"@effected/plugin": minor
---

## Features

* `SpanCapture` from `@effected/plugin/testing` reports `timesEnded` on every captured span, so a test can assert that a span ended by hand ends exactly once. A `CapturedSpan` a test builds itself needs the field too
