---
id: "0044"
title: "@effected/cli-kit: CliExit.get, Doc.concat, and CliFormat.flag typed by canonical formats"
kind: adopt
shows: typed
applies:
  "@effected/cli-kit": ">=0.34.0"
detect: ["CliExit\\.set", "CliFormat\\.flag", "Block\\[\\]"]
closes: ["#1464"]
changesets: ["quiet-exits-concat"]
---

- `CliExit.get` reads the exit code recorded so far, the highest one set. Several gates still compose by each calling `CliExit.set`; read `get` only where a choice depends on an earlier gate.
- `Doc.concat(...parts)` builds a `Document` from blocks, documents and `false`/`null`/`undefined` for a part left out. Replace a `Block[]` pushed to and converted at the end.
- `CliFormat.flag`'s `default` no longer widens the parsed type with an alias name, so `{ aliases: { text: "auto" }, default: "text" }` is typed by the canonical formats. Delete code that normalised the parsed value back to a canonical format; the run-time value was already canonical. A default naming a format absent from the offered ones now fails to compile.

Check the signatures against the installed `.d.ts`.
