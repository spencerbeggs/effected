---
id: "0047"
title: "@effected/git: GitRemote.identity takes an options parameter, so a point-free map(GitRemote.identity) no longer compiles"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.36.0"
detect: ["[(]GitRemote\\.identity[),]"]
closes: ["#1480"]
changesets: ["plain-remotes-parse"]
---

`GitRemote.identity(remote, options?)` gained an optional second parameter, `{ foldCase? }`. Passing it point-free to an array method hands the method's index in as `options`, which is a type error (`Type 'number' has no properties in common with type 'GitRemoteIdentityOptions'`).

- Wrap each point-free use in a lambda: `remotes.map((remote) => GitRemote.identity(remote))`.
- Every identity a call without options returned is unchanged; the default `foldCase` is `"known-hosts"`.

Check the signature against the installed `.d.ts`.
