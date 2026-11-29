---
id: "0053"
title: "@effected/git: GitRunOptions.untrusted neutralises repository-controlled commands on reads and writes, with opt-in per-scope discovery reuse, and unset removes inherited variables"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["core\\.fsmonitor", "core\\.hooksPath", "GIT_PROXY_COMMAND", "--upload-pack", "GIT_DIR", "GIT_INDEX_FILE", "withRunOptions", "GIT_TRACE2"]
changesets: ["plain-remotes-parse"]
---

`Git.withRunOptions({ untrusted: true })` (or `Git.layerRunOptions({ untrusted: true })`) neutralises what a repository's own configuration can make git run, on every `Git` member, for a checkout you do not trust (a cloned pull request, a downloaded repository, a mounted submodule). Find code that read or wrote such a checkout with hand-added `-c core.fsmonitor=false`, `-c core.hooksPath=...`, an emptied `GIT_PROXY_COMMAND` or an explicit `--upload-pack`, and replace them. It is not a sandbox, and once on, a nested scope cannot switch it off.

- Every member, read or write, runs with: the fsmonitor hook and every hook off (`reference-transaction` and `post-merge` included); `ext::` and `fd::` refused; `log.showSignature` off; repository-set gpg programs put back to yours or git's default; the clean, smudge and process commands of filter drivers the repository's own config defines put back to yours, or emptied; git's default program in place of a repository-set `remote.<name>.uploadpack` or `receivepack`; and a repository-set `core.gitProxy` neutralised.
- Read-only members (the local reads, `lsRemote` and `remoteHead`) also keep `status` and the diffs from running git inside a submodule's checkout. Mutating members, the ones whose TSDoc opens `Mutating:`, get the write-safe subset: everything above without the submodule pins, because a commit or a stash must see a submodule's changes.
- A driver your global config defines (git-lfs installed globally) keeps your commands, so `add`, `commit`, `checkout` and `mergeFastForward` still filter under the mode. A driver only the repository's config defines (`git lfs install --local`) is emptied on writes too: run those members outside the mode where you need that filter, or define the driver in your own config.
- Neither covers `credential.helper`, `url.<base>.insteadOf`, `remote.<name>.url`, `http.*`, `remote.<name>.vcs`, `core.sshCommand` (the kit reads it to build its batch-mode ssh pin, so a repository-set one still runs on an ssh remote unless you set `GIT_SSH_COMMAND`), merge drivers, editors, the configuration of a submodule a write recurses into, `submoduleForeach`'s command, git-lfs's own programs, or a config changed between its read and the command. Keep those out of reach of an untrusted checkout yourself.
- It costs up to three local discovery reads before each spawn (`rev-parse --show-toplevel`, the config with its scopes, the root's `.gitmodules`), re-read every time so a changed config is never trusted; okfit measured 10 spawns becoming 40 and a median run going from 0.76 s to 0.86 s.
- To pay that once per scope, wrap a short block in `Git.withRunOptions({ untrusted: { reuse: "scope" } })`: discovery is read once per scope and repository root (okfit's 40 back to about 13), at the cost of trusting the config read at the scope's first spawn until the scope ends. Nesting only narrows: a nested reuse starts its own cache, a nested `true` re-reads before every spawn, and `false` or no `untrusted` shares the enclosing cache. Any of the 50 mutating members run in the scope clears its own scope's cache and every enclosing scope's. `Git.layerRunOptions` refuses reuse in its type, and a cast value dies when the layer is built, so install `true` program-wide and wrap each command in a reuse scope. A config changed during the scope by anything other than a `Git` member is not covered.
- A filter driver or submodule whose name holds `=` is covered too: the mode writes that key through `GIT_CONFIG_COUNT` entries appended after yours, since `-c` splits at the first `=`. Drop any guard you wrote to refuse such repositories.
- To prove the mode is on in a test, use `GitFixture.recordSpawns` from `@effected/git/testing` and assert `core.fsmonitor=false` in each spawn's argv, with an unwrapped call as the control.
- `unset: ["GIT_DIR", "GIT_INDEX_FILE"]` removes variables from each spawn's inherited environment, so a tool run from a git hook reads the repository it names rather than the hook's. Replace code that deleted them from `process.env`. A key the spawn sets itself is never removed.

Check the exact coverage in the installed `GitRunOptions` TSDoc and the option's shape in the installed `.d.ts`.
