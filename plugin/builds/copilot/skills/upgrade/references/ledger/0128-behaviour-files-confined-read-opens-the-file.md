---
id: "0128"
title: "files: a confined AtomicFile.readText opens the file instead of calling readFile, so a test double on readFile no longer meets it"
kind: behaviour
shows: behavioural
applies:
  "@effected/files": ">=0.14.0"
detect: ["readFile:[[:space:]]", "\"readFile\"", "AtomicFile\\.readText"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["files-opened-file-true-path"]
---

`AtomicFile.readText` with `confineTo` reads through `FileSystem.open` where it called `readFile`. On Linux it also asks the open file where it is, and refuses one outside the root. Calls without `confineTo` are unchanged.

- **Where a test puts a fault, a swap or a race on `readFile` for a confined read**, move it to `open`. A test that does not assert that its trap fired can pass without testing anything.
- **Where a test counts `readFile` calls to stand for one load**, count `open`.
- **Where the code under test opens the same path more than once**, trap the right call: the `nth` option of `MemoryFileSystem.interleave` in `@effected/memfs` starts at a later one.

The search lists every mention of `readFile` and `readText`, so its hits are candidates: look for one beside a confined read.
