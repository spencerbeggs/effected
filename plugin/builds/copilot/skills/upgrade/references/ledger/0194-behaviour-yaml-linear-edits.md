---
id: "0194"
title: "yaml: applying many edits takes time in proportion to the text"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlEdit\\.applyAll([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlFormat\\.(formatToString|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlLint\\.(fix|fixResult|fixReport)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlEdit.applyAll`, and so `YamlFormat.formatToString`, `YamlFormat.modifyToString` and `YamlLint.fixResult`, take time linear in the text and its edits. Each edit cost the length of the text: a run of 64,000 comment lines whose indent changed took seconds. The result is the same text.
- The search finds the calls of these functions. Nothing has to change. A limit on the size of an input that was set for this cost can go.
