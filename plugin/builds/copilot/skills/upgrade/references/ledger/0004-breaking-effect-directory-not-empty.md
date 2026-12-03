---
id: "0004"
title: "effect and memfs: ENOTEMPTY is DirectoryNotEmpty, and remove deletes an empty directory without recursive"
kind: breaking
shows: behavioural
applies:
  "effect": ">=4.2.0"
  "@effected/memfs": ">=0.31.0"
detect: ["SystemErrorTag", "ENOTEMPTY", "ERR_FS_EISDIR"]
changesets: ["effect-4-2-memfs"]
---

The node filesystem now maps `ENOTEMPTY` to a new `SystemErrorTag`, `DirectoryNotEmpty` (it was `Unknown`), and `FileSystem.remove` of a directory without `recursive` no longer refuses every directory: it removes an empty one (with or without `force`, or a trailing slash) and fails `DirectoryNotEmpty` for a non-empty one. `@effected/memfs` follows the adapter, so the in-memory volume answers the same.

- An exhaustive `switch` or `Record` over `SystemErrorTag` stops compiling until it handles `DirectoryNotEmpty`.
- Find code that matched `reason._tag === "Unknown"` with `cause.code` `ENOTEMPTY` or `ERR_FS_EISDIR` for a directory removal, or for a rename onto a non-empty directory, and match `"DirectoryNotEmpty"` instead.
- Find code that called `remove(dir)` expecting it to refuse a directory, or that wrapped it to remove only empty ones, and drop the workaround: `remove` without `recursive` is now the empty-only removal.
- Against memfs, a `.` leaf on a directory removed without `recursive` fails `Unknown` with `EINVAL`, and a `..` leaf fails `DirectoryNotEmpty` (Linux's answer; macOS says `EINVAL` for both).

The removal change shows only in a test or a run; the new tag shows at compile time in an exhaustive match. Check `SystemErrorTag` in the installed `effect/PlatformError` `.d.ts`.
