---
id: "0129"
title: "files, memfs: OpenFile replaces a probe of an open file's fd, and MemoryFileSystem.interleave replaces a hand-made swap between two calls"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.14.0"
  "@effected/memfs": ">=0.36.0"
detect: ["/proc/self/fd", "\"fd\"", "fs\\.symlink\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["files-opened-file-true-path", "memfs-interleave"]
---

- **Where you read an undeclared `fd` from an open `File`**, use `OpenFile.descriptor` from `@effected/files`. Where you then read `/proc/self/fd`, use `OpenFile.truePath`, which answers `None` on every platform but Linux.
- **Where a test swaps a path for a link between two filesystem calls by hand**, use `MemoryFileSystem.interleave` as the fault of the call the change must land beside. It works over a memory volume and, through `layerFaulty`, over a real directory. Assert its `ran`.

The search lists every link a test makes, so its hits are candidates. Check each shape against the installed `.d.ts`.
