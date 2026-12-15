---
"@effected/cli-kit": minor
---

## Features

* `Fmt.withOutput` is `@effected/kit`'s `ErrorText.withOutput`: a failure as text with the output its error keeps off `message` (`messageWithOutput()`), otherwise `Fmt.describe`

## Refactoring

* The `error.type` computation behind a run's trace attribute moved to an internal file shared byte for byte with `@effected/lsp`; the recorded value does not change
