---
"@effected/templates": minor
---

## Breaking Changes

`ManagedSection` now reads files as strict UTF-8. A file that is not valid UTF-8, including a UTF-16 file, fails with a `SectionFileError` whose `operation` is `"read"`, and nothing is written. Previously invalid bytes were decoded as `U+FFFD`, so a sync could silently rewrite bytes outside the managed span. A leading UTF-8 byte order mark is still kept.

Convert such a file to UTF-8 before managing a section in it.

## Features

`ManagedSectionOptions` accepts `confineTo`, a directory every synced file must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with a write `SectionFileError` carrying the `PermissionDenied` `PlatformError` as its `cause`. The read before the write is not confined.
