---
"@effected/bundler": minor
---

## Breaking Changes

### `BuildJournal.pathAt` is removed

The public static `BuildJournal.pathAt` is gone.

**Migration:** join the workspace root with `.cache/effected/build.jsonl` yourself, or use `BuildJournal.layerAt(root)` or the new `BuildJournal.layerReadAt(root)` instead of asking for the path.

## Features

### `BuildJournal.layerReadAt`

`BuildJournal.layerReadAt(root)` is the layer of a reader that must write nothing: it creates neither the journal file nor its directory. With no journal there, `previous` answers none, and `record` and `recordAction` fail `JournalNotFound`.
