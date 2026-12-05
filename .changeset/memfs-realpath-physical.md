---
"@effected/memfs": minor
---

## Breaking Changes

### `realPath` walks `.` and `..` over the resolved path

`realPath`, on the `FileSystem` service and on the sync port, now matches the current JS `fs.realpath` walk on POSIX. It no longer folds the path lexically. `.` is skipped, and `..` takes the parent of the path resolved so far, after any link before it. A relative link target is appended to the link's directory unfolded, so its own `..` applies after the links in it resolve.

* `missing/..` fails `NotFound` (`ENOENT`, `syscall: "lstat"` on the sync port) instead of answering the parent
* `file/x/..` fails `BadResource` (`ENOTDIR`) instead of answering `file`
* `link/..` is the parent of the link's target, not the directory holding the link
* `a -> sub/../b`, with `sub` a link to `deep/inner`, resolves to `deep/b`, not the `b` beside `a`
* `file/..` and `file/.` still succeed, as on the host

A sync port built with `pathStyle: "win32"` keeps folding `.` and `..` lexically, in the path and in each link target, as node's win32 `realpath` does.

**Migration:** a test that expected `realPath` to collapse `..` through a missing entry, a file or a link must now expect the host's answer. Where code needs the lexical parent, normalize the path with `Path.normalize` before you call `realPath`.
