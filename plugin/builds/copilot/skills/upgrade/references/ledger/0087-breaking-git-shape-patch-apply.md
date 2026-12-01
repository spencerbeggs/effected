---
id: "0087"
title: "@effected/git: GitShape gains three required members, workTreePatch, apply and configListWithScope"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.38.0"
detect: ["GitShape", "Layer\\.succeed[(]Git,"]
closes: ["#1504", "#1507"]
changesets: ["git-patch-apply-signing"]
---

`GitShape` requires three new members, `workTreePatch`, `apply` and `configListWithScope`, so it now has 102. A hand-written full `GitShape` (a double built with `Layer.succeed(Git, { ... })`, or an object typed `GitShape`) fails to compile until it supplies them.

- Replace a hand-written full shape with `Git.layerTest({ ...only the members the test uses })` or `Git.makeTest(...)`, whose unstubbed members die naming themselves, or narrow the dependency to a `Pick<GitShape, ...>`. A `Pick` and a `makeTest` double are unaffected.
- To keep a full shape, add `workTreePatch: (cwd, ref, options?) => Effect<Uint8Array, ...>`, `apply: (cwd, patch, options?) => Effect<void, ...>` and `configListWithScope: (cwd) => Effect<ReadonlyArray<ScopedConfigEntry>, ...>`.

Check the members' signatures and error unions against the installed `.d.ts`.
