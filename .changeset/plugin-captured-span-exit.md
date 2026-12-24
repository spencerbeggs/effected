---
"@effected/plugin": minor
---

## Breaking Changes

### `CapturedSpan.exit` is required

`CapturedSpan`, from `@effected/plugin/testing`, has the required field `exit`.

**Migration:** code that builds a `CapturedSpan` by hand must add it, `Option.none()` for a span that has not ended.

## Features

- A captured span's `exit` is the `Exit` it ended with, the same object an exporter is given, so a test can prove that a secret is in neither the span's success value nor its cause. It is `Option.none()` while the span is open, as it is inside `onEnd`
