---
type: Module
title: pnpm
description: Everything pnpm owns alone — its effective settings (PnpmSettings), its registry, proxy and TLS view as an npm NpmConfig (PnpmNpmConfig), the pnpm 12 settings catalog on the ./settings subpath (PnpmSettingsCatalog with entries and read), release-age gate (ReleaseAgeGate), package-name pattern lists (PnpmMatcher), versioning block, overrides grammar, the catalog and overrides map-or-section rule (PnpmPackageMap), pnpm-lock.yaml documents (PnpmLockDocument, PnpmEnvDocument, PnpmExtension) and its pnpm-workspace.yaml editor (PnpmWorkspaceFile) — over the npm vocabulary it shares.
status: draft
x-okfit-kind: package
resource: ../../packages/pnpm
tags:
  - architecture
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T14:10:00Z
sources:
  - id: package-manager-model-design
    resource: ../../docs/superpowers/specs/2026-11-12-package-manager-model-design.md
  - id: protocol-owner
    resource: ../decisions/catalog-and-workspace-protocol-owner.md
  - id: pnpm-settings-ts
    resource: ../../packages/pnpm/src/PnpmSettings.ts
  - id: pnpm-npm-config-ts
    resource: ../../packages/pnpm/src/PnpmNpmConfig.ts
  - id: release-age-gate-ts
    resource: ../../packages/pnpm/src/ReleaseAgeGate.ts
  - id: pnpm-matcher-ts
    resource: ../../packages/pnpm/src/PnpmMatcher.ts
  - id: pnpm-lock-document-ts
    resource: ../../packages/pnpm/src/PnpmLockDocument.ts
  - id: pnpm-package-map-ts
    resource: ../../packages/pnpm/src/PnpmPackageMap.ts
  - id: settings-catalog-ts
    resource: ../../packages/pnpm/src/settings/PnpmSettingsCatalog.ts
  - id: settings-inventory
    resource: ../../packages/pnpm/__test__/fixtures/pnpm-settings.README.md
x-okfit-integrity:
  generated:
    body: f547b178e2a97b2e
---

# pnpm

## Purpose

`@effected/pnpm` holds every concept that is pnpm's alone.[^package-manager-model-design] The owner's rule is that a concept that is one manager's alone lives in that manager's package, and a concept shared by several managers lives in the lowest package they all depend on, which is [npm](npm.md). pnpm's settings, `versioning` block and lockfile document are not shared with npm or bun, so they live here.

## Dependency posture

At the root, `effect`, `@effected/npm` and `@effected/semver` are the peers, `@effected/glob`, `@effected/source`, `@effected/telemetry`, `@effected/walker` and `@effected/yaml` the dependencies, and the only IO is `PnpmSettings.load` and `PnpmNpmConfig.load`, through core `FileSystem` and `Path` in `R`. No module imports `node:*`. The dependency direction is `npm <- pnpm` and `npm <- bun`, then both `<- lockfiles <- workspaces`, with `pnpm <- workspaces` as well. No manager package depends on `lockfiles` or `workspaces`; `lockfiles` imports each manager's native document schema and owns the normalisation into its common model. The package sits one layer above `npm` and below `lockfiles` in `lib/configs/layers.json`. The `@effected/semver` peer is not used here; it closes the peer that `@effected/npm` declares.

## Contents

