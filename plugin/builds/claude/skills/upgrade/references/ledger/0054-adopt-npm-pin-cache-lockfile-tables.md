---
id: "0054"
title: "npm: PackageManagerPin.VersionString, installArguments and keepInstalledEnvironment, PackageManagerCache.environment and PackageManagerLockfile.filenames"
kind: adopt
shows: none
applies:
  "@effected/npm": ">=0.39.0"
  "@effected/lockfiles": ">=0.33.0"
  "@effected/pnpm": ">=0.6.0"
  "@effected/changesets": ">=0.18.0"
detect: ["(pnpm_config|PNPM_CONFIG)_(STORE_DIR|store_dir)|(npm_config|NPM_CONFIG)_(cache|CACHE)|BUN_INSTALL_CACHE_DIR", "(pnpm_config|PNPM_CONFIG)_(pm_on_fail|PM_ON_FAIL)", "[\"'`]--(no-)?frozen-lockfile[\"'`]", "[\"'`](npm-shrinkwrap\\.json|bun\\.lockb)[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**", "*.yml", "*.yaml", ".husky/**", "**/__test__/**"]
changesets: ["calm-managers-share-lockfiles", "breaking-floor-effected-changesets", "breaking-floor-effected-lockfiles", "breaking-floor-effected-pnpm"]
closes: [1665, 1672, 1663]
---

`@effected/npm` exports tables a project that installs dependencies tends to keep for itself. Nothing breaks if you adopt none of them.

- **`PackageManagerPin.installArguments(name, { mode, ignoreScripts })`** answers the arguments after the manager's binary: `mode: "frozen"` is `ci` for npm and `install --frozen-lockfile` for pnpm and bun; `mode: "update"` is `install` for npm and bun and `install --no-frozen-lockfile` for pnpm; `ignoreScripts: true` appends `--ignore-scripts`. Replace a hand-written command table with it.
- **`PackageManagerPin.keepInstalledEnvironment(name)`** answers the environment that stops the installed manager switching to a version the project pins: `pnpm_config_pm_on_fail` and `PNPM_CONFIG_PM_ON_FAIL` set to `error` for pnpm, and nothing for npm and bun, which never switch.
- **`PackageManagerCache.environment(manager, directory)`** answers every spelling of the variable that moves a manager's store or cache: `npm_config_cache` and `NPM_CONFIG_CACHE`, `pnpm_config_store_dir` and `PNPM_CONFIG_STORE_DIR`, `BUN_INSTALL_CACHE_DIR`.
- **`PackageManagerLockfile.filenames(manager)`** is the table of lockfile names each manager writes, primary first: `package-lock.json` and `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `bun.lock` and `bun.lockb`. It is pure data, so a caller that only hashes a lockfile for a cache key needs no lockfile engine. Mind the order if your own table put `npm-shrinkwrap.json` first: npm reads the shrinkwrap when both exist, so a choice of file must still prefer it.
- **`PackageManagerPin.VersionString`** is the schema of exactly the version a pin accepts (an exact SemVer version, no build metadata, no surrounding whitespace). Decode an input or config field with it instead of a regex of your own before building a pin.

`@effected/lockfiles`, `@effected/pnpm` and `@effected/changesets` peer `@effected/npm` and take releases that require this one and change nothing else for a consumer (`@effected/lockfiles` now reads its filenames from this table, with the same answers). Move them in the same install as `@effected/npm`. Check each shape against the installed `.d.ts`.
