---
id: "0087"
title: "@effected/git: GitShape gains two required members, workTreePatch and apply"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.38.0"
detect: ["GitShape", "Layer\\.succeed[(]Git,"]
closes: ["#1504"]
changesets: ["git-patch-apply-signing"]
---

`GitShape` requires two new members, `workTreePatch` and `apply`, so it now has 101. A hand-written full `GitShape` (a double built with `Layer.succeed(Git, { ... })`, or an object typed `GitShape`) fails to compile until it supplies both.

- Replace a hand-written full shape with `Git.layerTest({ ...only the members the test uses })` or `Git.makeTest(...)`, whose unstubbed members die naming themselves, or narrow the dependency to a `Pick<GitShape, ...>`. A `Pick` and a `makeTest` double are unaffected.
- To keep a full shape, add `workTreePatch: (cwd, ref, options?) => Effect<Uint8Array, ...>` and `apply: (cwd, patch, options?) => Effect<void, ...>`.

Check both members' signatures and error unions against the installed `.d.ts`.
