---
"@effected/tsconfig-json": patch
---

## Bug Fixes

- `TsconfigLoader` keeps a backslash in a POSIX path, where it is part of a file or directory name
- `ResolvedTsconfig.merge` converts backslashes only in a Windows absolute path (a drive letter and separator, or two leading backslashes). A win32-style path that is rooted without a drive, or relative, is not converted and gives a `pathsBase` of `"."`
