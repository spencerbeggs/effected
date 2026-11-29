---
id: "0062"
title: "@effected/git: Git.layer requires FileSystem and Path beside ChildProcessSpawner, and every member's R is never"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.36.0"
detect: ["Git\\.layer([^A-Za-z]|$)", "ChildProcessSpawner\\.layer", "NodeChildProcessSpawner"]
changesets: ["plain-remotes-parse"]
---

`Git.layer` now requires `ChildProcessSpawner | FileSystem | Path` and resolves all three once, when it is built. A layer graph that provides `Git.layer` with a spawner alone no longer builds: the compiler reports `FileSystem` and `Path` left in the requirements where the program is run or the layer is typed. Most programs already provide `NodeServices.layer` (or `@effect/platform-bun`'s), which carries all three, and are unaffected.

- Find each place `Git.layer` is provided. Where only a spawner layer sits under it, provide the platform layer that supplies `FileSystem` and `Path` too (`NodeServices.layer`). A layer you annotated as `Layer.Layer<X, never, ChildProcessSpawner>` over `Git.layer` now needs `FileSystem.FileSystem | Path.Path` added to its requirements.
- `workTreeState`, `submoduleState`, `mergeFastForward`, `infoExcludeList` and `infoExcludeAdd` no longer carry `FileSystem | Path` in their own `R`. Remove any `Effect.provide` or `Effect.provideService` you wrapped around a call of them to discharge it. An `Effect.provide(context)` of a context captured outside a `Git.withRunOptions` scope also replaced that scope's run options and silently turned `untrusted` off; drop it rather than keeping it as harmless.
- A `Pick<GitShape, ...>` or a `Git.makeTest` double is unaffected; a hand-written type that spelled those members' old `R` needs it removed.

Check the requirements against the installed `.d.ts`.
