---
"@effected/bundler": minor
---

## Breaking Changes

### `BundlerError.message` never quotes a child's output

Manifest resolution runs a config dependency's hook replay, a subprocess, and its failure carries the child's output on its cause. `BundlerError.message` is now read along the cause chain only as far as that failure's own message, which names it without the output. The `failure` stamped in `issues.json` is the same message. The output stays on `cause`.

* `BundlerError.messageWithOutput()` renders the message followed by the tail of the output it withholds, cut to the last 2000 characters with the cut counted (`...[N chars truncated from head]...`), as `@effected/commands` errors render theirs. It returns the message alone when nothing is withheld.

**Migration:** code that read a hook replay's printed output from `bundlerError.message` must call `bundlerError.messageWithOutput()` or read `bundlerError.cause`.

## Features

* The `effected.bundler.Bundler.build` span ends with an empty token for the result and, for a failure, a `BundlerError` whose cause is `CatalogResolver.standIn` of the real one, so a build's trace never holds what a hook replay printed. The caller still receives the real result and the real error.
