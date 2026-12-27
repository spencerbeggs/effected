---
"@effected/github-actions": minor
---

## Breaking Changes

- `ActionLogger` now prints a log entry's cause after its message, as `message: reason`, at every level, in the step transcript and in `ActionLogger.recording()`'s detail. It used to drop the cause. The reason is joined before the line is escaped or neutralized, so an error's text cannot become a workflow command. A test that asserts an exact line for an entry logged with a cause must add the reason
