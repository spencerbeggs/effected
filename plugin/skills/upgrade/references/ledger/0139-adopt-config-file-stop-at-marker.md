---
id: "0139"
title: "config-file: upwardWalk takes stopAtMarker, requireMarker and acceptMarker"
kind: adopt
shows: none
applies:
  "@effected/config-file": ">=0.44.0"
  "@effected/app": ">=0.50.0"
  "@effected/xdg": ">=0.37.0"
detect: ["upwardWalk\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["config-file-stop-at-marker", "breaking-floor-effected-app", "breaking-floor-effected-xdg"]
closes: [1775]
---

- **Where you run git, or write your own walk, only to bound `ConfigResolver.upwardWalk` at the repository**, pass `stopAtMarker: [".git"]`. It cannot be combined with `stopAt` or `ceiling`.
- **Where the program may start outside a repository**, also set `requireMarker: true`. Without it the walk runs to the filesystem root when no marker is met, and finds a config file planted in a shared parent directory. With it, outside a repository, the resolver finds nothing, not even beside the user.
- **Where another user could plant the marker too**, add `acceptMarker` and refuse a marker you do not own.

`@effected/app` and `@effected/xdg` peer on `@effected/config-file` and `@effected/walker`: move them all in the same install.

Check each shape against the installed `.d.ts`.
