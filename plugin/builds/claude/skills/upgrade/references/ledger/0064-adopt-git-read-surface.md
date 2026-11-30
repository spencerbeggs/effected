---
id: "0064"
title: "@effected/git: ignoredFiles, gitDir, GitCommandError.refusal, recurseSubmodules on fetch and pull, and an empty worktree config scope"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["--ignored", "absolute-git-dir", "--git-dir", "recurse-submodules", "fatal:", "config\\.worktree"]
changesets: ["plain-remotes-parse"]
---

`Git` gained reads that replace hand-spawned git and stderr parsing. Find each and replace it.

- `ignoredFiles(cwd, { relative?, directory? })` lists the untracked paths git ignores (`.gitignore`, `info/exclude`, `core.excludesFile`), the twin of `untrackedFiles`. `directory: true` lists a wholly ignored directory once as `<dir>/` instead of file by file. Replace a spawned `git ls-files --others --ignored --exclude-standard`.
- `gitDir(cwd, options?)` answers the absolute, symlink-resolved repository directory this checkout uses: `.git`, `.git/worktrees/<name>` in a linked worktree, `.git/modules/<name>` in a submodule. Replace `rev-parse --git-dir` or `--absolute-git-dir`, and code that read a `.git` file to follow it. Use `commonDir` for what every worktree shares.
- `GitCommandError.refusal` is the `stderr` line that says why git refused, or `undefined`. With `access` set it is the line that reading came from, whatever its prefix (OpenSSH's unprefixed `Permission denied (publickey).` included); otherwise the last line that begins `fatal:`, `error:` or `ssh:`, passing over the transport trailers and a submodule clone's closing `fatal: clone of ... failed` when an earlier line says why. Replace code that split `stderr` to find a one-line message.
- `fetch`, `fetchAny` and `pull` take `recurseSubmodules` (`true`, `"on-demand"` or `false`). Replace a hand-added `-c fetch.recurseSubmodules=...`. Left out, git's own default applies, except under `GitRunOptions.untrusted`, which now passes `--no-recurse-submodules`.
- `configList(cwd, { scope: "worktree" })` answers `[]` when `extensions.worktreeConfig` is on and no `config.worktree` exists yet, where it used to fail with `unable to read config file`. Drop a `catchTag("GitCommandError")` written for that case.

Check the members against the installed `.d.ts`.
