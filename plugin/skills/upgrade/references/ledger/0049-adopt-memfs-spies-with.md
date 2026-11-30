---
id: "0049"
title: "@effected/memfs: spiesWith runs one typed hook on every FileSystem member, and recorder takes onCall"
kind: adopt
shows: none
applies:
  "@effected/memfs": ">=0.30.0"
detect: ["as MemoryFileSystemSpies", "spies:"]
closes: ["#1481"]
changesets: ["quiet-spies-hook", "breaking-floor-effected-app"]
---

`MemoryFileSystem.spiesWith(onCall)` returns a complete spies record whose every member runs one callback with the member's name, its path arguments (exactly what the recorder records) and its raw arguments. Find test code that built a spy record member by member, or cast a partial record to `MemoryFileSystemSpies`, to change the disk at a chosen call, and replace it. Hand the result to `options.spies`, `makeSpied` or `layerSpied`.

- `MemoryFileSystem.recorder({ onCall })` runs the same callback before each call is recorded, for a test that needs both the hook and the trace.
- The callback runs per execution and before the member's fault; its return is ignored and a throw is not swallowed. `args` is untyped per member: read typed arguments from a recorder's `calls`.

`@effected/app` 0.39.0 peers on this `@effected/memfs` release, so move both in one install.

Check the shapes against the installed `.d.ts`.
