---
"@effected/runtimes": minor
---

## Breaking Changes

### Three exports have new names

Each old name was also exported by another kit package. There are no aliases for the old names.

| Before | After |
| :--- | :--- |
| `GitHubError` (type) | `GitHubReleaseFeedError` |
| `ListOptions` (interface) | `GitHubReleaseFeedListOptions` |
| `Source` (schema value and type) | `ResolutionSource` |

`Source` is a runtime export, so JavaScript that imports it breaks as well as TypeScript that names it. No error tag, service key or span name changes with these renames.

**Migration:** rename the imports.
