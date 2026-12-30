---
id: "0197"
title: "yaml: sortKeys changes no value and leaves an alias below its anchor"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])sortKeys([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- With `sortKeys`, `YamlFormat.format` and `YamlDocument.stringify` give a text that reads back as what it was. A mapping whose sorted order would put an alias above its anchor, or change which anchor an alias of the document stands for, keeps the order it has: `r: &x` above `a: *x` used to become `a: *x` above `r: &x`, which no parser reads. Every other mapping of the text is sorted, one with an anchor name used twice included.
- A `|+` or `>+` scalar that becomes the last entry keeps its string. A blank line above the comment below it used to become a line break of the string.
- The entry that comes first has no blank line above it, unless the first entry of the source has one. The text gained an empty first line, which the next run dropped.
- A key with no text is sorted as the empty string, which it is on the object that `Yaml.parse` returns. It stood where `null` would.
- The search finds the code that sets `sortKeys`. Update a snapshot of sorted output. If a mapping with an alias must be sorted, move the anchor to the entry that comes first.
