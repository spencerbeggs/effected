---
"@effected/files": minor
---

## Features

### Durable writes with `syncDirectory`

`AtomicFile.write`, `AtomicFile.create`, `AtomicFile.update` and `AtomicDirectory.write` take `syncDirectory`, so that a successful write also survives a power loss. It is off by default. `AtomicDirectory.write` takes it in a new third argument, typed by the new `AtomicDirectoryOptions`, and syncs the new tree as well as the directory that holds it.

```ts
import { AtomicDirectory, AtomicFile } from "@effected/files";
import { Effect } from "effect";

const save = Effect.gen(function* () {
  yield* AtomicFile.write("/var/app/state.json", "{}", { syncDirectory: true });
  yield* AtomicDirectory.write("/var/app/cache", [["index.txt", "a"]], { syncDirectory: true });
});
```

When only the sync of the directory fails after the target is already in place, the error carries `replaced: true`: the new content is there, but it may not survive a power loss. Windows cannot sync a directory opened for reading, so the option fails there.

### Lock refresh

`AtomicFile.withLock` takes `refreshEvery`, which writes the current time into the lock at that interval while the effect runs, so a holder that runs longer than `staleAfter` keeps it. It must be longer than zero and shorter than `staleAfter`.

### `mode` on `AtomicFile.update`

`AtomicFile.update` takes `mode`, the written file's permission bits, as `AtomicFile.write` does.
