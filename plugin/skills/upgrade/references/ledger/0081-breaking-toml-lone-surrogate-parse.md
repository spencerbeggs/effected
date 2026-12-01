---
id: "0081"
title: "@effected/toml: parsing refuses a raw lone surrogate with LoneSurrogate, which TomlLexErrorCode gains"
kind: breaking
shows: behavioural
applies:
  "@effected/toml": ">=0.22.0"
detect: ["TomlLexErrorCode", "TomlErrorCode", "TomlParseError", "Toml\\.parse", "TomlDocument\\.parse", "TomlFromString", "TomlCodec"]
changesets: ["toml-lone-surrogate-comments", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-markdown", "breaking-floor-effected-xdg", "breaking-floor-effected-changesets"]
---

Source text holding an unpaired UTF-16 surrogate now fails to parse with the diagnostic code `LoneSurrogate`, which joins `TomlLexErrorCode` (and so `TomlErrorCode`). It used to parse, and the value could then not be written back, since every write path already refused it (entry 0069). Where text also holds U+FFFD, whichever comes first is reported. A well-formed surrogate pair parses as before. No UTF-8 byte sequence decodes to a lone surrogate, so only a string built in memory carries one.

- Find an exhaustive `switch` or `Match` over `TomlLexErrorCode` or `TomlErrorCode` and add the `LoneSurrogate` case; this half the compiler finds.
- Find each place that parses TOML from a string it did not read from a file (text decoded from UTF-16, a string sliced at a code-unit offset, a test input), through `Toml.parse`, `TomlDocument.parse`, `TomlFromString` or `@effected/config-file`'s `TomlCodec`, and expect the parse failure there instead of a later write failure. The compiler does not find this half: run the tests with `"\uD800"` in an input.
- Delete a workaround that stripped lone surrogates before writing a value you had just parsed: parse refuses them first now.
- This release raises the `@effected/toml` peer floor of `@effected/app`, `@effected/config-file`, `@effected/markdown` and `@effected/xdg`, and through `@effected/markdown` that of `@effected/changesets`: move them in one install.

Check the code union against the installed `.d.ts`.
