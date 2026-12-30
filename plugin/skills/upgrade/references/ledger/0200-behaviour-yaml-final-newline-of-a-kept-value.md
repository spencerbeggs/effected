---
id: "0200"
title: "yaml: finalNewline false keeps the line breaks of the last value"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])finalNewline([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- With `finalNewline: false`, `Yaml.stringify`, `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` still end the text in a line break where the last value is a `|+` or `>+` scalar that ends in an empty line: `- |+`, `x` and an empty line read back as `x` with two line breaks. The text ended one line break earlier and read back with one.
- Any other text ends without a line break, as before.
- The search finds the code that sets `finalNewline`. Code that joins such a text with something else reads its end first, and adds no line break of its own to one that has it.
