---
id: "0042"
title: "@effected/memfs: recorder, makeSpied and layerSpied record a call trace over any FileSystem"
kind: adopt
shows: none
applies:
  "@effected/memfs": ">=0.29.0"
detect: ["as FileSystem\\.FileSystem", "spies:"]
closes: ["#1471"]
changesets: ["keen-volumes-record"]
---

`MemoryFileSystem.recorder()` returns spies plus the recorded calls and their paths. Pass its `spies` to the volume (`layerWith(seed, { spies })`) or wrap a real filesystem with `layerSpied(spies)` over the node layer, and the same assertions prove a path was never stat'ed, read or listed on either. Find test code that hand-rolled a recording wrapper over a real `FileSystem` and cast it back to `FileSystem.FileSystem`, and replace it.

- A member core derives from another records both: `readFileString` records itself, then `readFile`.
- `makeSpied(base, spies)` is the spies-only counterpart of `makeFaulty`.

Check the shapes against the installed `.d.ts`.
