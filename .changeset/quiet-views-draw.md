---
"@effected/cli": minor
---

## Breaking Changes

### One report shape for every command

`effected package build`, `effected action build`, `effected action init` and `effected schema build|check|validate` now print one report shape that ends in a verdict line. Anything that read the old human text of these commands must read the new one, or switch to `--format json`: the exit codes and the JSON documents are unchanged.

- Schema report lines changed shape.
- With `--on-drift=warn`, drift is a warning inside the report on stdout, no longer a line on stderr.
- Paths print relative to the working directory.

### `--verbose` on `package build` changes meaning

It no longer measures gzip sizes (they are always measured). It now adds the emitted files, the resolved config, suppressed diagnostics and whole diffs.

## Features

### `--quiet` and `--verbose`

Every build, init and schema command takes `--quiet` and `--verbose`. Passing both exits 64.

### Four settings

The output adapts to where it runs:

- A terminal gets a live frame that follows each pass as it starts and ends.
- Piped output gets the plain report.
- CI gets groups, annotations and the step summary.
- An agent running with `--format json` keeps stdout one JSON document.

### Size deltas

Builds show each group's size against the previous build's, read from the build journal.

Closes #1485.
