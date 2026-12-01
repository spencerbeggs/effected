---
id: "0076"
title: "@effected/git: GitRemote.sameLocal is false for a ~ path without home, and configGetAll keeps empty values"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.37.0"
detect: ["sameLocal", "configGetAll"]
closes: ["#1490", "#1491"]
changesets: ["git-ignore-submodules-operation"]
---

Two reads now answer what git answers. The compiler sees neither.

- `GitRemote.sameLocal(self, that, options?)` answers `false` when either side is a `~` or `~/...` path and `options.home` is unset. It used to join `~/r` under `base` as a literal directory named `~`. Pass `home` (the user's home directory, from your own config or environment service) when you compare remotes a user wrote with `~`; a `~user/...` form is always `false`. Find each `sameLocal` call that may see such a remote, and add `home`.
- `Git.configGetAll(cwd, key)` keeps an empty value as `""` instead of dropping it. An empty value is meaningful to git (an empty `remote.<name>.url` clears every URL before it). Find code that indexed into the answer or counted it, and handle `""`; a loop that skipped falsy values keeps working.

Check `GitRemoteLocalOptions` and the `configGetAll` TSDoc against the installed `.d.ts`.
