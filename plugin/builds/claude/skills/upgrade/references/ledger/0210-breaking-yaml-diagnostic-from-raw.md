---
id: "0210"
title: "yaml: YamlDiagnostic.fromRaw takes the text first and the record second"
kind: breaking
shows: typed
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlDiagnostic\\.fromRaw([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlDiagnostic.fromRaw(raw, text)` is `YamlDiagnostic.fromRaw(text, raw)`: first the text, or a line index over it, then the record with `code`, `message`, `offset` and `length`. `TomlDiagnostic.fromRaw` and `MarkdownDiagnostic.fromRaw` have that order too.
- Swap the two arguments at each call the search finds. The typecheck reports a call in the old order. In plain JavaScript such a call throws, because the record has no line index.
