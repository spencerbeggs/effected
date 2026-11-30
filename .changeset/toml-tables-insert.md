---
"@effected/toml": minor
---

## Breaking Changes

### A lone surrogate fails every write

A string or key that holds an unpaired UTF-16 surrogate now fails to write with the new diagnostic code `LoneSurrogate`. Before, it was written raw, and a UTF-8 encoder turned it into U+FFFD, so the file no longer read back as the value. TOML text is UTF-8, which has no encoding for a lone surrogate, and a `\uD800` escape is invalid TOML. A well-formed surrogate pair is written as before.

Every write path refuses: `Toml.stringify` and `Toml.stringifyResult` (a `TomlStringifyError`), the encode side of `TomlFromString`, `Toml.schema()` and `Toml.bind()` (a `Schema.SchemaError`), and `TomlFormat.modify` and `TomlFormat.insertTable` (a `TomlModificationError`). The diagnostic names the path of the string or key. `LoneSurrogate` joins `TomlStringifyErrorCode` and `TomlErrorCode`.

Migration:

- An exhaustive `switch` or `Match` over `TomlStringifyErrorCode` or `TomlErrorCode` must handle `LoneSurrogate`.
- Code that writes untrusted strings (user input, text decoded from UTF-16 or sliced at a code-unit offset) should remove or replace lone surrogates first, or handle the failure.

```ts
import { Toml } from "@effected/toml";
import { Effect } from "effect";

const program = Toml.stringify({ name: "ok\uD800" }).pipe(
  Effect.catchTag("TomlStringifyError", (error) =>
    error.diagnostic.code === "LoneSurrogate" ? Toml.stringify({ name: "ok" }) : Effect.fail(error),
  ),
);
```

Parse still accepts a raw lone surrogate in the source text, so a value parsed from such text cannot be written back.

## Features

### Insert a new table without reformatting the file

`TomlFormat.insertTable(text, path, entries, options?)` computes one zero-length edit that adds a `[path]` table holding `entries`, keeping every existing byte, comments included. `insertTableToString` applies it. `insertTableResult` and `insertTableToStringResult` are the synchronous `Result` forms. `entries` render like `Toml.stringify` renders them: nested plain objects become `[path.sub]` sections, and arrays of plain objects become `[[path.sub]]` sections. Missing parents are fine.

The table goes after the last section of the deepest existing group it belongs to, so `[server.tls]` lands after `[server]` and the tables beneath it. Under an array of tables it joins the last element. With no group to join it goes at the end of the document. It lands after the comment lines attached to the end of that section, while a comment block that runs straight into the next header stays with that header. One blank line separates it on each side. `TomlInsertTableOptions` takes `after`, a table to follow in place of that rule, and `newline`.

A refusal fails `TomlModificationError` with a diagnostic code: `TableRedefined` when the table exists, `ArrayOfTablesConflict`, `DuplicateKey` when a key of that name holds a value, `DottedKeyConflict`, `InlineTableExtended` when a parent is an inline table, `NestingDepthExceeded`, or a stringify code. The output is reparsed before it is returned.

```ts
import { TomlFormat } from "@effected/toml";
import { Effect } from "effect";

const text = "[server]\nport = 1\n# dev only\n\n[client]\n";
const program = Effect.gen(function* () {
  return yield* TomlFormat.insertTableToString(text, ["server", "tls"], { cert: "a.pem" });
  // '[server]\nport = 1\n# dev only\n\n[server.tls]\ncert = "a.pem"\n\n[client]\n'
});
```

## Bug Fixes

- `Toml.stringify`, `TomlFormat.modify` and `TomlFormat.insertTable` write U+FFFD in a string or key as the `\uFFFD` escape. Written raw, it made the output fail to parse, because the parser refuses a raw U+FFFD as the mark of a lossy UTF-8 decode.
