---
"@effected/plugin": minor
---

## Breaking Changes

### `effected schema` exits `2` for a schema that cannot become a document

A schema that does not convert, carries an undeclared annotation key, or generates something that is not JSON or nests too deeply now exits `2`, like a config that will not load. It exited `3` before. A file or validation-engine failure still exits `3`.

**Migration:** scripts and CI steps that read exit `3` as any schema failure must also handle `2`.

## Features

* Reports give an unchanged schema its own mark, right-align times, file counts and sizes, and link rows in the live frame on a terminal that supports hyperlinks

## Bug Fixes

* A failed `effected schema` command prints the cause after the failure's message
* An action build that cannot use the build journal logs a warning naming the file
