---
id: "0055"
title: "@effected/git/testing: GitFixture gives tests an isolated git environment, a seeded file:// remote, a record of every git spawn, a recording Git double and fault injection"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "init\", \"--bare", "protocol\\.file\\.allow", "GIT_TRACE2", "Layer\\.succeed[(]Git,"]
changesets: ["plain-remotes-parse"]
---

The new `@effected/git/testing` entrypoint exports `GitFixture`. `GitFixture.layer` (beside `Git.layer`) runs every `Git` member under an isolated environment: no global or system config, prompts off, a fixed identity and date, only the `file` transport allowed (`GIT_ALLOW_PROTOCOL=file`, so a test never reaches the network; `GitFixture.runOptionsWith({ allowProtocol })` widens it for a loopback suite), and git's repository variables unset so a suite run from a hook still works. `GitFixture.makeRemote(dir, files)` builds a scoped, seeded bare repository and answers its `url`, `head` and a `push` that commits and pushes new content. Find test helpers that set `GIT_CONFIG_GLOBAL` or `GIT_AUTHOR_DATE` themselves, ran `git init --bare` to fake a remote, or enabled `protocol.file.allow`, and replace them. Import it only from test code.

- A push that would commit nothing fails `GitFixtureError` with code `"empty-commit"`, naming the branch in its message and its `branch` field.
- `GitFixture.recordSpawns(effect, { config? })` runs an effect and answers its result beside every git process its `Git` members spawned, read from git's trace2 stream: each spawn's `argv`, its `cwd` and `command`, whether git started it itself (`child`), and the effective entries of the config keys you name. Replace test code that mocked the spawner only to assert on argv, or set `GIT_TRACE2_EVENT` itself. A failure of the effect loses the spawns; record `Effect.exit(effect)` to keep them.
- `GitFixture.recorder()` is a recording `Git` double for "member X was not called" assertions: `wrap(git)` wraps every member of a service (`Layer.succeed(Git, recorder.wrap(Git.makeTest({ ... })))`), and `layer` wraps the `Git` it is given (`recorder.layer.pipe(Layer.provide(Git.layer))`). `calls`, `callsTo(member)` and `called(member)` read what ran; a call is recorded when its effect runs, not when the member is called. Replace hand-written `Git` wrappers that counted calls.
- `GitFixture.faults(handlers)` answers `{ wrap, layer }`: a `Git` with chosen members replaced, each handler receiving the `original` member and the call's arguments and returning the member's own type, so one member can be slow, racy or failing while the rest run for real. Replace a hand-written `Git` wrapper that injected a failure or a delay, or a `Git.makeTest` double built only to fail one member. Compose it under a recorder as `recorder.layer.pipe(Layer.provide(faults.layer), Layer.provide(Git.layer))`, and assert that the fault ran (a counter in the handler).
- Provide the recorder's layer (and a faults layer) at the outermost composition, over the `Git` layer itself. A nested `Effect.provide` of a layer that depends on `Git` (the code under test's own service layer) reuses the outer, already-built instance, which captured the unwrapped `Git`, so the recorder stays empty and an absence assertion passes for the wrong reason. okfit's hand-written wrapper did exactly that. Pair every absence assertion with a positive `called` on a member the program must reach.

Check the members against the installed `.d.ts`.
