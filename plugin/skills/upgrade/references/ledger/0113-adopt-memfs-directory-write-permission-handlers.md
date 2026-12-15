---
id: "0113"
title: "memfs: directoryWritePermission answers MemoryFileSystemFaultHandlers, so a fault of your own can fall back to the rule without makeFaulty"
kind: adopt
shows: none
applies:
  "@effected/memfs": ">=0.35.0"
  "@effected/app": ">=0.48.0"
detect: ["makeFaulty\\([^)]*directoryWritePermission", "directoryWritePermission"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["open-faults-fall-back", "breaking-floor-effected-app"]
closes: [1718]
---

`MemoryFileSystem.directoryWritePermission` in `@effected/memfs` now answers `MemoryFileSystemFaultHandlers`, a new type: a fault map whose every member is a function, assignable to `MemoryFileSystemFaults`, so it is still accepted wherever a fault map is. Nothing breaks.

- **Where a test composed the rule with a fault of its own on a member the rule also checks** through `MemoryFileSystem.makeFaulty(base, MemoryFileSystem.directoryWritePermission)` and a second layer, or dropped the rule for that member, spread it in one factory and fall back by calling it: `(base) => { const rule = MemoryFileSystem.directoryWritePermission(base); return { ...rule, remove: (path, options) => (path === "/busy" ? Effect.fail(busy) : rule.remove?.(path, options)) }; }`.

`@effected/app` peers on `@effected/memfs`, so its release beside this one requires memfs 0.35.0: move both in the same install.

Check each shape against the installed `.d.ts`.
