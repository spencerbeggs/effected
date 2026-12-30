---
id: "0082"
title: "yaml: removing the first key or item of a document keeps the comment above it, where the header comment went too"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` with `undefined` as the value removes an entry and the comment above it. For the first key or item of a document that comment is the file's header (a license, a schema pragma, a "do not edit"), and it was lost. It stays now, with every comment block above the first entry and the blank line after it.
- This holds for `modify`, `modifyResult`, `modifyToString` and `modifyToStringResult`, for LF and CRLF files, and for `PnpmWorkspaceFile.write` of `@effected/pnpm`, which edits through them. It holds when the entry was the only one: the text becomes the header and `{}` or `[]`.
- The comment above any other key, a nested first key included, still goes with its entry.
- Remove a workaround that cuts the header off before the edit and puts it back after: the text would carry it twice.
- The rule is that no edit deletes a comment above the first key or item, with a blank line between them or without one: nothing in the text tells a comment about that key from a header. Where such a comment must go, delete it by hand or with `YamlEdit.applyAll`. A sort with `sortKeys` deletes nothing, so there a comment directly above the first key moves with it.
- The search finds each edit. Look at the ones whose value can be `undefined`.
