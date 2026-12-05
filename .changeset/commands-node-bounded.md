---
"@effected/commands": minor
---

## Features

### `@effected/commands/node-bounded`

A new subpath exports `runBounded`, which runs one command to completion under a deadline with its captured output capped and returns a value saying how it ended (`Exited`, `Killed`, `TimedOut`, `Stopped` or `SpawnFailed`). It imports only `node:` built-ins, so a hook or launcher can use it without loading the Effect runtime.

```ts
import { runBounded } from "@effected/commands/node-bounded";

const result = await runBounded("git", ["status", "--porcelain"], { timeoutMs: 30_000 });
if (result._tag === "Exited" && result.code === 0) console.log(result.stdout);
```

Closes #1561, with the `@effected/git` and plugin changes.
