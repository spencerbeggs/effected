---
"@effected/ai-plugins": patch
---

## Documentation

- The `effect-v4-mcp` skill explains when a write tool needs `ToolReplay` and when a write that is idempotent by construction does not, and that a non-destructive write tool must set `Tool.Destructive` to `false`. Its references cite source symbols instead of line numbers.
- The `upgrade` skill verifies the Effect source re-pin by commit SHA, since a tag name check can report a sibling package's tag for a correct pin.
- The upgrade ledger's confined-write entry now says to keep a re-check that does more than confinement.
- The construct index covers `DurationWords`, `LspEdit`, `LspPositionIndex` and the new `AtomicFile` capabilities.
