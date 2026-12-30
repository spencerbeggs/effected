---
id: "0212"
title: "pnpm: PnpmWorkspaceFile refuses text that does not read, where a write replaced it"
kind: breaking
shows: behavioural
applies:
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `PnpmWorkspaceFile.make({ source })` throws a `PnpmWorkspaceFileError` whose `reason` is `invalid-yaml` for malformed YAML and for a stream of several documents. It made a file whose `value` was `{}`, or the first document of the stream, and a `write` on it replaced the whole text.
- A file built with `new` or by a decode takes any string still. Over such text its `value` and `write` throw the same error, and `writeResult` fails with it.
- Empty text and a document that is not a mapping make a file with an empty `value`, as before.
- The search finds the code that uses the class. Where code calls `make` or `new` on text it did not check, use `parseResult` and handle its failure.
