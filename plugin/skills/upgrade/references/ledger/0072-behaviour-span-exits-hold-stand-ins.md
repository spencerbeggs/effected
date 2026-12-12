---
id: "0072"
title: "git, github-actions, lsp, npm, package-json, workspaces, bundler: spans over a subprocess end with an empty Withheld token or an output-free stand-in, never the child's output"
kind: behaviour
shows: behavioural
applies:
  "@effected/git": ">=0.47.0"
  "@effected/github-actions": ">=0.44.0"
  "@effected/lsp": ">=0.14.0"
  "@effected/npm": ">=0.40.0"
  "@effected/package-json": ">=0.35.6"
  "@effected/workspaces": ">=0.52.4"
  "@effected/bundler": ">=0.13.0"
detect: ["status\\.exit", "\\.exit\\._tag", "Tracer\\.make\\(", "status\\??\\.message"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-messages-drop-child-output", "quiet-installers-drop-tool-output", "quiet-lsp-failures-keep-server-output", "quiet-catalog-errors-withhold-hook-output", "quiet-build-errors-withhold-hook-output", "still-git-spans-withhold-output", "still-resolves-withhold-child-output"]
closes: [1678]
---

A span ends with the exit of the effect it wraps, and a tracer may inspect or serialize that exit. The kit's spans over a subprocess now end with a stand-in, as the `@effected/commands` spans already did: an empty token (it renders as `Withheld {}` and serializes as `{}`) in place of a success value, and on failure an error of the same tag and message without the child's output. The span still covers the whole call and still ends as a failure. The caller receives the real value and the whole error.

- **`@effected/git`**: every `effected.git.Git.*` span and the `GitFixture` and `LocalRemote` spans. A failing span sees a `GitCommandError` or `SigningFailedError` with `stderr` emptied and no `detail`, `keys` or `workTree`, or a `GitFixtureError` without `stderr`.
- **`@effected/github-actions`**: `ToolInstaller`'s `extractTar`, `extractZip` and `provisionArchive`, `PackageManagerInstaller.install`, `ActionCache.save` and `restore`, and `Artifact.upload` and `download`, whose errors arrive without `stderr`.
- **`@effected/lsp`**: `effected.lsp.LspProbe.initialize`, whose `LspTestFailure` arrives without `stderr` and `stdout`.
- **`@effected/npm`, `@effected/package-json`, `@effected/bundler`**: `effected.npm.Manifest.resolve`, the `Package.resolve` and `resolveMap` spans and `effected.bundler.Bundler.build`, whose failures pass through `CatalogResolver.standIn`.
- **`@effected/workspaces`**: the `ChangeDetector` and `WorkspaceSnapshots` spans over a git read, through `Git.standIn`.

Only a consumer that reads span exits sees this. Check each match:

- **A recording tracer or an exporter test that read a kit span's success value or error fields from its exit** (`status.exit`, a custom `Tracer.make`) gets the token or the stand-in: read the caller's own result and error instead.
- **An OTLP test that asserted a kit span's status message contained a child's output** sees the output-free message now.
- **A span of your own that encloses one of these calls** still ends holding whatever your effect returns or fails with. See the adopt entry for `Git.standIn`, `CatalogAssemblyError.standIn` and `CatalogResolver.standIn`.

Check each shape against the installed `.d.ts`.
