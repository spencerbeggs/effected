---
id: "0211"
title: "yaml: the path of a YamlVisitor event names a key as Yaml.parse does, where a number, a null or an alias was another segment"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlVisitor([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The segment of a mapping key in `path` is always a string now, the name the key has on the object that `Yaml.parse` returns. A key that is a number was a number: `90: a` gave `[90]` and gives `["90"]`. A number in a path is the index of a list item only.
- An empty or `null` key gives `""`. A key that is an alias gives the name of the scalar it stands for. Both gave `"null"`.
- A key that is a mapping or a list gave `"null"` too, as if it were a key of that name. It gives `""`, and no path leads to its entry.
- `YamlFormat.modify` and the `find` of a document's nodes take these paths. The `key` of a `Pair` event is the value of the key, as before.
- The search finds the code that uses the visitor. Compare a segment with a string, and remove a workaround that converts one before it is passed to `modify`.
