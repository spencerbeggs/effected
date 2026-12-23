---
id: "0011"
title: "walker: makeRegionConfiner confines many paths against one list of regions"
kind: adopt
shows: none
applies:
  "@effected/walker": ">=0.41.0"
detect: ["confineByRegion(Sync)?\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["walker-region-confiner", "breaking-floor-effected-app", "breaking-floor-effected-cli-kit", "breaking-floor-effected-config-file", "breaking-floor-effected-tsconfig-json", "breaking-floor-effected-xdg"]
---

- **Where you call `confineByRegion` for several paths with the same regions**, make one confiner with `makeRegionConfiner({ regions, from })` and call the function it answers. The answers and refusals are the same, with fewer lookups. List in `from` the directories most of the paths begin with, such as the project root.
- **Make it after the regions are settled, and once per command or pass.** It remembers the regions and the directories down to each `from`. A region mounted after that is not known, and its links are trusted.
- **In a long-lived process**, or for one path, keep `confineByRegion`.

`@effected/app`, `@effected/cli-kit`, `@effected/config-file`, `@effected/tsconfig-json` and `@effected/xdg` peer on `@effected/walker`: move them in the same install.

Check each shape against the installed `.d.ts`.
