---
id: "0048"
title: "@effected/git: GitRemote.parseIdentity keys exact owner/name shorthand and scheme-less text, and identity takes foldCase, strict and minSegments"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GitRemote\\.identity", "GitRemote\\.parse"]
closes: ["#1480"]
changesets: ["plain-remotes-parse"]
---

`GitRemote.parseIdentity(text, { defaultHost?, foldCase?, minSegments?, strict? })` gives the identity key of text a repository is written as in a config file: any git remote (the same key `GitRemote.identity` gives), scheme-less `host/path` (`github.com/o/n`), a bracketed `[::1]/a/b`, or shorthand on `defaultHost` (`None` without one). A shorthand is exactly `owner/name`: `a`, `a/b/c` and `localhost/o/n` give `None`. A key round-trips through it when its host holds a `.` or is bracketed. Find code that expanded `owner/name` or prefixed `https://` before `GitRemote.parse` and `identity`, and replace it.

- A first segment with no `.`, `:` or bracket reads as a shorthand owner, so write a dotless host such as `localhost` as a URL.
- `foldCase: "always"` lowercases the path on every host, for a key such as a config key that must not differ by case. Delete a hand-applied `toLowerCase()` on the key.
- `strict: true` gives `None` for decorated text the default would normalise: an empty path segment (`//` anywhere, or more than one trailing `/`), a trailing `/` on shorthand (`owner/name/`), a name that is only `.git`, a name ending in more than one `.git`. One trailing `/` on a URL or scp form (`https://github.com/a/b/`, a browser copy) is accepted, as git accepts it, and so is one on scheme-less `host/path` text (`example.com/a/b/`, `[::1]/a/b/`). `minSegments: n` gives `None` for a path with fewer segments, and throws a `RangeError` for a value that is not a non-negative integer. Replace hand-written checks that rejected such text before or after keying it. Both apply to `identity` and `parseIdentity`; without them every result is unchanged.

Check the rules in the installed `.d.ts`.
