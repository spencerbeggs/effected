---
"@effected/memfs": minor
---

## Features

- `MemoryFileSystem.file`, `directory` and `special` accept `uid` and `gid`, which `stat` reports, so a test can seed a file that belongs to another user. Ownership is recorded and never enforced
- `NodeDirectorySeed.read` copies the owners of a real fixture with `owners: true`
