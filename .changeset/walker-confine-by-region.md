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
* A region is recognised by its device and inode, so another case, a link on the way to it, a macOS firmlink or a bind mount does not hide it. Where the platform reports neither, the path decides, and a firmlink or a bind mount is not seen. The documentation of `confineByRegion` lists what is not recognised, such as a network share of a local directory
* A region that is itself a link refuses every call as `unresolvable`, and one whose entry cannot be read as `unreadable`. A region with no directory at its path holds nothing
* `WalkerSyncStats` has optional `dev` and `ino` fields, which `confineByRegionSync` reads. `nodeWalkerFileSystem.lstat` answers them as `bigint` where a `number` would be rounded
