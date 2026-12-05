---
id: "0051"
title: "AtomicFile.withLock judges another tool's { pid, at } lock record by its process and its date"
kind: behaviour
shows: behavioural
applies:
  "@effected/files": ">=0.12.0"
detect:
  - "withLock\\("
  - "AtomicFileLockBusyError"
exclude:
  - "*.md"
closes: [1582]
changesets: ["files-lock-record-confinement"]
---

A lock file holding a JSON record with a numeric `pid` and `at` but no `token`, as a tool other than the kit writes it, was judged by the file's modification time alone. `AtomicFile.withLock` now reads the record, when its `pid` is a positive safe integer:

- **A dead holder's lock is taken over.** With `owner` given, the record's `pid` is probed through `owner.isAlive` (when the record names this host or no host), and a lock whose process is gone is taken at once where the caller used to get `AtomicFileLockBusyError` until the file aged out.
- **Age counts from `at`, no longer from the modification time.** A record dated longer ago than `staleAfter` is taken over even when the file was touched a moment ago, and a record with a recent `at` is respected even when the file's modification time is old. A tool that refreshes its lock by touching the file, without rewriting `at`, loses the lock at `staleAfter`.
- **`AtomicFileLockBusyError.holder` is now set** for such a record, where it was absent.
- A lock file that holds no such record (empty, not JSON, or a tokenless record whose `pid` is `0` or not an integer) is judged by modification time as before, and nothing is probed for it.

Where the search finds a lock path that another program also writes (the project's own older code, a script, a second tool), read what that program writes. If it writes `{ pid, at }`, make sure `at` is epoch milliseconds (an `at` in seconds is read as seconds while that makes the lock live) and is rewritten whenever the lock is refreshed, and set `staleAfter` above the longest hold. A test that plants such a record and expects `AtomicFileLockBusyError` with no `holder`, or a takeover by modification time, must expect the new rule.

Check `AtomicFileWithLockOptions` in the installed package's `.d.ts`.

If that program can hold the lock from another host or container over a shared directory, make it record `host`: a record with no `host` has its process id probed on this host, and a holder that is not found there loses its lock while it runs.
