---
id: "0073"
title: "@effected/git: GitShape gains two required members, operationInProgress and submoduleUrlBase"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.37.0"
detect: ["GitShape", "Layer\\.succeed[(]Git,"]
closes: ["#1490", "#1491"]
changesets: ["git-ignore-submodules-operation"]
---

`GitShape` requires two new members, `operationInProgress` and `submoduleUrlBase`, so it now has 99. A hand-written full `GitShape` (a double built with `Layer.succeed(Git, { ... })`, or an object typed `GitShape`) fails to compile until it supplies both.

- Replace a hand-written full shape with `Git.layerTest({ ...only the members the test uses })` or `Git.makeTest(...)`, whose unstubbed members die naming themselves, or narrow the dependency to a `Pick<GitShape, ...>`. A `Pick` and a `makeTest` double are unaffected.
- To keep a full shape, add `operationInProgress: (cwd) => Effect<Option<WorkTreeOperation>, ...>` and `submoduleUrlBase: (cwd) => Effect<string, ...>`.

Check both members' signatures against the installed `.d.ts`.
