---
id: "0140"
title: "memfs: seed entries take uid and gid, and NodeDirectorySeed.read can copy owners"
kind: adopt
shows: none
applies:
  "@effected/memfs": ">=0.37.0"
detect: ["\\.chown\\(", "NodeDirectorySeed\\.read"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["memfs-seed-owners"]
closes: [1776]
---

- **Where a test calls `chown` after seeding only to give a file another owner**, pass `uid` and `gid` to `MemoryFileSystem.file`, `directory` or `special`.
- **Where a test needs the owners of a real fixture**, pass `owners: true` to `NodeDirectorySeed.read`.

Ownership is recorded and reported by `stat`. It is never enforced, so it does not make a read fail.

Check each shape against the installed `.d.ts`.
