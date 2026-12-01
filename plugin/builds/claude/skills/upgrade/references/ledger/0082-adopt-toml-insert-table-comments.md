---
id: "0082"
title: "@effected/toml: TomlInsertTableOptions.comments chooses which table a comment run touching the next header belongs to"
kind: adopt
shows: none
applies:
  "@effected/toml": ">=0.22.0"
detect: ["insertTable"]
changesets: ["toml-lone-surrogate-comments"]
---

`TomlFormat.insertTable` and its `ToString` and `Result` forms take `comments: "next" | "anchor"`. It decides one case: a run of comment lines directly under the anchor table's last line that runs straight into the next header, with no blank line either side. `"next"`, the default and the old behaviour, reads it as the next table's leading comment, so the new table goes above it. `"anchor"` reads it as the anchor table's trailing comment, so the new table goes after it. A run ended by a blank line or the end of the file belongs to the anchor under both.

Find code that post-processed `insertTable`'s output, or inserted a blank line into the file first, to move a trailing comment back under its table, and pass `comments: "anchor"` instead.

Check the option against the installed `.d.ts`.
