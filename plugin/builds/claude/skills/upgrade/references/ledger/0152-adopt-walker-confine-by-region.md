---
id: "0152"
title: "walker: confineByRegion holds a mounted tree's links to that tree"
kind: adopt
shows: none
applies:
  "@effected/walker": ">=0.40.0"
detect: ["confineReal(Sync)?\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["walker-confine-by-region", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-tsconfig-json", "breaking-floor-effected-xdg"]
closes: [1794]
---

- **Where a project mounts repositories it trusts less than itself**, and you confine a path to the project with `confineReal`, call `confineByRegion` on the original path first, with one region per mounted repository. `confineReal` accepts a mounted repository's link that leaves the repository but stays in the project, and `confineByRegion` refuses it.
- **Keep the `confineReal` check** on the `real` path that `confineByRegion` answers, unless the project's own links may lead out of the project. `confineByRegion` lets those lead anywhere, so on its own it drops that check.
- **Where one base is the whole rule**, keep `confineReal`. `confineByRegion` does not hold the caller's own links to any directory.
- **Where you wrote a `WalkerSyncFileSystem` port of your own**, answer `dev` and `ino` from its stats before you use `confineByRegionSync`. Without them a region is recognised by its path alone.

`@effected/app`, `@effected/config-file`, `@effected/tsconfig-json` and `@effected/xdg` peer on `@effected/walker`: move them in the same install.

Check each shape against the installed `.d.ts`.
