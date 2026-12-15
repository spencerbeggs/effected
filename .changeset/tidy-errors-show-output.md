---
"@effected/kit": minor
---

## Features

* `ErrorText.withOutput` renders a failure as text with the output its error chose to keep off `message`: the value's own `messageWithOutput()` when it offers one (`GitCommandError`, `SigningFailedError`, `CommandFailedError`, `LspTestFailure`), otherwise `ErrorText.describe`. It reads the method by shape, so the kit names none of those classes, and an `Effect` `Cause` or `Exit` is read failure by failure. The output is not sanitised: show it only where the caller chose to put it

## Documentation

* `ProcessGuard`'s `"signal"` crash-injection TSDoc says the listener is installed before `load` is called, so a test needs only to send the signal after its handshake
