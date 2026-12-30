---
id: "0203"
title: "yaml: modify finds a key by the name Yaml.parse gives it"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- A segment of the path of `YamlFormat.modify` finds a key that is no string: `"90"` finds `90: 1`, `"31"` finds `0x1F: 1`, `"true"` finds `true: 1` and `""` finds an empty or a `null` key. Setting such a key added a second entry (`90: 1` and `'90': 2`), and removing it did nothing without an error.
- A number finds a string key of the same name too: `90` finds `"90": 1`. In a list, a segment is an index.
- Where two keys of a mapping have one name, the last one gets the value, as its value is the one that is read, and a removal takes every one of them. The first one was changed or removed before, or the one that is a string.
- The search finds the calls of `modify` and the code that uses `PnpmWorkspaceFile`, which edits through it. Remove a workaround that passes such a key as a number or edits the text by hand.
