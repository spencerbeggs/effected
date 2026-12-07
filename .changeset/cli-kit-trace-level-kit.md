---
"@effected/cli-kit": patch
---

## Bug Fixes

* `CliUiTest.live`'s `publish` waits until the view has folded and drawn the event before it waits for quiet, and the harness loads Ink before it returns. On a loaded machine a frame read straight after `publish` could be empty, because the stream, the view's controller and React had not caught up within the quiet window

## Refactoring

* `CliRuntime.main`'s `env.trace.envVar` and `CliLog`'s level spellings now read through `@effected/kit`'s `TraceLevel`, so a CLI and a server of one application give a level variable the same meaning. Spellings, precedence and the one warning are unchanged
