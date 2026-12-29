---
id: "0076"
title: "jsonc: a no-break space, vertical tab, form feed, U+2028 or U+2029 between tokens, and a second byte order mark, are refused"
kind: breaking
shows: behavioural
applies:
  "@effected/jsonc": ">=0.29.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(jsonc|config-file/jsonc|tsconfig-json|bun|markdown-lint)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `@effected/jsonc` accepted six characters between tokens that JSON does not allow there: vertical tab (U+000B), form feed (U+000C), no-break space (U+00A0), U+2028, U+2029 and any byte order mark (U+FEFF) after the first character of the text. Each is refused now with `JsoncParseError`, an `InvalidCharacter` detail at its position. One leading mark is still skipped. All six stay ordinary text inside a string or a block comment, and all but U+2028 and U+2029 stay so inside a `//` comment.
- A `//` comment still ends at U+2028 or U+2029. The character that ends it is refused.
- `Jsonc.equals` and `Jsonc.equalsValue` answer `false` for such a text, and `JsoncVisitor` emits an `Error` event for it.
- Packages that read through `@effected/jsonc` refuse the same files: the JSONC codec of `@effected/config-file`, `@effected/tsconfig-json`, `@effected/markdown-lint`, the `bun.lock` reader of `@effected/bun`, JSON front matter in `@effected/markdown` and `effected schema validate`.
- The search finds the code that reads. To find a file that stops loading, run `git grep -nP '[\x{000B}\x{000C}\x{00A0}\x{2028}\x{2029}\x{FEFF}]' -- '*.json' '*.jsonc'`, where Git has PCRE support. Ignore a mark that opens the file and a hit inside a string or a comment, except U+2028 or U+2029 in a `//` comment. The usual cause is text pasted from a web page or a word processor.
- Replace the character with a space, or run `JsoncFormat.formatToString` over the text, which replaces those in the gaps it rewrites. Formatting keeps a refused character before a colon or a comma, before the first token and after the last, so a formatted file can still be refused: parse the result, and replace by hand what is left.
