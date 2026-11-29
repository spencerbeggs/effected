---
id: "0060"
title: "@effected/schemastore and effected schema: DocumentDiff.changes names each keyword a schema change touches, and the report lists them"
kind: adopt
shows: none
applies:
  "@effected/schemastore": ">=0.35.0"
  "@effected/engine": ">=0.21.0"
  "@effected/plugin": ">=0.7.0"
detect: ["DocumentDiff\\.classify", "diff\\.unified", "diff\\.hunks"]
changesets: ["named-keyword-changes"]
---

`DocumentDiff.changes(existing, next, { limit? })` lists every keyword-level difference between two schema documents as `KeywordChanges` (`entries`, `total`, `annotationEdits`): each `KeywordChange` gives the JSON pointer `path`, the `keyword`, its `kind` (`annotation` or `contract`), the `change` (`added`, `removed` or `changed`) and, for a declared non-standard keyword, its `family`. It runs `classify`'s walk over the same keyword tables, so each entry's `kind` is how `classify` counts it; `entries` is capped (50 by default) and `total` counts all of them. `DocumentDiff.changesOfText` runs it over two documents' JSON text and answers `Option.none()` when either side does not parse. `KeywordFamilies.familyOf(key)` answers a keyword's family.

The `effected schema` JSON document and the `schema_check` / `schema_build` MCP results carry it as each schema's optional `changes` (present for an `annotations` or `contract` change when both sides parse), and the human report lists up to ten under each `written`, `would write` and `DRIFT` line, so a lost `title` or `description` is named even when the rules write it.

Find code that diffed two generated documents by hand, or scraped `diff.unified` to say which keywords moved, and read `changes` instead. Check the field names against the installed `.d.ts`.
