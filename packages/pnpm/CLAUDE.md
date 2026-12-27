# @effected/pnpm

Everything pnpm owns alone: its settings catalog, versioning block, overrides grammar, workspace file editor and lockfile document, over the npm vocabulary it shares.

**Boundary tier at the root:** peer-depends on `effect`, `@effected/npm` (`NpmConfig` is a nominal class that crosses into the caller's `NpmHttpClient` and `NpmRegistry`, so caller and package must share one copy) and `@effected/semver` (closing `@effected/npm`'s peer), depends on `@effected/glob`, `@effected/source`, `@effected/telemetry`, `@effected/walker` and `@effected/yaml`; the only IO is `PnpmSettings.load` and `PnpmNpmConfig.load`, through core `FileSystem`/`Path` in `R`, no `node:` import; `"sideEffects": false`.
Owner's rule: a concept that is one manager's alone lives in that manager's
package; a concept shared by several lives in `@effected/npm`. Dependency
direction: npm <- pnpm/bun <- lockfiles <- workspaces; this package never
depends on `lockfiles` or `workspaces`.

**Design doc:** `@./okf/modules/pnpm.md` — load when changing the public API or
moving a module in.

## Testing

Tests run on core's `Path.layer` + `@effected/memfs`; `__test__/fixtures.ts` builds the platform layer and its fault handlers.

## Public surface

`src/index.ts` is the only re-exporting module. It exports `PnpmSettings`/`PnpmSettingsError` (the `pnpm config get` view), `PnpmNpmConfig` (pnpm 12's registry, proxy and TLS view as an `@effected/npm` `NpmConfig`, over npmrc lines rendered in `src/internal/pnpmNpmrc.ts`; `PnpmSettings.load` and `PnpmNpmConfig.load` share `locatePnpmSettings`), `ReleaseAgeGate`/`PartialReleaseAgeGate` (`minimumReleaseAge`), `PnpmMatcher` (the `@pnpm/matcher` list grammar), `OverrideKey`/`OverrideKeyError` (the `overrides` selector grammar), `PeerDependencyRules` (the `peerDependencyRules` block; replaces workspaces' former type and `NoPeerDependencyRules`), `PnpmWorkspaceFile`/`PnpmWorkspaceFileError` (the `pnpm-workspace.yaml` editor over `@effected/yaml`: `parseResult`/`parse`, `writeResult`/`write`, `renderResult`/`render`, `inferStyle`, `canonicalize`; `source` is the only field and `value` a memoised getter; fixtures in `__test__/fixtures/workspace-style/`), and the native `pnpm-lock.yaml` documents: `PnpmLockDocument`, `PnpmEnvDocument` and `PnpmExtension`. They are pinned by `__test__/entrypoints.test.ts`. The document parsers fail `@effected/npm`'s `LockfileDocumentError`. `src/internal/stream.ts` is the one place a pnpm YAML stream is split into preamble and lockfile, and `src/internal/version.ts` holds the `lockfileVersion` 9 gate. The `PnpmEnvLockfile` readers stay in `@effected/lockfiles` (ruled: their errors are lockfiles' contract). `__test__/fixtures/lockfiles/` holds copies of lockfiles' fixtures with a provenance README. The `catalog:`/`workspace:` contracts are not here: they stay in `@effected/npm` as shared (`okf/decisions/catalog-and-workspace-protocol-owner.md`).
Outside `index.ts`, modules import explicitly — no barrels.

The settings catalog ships from the `@effected/pnpm/settings` subpath
(`src/settings.ts`: the `PnpmSettingsCatalog` facade with `entries` (pnpm 12), `byMajor` (12 and 13), `read`, `convertDeprecated`, and `workspaceFileSettings`/`isWorkspaceFileSetting` derived from `locations`, and `PnpmSetting`; the per-area entries live in `src/settings/internal/`, one file per docs page, plus `init.ts` and `ecosystems.ts` for the settings pnpm documents elsewhere. Every entry carries a plain-text `summary` beside pnpm's markdown `description`, held to its rules by `__test__/settings/presentation.test.ts`) and
the root must never reach it — `entrypoints.test.ts` walks the source graph to
pin that, over source and the built `index.js`, counting any `@effected/pnpm/*` self-import. The subpath imports root types through `@effected/pnpm` itself;
`effected.toml` keeps that import external in the declarations with an
`ae-forgotten-export` suppression scoped to `settings.d.ts`, made safe by
`__test__/settings/declarations.test.ts` over the built declarations.

The catalog is held to two inventories, `__test__/fixtures/pnpm-12-settings.json`
and `pnpm-13-settings.json`, which `scripts/extract-pnpm-settings.mts` extracts
from pnpm's source (method in the fixture README). pnpm 12 comes from
`.repos/pnpm`, and `--check` reports staleness; pnpm 13 is in prerelease and not
vendored, so pass a checkout with `--source <dir>`. After either moves,
regenerate it and reconcile with what the coverage tests report: an entry in its
area file, what pnpm 13 changes in `internal/pnpm13.ts`, the removed names in
`internal/majors.ts`, pnpm's advice in `internal/deprecations.ts`. The inventory
sees top-level settings only: a new key inside a section shows up in no test, so
diff `crates/config/src/workspace_yaml` between the two tags. What a hook return
does (`internal/hooks.ts`) was observed by running both majors; run them again
rather than infer it. What a hook receives for an unset setting
(`internal/unset.ts`) is held to a capture:
`node scripts/capture-hook-input.mts --pnpm <binary>` rewrites it for that
binary's major. A
catalog entry carries facts about pnpm only — never strictness, merge strategy
or enforcement. Scalar coercions live once in `src/internal/coerce.ts`, shared
by `PnpmSettings` and the catalog codecs.
