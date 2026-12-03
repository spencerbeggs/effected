---
"@effected/memfs": minor
---

## Features

`normalizationSensitive: false` models a volume that treats canonically equivalent Unicode spellings as one name while keeping the spelling a name was created with, as APFS does; combined with `caseSensitive: false` it is default APFS.
