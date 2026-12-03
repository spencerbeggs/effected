---
id: "0005"
title: "@effected/memfs: the recorder's glob paths are the input's pattern strings"
kind: behaviour
shows: behavioural
applies:
  "@effected/memfs": ">=0.31.0"
detect: ["recorder\\(\\)", "spiesWith"]
changesets: ["effect-4-2-memfs"]
---

`MemoryFileSystem.recorder()` and the spies record a `glob` call's `paths` from its `PathFilter.Input`: the input itself when it is a string, the strings of an array input, none for a built `PathFilter`, then `options.root` when given. A string pattern records exactly as before.

- Find assertions on a recorded `glob` call's `paths`, and check those that pass a list or a filter.
