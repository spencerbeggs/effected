---
"@effected/engine": patch
---

## Bug Fixes

- When `StepSummary.append` cannot update `GITHUB_STEP_SUMMARY`, the warning now carries the error in the log entry's cause instead of its message, so an application's cause redactor applies to it
- The warning for a build journal that cannot be used is now a fixed string naming `.cache/effected/build.jsonl`, with the failure in the log entry's cause. It no longer holds the workspace's absolute path or the error's text
