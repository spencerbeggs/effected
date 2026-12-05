---
id: "0052"
title: "BuildJournal.pathAt is removed"
kind: breaking
shows: typed
applies:
  "@effected/bundler": ">=0.11.0"
detect:
  - "BuildJournal\\.pathAt"
  - "pathAt\\("
exclude:
  - "*.md"
closes: [1550]
changesets: ["bundler-journal-read-only"]
---

The static `BuildJournal.pathAt(root)` is gone; a call no longer type-checks.

- Code that asked for the path to build a layer uses `BuildJournal.layerAt(root)` to write, or the new `BuildJournal.layerReadAt(root)` to read.
- `layerReadAt` creates neither the journal file nor its directory. With no journal there, `previous` answers none and the two record members fail `JournalNotFound`. Use it for any check or report that must leave the workspace as it found it; `layerAt` still creates the file.
- Code that only needs the path joins the workspace root with `.cache/effected/build.jsonl` itself.

Check `BuildJournal` in the installed package's `.d.ts`.
