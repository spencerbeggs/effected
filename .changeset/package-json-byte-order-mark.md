---
"@effected/package-json": patch
---

## Bug Fixes

- `PackageJsonFormat.parseObjectResult`, `formatToString` and the `modify*` statics accept a manifest that starts with a UTF-8 byte order mark, and the text they return keeps it
- `PackageJsonFile.modify` keeps the file's byte order mark, and so do `write` and `writeManifest` with `indent: "preserve"`
