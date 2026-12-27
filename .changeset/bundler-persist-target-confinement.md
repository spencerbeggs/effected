---
"@effected/bundler": patch
---

## Bug Fixes

- A persist path through a dangling symbolic link is now judged by where the link leads: a destination outside the workspace is refused as `outside-workspace`, where it was accepted at the link's own path
- A persist path that cannot be resolved (a link loop, an unreadable directory) is now refused as `outside-workspace`, where it was accepted as written
