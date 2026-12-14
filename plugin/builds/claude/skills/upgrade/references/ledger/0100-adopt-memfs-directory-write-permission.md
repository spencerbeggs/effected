---
id: "0100"
title: "memfs: MemoryFileSystem.directoryWritePermission refuses unlink and create under a read-only directory"
kind: adopt
shows: none
applies:
  "@effected/memfs": ">=0.34.0"
  "@effected/app": ">=0.47.0"
detect: ["mode & 0o200", "refusingReadOnly"]
exclude: ["*.md", "**/dist/**", "dist/**", "**/node_modules/**"]
changesets: ["open-dirs-refuse-writes", "breaking-floor-effected-app"]
closes: [1717]
---

`@effected/memfs` adds `MemoryFileSystem.directoryWritePermission`, a ready-made `(base) => faults` factory that applies POSIX's directory rule: an entry is added to or removed from a directory only when the directory's owner write bit (`0o200`) is set, else the call fails `PermissionDenied` with errno `EACCES` on `reason.cause.code`, as the kernel answers. Nothing breaks if you do not adopt it, and a volume without it still enforces no mode.

- **Replace a hand-written fault that walks a tree checking `mode & 0o200`** before letting `remove` through (the shape a test of "a build left a `0555` tree and the code must still delete it" grows) with `faults: MemoryFileSystem.directoryWritePermission`, and seed the read-only directories with `MemoryFileSystem.directory({ mode: 0o555 })` or a `chmod`.
- It checks `remove` (the parent, and with `recursive` every directory in the tree that holds an entry, refused before anything is removed), `rename`, `makeDirectory`, a creating `writeFile` or `open`, `symlink`, `link`, `copyFile` and the `makeTemp*` members. `copy`, file modes and read or search bits are not checked, and an entry already there still fails `EEXIST` first.
- To keep faults of your own beside it, spread it in a factory: `(base) => ({ ...MemoryFileSystem.directoryWritePermission(base), readFile: … })`. A key you set replaces its key; to keep its rule on a member you also fault, call through `MemoryFileSystem.makeFaulty(base, MemoryFileSystem.directoryWritePermission)`.

`@effected/app` peers on `@effected/memfs`, so its release beside this one requires memfs 0.34.0: move both in the same install.

Check the shape against the installed `.d.ts`.
