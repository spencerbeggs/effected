---
"@effected/yaml": minor
---

## Breaking Changes

- Some documents YAML does not allow are now an error, where part of them was lost or misread before:
  - a second root node: an indented `a: 1` followed by `b: 2` in the first column answered only `{ b: 2 }`
  - a `?` or a `-` later on another entry's line, such as `a: ? b`
  - an anchor or tag before a `?` on the same line, or after the last entry of a mapping with nothing to attach to

## Bug Fixes

- A `?` key that holds a mapping or a sequence on its own line now parses as written: `- ? a`, `? a: b`, `? - a: 1` and `: ? b` gave a flattened or wrong structure
- A `?` entry with no value no longer becomes the value of an empty key above it: `a:` followed by `? b` answered `{ a: "b" }`
- An anchor or tag at the start of a key's line belongs to that key: `a:` followed by `&x b: 1` was refused
- A block scalar with an indentation digit on the document marker's line, such as `--- |2`, parses. `YamlFormat` can write this form, so its output did not always parse back
