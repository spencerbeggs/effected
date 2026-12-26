---
"@effected/changesets": minor
---

## Breaking Changes

`ReleaseContext` has a new required field, `manager`, holding `"changesets"` or `"pnpm"`. Code that constructs a `ReleaseContext` itself must now supply it. Code that only reads a context is unaffected.

**Migration:** pass `manager` with the value `ReleaseManager.detect` answers for the context's `root`.

## Features

- A release context now says which tool's rules its plan follows, so you no longer need to detect the release manager a second time
