---
"@effected/memfs": minor
---

## Features

### Record a call trace over any FileSystem

* `MemoryFileSystem.recorder()` returns a trace that spies on every `FileSystem` member, recording each call's `method`, real `args` and path arguments as `paths`. It exposes `calls`, `paths(...methods)` and `clear()`.
* `MemoryFileSystem.makeSpied(base, spies)` and `MemoryFileSystem.layerSpied(spies)` apply spies to any other `FileSystem`, such as the node adapter over a real temp directory, so a test can prove a path was never touched against real files and symlinks.
* New types `MemoryFileSystemCall` and `MemoryFileSystemRecorder`.

```ts
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { MemoryFileSystem } from "@effected/memfs";
import { Layer } from "effect";

const recorder = MemoryFileSystem.recorder();
const OnDisk = MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(NodeFileSystem.layer));
// on the volume instead: MemoryFileSystem.layerWith(seed, { spies: recorder.spies })
```

## Maintenance

* The fault and spy wrapper's member tables are now complete mapped types, so a `FileSystem` member added upstream fails typecheck instead of silently escaping faults and spies.
