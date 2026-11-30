---
id: "0065"
title: "@effected/git: GitRemote.redactText masks credentials in free text, and localPath and sameLocal compare local remotes by the directory they name"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GitRemote\\.equals", "GitRemote\\.redact", "file://"]
changesets: ["plain-remotes-parse"]
---

`GitRemote` gained three statics. Find code that does their work by hand and replace it.

- `GitRemote.redactText(text)` masks every credential in free text that holds remote addresses: a log line, an error message, git's stderr. Each whitespace- or quote-delimited token that parses as a URL with userinfo or a query goes through `GitRemote.redact`, and every other token through the same backstop that scrubs `GitCommandError.stderr`. Replace a regex that masked `user:token@` in a message before logging it. A password holding a space or a quote is only partly masked.
- `GitRemote.localPath(remote)` answers the path a local remote names, as git reads it: a path form verbatim, or a `file://` URL's path percent-decoded, and `none` for anything else. It touches nothing. Replace code that stripped `file://` by hand.
- `GitRemote.sameLocal(self, that, { base? })` answers whether two local remotes name one directory, resolving each with `FileSystem.realPath` against `base` (default the process working directory; pass the repository's working directory for a remote read from its config). It needs `FileSystem | Path` in `R`. `GitRemote.equals` answers `false` for every local remote, so code that compared local remotes with it, or with string equality on paths, gets the wrong answer for `../r.git` against `file:///srv/r.git`; replace it. It compares directories, not repositories: `/srv/r` and `/srv/r.git` differ.

Check the statics against the installed `.d.ts`.
