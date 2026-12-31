---
id: "0216"
title: "yaml: the span of a plain key of several lines between braces or brackets covers all its lines"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])findAtOffset([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlScalar([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlLint([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- In `{a` with `b: v}` on the next line, the `length` of the key `a b` reaches the end of `b`, and the key has `sourceMultiline`. The span ended with the first line, `a`, and there was no `sourceMultiline`.
- `findAtOffset` finds the key at an offset in its later lines. It gave the mapping there.
- `YamlLint` treats such a key as it treats a quoted key or a plain value of several lines. `trailing-spaces` and `empty-lines` report nothing inside it, and `truthy` does not report a first line such as `yes`. `colon-spacing` has a fix for the spaces ahead of its `:`, where it had a report only. A report on the key covers all its lines.
- The value and the text that the formatter writes are the same. A key in block style, a quoted key and a key of one line are not affected.
- Remove code that searched the source for the end of such a key.
