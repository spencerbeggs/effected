---
"@effected/changesets": minor
---

## Breaking Changes

- `VersioningError.reason` has two new values: `epicCycle`, for epics that lead each other in a circle (with the new field `cycle`), and `prereleaseOverflow`, for a lane whose prerelease number cannot go higher (with the new field `lane`). A `switch` that covers every reason must handle them, and `VersioningErrorCode` has their two codes

## Bug Fixes

- `ReleasePlan` plans a pnpm workspace as pnpm 12.30.1 does. Epics inside epics settle whatever order they are declared in, a fixed group is recomputed together with the groups it is connected to, and prerelease numbers above 2^53 stay exact
- A private package listed in `publishedPrivatePackages` is looked up in the registry like a public one, so its first release is planned as a first release
