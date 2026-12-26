---
"@effected/runtimes": minor
---

## Breaking Changes

### The GitHub release feed has a new name

The `GitHubClient` service is now `GitHubReleaseFeed`, and the release schema `GitHubRelease` is now `GitHubReleaseEntry`. There are no aliases for the old names.

| Before | After |
| :--- | :--- |
| `GitHubClient` | `GitHubReleaseFeed` |
| `GitHubClientShape` | `GitHubReleaseFeedShape` |
| `GitHubRelease` (schema identifier included) | `GitHubReleaseEntry` |
| service key `@effected/runtimes/GitHubClient` | `@effected/runtimes/GitHubReleaseFeed` |
| span `effected.runtimes.GitHubClient.listTags` | `effected.runtimes.GitHubReleaseFeed.listTags` |
| span `effected.runtimes.GitHubClient.listReleases` | `effected.runtimes.GitHubReleaseFeed.listReleases` |

**Migration:** rename the imports and every layer reference, such as `GitHubClient.layerDefault` to `GitHubReleaseFeed.layerDefault`. Update any dashboard or alert that selects the old span names.
