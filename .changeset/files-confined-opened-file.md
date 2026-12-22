---
"@effected/files": minor
---

## Features

- `AtomicFileReadError` and `AtomicFileBytesError` have `danglingLink`, which tells a link to nothing from a missing file
- `AtomicFile.checkConfined` accepts `missingParents: true` to judge a target whose directory does not exist yet

## Bug Fixes

- Confined reads and writes now check, by device and inode number, that the file they opened is the one at its path. A read whose file is replaced once during the read tries again and answers the new content. A file that keeps changing is refused with the reason `changed`
- A filesystem that reports no inode numbers now refuses every confined read and write, because the check cannot be made there
