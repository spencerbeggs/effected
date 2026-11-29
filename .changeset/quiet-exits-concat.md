---
"@effected/cli-kit": minor
---

## Features

* `CliExit.get` reads the highest exit code recorded so far (`0` until one is set), for a gate whose choice depends on what earlier gates recorded. Read it under `CliRuntime.main`, not under a `CliExit.layer` of your own.
* `Doc.concat(...parts)` builds a document from blocks, documents and left-out parts: `false`, `null` and `undefined` are dropped, so a part present only sometimes is written inline (`failed && Doc.paragraph(...)`). The new `DocumentPart` type names what it accepts.

## Bug Fixes

* A `CliFormat.flag` `default` that names an alias no longer widens the parsed type to the alias name. `{ aliases: { text: "auto" }, default: "text" }` is typed as the canonical formats alone; the run-time value was already canonical. This is a type-only fix.
