---
"@effected/walker": minor
---

## Features

### `confineByRegion` holds a mounted tree's links to that tree

`confineByRegion` and `confineByRegionSync` resolve a path and refuse it when a link on the way leads out of the directory tree that stores the link. Use them when a project mounts repositories it does not trust as much as itself: the owner's links may lead anywhere, and a mounted repository's links may not leave it.

```ts
import { confineByRegion } from "@effected/walker";

const checked = confineByRegion("/project/mounts/docs/guide.md", {
  regions: [{ name: "docs", real: "/project/mounts/docs" }],
});
// succeeds with { real, exists, within }, or fails with RegionEscapeError
```

* Regions may nest, and a link must end inside the innermost region that holds it
* `RegionEscapeError` names the `region`, the `link` and the `reason` (`leaves`, `unresolvable` or `unreadable`); without a `region`, the failure is in the caller's own part of the filesystem
* `WalkerSyncStats` has optional `dev` and `ino` fields, which `confineByRegionSync` reads to recognise a region spelled in another case on a filesystem that ignores case
