---
"@effected/cli-kit": patch
---

## Refactoring

* The `error.type` computation behind a run's trace attribute moved to an internal file shared byte for byte with `@effected/lsp`; the recorded value does not change
