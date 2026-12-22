---
"@effected/walker": minor
---

## Features

- `Walker.ascendToMarker` and `Walker.ascendToMarkerSync` take an `accept` option that judges each marker found. The walk goes on past a refused marker, so a `.git` another user planted in a shared parent directory does not have to end it. In the Effect form the predicate's error and requirements appear in the walk's type
