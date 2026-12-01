---
id: "0084"
title: "@effected/config-file: ConfigValidationError.origins pairs index for index with the formatted issues, a struct-level check reporting several paths included"
kind: behaviour
shows: behavioural
applies:
  "@effected/config-file": ">=0.35.0"
detect: ["\\.origins", "makeFormatterStandardSchemaV1"]
changesets: ["config-file-validation-origins"]
---

Under `MergeStrategy.overlay`, `ConfigValidationError.origins` now holds one entry per issue that core's formatters (`SchemaIssue.makeFormatterStandardSchemaV1`, `makeFormatterDefault`) report, in their order, so `origins[i]` is the file of the i-th formatted issue and its `path` equals that issue's `path`. A struct-level check that reports several paths (a filter over the whole struct) used to yield one origin at the struct's own path; it now yields one per reported path. The type is unchanged.

- Find code that zipped `origins` with the formatted issues and guarded against a length mismatch, or fell back to `path` for the issues past the end, and drop the guard.
- Find tests that pinned `origins` for a struct-level check and update them. `ConfigValidationError.path` is the first entry's file, so it can change for such a check too; check it.

Check the pairing rule against the installed `origins` TSDoc.
