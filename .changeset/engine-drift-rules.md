---
"@effected/engine": minor
---

## Breaking Changes

### The run report carries rules and an action

`SchemaReport.published` and `SchemaReport.policy` are removed. Each schema now reports `rules`, the resolved `ChangeRules` it was held to, and `action`: `write`, `bump` or `refuse`. `verdict` is `drift` exactly when `action` is not `write`. `nextVersion` is set for a `bump`, and still for any contract change on a pinned version.

`RunReport.policy` is replaced by `override`, a `RunOverride` (`{ drift?, allow? }`) that is present only when a flag replaced the rules. In `RunReport.Json` this is `drift: { onDrift, override? }`, which replaces `drift: { onDrift, policy? }`.

`RunOptions.policy` is replaced by `override`. `SchemaRunInput.drift` takes a preset (`open`, `semantic` or `strict`). The new `allow` names the kinds of change that write whatever the rules say. `force` means `drift: "open"`. `ConflictingFlagsError` now means `force` beside a `drift` other than `open`. `SchemaChecked` gains `action`.

The human report labels each schema `[rules semantic]`, with a preset's name or the rules spelled out. A drift line says what the rules call for: `DRIFT contract at 1.2, needs a version bump → suggest 1.3`, or `DRIFT contract, refused by its rules`. The step summary's `published` column is now `rules`.

## Features

`Report.rulesLabel(rules)` renders rules as a short label. The config loader checks each target's `changes` rules in a forged config.
