---
id: "0030"
title: "memfs realPath resolves . and .. over the resolved path, as the host does"
kind: breaking
shows: behavioural
applies:
  "@effected/memfs": ">=0.32.0"
changesets: ["memfs-realpath-physical", "breaking-floor-effected-app"]
detect:
  - "realPath"
---

`realPath` on an `@effected/memfs` volume, on the `FileSystem` service and on the sync port, now walks the path the way the host's `fs.realpath` does on POSIX instead of folding it lexically first. `.` is skipped, and `..` takes the parent of the path resolved so far, after any link before it. Only tests find this.

- `missing/..` fails `NotFound` (`ENOENT`) instead of answering the parent, and `file/x/..` fails `BadResource` (`ENOTDIR`) instead of answering `file`.
- `link/..` is the parent of the link's target, not the directory that holds the link, and a relative link target's own `..` applies after the links in it resolve.
- `file/..` and `file/.` still succeed, as on the host. A sync port built with `pathStyle: "win32"` still folds lexically, as node's win32 `realpath` does.

For each test the search finds that passes a `..` through a missing entry, a file or a link, expect the host's answer. Where code wants the lexical parent, normalize the path with `Path.normalize` before calling `realPath`.
