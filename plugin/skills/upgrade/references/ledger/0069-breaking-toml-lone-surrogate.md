---
id: "0069"
title: "@effected/toml: every write path fails with LoneSurrogate on an unpaired UTF-16 surrogate instead of writing U+FFFD"
kind: breaking
shows: behavioural
applies:
  "@effected/toml": ">=0.21.0"
detect: ["TomlStringifyErrorCode", "TomlErrorCode", "Toml\\.stringify", "TomlFromString", "Toml\\.bind", "TomlFormat\\.modify", "TomlCodec"]
changesets: ["toml-tables-insert", "local-overlays-merge", "breaking-floor-effected-markdown", "breaking-floor-effected-changesets"]
---

A string or key holding an unpaired UTF-16 surrogate now fails to write with the diagnostic code `LoneSurrogate`, which joins `TomlStringifyErrorCode` and `TomlErrorCode`. It used to be written raw, and the UTF-8 encoder turned it into U+FFFD, so the file no longer read back as the value. A well-formed surrogate pair writes as before. The failure arrives as `TomlStringifyError` from `Toml.stringify` / `stringifyResult`, as `Schema.SchemaError` from the encode side of `TomlFromString`, `Toml.schema()` and `Toml.bind()`, as `TomlModificationError` from `TomlFormat.modify` and `insertTable`, and, through `@effected/config-file`'s `TomlCodec.stringify`, as a `ConfigCodecError` whose `cause` is the `TomlStringifyError`.

- Find an exhaustive `switch` or `Match` over `TomlStringifyErrorCode` or `TomlErrorCode` and add the `LoneSurrogate` case; this half the compiler finds.
- Find each place that writes strings it did not build itself (user input, text decoded from UTF-16, a string sliced at a code-unit offset, a value parsed from another format) to TOML, and either strip or replace lone surrogates first or handle the failure. The compiler does not find this half: run the tests, with a lone surrogate (`"\uD800"`) as an input.
- Parse still accepts a raw lone surrogate in source text, so a document read from such text cannot be written back unchanged. Do not assume a parse-then-write round trip succeeds.

Check the code unions against the installed `.d.ts`.
