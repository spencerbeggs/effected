---
id: "0074"
title: "jsonc: U+2028 and U+2029 inside a string are read as JSON.parse reads them, where the text was refused"
kind: behaviour
shows: behavioural
applies:
  "@effected/jsonc": ">=0.29.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/jsonc(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `@effected/jsonc` refused a string holding a raw U+2028 LINE SEPARATOR or U+2029 PARAGRAPH SEPARATOR with `UnexpectedEndOfString` and several errors after it. JSON allows both there, and `JSON.stringify` writes them unescaped. The text parses now, and what `Jsonc.stringify` writes reads back.
- The search finds each import of the package. In those files, look for a workaround and remove it: a `replace` that escapes or strips `\u2028` and `\u2029` before a parse, a fallback to `JSON.parse`, or a test that expects the refusal.
- `Jsonc.equals`, `Jsonc.equalsValue`, `Jsonc.stripComments`, the schema factories, the formatter and the visitor read such a string the same way.
- Positions do not change: an error after either character is still counted one line further down.
