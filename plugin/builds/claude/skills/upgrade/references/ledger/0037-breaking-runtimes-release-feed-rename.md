---
id: "0037"
title: "runtimes: GitHubClient is GitHubReleaseFeed, and GitHubRelease is GitHubReleaseEntry"
kind: breaking
shows: typed
applies:
  "@effected/runtimes": ">=0.26.0"
detect: ["GitHubClient\\.layerDefault", "effected[./]runtimes[./]GitHubClient", "GitHub(Client|ClientShape|Release)([^A-Za-z].*)?from [\"']@effected/runtimes[\"']"]
exclude: ["*.md"]
closes: ["#1822"]
changesets: ["runtimes-release-feed-rename"]
---

- `@effected/runtimes` renames its `GitHubClient` service to `GitHubReleaseFeed` and `GitHubClientShape` to `GitHubReleaseFeedShape`. Rename every import from `@effected/runtimes`, every `GitHubClient.layer`, `GitHubClient.layerDefault` and `GitHubClient.of`, and every test double you provide for it. Leave a `GitHubClient` imported from `@effected/github` alone: it is a different service and keeps its name.
- The schema class `GitHubRelease` from `@effected/runtimes` is `GitHubReleaseEntry`. `@effected/github`'s `GitHubRelease` service is unchanged.
- The patterns find single-line imports. Also read every multi-line import from `@effected/runtimes` for the three old names.
- The service key is now `@effected/runtimes/GitHubReleaseFeed`, and the spans are `effected.runtimes.GitHubReleaseFeed.listTags` and `effected.runtimes.GitHubReleaseFeed.listReleases`. Update any dashboard, alert or span filter that names `effected.runtimes.GitHubClient`. The compiler does not find those.
