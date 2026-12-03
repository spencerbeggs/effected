---
"@effected/ai-plugins": minor
---

## Features

* The `effect` skill gains a `language-service` page: running `types:check` as `effect-tsgo tsc --noEmit` on the kit's catalog (and checking the compiler pair against it), the kit's rule profile, silencing a finding, and pointing Claude Code's language server at `effect-tsgo tsc --lsp --stdio` (#1484).
* The `effected-tool` workspace-wiring page's `types:check` script is now `effect-tsgo tsc --noEmit`.
* The `effected-packages` plugin reference names `@effect/tsgo` as a required peer of `@effected/plugin`.
* The `upgrade` ledger gains entry 0019, which tells a consumer to extend the rule profile, switch its typecheck to `effect-tsgo`, and pass kit options as `XOptions.make({...})`.
