---
"@effected/ai-plugins": patch
---

## Documentation

* The `upgrade` skill names its branch after the release it moves to, `chore/effected-upgrade-<version>`, reading the target version from the dry run of `bump-config-deps.mjs`, and falls back to a date when the repository has no config dependencies. It never reuses or deletes a branch that already exists under that name: it adds a numeric suffix to the new one.
* The `upgrade` skill ships the language service probe it uses to prove the Effect rules run as a file, `references/language-service-probe.md`, with the output it must print, in place of a prose description a probe written from memory could get wrong.
* The `actions` skill covers `ToolInstaller.remove`, `reinstall` on `provisionFile` and `provisionArchive`, `ToolInstaller.show` and `PackageManagerInstaller.show`, the `PackageManagerInstallerError` union, `PackageManagerInstaller.layerTestOnDisk`, `TestActionCacheService`, the `ActionCache` double's miss on an unstubbed `restore`, `ChildSpawn`, and `ChildEnv.pathKeyOf` with its platform argument. It also says that action state is not a trusted channel once a child shares the step's output, and that a `CacheKey` pattern with no slash matches the workspace root only.
* The `effected-packages` skill covers `RunOptions.killGrace`, the timeout's new behaviour and `CommandFailedError`'s `signal` and `escalated`; `GitFixture.layerIsolatedWith`, `GitFixture.outsideRepository` and the trap in merging two run-options layers; `PackageManagerPin.VersionString`, `installArguments`, `keepInstalledEnvironment`, `PackageManagerCache.environment` and `PackageManagerLockfile`; and the markdown serializer's character references.
* The `effect-testing` skill covers `ScriptedSpawner`'s `trap` and `kills`, and that `RunOptions.timeout` and `RunOptions.killGrace` run on the Effect `Clock`, so `TestClock` drives them, while a command's own `forceKillAfter` runs on native time.
* The `effect` skill's schema reference shows a filter returning `{ path, issue }` to report at the field a reader should fix.
* The construct indexes and span indexes for the packages above are regenerated.
* The `upgrade` skill's ledger gains entries 0043 to 0056 for this release: the `PackageManagerInstallerError` union, `ChildEnv.pathKeyOf`'s platform argument and `ToolInstallerShape.remove`; the `ActionCache` double's miss on an unstubbed `restore`, `Run`'s timeout and kill grace, git's forced-kill grace, the markdown serializer's character references and `mcp-kit`'s bounded stdout lines; and the installer, `ChildSpawn`, `TestActionCacheService`, `@effected/npm` table and `GitFixture` additions to adopt.
