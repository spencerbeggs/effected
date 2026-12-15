---
"@effected/memfs": minor
---

## Features

* `MemoryFileSystemFaultHandlers` is a new type: a fault map of handlers only, assignable to `MemoryFileSystemFaults`, so it is accepted wherever a fault map is
* `MemoryFileSystem.directoryWritePermission` now answers `MemoryFileSystemFaultHandlers` instead of `MemoryFileSystemFaults`. Every member is a function, so a fault of your own on a member it also checks can fall back to the rule by calling it: `{ ...rule, remove: (path, options) => (path === "/busy" ? Effect.fail(busy) : rule.remove?.(path, options)) }`
