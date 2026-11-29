---
id: "0043"
title: "@effected/changesets: ChangesetFile.render and write produce a changeset file, and parseResult replaces parseSync"
kind: adopt
shows: none
applies:
  "@effected/changesets": ">=0.11.0"
detect: ["renderFloorChangeset", "\\.changeset/", "ChangesetFile\\.parseSync"]
closes: ["#1463"]
changesets: ["tidy-files-render"]
---

`ChangesetFile.renderResult` (synchronous), `render` and `write(dir, name, changeset)` turn releases and a summary into the file `@changesets/write` writes, and refuse a render that would not parse back as given (`ChangesetRenderError`). Find code that hand-builds changeset frontmatter and writes the file, and replace it; a floor-style file renders byte-identically.

- `ChangesetFile.parseSync` is deprecated: call `ChangesetFile.parseResult`, which answers the same. The alias is removed in a later minor.
- There is no `RaisedRelease` type to import: a raised release is a `BreakingFloor`, or a `Pick` of its `name`, `required` and `causes`.

Check the shapes against the installed `.d.ts`.
