---
id: "0055"
title: "@effected/git/testing: GitFixture gives tests an isolated git environment, a seeded file:// remote and a record of every git spawn"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "init\", \"--bare", "protocol\\.file\\.allow", "GIT_TRACE2"]
changesets: ["plain-remotes-parse"]
---

The new `@effected/git/testing` entrypoint exports `GitFixture`. `GitFixture.layer` (beside `Git.layer`) runs every `Git` member under an isolated environment: no global or system config, prompts off, a fixed identity and date, `file://` allowed, and git's repository variables unset so a suite run from a hook still works. `GitFixture.makeRemote(dir, files)` builds a scoped, seeded bare repository and answers its `url`, `head` and a `push` that commits and pushes new content. Find test helpers that set `GIT_CONFIG_GLOBAL` or `GIT_AUTHOR_DATE` themselves, ran `git init --bare` to fake a remote, or enabled `protocol.file.allow`, and replace them. Import it only from test code.

- A push that would commit nothing fails `GitFixtureError` with code `"empty-commit"`, naming the branch in its message and its `branch` field.
- `GitFixture.recordSpawns(effect, { config? })` runs an effect and answers its result beside every git process its `Git` members spawned, read from git's trace2 stream: each spawn's `argv`, whether git started it itself (`child`), and the effective entries of the config keys you name. Replace test code that mocked the spawner only to assert on argv, or set `GIT_TRACE2_EVENT` itself. A failure of the effect loses the spawns; record `Effect.exit(effect)` to keep them.

Check the members against the installed `.d.ts`.
