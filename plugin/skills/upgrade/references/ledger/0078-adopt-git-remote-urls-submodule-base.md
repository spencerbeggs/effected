---
id: "0078"
title: "@effected/git: remoteUrl asWritten, Gitmodules.resolveUrl with Git.submoduleUrlBase, and GitRemote.resolveLocalPath resolve remote and submodule URLs as git does"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.37.0"
detect: ["remoteUrl", "get-url", "Gitmodules", "GitRemote\\.localPath", "submodule init"]
closes: ["#1490", "#1491"]
changesets: ["git-ignore-submodules-operation"]
---

Find code that does this work by hand and replace it.

- `Git.remoteUrl(cwd, { remote, asWritten: true })` answers the URL as it is written in config, before any `url.<base>.insteadOf` rewrite, following git's rule that an empty `url` value clears every URL before it. Without `asWritten` it answers `git remote get-url` as before. Use it when you compare a remote with a declared address, or write it back to a file.
- `Gitmodules.resolveUrl(base, url)` resolves a relative submodule URL (`./x`, `../x`) against a base as `git submodule init` does, and returns any other URL unchanged. It answers none where git would fail or mis-resolve: an empty base, a `..` that climbs into a URL's host or past an empty, `.` or `..` segment, and a backslash-relative `.\x` or `..\x`, which git on POSIX writes as a literal file name. `Git.submoduleUrlBase(cwd)` answers the base git uses: the URL of the current branch's remote, else of the only remote, else of `origin`, else the work tree root. Replace a hand-rolled path join of `.gitmodules` URLs against `origin`.
- `GitRemote.resolveLocalPath(remote, { base, home? })` answers the absolute path a local remote names, joined textually under `base` (no `..` collapse) and expanding `~` only when `home` is given. Use it where you resolved `GitRemote.localPath` yourself; `sameLocal` now takes the same `home` (entry 0076).

Check the signatures and the none cases against the installed `.d.ts`.
