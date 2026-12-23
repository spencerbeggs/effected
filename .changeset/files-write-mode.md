---
"@effected/files": minor
---

## Features

`AtomicFile.write` takes `mode`, the permission bits of the written file, whether it is new or exists already. They are set before the first byte is written, so a secret is never in a file with looser bits.

```ts
import { AtomicFile } from "@effected/files";

const save = (path: string, secret: string) => AtomicFile.write(path, secret, { mode: 0o600, links: "replace" });
```

Without `mode` nothing changes: an existing file keeps its bits, and a new one gets the platform's default.
