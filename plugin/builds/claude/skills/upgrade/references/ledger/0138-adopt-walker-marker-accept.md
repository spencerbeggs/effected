---
id: "0138"
title: "walker: ascendToMarker takes accept, so a planted marker does not end the walk"
kind: adopt
shows: none
applies:
  "@effected/walker": ">=0.39.0"
  "@effected/tsconfig-json": ">=0.32.0"
detect: ["ascendToMarker(Sync)?\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["walker-accept-marker", "breaking-floor-effected-tsconfig-json"]
closes: [1774]
---

- **Where you walk up to a `.git` through directories other users can write to**, such as a checkout under `/tmp`, pass `accept: (dir, marker) => ...` and refuse a marker you do not own. Read the owner with `FileSystem.lstat`, which describes a link itself. The walk goes on past a refused marker.
- **Where you take the chain's last directory as the repository root**, use `Walker.findRoot` over `Walker.ascend` with the same predicate instead. With every marker refused, the chain runs to the filesystem root, so its last element proves nothing.

`@effected/tsconfig-json` peers on `@effected/walker`: move both in the same install.

Check each shape against the installed `.d.ts`.
