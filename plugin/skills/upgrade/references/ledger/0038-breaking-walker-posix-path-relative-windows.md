---
id: "0038"
title: "PosixPath.relative throws on a Windows absolute path"
kind: breaking
shows: behavioural
applies:
  "@effected/walker": ">=0.36.0"
detect:
  - "PosixPath\\.relative"
closes: [1567]
changesets: ["walker-posix-path-from-platform", "breaking-floor-effected-app", "breaking-floor-effected-cli-kit", "breaking-floor-effected-config-file", "breaking-floor-effected-tsconfig-json", "breaking-floor-effected-xdg"]
---

`PosixPath.relative` now throws when either argument is spelled as a Windows absolute path: a drive letter, a colon and a separator (`C:\proj`, `C:/proj`), or two leading backslashes. It used to read such a path as one relative name and answer a broken path. No test on a POSIX host sees either behaviour, so check each call the search finds by where its arguments come from.

- Arguments that are already `/`-joined relative or POSIX absolute paths need nothing.
- Arguments that came from the `Path` service or the filesystem are platform paths. Ask `Path.relative` for the relative path between them, then convert its answer: `PosixPath.fromPlatform(path.relative(base, target), path.sep)`.
- `PosixPath.fromPlatform(path, sep)` is the new way a platform path enters the module. Under `"\\"` it turns every backslash into `/`; under `"/"` it returns the path unchanged. It throws for a drive-relative path (`C:foo`) and for any other separator.
- A POSIX name that really is spelled like a Windows absolute path needs a leading `./`.

`@effected/app`, `@effected/cli-kit`, `@effected/config-file`, `@effected/tsconfig-json` and `@effected/xdg` peer on `@effected/walker` and left their own version lines with it. Move them in the same install as `@effected/walker` 0.36.0.
