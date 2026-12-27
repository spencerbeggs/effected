---
"@effected/github-commands": patch
---

## Refactoring

- `CommandNeutralizer` takes its control-character table and JSON escape from `TerminalText` in `@effected/source`, with no change in behaviour
