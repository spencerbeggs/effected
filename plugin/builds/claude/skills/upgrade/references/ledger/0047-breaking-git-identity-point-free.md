---
id: "0047"
title: "@effected/git: a point-free map(GitRemote.identity) no longer compiles, GitShape gains eleven required members, and sparseCheckoutSet answers what it left behind"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.36.0"
detect: ["[(]GitRemote\\.identity[),]", "GitShape", "Layer\\.succeed[(]Git,", "sparseCheckoutSet"]
closes: ["#1480"]
changesets: ["plain-remotes-parse"]
---

Three changes to `@effected/git`'s typed surface.

- `GitRemote.identity(remote, options?)` gained an optional second parameter (`{ foldCase?, minSegments?, strict? }`). Passing it point-free to an array method hands the method's index in as `options`, which is a type error (`Type 'number' has no properties in common with type 'GitRemoteIdentityOptions'`). Wrap each point-free use in a lambda: `remotes.map((remote) => GitRemote.identity(remote))`. `Option.flatMap(GitRemote.parse(text), GitRemote.identity)` still compiles. Every identity a call without options returned is unchanged, except that a host with an empty dot-separated label (`https://./x`, `https://a..b/o/n`) now gives `None` instead of a key.
- `GitShape` requires `clone`, `aheadBehind`, `followState`, `infoExcludeList`, `infoExcludeAdd`, `sparseCheckoutList`, `workTreeState`, `submoduleState`, `mergeFastForward`, `ignoredFiles` and `gitDir`. A hand-written full `GitShape` (a double built with `Layer.succeed(Git, { ... })`) fails to compile until it supplies them. Replace it with `Git.layerTest({ ...only the members the test uses })`, whose unstubbed members die naming themselves, or narrow the dependency to a `Pick<GitShape, ...>`; a `Pick` is unaffected.
- `Git.sparseCheckoutSet` succeeds with a `SparseCheckoutSetResult` (`leftBehind`, `untrackedDirectories`) instead of `void`. Code that ignored the result keeps compiling; a stub returning `Effect.void` for it, or an annotation of its result as `void`, does not. git never refuses a reapply: read the result to tell a clean one from one that left tracked files with local changes, or directories holding untracked files, on disk, and drop any `status` run after it that existed to learn this.

Check the signatures against the installed `.d.ts`.