- **`PnpmSettings`** and **`PnpmSettingsError`**: the settings `pnpm config get` reports, merged from `pnpm_config_*`/`PNPM_CONFIG_*` variables, the workspace root's `pnpm-workspace.yaml` and pnpm's global `config.yaml`, highest first. `fromSourcesResult` is the pure merge; `load` is the IO shell.[^pnpm-settings-ts] The precedence and membership detail is under [pnpm settings](#pnpm-settings) below.
- **`PnpmNpmConfig`**: pnpm 12's registry, proxy and TLS view as a real `@effected/npm` `NpmConfig`, so `targetFor`, `proxyFor`, `tlsFor` and `NpmHttpClient.layer(config, { packageManager: "pnpm" })` answer what `pnpm view` connects with. `fromSourcesResult` is the pure merge; `load` is the IO shell, sharing `PnpmSettings.load`'s search.[^pnpm-npm-config-ts] The precedence is under [pnpm's npm configuration](#pnpms-npm-configuration) below.
- **`ReleaseAgeGate`** and **`PartialReleaseAgeGate`**: pnpm's `minimumReleaseAge` (minutes) and `minimumReleaseAgeExclude` as pure vocabulary. `combine` is the single clamping authority (strictest age wins, excludes union); `matchesExclude` is pnpm's flat `*`-crosses-`/` matcher, deliberately not `@effected/glob`'s dialect; `filterVersions` drops too-young versions against a caller's clock.[^release-age-gate-ts] npm's own `min-release-age` (days, minimatch excludes) is a different definition and is `@effected/npm`'s `NpmReleaseAge`.
- **`PnpmLockDocument`**, **`PnpmEnvDocument`** and **`PnpmExtension`** (with the `PnpmCatalogs` type): the native documents of a `pnpm-lock.yaml`. That file is a YAML stream of up to two documents, an env preamble then the lockfile document, and an internal splitter (`internal/stream.ts`) is the one place the framing is decided, so the two parsers cannot disagree about which document is which. `PnpmLockDocument.parse` reads the last document and fails `@effected/npm`'s `LockfileDocumentError` on, in order: syntax (with the YAML engine's first diagnostic line), framing (`unexpectedDocuments` past two documents, `noLockfileDocument` for an empty lockfile position, both with the document count), version (`lockfileVersion` below 9, gated before the shape decode in `internal/version.ts`), shape, then framing `noImporters`. `PnpmEnvDocument.parse` reads the first of two documents as an `Option`, gated and decoded the same way. `PnpmExtension` is the lockfile header (`catalogs`, `overrides`, `settings`) carried on `lockfiles`' `Lockfile.extension`. `PnpmLockDocument` reuses its field schemas, so the two cannot drift.[^pnpm-lock-document-ts]
- **`PnpmMatcher`**: `compile(patterns)` turns a `peerDependencyRules.ignoreMissing` or `allowAny` list into a predicate with `@pnpm/matcher`'s composition rules (negation, ordered resets). Its single-pattern step is `ReleaseAgeGate.matchesExclude`, so a change to one moves the other. `@effected/workspaces`' `PeerCheck` is its consumer.[^pnpm-matcher-ts]

- **`PnpmPackageMap`** and **`PnpmPackageMapError`** (with the `PnpmPackageMapRead` and `PnpmPackageMapSetting` types): pnpm 12's map-or-section rule for the default `catalog` (the map, or a section with it under `entries` beside `mode`, `defaultSaveTarget` and `unused`) and `overrides` (the map, or `{ rules, unused }`), restated from `map_settings`' `ReadSection` visitor (vendored under `.repos/pnpm`). `PnpmPackageMap.catalog` and `PnpmPackageMap.overrides` are the setting schemas, the very values the settings catalog's `catalog` and `overrides` entries hold; `read(value, setting)` is the tolerant structural read (the value is the section exactly when the section key holds a mapping) and `readResult` fails `PnpmPackageMapError` (`code` `UnknownOption` or `InvalidOption`, a `null` option refused as the schema refuses it) on an option pnpm refuses, leaving the package map to the caller. It is on the root so a `pnpm-workspace.yaml` reader reuses the rule without the catalog; `@effected/workspaces` reads both forms through it. `__test__/PnpmPackageMap.test.ts` holds the schemas and `readResult` to one verdict over a shared table.[^pnpm-package-map-ts] The section helpers both share (`closed`, `UnusedPolicy`) live in `src/internal/sections.ts`, under the root.
- **`OverrideKey`** and **`OverrideKeyError`**: the selector grammar of an `overrides` key only, restated from pnpm's `parse_pkg_and_parent_selector`, `parse_wanted_dependency` and `is_valid_old_npm_package_name` (vendored under `.repos/pnpm`). `OverrideKey.parseResult(key)` returns a `Result` and `OverrideKey.parse` is the `Effect` form behind an `OverrideKey.parse` span; `path` is the parent segment then the target, each a name plus an `Option` range and an optional `:prod`/`:optional`/`:peer` suffix on the target; `format()` round-trips. The parent delimiter is the first `>` not preceded by space, `|` or `@`, so a path holds one segment or two. `path` is schema-checked to one or two segments. Failures are `invalid-selector` or `empty-range-with-parent`. `peerDependencyRules.allowedVersions` keys are not `OverrideKey` selectors: pnpm splits them on a plain first `>` and never fails (`deps-inspection-peers/src/filter.rs`), so `PeerCheck` keeps its own split and must not be rewired onto this class.
- **`PeerDependencyRules`**: the `peerDependencyRules` block as a class with every axis `optionalKey`; `empty` is the shared all-axes-present value, and `matchesIgnoreMissing`/`matchesAllowAny` delegate to `PnpmMatcher.compile`. It replaces the `PeerDependencyRules` type and `NoPeerDependencyRules` constant `@effected/workspaces` used to export.

The `catalog:` and `workspace:` protocols are not here: bun reads them the way pnpm 12 does, so `CatalogResolver`, `WorkspaceResolver` and the specifier grammar stay in `@effected/npm`, and `CatalogSet` stays in `@effected/workspaces`, which assembles it from lockfiles.[^protocol-owner]

## What stays outside

The `pnpm-workspace.yaml` editor (`PnpmWorkspaceFile`) is here. Policy over the catalog (merge strategy, enforcement, the catalog-to-overrides directive) stays outside this package.

## pnpm settings

`PnpmSettings` answers what `pnpm config get <key>` answers for a pnpm
setting, without spawning pnpm. Its first consumer is
rolldown-pnpm-config's `upgrade`, which applies pnpm's release-age gate
itself and needs `minimumReleaseAge` and `minimumReleaseAgeExclude`.
It is a `Schema.Class` value, not a service: the merge and the typed reads
are pure (`PnpmSettings.fromSourcesResult` over text), and
`PnpmSettings.load` is a thin shell that locates the two files and reads
them through core `FileSystem`.[^pnpm-settings-ts]

Precedence, highest first: a `pnpm_config_<snake>` or
`PNPM_CONFIG_<SNAKE>` variable, the workspace root's
`pnpm-workspace.yaml`, then pnpm's global `config.yaml`. A higher source
replaces a lower one's value whole; lists are not merged. This order was
read off pnpm itself with `pnpm config get` over hermetic `HOME` and
`XDG_CONFIG_HOME` trees, for both in-window majors: the pnpm 12 native
binary and the pnpm 11 JS build, whose `getConfigDir` and env reader were
also read in source. The probes settled what the reader leaves out, too.
pnpm 11 and 12 take no pnpm setting from `.npmrc` (only registry and auth
keys), from `npm_config_*` variables or from the old global `rc` file. A
registry or a credential is `@effected/npm`'s `NpmConfig`, which reads
exactly those files. The global directory is `$XDG_CONFIG_HOME/pnpm`,
else `~/Library/Preferences/pnpm` on darwin, `%LOCALAPPDATA%\pnpm\config`
on win32, and `~/.config/pnpm` elsewhere. `platform` and `env` are required
options, because the package reads no ambient `process`.

The workspace file is found the way pnpm's `findWorkspaceDir` finds it,
read in the pnpm 11 source and probed against both majors:

- A `PNPM_CONFIG_WORKSPACE_DIR` / `NPM_CONFIG_WORKSPACE_DIR` variable (either
  case) names the directory, unconditionally.
- Otherwise the ascent starts from the real path of `cwd`
  (`FileSystem.realPath`, the lexical path when that fails), through
  `Walker.ascend` and `Walker.findUpward`, to the nearest
  `pnpm-workspace.yaml`. A misnamed manifest (`pnpm-workspace.yml`,
  `.pnpm-workspace.yaml` and five more spellings) is passed over, as pnpm 12
  passes it. pnpm 11 fails below one with
  `ERR_PNPM_BAD_WORKSPACE_MANIFEST_NAME`.
- The found manifest applies only when `cwd` belongs to it: `cwd` is the
  root, `cwd` holds no `package.json`/`package.json5`/`package.yaml`, or
  `cwd` matches the `packages:` patterns. Membership matches
  `<dir>/package.json` against `<pattern>/package.json` through a
  `GlobSet.GlobSet`, so `examples/**` excludes `examples` itself; a `!` pattern
  excludes, a `/`-leading one is skipped, and an absent list is `["."]`, the
  root alone. A single-package repo with no `packages:` key therefore gives
  a nested project (an example app, a fixture) no workspace settings, as
  pnpm does. A directory under `node_modules` or `bower_components` is never
  a member. pnpm 12 diverges there: it counts a top-level `node_modules`
  matched by `*`.

The typed reads follow pnpm 12 where the majors differ:

- An environment value is parsed as the type the accessor asks for, and one
  that does not parse falls through to the next source. pnpm 11 instead keeps
  an unparseable list value as a string.
  - An integer setting (`minimumReleaseAge`) takes canonical digits only, once
    trimmed: pnpm 12 skips `05`, `00`, `+5`, `-0`, `5.0`, `0x10`, `0b11`, `1e2`
    and `1_000`, all of which pnpm 11 coerces through `Number`. The value must
    be a safe integer, where pnpm 12 reads an unsigned 64-bit one.
  - `getNumber` takes a canonical signed integer (optional `-`, no leading
    zero, no fraction), the read the settings catalog's integer codecs share
    through `internal/coerce.ts`, since every numeric pnpm 12 setting is an
    integer. The catalog's environment read gates on the same text, so `1e2`
    and `1.0`, which `JSON.parse` reads as whole numbers and serde_json refuses
    for an integer, are skipped by both.
  - A boolean is exactly `true` or `false`, trimmed and lowercase.
  - A list is a JSON array of strings.
- An empty variable is unset. pnpm 11 reads an empty
  `PNPM_CONFIG_MINIMUM_RELEASE_AGE` as `0`, and pnpm 12 keeps an empty value
  for a string setting (`savePrefix`, `nodeOptions`, `scope`,
  `tagVersionPrefix`): a known divergence, documented on `PnpmSettings`.
- When both spellings are set, the uppercase one wins. pnpm 11's answer
  depends on the order the variables appear in the environment.
- In a file, pnpm 12 coerces before it type-checks, and so does the reader:
  a boolean setting reads `true`/`yes`/`y`/`on` and `false`/`no`/`n`/`off`,
  quoted or not, trimmed and in any case. An integer setting reads a quoted
  canonical digit string. pnpm 11 returns such strings as written.
- A file value that still has the wrong type answers `None` rather than
  falling through, because pnpm 12 refuses to load the file (`invalid u64`,
  `invalid boolean`). A YAML number is read as decoded, so an unquoted `5.0`
  or `1e2` reads as 5 or 100 where pnpm 12 refuses the file.
- A `null` is unset, so the global file answers. pnpm 11 instead reports
  the `null`, shadowing the global value. An empty list shadows in both.

The reader does not model three things. Built-in defaults stay out, because
`pnpm config get` shows `minimumReleaseAge` as unset too. Command-line flags
stay out. So do the per-setting source restrictions pnpm applies to a few
machine-level settings.

`@effected/workspaces`' `WorkspaceCatalogs.releaseAgeGate()` answers a
different question: the gate declared by the workspace file plus replayed
config-dependency hooks, with no environment or global layer.

## pnpm's npm configuration

`NpmConfig.load` reads what npm reads, and a repository with `registry:` or
`httpsProxy:` in its `pnpm-workspace.yaml` was answered by `pnpm view` and
missed by `NpmRegistry` over it (a rolldown-pnpm-config finding).
`PnpmNpmConfig` builds the `NpmConfig` pnpm 12 would, from its config crate
(`.repos/pnpm/pnpm/crates/config/src`):

| Rank (highest first) | Source | Carries | Citation |
| --- | --- | --- | --- |
| 1 | `npm_config_//…` / `pnpm_config_//…` variables (`pnpm_config_` wins) | the four credential fields only | `npmrc_auth.rs` `from_url_scoped_env`; `auth_sources.rs` `collect_auth_sources` |
| 2 | `PNPM_CONFIG_*` / `pnpm_config_*` (upper case first) | `registry`, the three proxies, `noProxy`, `noproxy`, `strictSsl` (JSON), `localAddress` | `loading.rs` `apply_env_settings`; `env_overlay.rs` `read_registry_env`, `read_network_env` |
| 3 | `pnpm-workspace.yaml` (untrusted) | as 2, plus `registries` | `loading.rs` `load_sources`; `workspace_yaml/settings.rs`; `workspace_yaml/apply.rs` |
| 4 | global `config.yaml` | as 3 | `loading.rs` `apply_global_settings` order |
| 5 | project `.npmrc` at the workspace root (untrusted) | registry, proxy, TLS and credential keys | `auth_sources.rs` `project_auth_source` |
| 6 | `auth.ini` in the global config directory | as 5 | `auth_sources.rs` `auth_ini_source` |
| 7 | user npmrc (`npmrcAuthFile` chain, else `~/.npmrc`) | as 5 | `auth_sources.rs` `user_npmrc_path` |

Within a settings file, `registries` applies before `registry`. A CA, a
client certificate and a credential come from the npmrc files and rank 1
alone. pnpm 12 reads no `<prefix>/etc/npmrc` and no other `npm_config_*`
variable, so `NpmConfig.fromSourcesResult` gained one option,
`npmEnvironment: false`, which drops its `npm_config_*` layer while `env`
still serves `${VAR}` substitution. That option is the whole seam in
`@effected/npm`. The settings and pnpm's npmrc readings are rendered as npmrc
lines (`internal/pnpmNpmrc.ts`) whose values are already resolved and
escaped, so `NpmConfig` reads them back as written.

pnpm's own readings, each kept: in the project `.npmrc` it expands no
`${VAR}` in a registry, proxy or credential (the line is dropped, and a
registry URL with one fails `PnpmSettingsError` `"untrusted-env"`); in
`pnpm-workspace.yaml` a placeholder proxy is dropped and a placeholder
`registry`, `registries` entry (routed or not, by its URL) or
`namedRegistries` URL fails the same way, in pnpm's order
(`workspace_yaml/env.rs` `refuse_unexpanded_registries`); an unscoped credential, `cert` or `key` is
pinned to its file's own registry (`npmrc_auth/credentials.rs`
`rescope_unscoped`); `no-proxy` and `noproxy` are one npmrc slot; repeated
`ca=` lines accumulate and `ca[]` is unknown; `${VAR:-default}` is pnpm's
dialect and an unset variable reads as empty. Not modelled: CLI flags, the
structured `_auth` credentials, `tokenHelper`, and resolving a relative
`cafile` against its npmrc's directory. An unreadable npmrc fails
`NpmConfigError` `"read"` where pnpm warns. The tests carry the naive
control: `NpmConfig` over the same npmrc text answering differently, and a
hostile-value suite (a newline, `\r\n`, `;`, `#` or `=` followed by a
credential line) pinning that a settings value never becomes an npmrc line.
`PnpmSettings.load` reads placeholder registries as values where pnpm 12
refuses the whole load; the refusal lives in `PnpmNpmConfig`. The config is
an instance of the `@effected/npm` copy the caller shares, because
`@effected/npm` is a peer: `NpmConfig` is a nominal class, and an instance
from a second copy would not be the one `NpmHttpClient.layer` takes. `NpmConfig.proxyFor`'s pnpm rules
read a proxy variable upper case first, as pnpm 12's
`apply_proxy_cascade` does.

