---
id: "0082"
title: "github-actions: provisionArchive format \"tar\" extracts with tar xf, so xz, bzip2 and uncompressed tarballs install, and GNU tar needs xz or bzip2 on the runner for them"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.44.0"
detect: ["format: [\"']tar[\"']", "\\.(tar\\.xz|tar\\.bz2|txz|tbz2?)([^A-Za-z0-9]|$)", "[\"']x[Jj]f[\"']"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["wide-tarballs-read-any-compression"]
---

`ToolInstaller.provisionArchive` in `@effected/github-actions` with `format: "tar"` now extracts with `tar xf`, so tar detects the compression from the archive's own bytes. Before, it ran `tar xzf`: GNU tar on a Linux runner failed every tarball that was not gzip with `gzip: stdin: not in gzip format`, while bsdtar on macOS and Windows ignored the `z`. A gzip tarball still installs as before. `extractTar` is unchanged: its default `flags` stay `xzf`.

Check each match:

- **A workaround for the old gzip-only extract** can go: a `.tar.gz` mirror chosen only because the publisher's `.tar.xz` failed on Linux, a direct `extractTar` call with `xJf` / `xjf` that existed only to reach an xz or bzip2 archive, or a skip of the tool on Linux.
- **A runner without `xz` or `bzip2`** (a slim self-hosted image or container) now fails such a tarball with `extractFailed`, carrying tar's complaint as its `stderr`, instead of the old gzip error. The hosted Linux and macOS images ship both. Install the program in the image, or keep a gzip archive.
- **A test that asserted the `gzip: stdin: not in gzip format` failure** for an xz or bzip2 tarball now sees a successful install.

Check each shape against the installed `.d.ts`.
