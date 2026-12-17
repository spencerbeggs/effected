---
"@effected/ai-plugins": minor
---

## Features

* The `upgrade` skill's ledger gains entries 0120 (`Workflow.intoResult` captures a scope-close defect), 0121 (`HttpRouter.toWebHandler` and `HttpEffect.toWebHandlerLayer` return a `ready` member, so a hand-built fake of the result needs it) 0122 (adopting the locate options on `Git.stamp`), 0123 (`ManifestPathError` joins the action-build error unions), 0124 (`@effected/git/commit` in place of commitlint) and 0125 (`OtlpCollector.layerServer` with the no-argument `OtlpCollector.refusingEndpoint()`, and the typed `OtlpExportedSpan.raw`)
* Ledger entry 0114 (adopting `McpProcess.connected`) now detects only the code it applies to
* The `upgrade` skill's traps page gains a row for the "two copies of `vitest`" failure in a nested worktree, and `outdated-direct.mjs` marks a major bump with `[major]` in its output

## Documentation

* The `effect-testing` skill's mutation-testing page warns that `yield* check(x) || true` parses as `yield* (check(x) || true)`, so the mutant is the original code and its green run proves nothing
* The `effect` skill's house-style page records that a control-character neutralizer is a code-point loop, not a regular expression
* The `action-engineer`, `effect-developer` and `effect-reviewer` agents tell an agent to run `biome_check` over the paths it changed, instead of a repo-wide script that rewrites other agents' work
