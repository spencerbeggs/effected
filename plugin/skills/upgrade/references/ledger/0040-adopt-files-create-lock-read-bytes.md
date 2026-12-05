---
id: "0040"
title: "AtomicFile.create, withLock and readBytes replace hand-rolled exclusive creates and lock files"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.11.0"
detect:
  - "flag: ?[\"']wx[\"']"
exclude:
  - "**/__test__/**"
  - "*.md"
closes: [1560]
changesets: ["files-atomic-create-lock-bytes"]
---

Consider these where the search finds an exclusive open (`flag: "wx"`) in code that already runs on Effect. Check each against the installed package's `.d.ts`.

- `AtomicFile.create(target, content)` creates a file only if nothing is there. The file appears whole or not at all, where an exclusive open followed by a write shows other processes an empty file first. An existing entry fails `AtomicFileExistsError`; anything else fails `AtomicFileCreateError`.
- `AtomicFile.withLock(lock, effect, options)` runs an effect while holding a lock file and releases it when the effect ends. It takes over a stale lock: one older than `staleAfter`, one dated too far ahead, or, when `owner` is given, one whose recorded process is not alive. A live holder fails `AtomicFileLockBusyError`. It replaces a hand-written lock with its own token, staleness rule and takeover guard.
- `AtomicFile.readBytes(path, { maxBytes })` reads at most `maxBytes` from a regular file and says whether it was `truncated`. A FIFO, a device or a directory fails `AtomicFileNotRegularError`. It replaces an `lstat`, a type check and an unbounded `readFile` on a path that untrusted input names.
- All three take `confineTo`, which keeps the path inside a root.
- A lock file the kit did not write is judged by its modification time alone, so a lock written by the project's old code is taken over by age, not by its recorded process.
- A script that cannot load the Effect runtime keeps its own exclusive open.
