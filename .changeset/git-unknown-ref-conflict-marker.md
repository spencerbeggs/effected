---
"@effected/git": minor
---

## Breaking Changes

### `revParse` fails a missing ref with `UnknownRefError`

`Git.revParse` now fails `UnknownRefError` for any name git cannot resolve to exactly one object: a ref that does not exist, a path missing at a ref (`HEAD:no-such-file`) and a peel the object cannot satisfy. It failed a generic `GitCommandError` before.

**Migration:** code that matched `GitCommandError` to detect a missing ref must match `UnknownRefError` instead.

## Features

### `@effected/git/conflict-marker`

A new subpath exports `scanConflictMarkers`, `conflictMarkerKind` and the `ConflictMarkerKind` and `ConflictMarkerLine` types. It scans text for conflict-marker lines by git's own rule and imports nothing, so a script can run it without `effect` installed. `ConflictMarker.scan` now builds on it.

### `GitFixture.layerWith`

`GitFixture.layerWith({ beforeSpawn })` runs a step of the test's own before each git process, outside the transcript's clock, so a test can change the repository between two git calls.

## Maintenance

* The subprocess metric's `exit_class` tag gains `spawn_failed`, counted once for a spawn that produced no process (a missing executable, a permission refusal)
