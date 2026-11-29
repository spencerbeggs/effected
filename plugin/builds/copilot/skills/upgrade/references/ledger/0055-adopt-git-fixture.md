---
id: "0055"
title: "@effected/git/testing: GitFixture gives tests an isolated git environment and a seeded file:// remote"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "init\", \"--bare", "protocol\\.file\\.allow"]
changesets: ["plain-remotes-parse"]
---

The new `@effected/git/testing` entrypoint exports `GitFixture`. `GitFixture.layer` (beside `Git.layer`) runs every `Git` member under an isolated environment: no global or system config, prompts off, a fixed identity and date, `file://` allowed, and git's repository variables unset so a suite run from a hook still works. `GitFixture.makeRemote(dir, files)` builds a scoped, seeded bare repository and answers its `url`, `head` and a `push` that commits and pushes new content. Find test helpers that set `GIT_CONFIG_GLOBAL` or `GIT_AUTHOR_DATE` themselves, ran `git init --bare` to fake a remote, or enabled `protocol.file.allow`, and replace them. Import it only from test code.

Check the members against the installed `.d.ts`.
