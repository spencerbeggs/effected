---
id: "0206"
title: "yaml: modify refuses a list index that is no non-negative integer"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- In a list, a segment of the path of `YamlFormat.modify` is a non-negative integer or its decimal digits as a string: `1` or `"1"`. Anything else fails with a `YamlModificationError` whose diagnostic has the code `InvalidIndex`.
- `""` wrote over the first item. `" 1"`, `"01"` and `"1e0"` wrote over the second. `0.5` succeeded and changed nothing, and `Infinity` appended.
- An index past the end still appends. To append without knowing the length, pass the length of the list or any large integer, such as `Number.MAX_SAFE_INTEGER`.
- The search finds each edit. Look at the ones whose path is built from text a user typed.
