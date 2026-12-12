---
id: "0074"
title: "git, github-actions, lsp, npm, bundler: render a failure's output for your own log with messageWithOutput instead of slicing stderr by hand"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.47.0"
  "@effected/github-actions": ">=0.44.0"
  "@effected/lsp": ">=0.14.0"
  "@effected/npm": ">=0.40.0"
  "@effected/bundler": ">=0.13.0"
detect: ["\\.stderr\\??\\.(slice|trim)\\(", "\\.detail\\??\\.(slice|trim)\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-messages-drop-child-output", "quiet-installers-drop-tool-output", "quiet-lsp-failures-keep-server-output", "quiet-catalog-errors-withhold-hook-output", "quiet-build-errors-withhold-hook-output"]
closes: [1678]
---

Every kit error that keeps a child's output off its `message` now renders it on request with `messageWithOutput()`: `GitCommandError`, `SigningFailedError` and `GitFixtureError` (`@effected/git`), `ToolInstallerError`, `ActionCacheError`, `ArtifactError` and `CheckoutDefaultBranchError` (`@effected/github-actions`), `LspTestFailure` (`@effected/lsp/testing`), `CatalogAssemblyError` (`@effected/npm`) and `BundlerError` (`@effected/bundler`), beside the `@effected/commands` errors that already had it. Nothing breaks if you adopt none of it.

- **What it renders**: the `message`, then the last 2000 characters of the output the message withholds, with a cut counted (`...[N chars truncated from head]...`) where the error's class counts it. Each class picks its own source: git's `stderr` or else `detail`, an archiver's `stderr`, the server's `stderr` or else `stdout`, the withheld cause's own `messageWithOutput()`. It returns the message alone when nothing is withheld.
- **Where code builds that line itself** from `error.stderr` or `error.detail` (a trim, a slice, a truncation marker), call `messageWithOutput()` for your own log, report or test diagnostic.
- **Keep it out of spans** and out of an error message a span records: it is the child's text by design.

Check each shape against the installed `.d.ts`.
