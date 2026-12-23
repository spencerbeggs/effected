---
id: "0149"
title: "effected schema exits 2 for a schema that cannot become a document, with errors of the command's own"
kind: breaking
shows: behavioural
applies:
  "@effected/plugin": ">=0.19.0"
  "@effected/cli": ">=0.40.0"
detect: ["effected schema (build|check|validate)", "SchemaExecuteError", "SchemaValidateError", "PackageCommandError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["plugin-schema-exit-codes-and-reports", "cli-failure-error-types", "cli-report-marks-and-links"]
closes: [1592]
---

- **Where a script or a CI step reads exit `3` from `effected schema`**, handle `2` as well. A schema that does not convert, carries an undeclared annotation key, nests too deeply, or generates something that is not JSON exits `2`; in `build` and `check`, a file that cannot be read or written still exits `3`, as a validation engine that cannot run does in every command. `validate` keeps exiting `2` for a payload or a schema it cannot read. A step that only tests for a non-zero exit needs no change.
- **Where you match `@effected/schemastore` error tags on the command's failure**, match `SchemaConfigError` or `SchemaRunError` from `@effected/cli`. A package build's journal failure is `PackageRunError`.
- **Where you match the text of a report**, expect a different mark on an unchanged schema, and times, counts and sizes aligned on the right, and `×` in place of `x` in a repeat count where the output supports Unicode. Read `--format json` instead of the text.

Check each shape against the installed `.d.ts`.
