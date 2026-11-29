---
"@effected/git": patch
---

## Documentation

- `Git.lsRemote` and `GitCommand.lsRemote` now say that git matches a pattern against the end of a refname at a `/`, so `pkg@1.0.0` also lists `@scope/pkg@1.0.0`. Pass a qualified `refs/tags/<tag>`, or compare `LsRemoteEntry.shortName` exactly.
