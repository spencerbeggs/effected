---
"@effected/kit": minor
---

## Breaking Changes

`ErrorText.describe` and `ErrorText.of` render more shapes, so text that callers matched on changes:

* A `Cause` renders by its reasons
* An `Exit` renders like its `Cause`; a success renders as `succeeded` or `succeeded: <value>`
* A tagged error with no message renders as its `_tag`

`@effected/cli-kit`'s `Fmt.describe` and `Fmt.errorText` delegate to it, so their output changes the same way.
