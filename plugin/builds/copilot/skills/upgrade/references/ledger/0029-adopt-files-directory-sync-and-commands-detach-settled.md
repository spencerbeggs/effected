---
id: "0029"
title: "files, commands, xdg: directory sync, lock refresh, settled detach, spec defaults"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.18.0"
  "@effected/commands": ">=0.31.0"
  "@effected/xdg": ">=0.40.0"
detect: ["AtomicFile\\.(write|create|update|withLock)", "AtomicDirectory\\.write", "Run\\.detach", "AppDirs\\.layer"]
exclude: ["*.md", "**/__test__/**"]
closes: ["#1806"]
changesets: ["files-sync-directory-and-lock-refresh", "commands-detach-settled", "xdg-spec-defaults"]
---

Each is optional; adopt where the site has the need.

- A file that must survive a power loss (a token store, a ledger): pass `syncDirectory: true` to `AtomicFile.write`, `create` or `update`, or as `AtomicDirectory.write`'s third argument. A sync failure after the target was replaced carries `replaced: true`. It fails on Windows.
- A lock held across slow work: pass `refreshEvery` to `AtomicFile.withLock` in place of a hand-rolled heartbeat. `AtomicFile.update` takes `mode`.
- A `Run.detach` followed by a sleep and a liveness check: use `Run.detachSettled(command, { settle })`, which answers `Option.some(pid)` when the child is still running after the window, `Option.none()` when it exited zero inside it, and fails when it exited non-zero or a signal ended it.
- An app that should use the XDG spec's default directories where no variable is set and no native directory applies: set `specDefaults: true` on `AppDirs`.
