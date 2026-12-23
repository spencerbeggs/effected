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
* A region is recognised by its device and inode, however it is spelled or reached. A region that is itself a link is a defect, and one that cannot be read fails the call as `unreadable`
* `WalkerSyncStats` has optional `dev` and `ino` fields, which `confineByRegionSync` reads. `nodeWalkerFileSystem.lstat` answers them as `bigint` where a `number` would be rounded
