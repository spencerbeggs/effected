---
"@effected/memfs": minor
---

## Features

### Directory write permission as a ready-made fault

`MemoryFileSystem.directoryWritePermission` is a fault factory that applies POSIX's directory rule: an entry is added to or removed from a directory only when the directory's owner write bit is set. Anything else fails `PermissionDenied` with errno `EACCES`, as the kernel answers. Pass it as `faults` to test code that must remove a tree a build left read-only, such as a Go module cache, without hand-walking the tree in a fault handler.

```ts
const layer = MemoryFileSystem.layerWith(
  { "/cache/pkg/mod/go.mod": "module x", "/cache/pkg/mod": MemoryFileSystem.directory({ mode: 0o555 }) },
  { faults: MemoryFileSystem.directoryWritePermission },
);
```

It checks `remove` (every non-empty directory of a recursive tree too), `rename`, `makeDirectory`, a creating `writeFile` or `open`, `symlink`, `link`, `copyFile` and the `makeTemp*` members, and each case is also run against the real filesystem. It is opt-in: a volume without it still enforces no mode.
