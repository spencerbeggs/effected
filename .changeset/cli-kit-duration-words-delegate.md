---
"@effected/cli-kit": patch
---

## Refactoring

`Fmt.durationWords` is now `@effected/kit`'s `DurationWords.format`. Its output and options are unchanged; the `RangeError` for a malformed option now starts with `DurationWords.format:` instead of `Fmt.durationWords:`.
