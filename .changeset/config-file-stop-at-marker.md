---
"@effected/config-file": minor
---

## Features

- `ConfigResolver.upwardWalk` takes `stopAtMarker`, which stops the walk at the nearest directory that holds an entry such as `.git`, without running git
- When no marker is met the walk still runs to the filesystem root. Set `requireMarker: true` to find nothing instead, and `acceptMarker` to refuse a marker you do not trust
