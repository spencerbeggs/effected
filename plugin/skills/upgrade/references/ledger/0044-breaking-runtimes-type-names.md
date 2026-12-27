---
id: "0044"
title: "runtimes: GitHubError, ListOptions and Source take resolver-specific names"
kind: breaking
shows: typed
applies:
  "@effected/runtimes": ">=0.26.0"
detect: ["(^|[^A-Za-z0-9_$])(GitHubError|ListOptions|Source)([^A-Za-z0-9_$].*)?from [\"']@effected/runtimes[\"']"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["runtimes-resolver-type-names"]
---

- `@effected/runtimes` renames three exports. `GitHubError` is `GitHubReleaseFeedError`, `ListOptions` is `GitHubReleaseFeedListOptions`, and `Source` is `ResolutionSource`. Rename each import and use.
- `Source` is a value as well as a type, so untyped code that imports it fails when it runs, not when it compiles.
- `GitHubError` from `@effected/github`, `ListOptions` from `@effected/cli-kit` and `Source` from `@effected/facts` are different exports and keep their names. Act only on an import from `@effected/runtimes`.
- The pattern finds single-line imports. Read every multi-line import from `@effected/runtimes` for the three names.
- The `source` field of `ResolvedVersions` and its values are unchanged.
