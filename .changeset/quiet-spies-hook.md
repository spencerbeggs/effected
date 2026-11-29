---
"@effected/memfs": minor
---

## Features

### One hook on every `FileSystem` member

`MemoryFileSystem.spiesWith(onCall)` returns a spy for every `FileSystem` member, each running the same callback with the member's name, its path arguments and its raw arguments. The result is a complete spies record that needs no cast, so it fits `options.spies`, `MemoryFileSystem.makeSpied` or `MemoryFileSystem.layerSpied` directly. Use it to change the disk at a chosen call.

```ts
import { MemoryFileSystem } from "@effected/memfs";

const seen: Array<string> = [];
const spies = MemoryFileSystem.spiesWith((method, paths) => {
  seen.push(`${method} ${paths.join(" ")}`);
});
// observes whatever FileSystem is provided beneath it
const Hooked = MemoryFileSystem.layerSpied(spies);
```

`MemoryFileSystem.recorder` also takes an optional `{ onCall }`, which runs before each call is recorded, for a test that needs both the hook and the trace. The new types are `MemoryFileSystemOnCall` and `MemoryFileSystemRecorderOptions`.
