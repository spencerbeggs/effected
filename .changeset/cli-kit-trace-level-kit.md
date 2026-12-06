---
"@effected/cli-kit": patch
---

## Refactoring

* `CliRuntime.main`'s `env.trace.envVar` and `CliLog`'s level spellings now read through `@effected/kit`'s `TraceLevel`, so a CLI and a server of one application give a level variable the same meaning. Spellings, precedence and the one warning are unchanged
