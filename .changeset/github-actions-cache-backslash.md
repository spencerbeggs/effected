---
"@effected/github-actions": patch
---

## Features

`ActionCache.literalPath` takes the `Path` service's separator as an optional second argument. Under `"/"` a backslash is kept as part of the name. Under any other separator, or with none, each backslash becomes `/`.

```ts
import { ActionCache } from "@effected/github-actions";

ActionCache.literalPath("/data/a\\b", "/"); // "/data/a\\\\b"
```

## Bug Fixes

- `ActionCache` caches POSIX paths that hold a backslash. Cache versions for paths without one are unchanged
