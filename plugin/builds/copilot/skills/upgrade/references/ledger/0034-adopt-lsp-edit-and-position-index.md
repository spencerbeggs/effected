---
id: "0034"
title: "@effected/lsp: LspEdit builds a minimal TextEdit from before and after text, and LspPositionIndex converts offsets and positions"
kind: adopt
shows: none
applies:
  "@effected/lsp": ">=0.10.0"
detect: ["replacementEdit", "positionAt|offsetAt"]
closes: ["#1458"]
changesets: ["lsp-edit-and-position-index"]
---

- **Edits.** `LspEdit.replacement(before, after, { encoding? })` returns `Option<LspTextEdit>`: one minimal edit covering the first to the last differing code unit, never splitting a surrogate pair or a `\r\n` at either end, never covering a BOM both texts share, and `Option.none()` for identical texts. `LspEdit.workspace(uri, version, edits)` wraps edits in an LSP 3.17 `WorkspaceEdit` with one versioned `documentChanges` entry. Find a hand-rolled replacement-edit helper (a common-prefix and common-suffix scan) in a language server's quick fixes and replace it; a common shape scans the suffix before backing the prefix off a split pair, which is correct but wider than needed.
- **Positions.** `LspPositionIndex.make(text, encoding?)` scans once and answers `positionAt(offset)` and `offsetAt(position)` in `utf-16` (the default), `utf-8` or `utf-32`, in O(log n) per lookup. Out-of-range input clamps as the LSP specification says, and a position inside a code point or a `\r\n` snaps to a boundary. Replace per-call offset conversions that rescan the text, and pass the encoding the client negotiated.
- The wire types are plain interfaces whose arrays assign to `vscode-languageserver-types`. Check them against the installed `.d.ts`.
