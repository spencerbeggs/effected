---
id: "0058"
title: "files: AtomicFile, AtomicDirectory and OpenFile are module namespaces, and the flat type and error exports are gone"
kind: breaking
shows: typed
applies:
  "@effected/files": ">=0.19.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(AtomicFile[A-Z][A-Za-z]*|AtomicDirectory(Files|Options))[^A-Za-z0-9_][^;]*from[[:space:]]+[\"']@effected/files[\"']", "^[[:space:]]*(type[[:space:]]+)?(AtomicFile[A-Z][A-Za-z]*|AtomicDirectory(Files|Options))([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/files[\"'].*)?$"]
exclude: ["*.md"]
---

- `@effected/files` now exports three namespaces, `AtomicFile`, `AtomicDirectory` and `OpenFile`, in place of three classes and a flat list of types and errors. A call such as `AtomicFile.write(target, text)` is unchanged. Each namespace is also a subpath: `import * as AtomicFile from "@effected/files/AtomicFile"`. Check the names against the installed `.d.ts`.
- Errors and types are reached through `AtomicFile`. An error class keeps its name and its `_tag`, so a `catchTag` string is unchanged; only the import changes. Write `AtomicFile.AtomicFileWriteError` where you imported `AtomicFileWriteError`. The same holds for `AtomicFileBytesError`, `AtomicFileChangedError`, `AtomicFileCreateError`, `AtomicFileExistsError`, `AtomicFileGoneError`, `AtomicFileLockBusyError`, `AtomicFileLockConflictError`, `AtomicFileLockError`, `AtomicFileLockedError`, `AtomicFileNotRegularError`, `AtomicFileReadError`, `AtomicFileStepError`, `AtomicFileWriteError`.
- A type drops the `AtomicFile` prefix, and some options types take the name of their function too (`AtomicFileReadOptions` is `AtomicFile.ReadTextOptions`), so use the table below. `AtomicDirectory`'s two types are `AtomicDirectory.Files` and `AtomicDirectory.Options`. `AtomicDirectoryError` is reached as `AtomicDirectory.AtomicDirectoryError`.
- A namespace is not a class and not a type. Replace any use of `AtomicFile`, `AtomicDirectory` or `OpenFile` as a type or a base class.
- Under esbuild, import the module subpath to drop the members you do not use. Rolldown drops them from a root import too.
- Rename:

| Was | Is |
| --- | --- |
| `AtomicFileOptions` | `AtomicFile.WriteOptions` |
| `AtomicFileWriteStep` | `AtomicFile.WriteStep` |
| `AtomicFileAbsent` | `AtomicFile.Absent` |
| `AtomicFileConfineOptions` | `AtomicFile.CheckConfinedOptions` |
| `AtomicFileConfinement` | `AtomicFile.Confinement` |
| `AtomicFileConfinementReason` | `AtomicFile.ConfinementReason` |
| `AtomicFileLinkLeads` | `AtomicFile.LinkLeads` |
| `AtomicFileParentsOptions` | `AtomicFile.MakeParentsOptions` |
| `AtomicFileReadRefusalReason` | `AtomicFile.ReadRefusalReason` |
| `AtomicFileReadableOptions` | `AtomicFile.CheckReadableOptions` |
| `AtomicFileRefusalReason` | `AtomicFile.RefusalReason` |
| `AtomicFileCreateOptions` | `AtomicFile.CreateOptions` |
| `AtomicFileCreateStep` | `AtomicFile.CreateStep` |
| `AtomicFileLockHolder` | `AtomicFile.LockHolder` |
| `AtomicFileLockOwner` | `AtomicFile.LockOwner` |
| `AtomicFileLockStep` | `AtomicFile.LockStep` |
| `AtomicFileWithLockError` | `AtomicFile.WithLockError` |
| `AtomicFileWithLockOptions` | `AtomicFile.WithLockOptions` |
| `AtomicFileBytes` | `AtomicFile.Bytes` |
| `AtomicFileBytesStep` | `AtomicFile.BytesStep` |
| `AtomicFilePrefix` | `AtomicFile.Prefix` |
| `AtomicFileReadBytesOptions` | `AtomicFile.ReadBytesOptions` |
| `AtomicFileReadOptions` | `AtomicFile.ReadTextOptions` |
| `AtomicFileReadStep` | `AtomicFile.ReadStep` |
| `AtomicFileText` | `AtomicFile.Text` |
| `AtomicFileLockOptions` | `AtomicFile.LockOptions` |
| `AtomicFileUpdateCreateOptions` | `AtomicFile.UpdateCreateOptions` |
| `AtomicFileUpdateError` | `AtomicFile.UpdateError` |
| `AtomicFileUpdateExistingOptions` | `AtomicFile.UpdateExistingOptions` |
| `AtomicFileUpdateOptions` | `AtomicFile.UpdateOptions` |
| `AtomicFileUpdateStep` | `AtomicFile.UpdateStep` |
| `AtomicDirectoryFiles` | `AtomicDirectory.Files` |
| `AtomicDirectoryOptions` | `AtomicDirectory.Options` |
