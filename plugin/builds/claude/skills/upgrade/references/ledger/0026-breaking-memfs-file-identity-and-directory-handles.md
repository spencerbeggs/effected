---
id: "0026"
title: "memfs: stats carry dev and ino, and a directory opens read-only"
kind: breaking
shows: typed
applies:
  "@effected/memfs": ">=0.38.0"
  "@effected/app": ">=0.53.0"
detect: ["MemoryFileSystemPortStats", "MemoryFileSystemVolumeStat", "EISDIR", "@effected/memfs"]
exclude: ["*.md"]
closes: ["#1806"]
changesets: ["memfs-file-identity-and-directory-handles", "breaking-floor-effected-app"]
---

- Add `dev` and `ino` to every hand-built `MemoryFileSystemPortStats` and `MemoryFileSystemVolumeStat`; the compiler names each one. A port that wraps the volume's and must present no identity removes both fields from what it returns.
- Tests find the rest. A read-only open of a directory succeeds: reading the handle fails `EISDIR`, writing `EBADF`, truncating `EINVAL`. Move an assertion that expected the open itself to fail onto the first read.
- `fs.stream(directory)` still fails, and its error names the method `readAlloc`. Update a test that matched the method.
- `@effected/app` moves with it: install `@effected/memfs` 0.38.0 and `@effected/xdg` 0.40.0 in the same install as `@effected/app` 0.53.0.
