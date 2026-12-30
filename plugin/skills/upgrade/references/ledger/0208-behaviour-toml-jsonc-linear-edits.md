---
id: "0208"
title: "toml, jsonc: applying many edits takes time in proportion to the text"
kind: behaviour
shows: behavioural
applies:
  "@effected/toml": ">=0.27.0"
  "@effected/jsonc": ">=0.29.0"
detect: ["(^|[^A-Za-z0-9_])(TomlEdit|JsoncEdit)\\.applyAll([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(TomlFormat|JsoncFormat)\\.formatToString([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `TomlEdit.applyAll` and `JsoncEdit.applyAll`, and so `TomlFormat.formatToString` and `JsoncFormat.formatToString`, take time linear in the text and its edits. Each edit cost the length of the text: a TOML file of 80,000 lines with a misplaced space on each took over five seconds to format. The result is the same text, and overlapping edits are refused as before.
- The search finds each call. Nothing has to change. A limit on the size of an input that was set for this cost can go.
