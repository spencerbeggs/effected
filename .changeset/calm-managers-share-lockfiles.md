---
"@effected/npm": minor
---

## Features

### Pin version grammar and install arguments

* `PackageManagerPin.VersionString` is the schema of exactly the version grammar a pin accepts: an exact SemVer 2.0.0 version with no build metadata and no surrounding whitespace. Decode an action input or a config field with it before building a pin, and what it accepts is what `PackageManagerPin` parses. It is the same schema `PackageManagerPin.parseResult` rules the version with.
* `PackageManagerPin.installArguments(name, { mode, ignoreScripts })` answers the arguments that install a project's dependencies, after the manager's binary. `mode: "frozen"` is `ci` for npm and `install --frozen-lockfile` for pnpm and bun; `mode: "update"` is `install` for npm and bun and `install --no-frozen-lockfile` for pnpm. `ignoreScripts: true` appends `--ignore-scripts`.
* `PackageManagerPin.keepInstalledEnvironment(name)` answers the environment that stops the installed manager from switching to a version a project pins. For pnpm it sets `pnpm_config_pm_on_fail` and `PNPM_CONFIG_PM_ON_FAIL` to `error`; npm and bun never switch, so theirs is empty.

```ts
import { PackageManagerPin } from "@effected/npm";

PackageManagerPin.installArguments("pnpm", { mode: "frozen", ignoreScripts: true });
// => ["install", "--frozen-lockfile", "--ignore-scripts"]

PackageManagerPin.keepInstalledEnvironment("pnpm");
// => { pnpm_config_pm_on_fail: "error", PNPM_CONFIG_PM_ON_FAIL: "error" }
```

### Store and cache environment

* `PackageManagerCache.environment(manager, directory)` answers every spelling of the variable that moves a manager's store or cache to `directory`: `npm_config_cache` and `NPM_CONFIG_CACHE` for npm, `pnpm_config_store_dir` and `PNPM_CONFIG_STORE_DIR` for pnpm, `BUN_INSTALL_CACHE_DIR` for bun. Both spellings are set where a manager reads two, so a value in either spelling elsewhere in the environment cannot move the store away from `directory`.

### Lockfile filenames

* `PackageManagerLockfile.filenames(manager)` is the one table of the lockfile names each manager writes, primary name first: `package-lock.json` and `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `bun.lock` and `bun.lockb`. It is pure data with no parser behind it, so a caller that only hashes a lockfile for a cache key can read it without a lockfile engine.

## Bug Fixes

* The `effected.npm.PackagePublish.pack`, `publishTarball` and `dryRun` spans no longer receive what npm printed. Each ends with an empty token in place of its value and, when it fails, with a `PublishError` of the same kind, subject, registry and exit code but no `output` and a command error `cause` stripped of its captured streams. The caller still receives the whole `PublishError` and the dry run's `output`. A command error that reaches the span on its own, as a defect beside a spawn finalizer that died, is stood in for the same way.
