---
id: "0080"
title: "@effected/files: a non-lock entry at the lock path fails AtomicFile.update at once with AtomicFileLockConflictError instead of AtomicFileLockedError after the wait"
kind: breaking
shows: behavioural
applies:
  "@effected/files": ">=0.8.0"
detect: ["AtomicFileLockedError", "AtomicFile\\.update"]
changesets: ["files-atomic-update-step-error"]
---

Only a regular file at the lock path is a held lock now. A directory, a symbolic link (dangling or not, under `confineTo` or not), a FIFO or any other entry fails `AtomicFileLockConflictError { path, lock, entry }` the first time the exclusive create finds the path taken. It used to be waited on for the whole timeout and reported as `AtomicFileLockedError`. Nothing is read, written or removed, and `entry` names what is there (`"Directory"`, `"SymbolicLink"`, ...).

- Find handlers of `AtomicFileLockedError` and give `AtomicFileLockConflictError` its own case, or the same one: otherwise it passes through unhandled. The compiler flags this only where a signature or a `catchTags` result names the old error union; check the rest by hand.
- Under `confineTo`, a link at the lock path used to fail the confinement refusal; it is now this conflict, so a handler that read a refusal as "link at the lock" moves here.
- A stale regular-file lock is still never broken: it still waits and fails `AtomicFileLockedError`.

Check the error and its `entry` values against the installed `.d.ts`.