## The `/settings` subpath

**`PnpmWorkspaceFile`** is the `pnpm-workspace.yaml` editor, ported from rolldown-pnpm-config on `@effected/yaml`. It is a `Schema.Class` whose only field is `source` (the text); `value` is a memoised getter deriving the mapping (empty for empty text or a non-mapping document), so the two cannot disagree. A file over text that does not read holds no value: `make` throws the typed error, and on one built by the constructor or a decode `value` throws it and `writeResult` fails with it, so no write replaces text nobody could read. Any CRLF in the text makes the whole written text CRLF; `@effected/yaml` goes by most lines instead. `parseResult` is the sync primitive and `parse` the spanned Effect form; malformed YAML fails `PnpmWorkspaceFileError` (reason `invalid-yaml`, the YAML error in `cause`). `writeResult(next)` (with `write` as its `Result.getOrThrow`) re-edits the text as path-targeted edits: a changed scalar is spliced keeping its quotes and trailing comment, a primitive list gains or loses only changed items, new keys append, a map or list that moved is carried as its nodes (`src/internal/workspaceMoves.ts`: nested under a new key of its setting, then relocated between places at most two keys deep) so its comments go with it, a map sharing no key with its replacement is replaced whole, inserted content takes the style `inferStyle` reads off the file (indent, indented sequences, quote character, quoting by choice), CRLF is kept, and an edit that does not parse back to exactly `next` (anchors, merge keys, colliding keys), a non-mapping source or a multi-document one is re-rendered whole in the inferred style. Canonical order is alphabetical by code unit with primitive lists sorted, derived in the module and applying only to written-from-scratch content and inserted lists; an author's key order stands. `findWorkspaceFile` is not ported: discovery is `workspaces`' job. A value with no YAML form (cyclic, nested past @effected/yaml's 256-level cap, a function or symbol, an object that is not plain such as a `Map` or an invalid `Date`, or past a node budget) fails `PnpmWorkspaceFileError` reason `unrepresentable` from `writeResult`/`renderResult`; a bigint, NaN or infinity is representable, and a `Date` is written as its quoted ISO 8601 string. Equality inside the editor is structural and bigint-safe, never JSON text. It is on the root entry and never imports the settings catalog.

The settings catalog is one large object a bundler cannot tree-shake, so it ships from the `@effected/pnpm/settings` subpath and the root entry never reaches it. `__test__/entrypoints.test.ts` pins that over the source import graph and the built `index.js` graph, treating any `@effected/pnpm/<subpath>` self-import as reaching the catalog, with positive controls from the settings entry and a mutation control. A consumer that wants only the overrides grammar or the lockfile document does not pay for the catalog; `lockfiles` and `changesets` must not reach the subpath unless they use it. The subpath may import the root, and does, through the package's own name, and its declarations name the root's own `PnpmSettings`, `PeerDependencyRules` and `VersioningConfig`, because [per-module declarations](../decisions/per-module-declarations-are-the-kit-default.md) declare each type once. The package has no `effected.toml`. `__test__/settings/declarations.test.ts` pins the built `./settings` surface, that it names nothing a consumer cannot import, and that the root's types are declared only in the root's modules.

What it exports:[^settings-catalog-ts]

- **`PnpmSettingsCatalog`**, a static-namespace class:
  - **`PnpmSettingsCatalog.entries`** is a frozen object keyed by camelCase setting name, one **`PnpmSetting<A>`** per setting: `name`, `schema` (a `Schema.Codec<A, unknown>`), `kind` (**`PnpmSettingKind`**, the descriptor kind vocabulary rolldown-pnpm-config uses, plus `stringRecordRecord` for `catalogs`, a record of string records it had no kind for), `description` (pnpm's own markdown), `summary` (one plain-text sentence of at most 120 characters, no markdown, for tables and completion lists; a presentation test holds every entry to it), `locations` (**`PnpmSettingLocation`**: `workspace`, `npmrc`, `global`, `env`), `envFormat` (**`PnpmSettingEnvFormat`**: how pnpm parses the `PNPM_CONFIG_*` variable, `json`, `text`, `jsonOrText`, `flag` or `subkeys`), `default` (an `Option`, `None` when pnpm computes it) and `anchor` (an `Option` of `<page>#<id>` relative to `https://pnpm.io/`, the page not always under `settings/`, e.g. `workspaces#linkworkspacepackages`; `None` for the deprecated spellings and settings pnpm documents only as a `--flag`, pinned by name). The extractor derives anchors from the vendored docs: the settings pages, the `docs/settings.md` index, then the headings of every other page that name a setting. `.repos/pnpm` vendors the whole `docs/` tree, so no anchor is read from the published site; only `catalog` and `catalogs`, defined in `catalogs.md` under headings not named for them, sit in its `DEFINED_UNDER` table, which fails when the heading leaves the vendored page. It carries facts about pnpm only; strictness, merge strategy and enforcement are a consumer's policy laid over it. **`PnpmSettingName`** and **`PnpmSettingType<K>`** derive from it. The area files under `src/settings/internal/` mirror the docs' pages (`cli`, `network`, `dependency-resolution`, `peer-dependencies`, `node-modules`, `store`, `build`, `other`, `versioning`) plus `workspace`, `publish`, `tasks`, `init` (pnpm documents `init*` at `cli/init`) and `ecosystems` (`cargo`, `python`) for settings the settings docs do not cover. There is no public area field; group by the anchor's page.
  - Each entry also carries **`majors`** (which of pnpm 12 and 13 read it), **`deprecation`** (an `Option` of `PnpmSettingDeprecation`: each major's `advice` word for word, the `successor` as a setting or dotted key, `successorBehavior` `same`, `different`, `unverified` or `none`, and `unreportedValues`, which holds `false` for `dedupePeerDependents`) and **`hook`** (`PnpmSettingHook`: whether pnpm reads the setting from an `updateConfig` hook's return, and in which shape; its `unset` is what the hook receives when no source sets the setting).
  - **`PnpmSettingsCatalog.byMajor`** keys the entries by major: `12` is `entries` itself, so a pnpm 12 reader changes nothing, and `13` holds what pnpm 13 reads. The pnpm 13 entries are the pnpm 12 ones minus `REMOVED_IN_13`, with the few differences stated in one table (`src/settings/internal/pnpm13.ts`), so a new prerelease is a re-extraction and an edit to that table. `patchedDependencies` and `skills` keep their pnpm 12.30 form under `13`, although 13.0.0-alpha.0 predates it.
  - **`PnpmSettingsCatalog.convertDeprecated(settings, target)`** rewrites one document's deprecated settings to their successors and lists what it left, with a reason. It lives here and not in a consumer because the rules are facts about how pnpm resolves each pair. `peerDependencyRules` is never converted: a rule silences a report, where a `:peer` override replaces the declared range. The major matters for `catalogPrune` alone: pnpm 12 prunes every catalog by `catalog.unused`, pnpm 13 prunes each by its own `unused`, and pnpm 12 refuses that form. `target` is a major or a `SemVer.SemVer`. Under `12` the result is for a current pnpm 12; for a version, a setting whose successor that pnpm does not read stays, with the reason `TargetTooOld`.
  - **First versions** are data: `deprecation.successorSince` on a deprecated setting, and `objectFormSince` on a setting that takes an object beside its plain value. pnpm's docs date only some, so each was measured on every pnpm 12 release from 12.0.0 to 12.30.0 with `pnpm install --lockfile-only`. A file that loads proves little: pnpm accepts an unknown key inside a section in silence, and only warns about an unknown setting (`nodePackageMap` before 12.13.0). So a badly typed value was run too, which fails only where the key is read. Run such a probe outside this repository, whose pinned pnpm the binary would switch to. The `:peer` and `:optional` selectors of `overrides` load everywhere, so when pnpm began to act on them is not recorded.
  - **`PnpmSettingsCatalog.workspaceFileSettings`** is the `ReadonlySet<PnpmSettingName>` of settings pnpm reads from `pnpm-workspace.yaml`, derived from `locations`, and **`isWorkspaceFileSetting(name)`** its point-free guard for a key read from a file.
  - **`PnpmSettingsCatalog.read(settings, key)`** reads one setting from a `PnpmSettings` through its entry, over only the sources in `locations`: environment, then workspace file, then global file; `npmrc` is never read here (that is `@effected/npm`'s `NpmConfig`). An environment value is parsed by `envFormat` as pnpm 12 parses it (a `json` boolean is `true`/`false` exactly, a `json` number a JSON number), and skipped when pnpm would ignore it. A file value that does not decode fails `PnpmSettingsError` `"shape"` with the `setting` field naming it. A file `null` is the value of a setting that accepts `null` and unset otherwise.

The scalar coercions (file booleans from `yes`/`on`, canonical digit strings, `-0` refused for an unsigned setting and read as `0` for a signed one, each probed against the pnpm 12 binary) live once in `src/internal/coerce.ts`, used by both the root's typed accessors and the catalog's codecs.

Hook handling was observed, not inferred: pnpm 12.30.1 and 13.0.0-alpha.0 were each run against a hook returning the value, and the effect read off the command. On both, `audit`, `update`, `sideEffectsCache` and `overrides` take effect in their section form. A returned `catalog` has its entries ignored and only its options read. `catalogs` is read as flat maps alone, and a section inside it fails the command. A returned prune policy works on pnpm 12 and does nothing on pnpm 13. `pnpm config list` does not run the hooks, so it cannot answer any of this.

A hook receives pnpm's resolved configuration, so most defaults arrive as values that look chosen. `hook.unset` states each one as `absent`, `fixed` or `computed`, with what else moves it in `derivedFrom`: a setting, or the path of the one key that has the effect (`catalog.mode`). It is held to the input both majors handed a hook in a project that sets nothing, captured by `packages/pnpm/scripts/capture-hook-input.mts` into `pnpm-<major>-hook-input.json`. `derivedFrom` came from setting each setting alone and comparing the input. pnpm keeps which settings were set explicitly (`Config::explicit_settings`) and never passes it to a hook. `PnpmSettings.origin` over the files at the input's `workspaceDir` and `configDir` recovers it; it does not follow the workspace file's `include`.

The catalog's contents are held to two inventories extracted by `packages/pnpm/scripts/extract-pnpm-settings.mts` (never shipped): pnpm 12.30.1 from the source vendored at `.repos/pnpm`, for which `--check` reports a stale fixture, and pnpm 13.0.0-alpha.0 from a checkout passed with `--source`. The method is in the fixtures' README.[^settings-inventory] The inventory, with each setting's env parse format, is every `WorkspaceSettings` and `MachineSettings` field of pnpm's config crate plus every setting the settings docs document; locations come from the code paths that read each source, not from docs. Coverage tests assert set equality with it both ways and per-entry locations, anchors and env formats, and, when `.repos/pnpm` is checked out, that the fixture matches a fresh extraction.

The corrections over rolldown-pnpm-config's former descriptors, each pinned by `__test__/settings/catalog.test.ts`: `nodeLinker` accepts `loaded` and a linker object tagged by `type` with that linker's options; `catalog`, `overrides` and `permissions` accept pnpm 12's section forms (`{ entries, mode, defaultSaveTarget, unused }`, `{ rules, unused }`) beside the plain map, and refuse a package beside the section, as pnpm does; `editor` is tri-state and no workspace file may set it; `lockfile` and `sideEffectsCache` accept their object forms; `auditConfig` is `{ ignoreGhsas }`, open to other keys as pnpm's struct is; `updateConfig` carries `changeset`, `githubActions` and `githubActionsServer`; the four tri-state settings (`hoistPattern`, `publicHoistPattern`, `scriptShell`, `nodeOptions`) accept `null`; the seven phantom settings are absent; the five build settings pnpm 12 never applies are absent. `versioning` and `peerDependencyRules` decode to this package's `VersioningConfig` and `PeerDependencyRules`, and `overrides` keys must parse as `OverrideKey`. A section whose shape pnpm validates with `deny_unknown_fields` is closed the same way. Several deep sections (`registries` entries, `tasks`, `packageConfigs`, `configDependencies`, `_auth`) are modelled only to their outer shape; their descriptions say what the catalog does not check.

## Current state

The root entry exports `PnpmSettings`, `PnpmSettingsError`, `PnpmNpmConfig`, `ReleaseAgeGate`, `PartialReleaseAgeGate`, `PnpmMatcher`, `OverrideKey`, `OverrideKeyError`, `PeerDependencyRules`, `VersioningConfig`, `Epic`, `PnpmWorkspaceFile`, `PnpmWorkspaceFileError`, `PnpmPackageMap`, `PnpmPackageMapError`, `PnpmLockDocument`, `PnpmEnvDocument` and `PnpmExtension`, pinned by `__test__/entrypoints.test.ts`; the `./settings` subpath exports the catalog above.

`VersioningConfig` reads `pnpm-workspace.yaml`'s `versioning` block the way pnpm's release planner reads it. A lane named `main` in any letter case is refused, and so is a name that is not a prerelease identifier of its own: ASCII letters, digits and hyphens, and not all digits (`check_configured_lane_name`, `crates/versioning/src/plan/configuration.rs:43`; `is_valid_lane_name`, `crates/versioning/src/settings.rs:34`). The schema owns both refusals, so the planner in `@effected/changesets` never sees such a lane.

The `PnpmEnvLockfile` readers, `ConfigDependencyLock` and `PackageManagerLock` did not move here, though the design spec lists `PnpmEnvLockfile` among the manager-owned types. This is a ruled deviation: the readers fail with `lockfiles`' own `LockfileParseError | LockfileFramingError`, which makes them part of the reading layer, so they stay in [lockfiles](lockfiles.md) over the `PnpmEnvDocument` schema this package owns.

[^package-manager-model-design]: `docs/superpowers/specs/2026-11-12-package-manager-model-design.md`
[^protocol-owner]: [catalog-and-workspace-protocol-owner](../decisions/catalog-and-workspace-protocol-owner.md)
[^pnpm-settings-ts]: `packages/pnpm/src/PnpmSettings.ts`; the tests are `__test__/PnpmSettings.test.ts` and `__test__/PnpmSettingsLoad.test.ts`.
[^pnpm-npm-config-ts]: `packages/pnpm/src/PnpmNpmConfig.ts` and `src/internal/pnpmNpmrc.ts`; the tests are `__test__/PnpmNpmConfig.test.ts`.
[^release-age-gate-ts]: `packages/pnpm/src/ReleaseAgeGate.ts`
[^pnpm-matcher-ts]: `packages/pnpm/src/PnpmMatcher.ts`
[^pnpm-package-map-ts]: `packages/pnpm/src/PnpmPackageMap.ts` and `src/internal/sections.ts`; the tests are `__test__/PnpmPackageMap.test.ts`.
[^pnpm-lock-document-ts]: `packages/pnpm/src/PnpmLockDocument.ts` and `PnpmEnvDocument.ts`; the tests are `__test__/PnpmLockDocument.test.ts`, over copies of `lockfiles`' fixtures with a provenance README.
[^settings-catalog-ts]: `packages/pnpm/src/settings.ts`, `src/settings/` and `src/internal/coerce.ts`; the tests are under `__test__/settings/`.
[^settings-inventory]: `packages/pnpm/__test__/fixtures/pnpm-settings.README.md`
