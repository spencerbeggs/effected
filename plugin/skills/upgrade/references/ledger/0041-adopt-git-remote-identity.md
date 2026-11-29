---
id: "0041"
title: "@effected/git: GitRemote.identity and GitRemote.equals compare one repository across its URL forms"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.35.0"
detect: ["repositoryPath", "GitRemote\\.parse"]
closes: ["#1469"]
changesets: ["sharp-remotes-agree"]
---

`GitRemote.identity` gives an `Option` of a canonical `host/path` key, a branded string usable as a `Map` key or with `===`, equal across the HTTPS, ssh, scp and transport forms of one repository. `GitRemote.equals` compares two remotes by it. Find code that built its own repository key over `GitRemote.parse` or `repositoryPath` (host plus path, case-folded, `.git` stripped) and replace it.

- The host is always lowercased; the path is lowercased only on github.com, gitlab.com and bitbucket.org. Ports, userinfo and tokens never reach the key.
- A path remote, a `file://` URL or an address with a query, fragment or `..` segment has no identity, and a remote with no identity equals nothing, itself included. Compare local repositories another way.

Check the rules in the installed `.d.ts`.
