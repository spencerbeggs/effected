---
id: "0048"
title: "@effected/git: GitRemote.parseIdentity keys shorthand and scheme-less repository text, and foldCase folds the path on every host"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GitRemote\\.identity", "GitRemote\\.parse"]
closes: ["#1480"]
changesets: ["plain-remotes-parse"]
---

`GitRemote.parseIdentity(text, { defaultHost?, foldCase? })` gives the identity key of text a repository is written as in a config file: any git remote (the same key `GitRemote.identity` gives), scheme-less `host/path` (`github.com/o/n`), a bracketed `[::1]/a/b`, or shorthand `owner/name` on `defaultHost` (`None` without one). A key round-trips through it when its host holds a `.` or is bracketed. Find code that expanded `owner/name` or prefixed `https://` before `GitRemote.parse` and `identity`, and replace it.

- A first segment with no `.`, `:` or bracket reads as a shorthand owner, so `localhost/o/n` lands on `defaultHost`. Write a dotless host as a URL.
- `foldCase: "always"` on `identity` or `parseIdentity` lowercases the path on every host, for a key such as a config key that must not differ by case. Delete a hand-applied `toLowerCase()` on the key.

Check the rules in the installed `.d.ts`.
