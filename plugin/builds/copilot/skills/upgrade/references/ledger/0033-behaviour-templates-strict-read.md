---
id: "0033"
title: "@effected/templates: ManagedSection fails a file that is not valid UTF-8 instead of rewriting its bytes"
kind: behaviour
shows: behavioural
applies:
  "@effected/templates": ">=0.21.0"
detect: ["ManagedSection"]
closes: ["#1456"]
changesets: ["templates-confine-to-strict-read"]
---

`ManagedSection` now reads through `AtomicFile.readText`, which decodes strictly. A file holding invalid UTF-8, or a UTF-16 file, fails `read`, `check`, `sync` and the rest as `SectionFileError` with `operation: "read"` and a cause tagged `InvalidData`, and nothing is written. Before, a stray invalid byte outside every managed section was decoded leniently and written back as U+FFFD (EF BF BD), silently changing bytes the package promises to keep. A leading BOM still survives a sync.

Find callers that run `ManagedSection` over files you do not control (user documents, generated files of unknown encoding) and decide what a read failure should do there: report it, skip the file, or convert it first. A test that fed a non-UTF-8 fixture and expected a sync to succeed now fails.
