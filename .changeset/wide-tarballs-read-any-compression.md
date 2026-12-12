---
"@effected/github-actions": patch
---

## Bug Fixes

* `ToolInstaller.provisionArchive` with `format: "tar"` now extracts with `tar xf`, so tar detects the compression from the archive's own bytes. An xz tarball (`.tar.xz`, such as Zig or Node), a bzip2 tarball and an uncompressed one now install, and a gzip tarball still does. Before, GNU tar on a Linux runner failed every tarball that was not gzip with `gzip: stdin: not in gzip format`. bsdtar on macOS and Windows already ignored the `z`.
* GNU tar runs `xz` or `bzip2` to read those formats. A runner without the program fails with `extractFailed`, carrying tar's complaint as its `stderr`.
* `extractTar` is unchanged: its default `flags` stay `xzf`, so a direct call still reads gzip only unless it passes its own flags.
