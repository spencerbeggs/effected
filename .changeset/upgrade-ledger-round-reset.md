---
"@effected/ai-plugins": patch
---

## Documentation

* The `upgrade` skill's ledger starts a new round: the previous round's entries stay readable at the `@effected/ai-plugins@0.64.0` tag, and `applicable.mjs` fetches them for any repository below the new baseline
* The `upgrade` skill's standing traps name the case where every Vitest suite fails to start with `reading 'config'` because the worktree sits inside the main checkout and two copies of `vitest` load
