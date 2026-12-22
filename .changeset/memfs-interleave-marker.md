---
"@effected/memfs": minor
---

## Features

- `MemoryFileSystem.marker` and `onEveryCall` run an `interleave` before the first call after a chosen point in the program, so a test can change a file between two steps without counting calls
