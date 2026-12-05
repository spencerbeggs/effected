---
"@effected/yaml": minor
---

## Breaking Changes

### A stricter parser for `a: ? b`

`a: ? b` and similar explicit-key forms after a value on the same line are now parse errors; they were accepted before.

### Anchors and tags ahead of a root block mapping attach by line

A property ahead of a root block mapping's first key now belongs to the mapping when a line break separates it from the key, and to the key when it shares the key's line, whether or not a `---` marker precedes it. Valid YAML that failed with `UndefinedAlias` now parses, and the AST's `anchor` and `tag` placement for such documents moves. `&x` on its own line before `a: *x` is now an error, since the anchor belongs to the mapping.

### `YamlLint.fix` withholds a fix that would change a value

`YamlLint.fix` re-composes the result and leaves out any fix, from a custom rule too, that changes a value.

## Features

### `YamlLint.fixReport`

`YamlLint.fixReport(text, rules, config)` returns a `YamlLintFixReport`: the fixed `text`, the `applied` findings, and each `withheld` fix with its reason: `"overlap"`, `"value-change"` or `"unverified"`.

## Bug Fixes

* The `colon-spacing` fix no longer fuses an anchor or tag with the `:` after an empty key
