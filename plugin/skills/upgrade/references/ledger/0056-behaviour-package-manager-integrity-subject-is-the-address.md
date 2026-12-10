---
id: "0056"
title: "github-actions: an installer failure names the address it was fetched from or the tool, never a temporary file: a PackageManagerInstaller integrity failure, an extractFailed from either installer's composite, and a cacheFailed"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["[\"'`]integrity(Mismatch|Unverifiable)[\"'`]", "[\"'`](extract|cache)Failed[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: []
---

`PackageManagerInstaller` in `@effected/github-actions` now names the address it downloaded from as the `subject` of an integrity failure about the manager's own artifact (`artifact: "package"`: an `integrityMismatch`, or an `integrityUnverifiable` for a download that could not be read back to hash). It is the registry tarball's URL, or the bun release URL, with its userinfo and credential query values redacted, as a native-binary failure (`artifact: "native"`) already named it. It was the downloaded file's temporary path. Nothing fails to compile.

The same holds for the other reasons a composite raises:

- **An `extractFailed` from `ToolInstaller.provisionArchive` or `PackageManagerInstaller.install`** names that redacted address as its `subject`, and `show` prints it. It was the downloaded archive's temporary path. A direct `ToolInstaller.extractTar` or `extractZip` call still names the archive path you passed, your own value.
- **A `cacheFailed` from `ToolInstaller.provisionFile` or `provisionArchive` whose chmod failed** names the tool. It was the downloaded file or a staging path.
- **A `cacheFailed` from `PackageManagerInstaller.install` while writing a shim, the integrity record or pnpm's native binary into the staged entry** names the file at the path it was to have in the tool cache. It was a path under the temporary extraction directory.

Check each match:

- **A test that asserts the `subject` of an integrity error, or of an `extractFailed` or `cacheFailed` from a composite,** against a temporary path must expect the redacted URL, the tool name or the tool-cache path.
- **Code that reads `subject` of such an error as a file** (to remove it, to read it back, to print it as a path) is reading a URL now.
- **Code that logs it** needs no change: `PackageManagerInstaller.show(error)` already prints the subject.

A match on one of these reasons that never reads `subject` is not affected. Check each shape against the installed `.d.ts`.
