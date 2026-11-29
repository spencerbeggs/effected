---
id: "0050"
title: "@effected/config-file: ConfigSaveError gains ConfigFileReadError"
kind: breaking
shows: typed
applies:
  "@effected/config-file": ">=0.34.0"
detect: ["ConfigSaveError", "ConfigUpdateError", "ConfigDefaultPathMissingError"]
changesets: ["local-overlays-merge", "breaking-floor-effected-app", "breaking-floor-effected-xdg"]
---

`ConfigSaveError` is now `ConfigWriteError | ConfigDefaultPathMissingError | ConfigFileReadError`, so `save` and `update` can fail with a read error. It arises only under `MergeStrategy.overlay` with `saveTarget` `"source"` (that strategy's default), where `save` reads every file the resolver chain finds to learn which file each key lives in; a codec parse failure there arrives as the codec's own error.

- An exhaustive match over the save or update errors (`Match.tagsExhaustive`, a `switch` on `_tag` with a `never` default, or a `catchTags` whose result must be `never`) fails to compile until it handles `ConfigFileReadError`. Route it where the load path's read failures already go.
- A program that never uses `overlay` never sees it at run time; handle it anyway so the match stays exhaustive.

`@effected/app` 0.39.0 and `@effected/xdg` 0.27.0 peer on this `@effected/config-file` release, so move them in one install.

Check the error unions against the installed `.d.ts`.
