---
"@effected/git": patch
---

## Bug Fixes

- Commit reports now escape U+061C, U+200E and U+200F. These bidirectional marks passed through raw, although every bidirectional control was documented as escaped
