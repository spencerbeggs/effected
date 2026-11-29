---
id: "0053"
title: "@effected/git: GitRunOptions.untrusted neutralises repository-controlled commands in the read members, and unset removes inherited variables"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["core\\.fsmonitor", "core\\.hooksPath", "GIT_DIR", "GIT_INDEX_FILE", "withRunOptions", "GIT_TRACE2"]
changesets: ["plain-remotes-parse"]
---

`Git.withRunOptions({ untrusted: true })` (or `Git.layerRunOptions`) makes the local read members (`status`, `workTreeState`, the diffs, `show`, `log`, `commitInfo`, the ref, config and submodule reads, and the rest the installed `GitRunOptions` TSDoc lists) run with the fsmonitor hook, hooks, the `ext::` transport, signature verification, the repository's own filter drivers and gpg programs, and git-inside-a-submodule switched off. Find code that read a checkout it does not trust (a cloned pull request, a downloaded repository) with hand-added `-c core.fsmonitor=false` or `-c core.hooksPath=...` overrides, and replace them.

- It is not a sandbox. It does not make a mutating member or a network member safe: a repository-set `remote.<name>.uploadpack`, `core.sshCommand`, `credential.helper` or `url.<base>.insteadOf` still applies to `fetch`, `lsRemote`, `clone` and `push`, and a driver your own config defines still runs. Keep untrusted checkouts away from those members.
- It costs up to three local discovery reads before each spawn (the config with its scopes, `rev-parse --show-toplevel`, the work tree's `.gitmodules`), re-read every time so a changed config is never trusted; okfit measured 10 spawns becoming 40 and a median run going from 0.76 s to 0.86 s. A nested scope cannot switch it off.
- To pay that discovery once per scope instead, wrap the read-heavy block in `Git.withRunOptions({ untrusted: { reuse: "scope" } })`: the three discovery results are read once per scope and repository root, and any mutating member in the scope clears them. It is refused on `Git.layerRunOptions`, and plain `untrusted: true` still re-reads before every spawn. Check the option's shape in the installed `.d.ts` before relying on it.
- Do not wrap `add`, `commit` or `checkout` in it in a repository whose clean or smudge filters you need (git-lfs set up in the repository's own config): the mode empties every filter driver the repository defines, so content would be staged or checked out unfiltered. Run those outside the mode, in a repository you trust.
- A filter driver or submodule whose name holds `=` is covered too: the mode writes that key through `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_<n>` / `GIT_CONFIG_VALUE_<n>` entries appended after yours, since `-c` splits at the first `=`. Drop any guard you wrote to refuse such repositories before reading them.
- To prove the mode is on in a test, use `GitFixture.recordSpawns` from `@effected/git/testing` and assert `core.fsmonitor=false` in each spawn's argv.
- `unset: ["GIT_DIR", "GIT_INDEX_FILE"]` removes variables from each spawn's inherited environment, so a tool run from a git hook reads the repository it names rather than the hook's. Replace code that deleted them from `process.env`. A key the spawn sets itself is never removed.

Check the exact coverage in the installed `GitRunOptions` TSDoc.
