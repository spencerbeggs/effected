---
id: "0056"
title: "github-actions: a PackageManagerInstaller integrity failure for the manager's own artifact names the address it was fetched from, not the temporary file"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["[\"'`]integrity(Mismatch|Unverifiable)[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: []
---

`PackageManagerInstaller` in `@effected/github-actions` now names the address it downloaded from as the `subject` of an integrity failure about the manager's own artifact (`artifact: "package"`: an `integrityMismatch`, or an `integrityUnverifiable` for a download that could not be read back to hash). It is the registry tarball's URL, or the bun release URL, with its userinfo and credential query values redacted, as a native-binary failure (`artifact: "native"`) already named it. It was the downloaded file's temporary path. Nothing fails to compile.

Check each match:

- **A test that asserts a package-manager integrity error's `subject`** against a temporary file path must expect the redacted URL.
- **Code that reads `subject` of such an error as a file** (to remove it, to read it back, to print it as a path) is reading a URL now.
- **Code that logs it** needs no change: `PackageManagerInstaller.show(error)` already prints the subject.

A match on an integrity reason that never reads `subject` is not affected. Check each shape against the installed `.d.ts`.
