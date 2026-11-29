---
"@effected/changesets": minor
---

## Breaking Changes

The changeset reader and the `ChangesetLint` defaults now give the same verdicts as `@changesets/parse` 1.1.0, the parser the changesets 3.1.0 CLI uses. Both read through one frontmatter reader, so they can no longer disagree.

- A frontmatter block that is a scalar (`false`, `0`, `''`, a bare word) is refused. An empty or `null` block still reads as no releases.
- A package name may be any string of 1 to 214 characters, so a whitespace name such as `" "` is accepted and a longer name is refused.
- The fences no longer have to open on line 1: leading whitespace and text before the block are accepted, as the parser accepts them.
- A `_` key that is not a mapping is refused.

## Features

- Changesets carry their `_` frontmatter metadata. `ParsedChangeset`, `PendingChangeset` and the changelog's `NewChangeset` gain an optional `metadata` record, described by the new `ChangesetMetadata` schema. It reaches the release plan and both changelog functions, as it does in changesets 3.1.0.
- `ChangesetConfig` reads `stagedPublishing` (default `false`). A `format` of `"biome"` is accepted and kept on `extra`, since the package formats nothing.

## Bug Fixes

- Reading a changeset's fences is linear. The parser's own fence regular expression backtracks quadratically on an unclosed `---`, and the lint had used it.
