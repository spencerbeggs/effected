---
"@effected/files": minor
---

## Features

### Confined calls check the file they opened, on Linux

A directory above the target can be swapped for a link just before a file is opened and swapped back just after, so that every check by path still passes. Under `confineTo`, `AtomicFile` now asks the open file where it is and refuses one outside the root:

* `readText`, `readBytes` and the read of `update` refuse before a byte is read
* `write`, `create` and the write of `update` refuse while the temp file is still empty, so no content leaves the root

Only Linux with `/proc` mounted can answer that question. On macOS, on Windows and in a container without `/proc` the race stays open, as the documentation of each member says. Calls without `confineTo` are unchanged.

A confined `readText` opens the file where it called `readFile` before. A test that places a fault or a race on `readFile` for a confined read moves it to `open`, and a test that counts `readFile` calls counts `open`. A failed open or read is still `operation: "read"`.

### Ask an open file for its descriptor with `OpenFile`

`OpenFile.descriptor(file)` is the descriptor of an open `FileSystem.File` as an `Option`, in place of a probe of the undeclared `fd` property. `OpenFile.truePath(file)` is the path Linux has on record for it, whatever links led there, and `None` on every other platform.

### Read which confinement rule refused with `refusalReason`

`error.refusalReason` on every step error, and `AtomicFile.refusalReason(platformError)` for a bare `PlatformError`, answer the rule as an `Option<AtomicFileConfinementReason>`, with no second look at the disk. The reasons are those of `checkReadable` and two that only a running call meets:

* `"opened-outside"`: the opened file is outside the root
* `"changed"`: under `links: "resolve"`, the target resolved elsewhere after the read, which is worth a retry

## Bug Fixes

* On Windows, a confined `AtomicFile.readBytes` without `links` always failed, and so did `AtomicFile.withLock` when a lock file was already there: both opened the file in a way Effect's Node file system refuses on that platform.
