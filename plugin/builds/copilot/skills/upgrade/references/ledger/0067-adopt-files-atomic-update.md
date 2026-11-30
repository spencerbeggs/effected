---
id: "0067"
title: "@effected/files: AtomicFile.update is a locked read-modify-write, so two writers of one file never lose each other's edits"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.7.0"
detect: ["AtomicFile\\.readText", "AtomicFile\\.write", "readFileString"]
changesets: ["absent-files-answer"]
---

`AtomicFile.update(target, transform, options?)` reads a file as `readText` does, hands its text to `transform`, and writes the result through `AtomicFile.write`, holding an exclusive-create sibling lock (`<target>.lock`) across all three. A hand-rolled read, transform and write loses an edit when two runs overlap: both read the same bytes and the second rename discards the first writer's result. Find each read-edit-write of a file another process, or a second run of your own tool, may also edit (a user config, a shared manifest), and replace it.

- The transform takes a `string` and returns `Effect<string, E, R>`; `E` and `R` pass through. An absent target fails `AtomicFileGoneError` before the transform runs, so a file a user deleted is never recreated. Pass `mayCreate: true` to create it instead: the transform then takes an `Option<string>`.
- The error channel is `E | AtomicFileUpdateError`: `PlatformError` plus three tagged errors. `AtomicFileLockedError { path, lock }` means another writer held the lock for the whole wait (five seconds by default, retried every 25 milliseconds; `lock: { path?, timeout?, retry? }` changes both). A lock left by a process that died is never broken: report `lock`, or remove it once you know the holder is gone. `AtomicFileChangedError { path }` means a writer that skips the lock changed the file during the transform; nothing was written, so run the update again. `AtomicFileGoneError { path }` means the file was absent or removed. Route them with `catchTag`, and keep your existing `mapError` for the `PlatformError`.
- The lock is removed on success, failure and interruption. It is not reentrant: a transform that updates the same file fails `AtomicFileLockedError`. Every writer of one file must name the same lock; the default is built from the path as passed, not its real path.
- `confineTo` confines the read, the write and the lock. The result is written even when it equals the text read, so skip the call yourself when nothing changed.
- Replace an in-process semaphore you added around a read-modify-write only when other processes write the file too; the lock is a file, so it covers both.

Check the overloads and error fields against the installed `.d.ts`.
