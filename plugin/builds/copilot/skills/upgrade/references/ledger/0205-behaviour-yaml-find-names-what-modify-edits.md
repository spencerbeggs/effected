---
id: "0205"
title: "yaml: find of a node finds the entry modify edits at the same path"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])Yaml(Document|Node|Map|Seq)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `find` on a YAML node takes the path `YamlFormat.modify` takes and finds the entry it edits. A segment finds a key by the name `Yaml.parse` gives it: `"90"` and `90` both find `90: 1` and `"90": 1`, `"true"` finds `true: 1`, and `""` finds an empty or a `null` key. It found only a key whose value is a string.
- Where two keys of a mapping have one name, it finds the last one, whose value is the one that is read. It found the first.
- A key with nothing behind it (`a:`) has no node, so `find` gives none there, though `YamlFormat.modify` writes a value at that path.
- In a list, a string of decimal digits is an index: `"0"` finds what `0` finds. It found nothing.
- `pathOf` gives such a path: a key that is a number or a boolean is a string segment, where the node below it had no path. A node under a key that a later key of the same name hides has none now.
- `find` starts at the node it is called on. An alias as a key has a name only where its anchor is below that node, so call `find` on the root of the document.
- Remove a workaround that walks `items` to find such a key. Code that took a missing result for a key that is no string, or that relied on the first of two keys, has to change.
- The search finds the code that reads a document or a node. Look at the calls of `find` and `pathOf` on one.
