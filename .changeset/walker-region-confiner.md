---
"@effected/walker": minor
---

## Features

- `makeRegionConfiner` prepares `confineByRegion` for many paths. It looks the regions up once and answers a function that confines a path, with the same answers and refusals. Directories listed in `from`, such as a project's root, are walked once too, so a path under one is walked from there
- `makeRegionConfinerSync` is the same over a caller-supplied file system port
