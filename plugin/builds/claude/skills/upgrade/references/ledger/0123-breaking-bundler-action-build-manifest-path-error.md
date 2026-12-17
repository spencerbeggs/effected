---
id: "0123"
title: "bundler, engine: the action-build error unions gain ManifestPathError, so an exhaustive handler of them needs a case"
kind: breaking
shows: typed
applies:
  "@effected/bundler": ">=0.14.0"
  "@effected/engine": ">=0.27.0"
detect: ["PersistPathError", "ActionBuilderError", "ActionRun\\.run"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-manifest-roams-out", "calm-engine-names-manifest"]
---

`ActionBuilderError` in `@effected/bundler` and the error channel of `ActionRun.run` in `@effected/engine` now include `ManifestPathError`. It is raised before anything runs when the new `[action] manifest` key in `effected.toml` names a path outside the workspace root, or one that cannot be resolved. Code that only runs a build and reports its failure compiles unchanged.

- **Where code handles those errors exhaustively**, by `_tag` in a `switch` with an exhaustiveness check or through `Match.tagsExhaustive` / `Effect.catchTags` with every tag named, add a `ManifestPathError` case. Treat it as the configuration refusal it is, as `PersistPathError` is treated: the kit's own CLI exits 2 on it.
- **Where an action keeps `action.yml` outside its package**, such as at the repository root so consumers write `uses: owner/repo@ref`, set `[action] manifest = "../action.yml"` instead of moving the file. `runs` paths then resolve from the manifest's directory, and the persisted local copy has them rewritten.

The search finds code that names the neighbouring tag or the union, so its hits are candidates: the compiler names the handlers that need the case. Check the shape against the installed `.d.ts`.
