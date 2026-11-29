---
id: "0038"
title: "@effected/changesets: the changeset reader and lint give @changesets/parse 1.1.0's verdicts, and changesets carry their _ metadata"
kind: behaviour
shows: behavioural
applies:
  "@effected/changesets": ">=0.10.0"
detect: ["ChangesetFile", "ChangesetLint", "PendingChangesets"]
changesets: ["changesets-3-1-parity", "breaking-floor-effected-changesets"]
---

The reader (`ChangesetFile`) and the `ChangesetLint` defaults now agree with `@changesets/parse` 1.1.0, the parser behind the changesets 3.1.0 CLI. Check every place that relies on the old verdicts:

- **Newly refused:** a frontmatter block that is a scalar (`false`, `0`, `''`, a bare word), a package name longer than 214 characters, and a `_` key that is not a mapping.
- **Newly accepted:** fences that do not open on line 1 (leading whitespace or text before the block), and a whitespace package name such as `" "`.
- **Metadata:** a `_:` mapping in the frontmatter is no longer a package. It arrives as `metadata` (a `ChangesetMetadata` record) on `ParsedChangeset`, `PendingChangeset` and the changelog's `NewChangeset`, and reaches `getReleaseLine` and `getDependencyReleaseLine`. `changelog-github` 2.0 reads its `pr`, `author` and `commit` overrides from it.
- **Config:** `ChangesetConfig` reads `stagedPublishing`, default `false`.

A test that pinned a lint finding for one of these inputs, or fed a fixture with fences after other text and expected a refusal, now sees the new verdict. Check the shapes against the installed `.d.ts`.
