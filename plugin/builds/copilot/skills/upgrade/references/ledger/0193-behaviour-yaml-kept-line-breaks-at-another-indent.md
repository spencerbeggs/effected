---
id: "0193"
title: "yaml: a block scalar of line breaks alone keeps its indentation indicator at another indent"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(format|formatToString)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format` and `YamlDocument.stringify` with an `indent` other than the one of the text keep the digit of a root `|2+` or `>2+` that holds nothing but line breaks, and write it for the new indent: `|4+`. They dropped it, and the comment below the scalar read back as its text.
- The search finds the calls of `format` and the code that uses `YamlDocument`. Update a snapshot that holds such a scalar.
