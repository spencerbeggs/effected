---
id: "0052"
title: "github-actions: ChildSpawn.options, ChildSpawn.isolateRunnerFiles and ChildSpawn.isolated spawn a child with an action's defaults"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["forceKillAfter: ", "stdin: [\"'`]ignore[\"'`]", "ChildSpawn\\.isolateRunnerFiles\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: [1664]
---

`@effected/github-actions` adds `ChildSpawn`, for an action that spawns a child through core's `ChildProcess` or `@effected/commands`'s `Run`. Nothing breaks if you do not adopt it.

- **`ChildSpawn.options({ base, platform, withhold?, set?, share?, prependBasePath?, prependPath?, cwd?, killGrace? })`** answers whole `ChildProcess` command options with an action's defaults: standard input ignored, output inherited into the step's log, `extendEnv: false` over `ChildEnv.withhold` (withholding `ChildEnv.actionAndStepPrivate` unless `withhold` says otherwise), and `forceKillAfter` of `killGrace`, `ChildSpawn.defaultKillGrace` (five seconds) by default. Where a module builds those options itself (its own `stdin: "ignore"`, `extendEnv: false`, a `withhold` call and a kill-grace constant), pass `ChildSpawn.options(...)` to `ChildProcess.make` instead. It sets no `shell`; spread the answer to capture output instead of inheriting it. `share` lists runner files (a `RunnerFileName` list) the child is handed the step's own value of; `prependBasePath` prepends directories to the `PATH` that is left before `set` is applied, so a `PATH` in `set` replaces it, where `prependPath` is applied last (the order is the removal, `prependBasePath`, `set`, `share`, `prependPath`, so a name in `share` is the step's own whatever `set` says). `ChildEnv.withhold` takes `prependBasePath` too.
- **`ChildSpawn.isolateRunnerFiles(directory, { share? })`** is a scoped effect that creates empty throwaway files for the runner files a child could write (`GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`, `GITHUB_ARTIFACTS`; `GITHUB_ARTIFACTS_LIST` stays withheld) in a fresh directory under `directory`, and answers the `set` overlay that points the child at them. Closing the scope removes them, so read what the child wrote first. Where code makes such files itself, use it; share one of the step's own on purpose by naming it in `share`, here and in `ChildSpawn.options` (the same list), instead of laying `base`'s value over the answer. Its removal is best-effort: a directory a child left impossible to remove is one `Debug` log line, never a failure or a defect of the caller, so drop a `catchCause` or `ignore` you wrapped around the scope for that.
- **`ChildSpawn.isolated(directory, options)`** makes the files and the options in one call from one `share` list: a scoped effect answering `{ files, options }` (an `IsolatedChildSpawn`), the throwaway files it made, keyed by variable, and the command options from `ChildSpawn.options(options)` with the files laid under `options.set`. Where code calls `isolateRunnerFiles` and `options` with the same list, or hoists the list into a constant so the two cannot disagree, call `isolated` and read the files from `files` before the scope closes.

Under `Run`, pass the same grace as `RunOptions.killGrace`. A match on a `forceKillAfter` option or `stdin: "ignore"` in an action's spawn code is a candidate; one in a test's expectation is not. Check each shape against the installed `.d.ts`.
