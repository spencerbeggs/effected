---
id: "0209"
title: "yaml: removing a key that is not there makes no edits, where it wrote the document again"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` with `undefined` as the value and a key or an index that is not there gives no edits, and `modifyToString` the same text to the byte. It wrote the document again: `a:   1` came back as `a: 1`, CRLF as LF, and options such as `sortKeys` took effect.
- An empty document removed with the path `[]` gives no edits either. It was written as `null`.
- A path that leads through a missing key still fails with `PathNotFound`.
- To learn whether the key was there, compare the text or look for an empty list of edits. Remove a workaround that parses the document first to find out.
- Code that removed a missing key to get the text formatted has to call `YamlFormat.format`.
- The search finds each edit. Look at the ones whose value can be `undefined`.
