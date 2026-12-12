---
id: "0065"
title: "github-actions: ToolInstallerError, ActionCacheError, ArtifactError and CheckoutDefaultBranchError messages no longer carry what tar, zip, PowerShell or git printed; messageWithOutput renders it on request"
kind: breaking
shows: behavioural
applies:
  "@effected/github-actions": ">=0.44.0"
detect: ["ToolInstallerError", "ActionCacheError", "ArtifactError", "CheckoutDefaultBranchError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-installers-drop-tool-output"]
closes: [1678]
---

`@effected/github-actions` keeps a child's output off four errors' `message`. A message is what every log line, span exporter and report renders, and an archiver's output can name the files it packed. Nothing in the types moves except the new methods; only a run or a test that reads the text finds it.

- **`ToolInstallerError`, `ActionCacheError` and `ArtifactError`** still carry what `tar`, `zip`, `unzip` or PowerShell printed on `stderr`, but no longer in `message`. Each has a new `messageWithOutput()`: the `message` followed by the last 2000 characters of `stderr`, when it holds text.
- **An `ActionCacheError` with the `archiveFailed` reason** renders the kit's own `detail` in its message, which says why the paths could not be resolved (none matched, a `~` with no home directory, an unusable pattern, a directory that could not be read). What `tar` printed is `stderr`.
- **`CheckoutDefaultBranchError.message`** names the repository and why, in the kit's own words; for a failed listing of the remote it says that listing failed, with the `access` reading when there is one. Git's text stays on `detail`, and `messageWithOutput()` adds its tail. For `noHead` the message already holds everything.
- **A `Checkout` step that fails** writes the tail of git's output beneath its red line itself, scrubbed of the checkout's secrets, and scrubs the red line too.

Check each match:

- **Code that builds a message, an annotation or a summary from `error.message`** and expected the archiver's or git's text in it reads `error.stderr` (or `error.detail` for `CheckoutDefaultBranchError`), or calls `error.messageWithOutput()`. Put that line in your own log, never in a span or in an error message a span records.
- **A comment or a neutralizing pass that assumes the message carries git's text** (to keep it from becoming a workflow command) can drop that assumption for `message`; keep it where you now write `detail` or `messageWithOutput()`.
- **A test that asserted on the old message text** asserts on the new one, or on `stderr` or `detail`.
- **A hit that only reads `reason`, `subject` or another field, or types a channel,** is unaffected.

Check each shape against the installed `.d.ts`.
