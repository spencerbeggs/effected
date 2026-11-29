---
id: "0040"
title: "@effected/files: a confinement refusal carries root and resolved, and checkReadable answers a read's refusal as data"
kind: breaking
shows: typed
applies:
  "@effected/files": ">=0.6.0"
detect: ["checkConfined", "AtomicFileConfinement", "confineTo"]
closes: ["#1472"]
changesets: ["calm-files-refuse"]
---

The `Refused` answer of `AtomicFile.checkConfined` gains `root`, the confining root's real path, and an optional `resolved`, the real path of the whole target when it resolves.

- A hand-built `AtomicFileConfinement` value (a test fake) fails to compile until it adds `root`. Code that only reads the answer is unaffected.
- Delete code that ran its own `realPath` of the root to compare against `target`; read `root`.
- `path` is reported under the root's real path, not your input (on macOS a temp directory under `/var` reports `/private/var`). Take a remainder relative to `root`, never your own input.
- For a `linked-directory` refusal, `target` is the first linked directory only; an entry below it may be a link too. Never append the rest of the path to `target` to learn where the file is; read `resolved`.
- New `AtomicFile.checkReadable(target, { confineTo, links })` answers a confined read's refusal before the read, the way `checkConfined` does, with a `"resolves-outside"` reason under `links: "resolve"`. Replace code that classified `readText` refusals by re-checking the filesystem or by matching the error's description. A target that resolves differently after the read is a race only `readText` can see, so it still arrives as a plain `PlatformError`.

Check the shapes against the installed `.d.ts`.
