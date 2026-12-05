---
"@effected/ai-plugins": patch
---

## Documentation

* The `effect-testing` skill gains four notes, among them that `McpServer` replaces a resource by URI so `resources/list` cannot prove a single registration, and that the argument to `Semaphore.withPermits` is built before the permit is taken
* The package references for `git`, `files`, `kit`, `mcp-kit`, `walker` and `commands` describe the new APIs
* The `upgrade` skill's ledger gains entries 0032 to 0043 for the breaking and behaviour changes in `git`, `mcp-kit`, `github` and `walker`, and for the new surfaces in `git`, `files`, `kit` and `commands` worth adopting, `Git.checkoutExpecting` among them

Closes #1568. Part of #1561 and #1578.
