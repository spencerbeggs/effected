---
"@effected/ai-plugins": minor
---

## Features

### The `upgrade` skill can be delegated

The skill no longer carries the user-only flag, so the model can invoke it and hand the work to a subagent. The session-start briefing now lists only `/effected:bootstrapping-an-action` as a skill the user alone starts.

Consent follows the user's request: `/effected:upgrade` typed by the user, their ask in their own words, or an agent's brief that passes such an ask on. A model that loaded the skill with none of those asks the user first and does nothing until they answer.

## Bug Fixes

* `outdated-direct.mjs` prints a one-line summary on stderr when no outdated dependency qualifies, and exits non-zero with pnpm's own stderr when `pnpm outdated` fails, so a failed check no longer reads as a clean one
* `applicable.mjs` reads the ledger at the catalog plugin's release tag when the upgrade moved the catalog plugin, so an older installed ledger no longer reports 0 entries for a release it predates. When it cannot fetch the tag it fails, or warns when run offline
* `stale-edges.mjs` labels an old kit parent inside a published tool's closure as a tool-closure copy, names the tool, and gives no override advice. A kit parent counts as current only when its version is on the range the installed catalog assigns it

## Documentation

* The `facts` reference describes `graph.watch()` and `FactGraph.nodeId`
* The `github` reference describes `updateIfOpen` and `CheckRunRef.reopened`
* The `lsp` reference describes `LspEdit` and `LspPositionIndex`
* The `files` reference describes `linkLeads` and `AtomicFile.readPrefix`
* The `plugin` reference describes `SpanCapture`'s `onEnd` option, `layerWith` and `timesEnded` on `CapturedSpan`
* The `pnpm-plugin-effected` reference spells the family overrides with their `:prod` scope
* The effect-testing memfs page notes that a mutation which swaps `open` for `readFile` dodges a staged interleave, so a test asserts `ran`

Closes #1754, #1755, #1756 and #1757.
