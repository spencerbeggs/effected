---
id: "0068"
title: "@effected/toml: TomlFormat.insertTable adds a new [table] as one edit, keeping every comment and byte of the file"
kind: adopt
shows: none
applies:
  "@effected/toml": ">=0.21.0"
detect: ["TomlFormat\\.modify", "Toml\\.stringify", "TomlDocument\\.parse"]
changesets: ["toml-tables-insert"]
---

`TomlFormat.insertTable(text, path, entries, options?)` returns one zero-length `TomlEdit` that adds a `[path]` table holding `entries` to a hand-edited TOML file, without reformatting anything else. `insertTableToString` applies it, and `insertTableResult` / `insertTableToStringResult` are the synchronous `Result` forms. Find code that appended `"\n[section]\n..."` text to a file, re-stringified a whole parsed document to add one section (losing its comments), or worked around `modify` for a table that does not exist yet, and replace it.

- `entries` is a plain object rendered like `Toml.stringify`: nested plain objects become `[path.sub]` sections, arrays of plain objects `[[path.sub]]`. Missing parent tables are fine.
- The table goes after the last section of the deepest existing group it belongs to (`[server.tls]` after `[server]` and the tables under it), after the comment lines attached to that section's end, with one blank line each side; with no group, at the end of the file. `TomlInsertTableOptions { after, newline }` overrides the anchor (`after: ["a", "b"]` puts it after `[a.b]` and its descendants) and the newline.
- A refusal is a `TomlModificationError` whose `diagnostic.code` says why: `TableRedefined` (it exists; use `modify` to change it), `ArrayOfTablesConflict`, `DuplicateKey`, `DottedKeyConflict`, `InlineTableExtended`, `NestingDepthExceeded`, or a stringify code. Match on the code instead of pre-checking the parsed value yourself.
- The output is reparsed before it is returned, so a success needs no second parse to prove it.

Check the signatures and the option fields against the installed `.d.ts`.
