---
id: "0053"
title: "@effected/git: GitRunOptions.untrusted neutralises repository-controlled commands in the read members, and unset removes inherited variables"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["core\\.fsmonitor", "core\\.hooksPath", "GIT_DIR", "GIT_INDEX_FILE", "withRunOptions"]
changesets: ["plain-remotes-parse"]
---

`Git.withRunOptions({ untrusted: true })` (or `Git.layerRunOptions`) makes the local read members (`status`, `workTreeState`, the diffs, `show`, `log`, `commitInfo`, the ref, config and submodule reads, and the rest the installed `GitRunOptions` TSDoc lists) run with the fsmonitor hook, hooks, the `ext::` transport, signature verification, the repository's own filter drivers and gpg programs, and git-inside-a-submodule switched off. Find code that read a checkout it does not trust (a cloned pull request, a downloaded repository) with hand-added `-c core.fsmonitor=false` or `-c core.hooksPath=...` overrides, and replace them.

- It is not a sandbox. It does not make a mutating member or a network member safe: a repository-set `remote.<name>.uploadpack`, `core.sshCommand`, `credential.helper` or `url.<base>.insteadOf` still applies to `fetch`, `lsRemote`, `clone` and `push`, and a driver your own config defines still runs. Keep untrusted checkouts away from those members.
- It costs up to three extra local `git` runs before each spawn, and a nested scope cannot switch it off.
- `unset: ["GIT_DIR", "GIT_INDEX_FILE"]` removes variables from each spawn's inherited environment, so a tool run from a git hook reads the repository it names rather than the hook's. Replace code that deleted them from `process.env`. A key the spawn sets itself is never removed.

Check the exact coverage in the installed `GitRunOptions` TSDoc.
