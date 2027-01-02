# @effected/npm

## 0.42.2

### Bug Fixes

- `PackagePublish.setupAuth` keeps the byte order mark of an `.npmrc` that starts with one [#1862][#1862]

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.31.1 | 0.31.2 |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/http | dependency | updated | 0.1.4 | 0.1.5 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/source | dependency | added | — | 0.7.0 |

[#1862][#1862]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.42.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/http | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.42.0

### Breaking Changes

#### `PublishError.message` no longer includes command output

- A message reaches every log line, report and span event that renders the error, so it no longer carries what npm or pnpm printed. For the `registry-override` and `pnpm-version` kinds it also no longer names the offending `publishConfig` key or the printed pnpm version. That text stays on the `output` field.

- **Migration:** code that read or matched the message text must match on `error.kind`, `error.exitCode` or `error.output` instead. To keep printing the output in your own log, call `error.messageWithOutput()`. The output is not redacted, except for the credential passed to `publishWithProvenance`, so in CI any secret the tool printed that is not masked reaches the run log.

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

- `PublishError.messageWithOutput()` returns the message followed by `:\n` and the last 2000 characters of what the command printed. It returns the message alone when no output was kept [#1839][#1839]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/http | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.41.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.30.0 | 0.30.1 |

## 0.41.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.1 | 0.1.2 |

## 0.41.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |

## 0.41.1

### Bug Fixes

#### A failed signed publish names pnpm

- `PackagePublish.publishWithProvenance` runs pnpm, but its errors said npm: a failed publish read `npm publish failed for …`, and a failed private npmrc write read `Could not write npm auth for …`. Someone reading a release log looked at the wrong tool.

- `PublishError` now carries an optional `tool`, which is `"pnpm"` on every error `publishWithProvenance` raises and absent otherwise, and the message names it: `pnpm publish failed for …`. The messages `publishTarball`, `pack` and `setupAuth` raise do not change. [#1763][#1763]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1763]: https://github.com/spencerbeggs/effected/pull/1763

## 0.41.0

### Breaking Changes

#### `PublishError.kind` gains three values

- `PublishError.kind` now also holds `"manifest"`, `"registry-override"` and `"pnpm-version"`, which only `publishWithProvenance` raises. A TypeScript `switch` over `kind` that is exhaustive, with a `never` check in its default arm, stops compiling until it handles them. The `"executor"` message now says a pinned npm or pnpm needs a launcher. [#1761][#1761]

### Features

#### `PackagePublish.publishWithProvenance` signs a publish to a registry other than npmjs

- `publishTarball` drops npm's `--provenance` for any registry but npmjs. `publishWithProvenance` publishes a packed tarball with provenance anywhere else, through `pnpm publish <tarball> --provenance --registry <registry> [--tag] [--access] --no-git-checks`. It takes the credential itself, so no `setupAuth` call comes first.

```ts
import { PackagePublish } from "@effected/npm";
import { Effect, Redacted } from "effect";

const publish = (tarballPath: string, token: string) =>
	Effect.gen(function* () {
		const packages = yield* PackagePublish;
		return yield* packages.publishWithProvenance(tarballPath, {
			registry: "https://npm.pkg.github.com",
			credential: { kind: "token", token: Redacted.make(token) },
			tag: "latest",
			access: "public",
			pnpmSpec: "pnpm@12.30.1",
		});
	});
```

- The outcome is a `ProvenancePublishOutcome`: `pnpmVersion`, and `provenanceUrl` when pnpm printed a transparency-log URL. `pnpmSpec` fetches that pnpm through the project's launcher, as `NpmExecutor.dlx` does for npm; left out, the `pnpm` on `PATH` runs.

- pnpm publishes to a scope registry named in `~/.npmrc`, its global `auth.ini`, a project `.npmrc` or the tarball's own `publishConfig`, in place of `--registry`. The method closes each of those:

- It reads the tarball's `package.json` first and refuses, before anything runs, a `publishConfig` that names a registry (`registry` or any `@scope:registry` key), with `PublishError` kind `"registry-override"`. A tarball whose `package.json` cannot be read fails kind `"manifest"`.

- It checks the pnpm that will publish against `PackagePublish.provenancePnpmFloor` (`"12.30.1"`). An older pnpm, or one whose version cannot be read, fails kind `"pnpm-version"` and nothing is published.

- It runs from an empty temporary directory whose npmrc holds only this registry's credential, with the user npmrc, pnpm's global `auth.ini` and the project config pointed into that directory. The directory is removed however the publish ends.

- It leaves the Actions identity variables in place, because provenance on GitHub Actions needs the token service.

- It publishes once. It never retries, and never falls back to a publish without `--provenance`.

#### Test doubles

- `PackagePublish.makeTest`, `layerTest` and `recording` accept `publishWithProvenance`. `recording` adds `provenancePublishCalls()`, which returns each call as a `RecordedProvenancePublish`: the tarball, registry, tag, access, pnpm spec, credential kind and workload audience, never the credential's value.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1761]: https://github.com/spencerbeggs/effected/pull/1761

## 0.40.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/http | dependency | updated | 0.1.0 | 0.1.1 |

## 0.40.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.28.0 | 0.29.0 |

## 0.40.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |

## 0.40.1

### Refactoring

- Registry and tarball requests now record their telemetry through the shared `@effected/http` helpers. Span names, attributes and metrics are unchanged [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/http | dependency | added | — | 0.1.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.40.0

### Breaking Changes

#### `CatalogAssemblyError.message` never quotes a hooks cause

- A config dependency's load, replay or fetch fails as a `CatalogAssemblyError` with `source: "hooks"`, and under a subprocess catalog resolver its `cause` holds what a child printed: a pnpmfile's serialized error, a command error carrying the child's streams, or a fetch diagnosis quoting the package manager's stderr. A message is what every span, log line and report renders, so that text now stays on `cause`.

- The message names the source, the path, the `reason` for a `hooks` failure, and `detail` when there is one. It never includes a `hooks` cause.

- A `manifest` or `catalog` cause, a read or parse failure of the file `path` names, still follows the summary because it holds the position of the fault, unless anything along its cause chain could hold a child's output (a `hooks` assembly error, a command error, or a resolution error with a cause).

- A nested `CatalogAssemblyError` cause still renders its own summary rather than being prefixed a second time.

- New optional `detail` field: the raising layer's own account of the failure, such as what was declared, what was found and searched, and what to do about it (for example the `pnpm add --config` run that populates a store). It is never a child's text, so the message renders it even where it withholds `cause`.

- `messageWithOutput()` renders the message followed by the last 2000 characters of the cause's text that the message withholds, using the cause's own `messageWithOutput()` when it has one. The message alone comes back when it withholds nothing.

- **Migration:** code that read a hook replay's or a fetch's output from `error.message` must read `error.cause` or call `error.messageWithOutput()`. A raising layer that built a hooks error with the remediation as its `cause`'s message must put the remediation in `detail`.

### Features

#### Spans over a catalog resolver end with stand-ins

- `CatalogAssemblyError.standIn(error)` returns the failure with a `cause` its message withholds replaced by a fixed explanatory error, keeping its source, path, reason and detail. The original is untouched, so the caller still receives the real error. It returns `error` itself when there is nothing to withhold.
- `CatalogResolver.standIn(error)` covers every failure a span over a `CatalogResolver` or `WorkspaceResolver` call can see: an assembly error, a resolution error with a cause, a command error, or a wrapper over one. Pass it to `OutputVeil.veil` from `@effected/commands` for a span of your own.
- The `effected.npm.Manifest.resolve` span ends with an empty token for the resolved manifest and `CatalogResolver.standIn` for each failure and defect, so a resolver over a subprocess cannot put a child's output in the trace. [#1682][#1682]

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.39.0

### Features

#### Pin version grammar and install arguments

- `PackageManagerPin.VersionString` is the schema of exactly the version grammar a pin accepts: an exact SemVer 2.0.0 version with no build metadata and no surrounding whitespace. Decode an action input or a config field with it before building a pin, and what it accepts is what `PackageManagerPin` parses. It is the same schema `PackageManagerPin.parseResult` rules the version with.
- `PackageManagerPin.installArguments(name, { mode, ignoreScripts })` answers the arguments that install a project's dependencies, after the manager's binary. `mode: "frozen"` is `ci` for npm and `install --frozen-lockfile` for pnpm and bun; `mode: "update"` is `install` for npm and bun and `install --no-frozen-lockfile` for pnpm. `ignoreScripts: true` appends `--ignore-scripts`.
- `PackageManagerPin.keepInstalledEnvironment(name)` answers the environment that stops the installed manager from switching to a version a project pins. For pnpm it sets `pnpm_config_pm_on_fail` and `PNPM_CONFIG_PM_ON_FAIL` to `error`; npm and bun never switch, so theirs is empty.

```ts
import { PackageManagerPin } from "@effected/npm";

PackageManagerPin.installArguments("pnpm", { mode: "frozen", ignoreScripts: true });
// => ["install", "--frozen-lockfile", "--ignore-scripts"]

PackageManagerPin.keepInstalledEnvironment("pnpm");
// => { pnpm_config_pm_on_fail: "error", PNPM_CONFIG_PM_ON_FAIL: "error" }
```

#### Store and cache environment

- `PackageManagerCache.environment(manager, directory)` answers every spelling of the variable that moves a manager's store or cache to `directory`: `npm_config_cache` and `NPM_CONFIG_CACHE` for npm, `pnpm_config_store_dir` and `PNPM_CONFIG_STORE_DIR` for pnpm, `BUN_INSTALL_CACHE_DIR` for bun. Both spellings are set where a manager reads two, so a value in either spelling elsewhere in the environment cannot move the store away from `directory`.

#### Lockfile filenames

- `PackageManagerLockfile.filenames(manager)` is the one table of the lockfile names each manager writes, primary name first: `package-lock.json` and `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `bun.lock` and `bun.lockb`. It is pure data with no parser behind it, so a caller that only hashes a lockfile for a cache key can read it without a lockfile engine.

### Bug Fixes

- The `effected.npm.PackagePublish.pack`, `publishTarball` and `dryRun` spans no longer receive what npm printed. Each ends with an empty token in place of its value and, when it fails, with a `PublishError` of the same kind, subject, registry and exit code but no `output` and a command error `cause` stripped of its captured streams. The caller still receives the whole `PublishError` and the dry run's `output`. A command error that reaches the span on its own, as a defect beside a spawn finalizer that died, is stood in for the same way. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.26.0 | 0.27.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.38.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |

## 0.38.0

### Breaking Changes

#### Publish spans no longer record a filesystem location

- The `PackagePublish` spans no longer carry the paths they publish from. A filesystem location names the user and the project, and an exporter ships every attribute off the machine. These attributes are gone:

- `effected.npm.npmrc_path`

- `effected.npm.package_dir`

- `effected.npm.tarball_path`

- **Migration:** a dashboard, alert or trace query that filters or groups on one of these attributes must use another dimension, such as the span name. Nothing in your code changes. [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.37.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.25.0 | 0.26.0 |

## 0.37.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.24.0 | 0.25.0 |

## 0.37.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.npm` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.npm.Module.operation`: `Manifest.decode` is now `effected.npm.Manifest.decode`. Span attributes and log annotations move to `effected.npm.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :-- | :-- |
| `registry` | `effected.npm.registry` |
| `npmrc` | `effected.npm.npmrc_path` |
| `credential` | `effected.npm.credential_kind` (the kind, never the value) |
| `audience` | `effected.npm.audience` |
| `packageDir` | `effected.npm.package_dir` |
| `tarball` | `effected.npm.tarball_path` |
| `package` | `effected.npm.package_name` |
| `version` | `effected.npm.package_version` |

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

#### No trace context to the registry

- Registry, tarball and changelog requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a third-party host. Your application's own requests are unaffected.

### Features

- New metrics `effected.npm.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.npm.http.duration` (seconds per attempt, until its response headers arrive) [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/crypto | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.36.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/crypto | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |

## 0.35.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |

## 0.35.0

### Breaking Changes

- `ReleaseAgeGate` moved to `@effected/pnpm`. Import it from there.
- Yarn is no longer a manager this package models. The yarn branches of `PackageManagerPin`, `PackageManagerCache` (`yarn-classic`, `yarn-berry`), `IntegrityHash` (the yarn form and `isYarnChecksum`), `PackageTarball` and `NpmConfig` are removed, so a value that only decoded as yarn now fails to decode.
- `@effect/platform-node` is an optional peer dependency, needed only by the new `./node` subpath.
- In pnpm mode, `NpmConfig.proxyFor` reads the proxy environment variables in upper case first (`HTTPS_PROXY` before `https_proxy`), as pnpm 12 does.

### Features

#### Network transport

- The new `./node` subpath exports `NpmHttpClient` and `NpmTransportError`. The client honours the npmrc network settings: `proxy`, `https-proxy` and `noproxy`, `ca`, `cafile` and `ca[]`, `strict-ssl`, and per-registry `certfile` and `keyfile`. This closes #1307.

#### Release age and config

- `NpmReleaseAge` reads the release-age setting from npm configuration.
- `NpmConfig` reads list settings written `key[]=` and exposes them through `list(key)`.
- `fromSourcesResult` accepts `{ npmEnvironment }`.
- `PackageTarball.changelog` reads a published version's `CHANGELOG.md` from its tarball, requiring `NpmRegistry`.
- `PackageLockDocument` models `package-lock.json`, and `LockfileDocumentError` reports a document that cannot be read.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.21.0 | 0.22.0 |

## 0.34.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |

## 0.34.0

### Features

#### npm's workspace-pattern rules

- `NpmWorkspacePatterns.matcherResult` compiles a root's `workspaces` patterns by npm's own rules and fails with a typed `NpmWorkspacePatternsError`. The rules had lived in `@effected/lockfiles`; they now live here once.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | added | — | 0.21.0 |

## 0.33.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/crypto | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.32.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |

## 0.32.0

### Breaking Changes

#### Packument reads answer `Option`

- `NpmRegistry.versions`, `distTags` and `publishTimes` return an `Option`. `None` means the registry answered 404 for the package. `Some([])` or `Some({})` means a package the registry knows that lists nothing. Before, both were an empty collection, so a mistyped package name read as a package with no versions.

- `layerSeeded` answers `None` for an unseeded package

- A `layerTest` stub of these members returns an `Option`

```ts
const registry = yield* NpmRegistry;
const known = Option.match(yield* registry.versions("@scope/name"), {
  onNone: () => "not on this registry",
  onSome: (versions) => `${versions.length} versions`,
});
```

### Features

#### The npmrc transport settings

- `NpmRegistry` still applies no proxy or TLS setting itself: it reads over the `HttpClient` in its context. These read the settings, so a caller can build that client from them.

- `NpmConfig.transport` is an `NpmTransportSettings`: the proxy, bypass, `strict-ssl`, CA, inline client-certificate and `local-address` settings, the superset npm and pnpm read. Proxy URLs and inline keys are `Redacted`

- `NpmConfig.proxyFor(url, env, { packageManager })` answers the proxy npm or pnpm would use for a URL, following that manager's precedence, environment fallback and bypass rules

- `NpmConfig.tlsFor(url, { packageManager })` answers an `NpmRegistryTls`, a registry's own `//host/:ca|cafile|cert|certfile|key|keyfile` settings, matched the way that manager matches them

- `strict-ssl` is off only for a literal `false`

- A proxy URL's userinfo, with or without a scheme, is stripped from `NpmConfig.settings`

### Bug Fixes

- Reading a fully unpublished package, whose packument carries `time.unpublished` as an object, no longer fails `RegistryReadError` with kind `decode`
- The seeded double reads its seeds as own keys only, so `versions("constructor")` no longer reads `Object` [#1310][#1310]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.31.0

### Breaking Changes

#### `NpmRegistryShape` requires `manifest`

- The service shape gains a required `manifest` member, so a hand-written implementation or a `Layer.succeed(NpmRegistry, ...)` double stops compiling.

- To migrate, add the member. A double that nothing calls `manifest` on can answer `Option.none()`. `NpmRegistry.layer`, `layerSeeded` and `makeSeeded` already carry it, and `makeTest` and `layerTest` die on it when unstubbed, as they do for the other members. Code that only reads the service changes nothing.

### Features

- `parseNpmrc`, `npmrcValue`, `npmrcValues` and `NpmrcEntry` read an `.npmrc` as ordered entries and look values up by key

#### `NpmRegistry.manifest`

- Reads one version's dependency fields through the registry service, so `pnpm view` no longer has to sit beside it. It answers an `Option` of the new `VersionManifest`, with `name`, `version`, `dependencies`, `peerDependencies`, `optionalDependencies`, `peerDependenciesMeta` and `engines`, and routes as `version` does, GitHub Packages included. A seeded version takes the same optional fields.

```ts
import { NpmRegistry } from "@effected/npm";
import { Effect, Option } from "effect";

const peersOf = (name: string, version: string) =>
  Effect.gen(function* () {
    const registry = yield* NpmRegistry;
    const found = yield* registry.manifest(name, version);
    return Option.map(found, (manifest) => manifest.peerDependencies ?? {});
  });
```

- A 404 or an absent version is `Option.none()`. A malformed dependency record fails `RegistryReadError` with kind `decode` rather than reading as "no peers", and an `engines` value in the legacy array form is omitted.

#### `NpmConfig.load` finds the workspace root's npmrc

- Two new options help a tool that runs from a member package, where the default lookup misses the root `.npmrc`. The default lookup is unchanged.

- `workspaceRoot: true` climbs from `cwd` to the nearest directory holding a `pnpm-workspace.yaml` or a `package.json` with a `workspaces` field, and falls back to the default lookup when there is none

- `projectDir` names the directory outright, resolved against `cwd` when relative, and wins over `workspaceRoot` [#1250][#1250]

### Bug Fixes

- `NpmConfig` fails with the `missing-env` reason for an unset `${VAR}` in a key, as it already did for a value [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.5.0 | 0.6.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.30.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.21.0 | 0.22.0 |

## 0.30.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/crypto | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/semver | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.29.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Digest replaces Crypto

- `PackageTarball.layer` and `PackagePublish.layer` now require `Digest.Digest` (from `effect/crypto`) where they required `Crypto`. `TarballError.reason` loses `"integrityUnverifiable"`: a digest that cannot be computed is now a defect rather than a typed failure. It is still never reported as an integrity mismatch, and the bytes still never reach `tar`. Provide `Digest.layerWebCrypto` or `NodeCrypto.layerDigest`. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/crypto | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/semver | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.28.0

### Breaking Changes

- `NpmRegistry` now follows redirects (at most 10), and `PackageTarball` follows them too; a client that did not follow used to fail a 302.
- Credentials are only sent over https, or over http when the registry for that host is configured as http. Inline key and cert values and URL userinfo count as secrets.

### Features

- `NpmConfig` resolves registry reads the way npm does: `load` reads project, user and global npmrc plus `npm_config_*` variables with env substitution, and `fromSourcesResult` is the pure form. `registryFor` applies scoped registries and `targetFor` yields the `RegistryTarget` `NpmRegistry` takes. Credentials stay `Redacted` and an unset variable fails as missing-env (#1132).
- `PackageTarball` authenticates a private-registry tarball with `credentialFor(tarballUrl)`.
- `credentialFor` matches only the request URL's own host, port and path, so a token never follows a scope, lookalike host, port or CDN URL.

### Bug Fixes

- `NpmConfig.credentialFor` also matches npmrc credential keys written without a trailing slash (`//host:_authToken`, `//host/path:_authToken`, `//host:port:_authToken`), in npm's own order: the request's own path first, then each level with its slash and then without it, so the slash form wins when both are configured. A key matches only on a segment boundary of the request's own host and path, so a slash-less key never reaches a lookalike host.

- `NpmConfig.credentialFor`, `targetFor` and `PackageTarball.extract` no longer hang on a URL whose path holds `//`, such as an Artifactory or Nexus tarball URL or a registry configured as `https://host//`. An empty path segment is its own level, as npm treats it, so the host's credential is still found.

#### Security

- npmrc credentials are kept off cleartext transports and out of printed output.
- Kept HTTP causes (`RegistryReadError`, `TarballError`) are redacted copies; the registry URL's userinfo is redacted in `RegistryReadError.registry`, `PublishError.registry` and span annotations. `@effected/npm` now depends on `@effected/crypto`. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/crypto | dependency | updated | 0.2.1 | 0.3.0 |
| @effected/semver | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.27.1

### Bug Fixes

- The internal cause-message helper no longer throws when an error's `message` or `cause` getter (or a proxy trap) throws; that node is read as having no message. [#1111][#1111]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.27.0

### Features

- New public interface types `DependencySpecifierStatics`, `IntegrityHashStatics` and `CorepackIntegrityHashStatics` describe the statics on those exports. The exports are now declared with them, so the API docs show real signatures instead of `typeof` aliases. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.15.1 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.26.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.17.0 | 0.18.0 |

## 0.26.1

### Bug Fixes

- `CatalogAssemblyError.message` now joins nested cause messages, with a guarded read, so the underlying failure is visible. [#1091][#1091]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.26.0

### Breaking Changes

#### Credentials

- `basicCredentialFromPair`, which threw, is removed. Use `basicCredentialFromPairResult(username, password)`, which returns `Result<BasicCredential, BasicCredentialError>`.
- `RegistryReadError.kind` gains `"credential"`. An exhaustive switch over `kind` needs a new arm.

#### `PublishOutcome.auth` is required

- `PublishOutcome.auth` (`PublishAuthPath`) reports which authentication path npm used for a publish, and is required. Every `PublishOutcome` literal in a test double must include it.

#### Publish behaviour (no compile error)

- `publishTarball` always passes `--loglevel=silly`, overriding any loglevel in an npmrc or the environment; only a `--loglevel` in the executor's `extraArgs` takes precedence. npm reports the auth path only at that level, which is how `PublishOutcome.auth` is read. `PublishError.output` is filtered back to the default levels.
- `tokenAuth: true` now also blanks `NPM_ID_TOKEN` and drops `--provenance`, so a token publish no longer attempts provenance.

### Features

- `WorkloadCredential` and `PublishCredential` (token, basic or workload). `setupAuth` now accepts a `PublishCredential` and writes a workload credential under `_authToken`; `NpmRegistry` refuses a workload credential for reads with kind `"credential"`.
- `PackagePublish.recording` is a test double that records each `setupAuth` call's registry, npmrc path, credential kind and workload audience. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/semver | dependency | updated | 0.15.0 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.25.0

### Breaking Changes

- `PackagePublish.setupAuth` now always upserts and no longer has an append mode. npm reads the first line whose key matches, so an appended line for a registry already in the file was silently shadowed and a re-minted credential never took effect. A call now replaces its own auth key in place, removes later duplicates of that key, and removes the same registry's other-scheme key (`_auth` when writing a token, `_authToken` when writing a basic credential), because npm checks `_authToken` first and a leftover would win over the credential just written. Every other line is left byte for byte in its original order. With no matching line, the new one is appended. Callers that relied on a second call leaving earlier lines in place now get one line per registry.

### Maintenance

- Hex and base64 encoding use core's `Hex` and `Base64` encoders instead of hand-rolled ones (the strict base64 decoder stays), and `npm pack --json` output is decoded in a single schema step. [#1051][#1051]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051

## 0.24.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/semver | dependency | updated | 0.14.0 | 0.15.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.23.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/semver | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.22.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/semver | dependency | updated | 0.12.0 | 0.13.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.21.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/semver | dependency | updated | 0.11.1 | 0.12.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.20.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/semver | dependency | updated | 0.11.0 | 0.11.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.20.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/semver | dependency | updated | 0.10.1 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.19.1

### Bug Fixes

- `PackagePublish.setupAuth` now treats only a missing `.npmrc` as empty. Any other read failure, such as permission denied or a directory in the way, fails with a `PublishError` of kind `"auth"` instead of silently overwriting the existing file and dropping its prior config lines. [#902][#902]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#902]: https://github.com/spencerbeggs/effected/pull/902

## 0.19.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/semver | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.18.0

### Features

- `DependencyResolutionError` gains a `reason: "mechanism" | "no-version"` field, part of #612. `reason` defaults to `"mechanism"` both at construction and when decoding an error that was encoded before the field existed, so existing callers and stored errors are unaffected. `WorkspaceResolver.versionOf` now sets `reason: "no-version"` (with no `cause`) for a workspace member whose manifest declares no `version`; every other resolution failure keeps `reason: "mechanism"` with the originating failure as `cause`. Callers should branch on `reason` rather than inspecting the cause. [#859][#859]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#859]: https://github.com/spencerbeggs/effected/pull/859

## 0.17.0

### Features

#### CatalogAssemblyError says why

- `CatalogAssemblyError.message` now appends its cause's message: `Failed to assemble catalogs from hooks <name>: <cause>`. The cause is where the actionable detail lives: the declared and installed versions, the stores searched, the remediation, or the module a pnpmfile could not import. A consumer rendering only `message` previously lost all of it (#842). A cause that is itself a `CatalogAssemblyError` is rendered as its own message rather than prefixed twice.

- `CatalogAssemblyError` gains an optional `reason`, set when a `hooks`-source failure could not resolve a config dependency at its declared version:

- `notInstalled`: the version is in neither `node_modules/.pnpm-config` nor any store, and the layer does not fetch.

- `ambiguous`: one store holds the version more than once.

- `fetchFailed`: fetching the version into the store failed.

- `integrityMismatch`: the inline and lockfile integrities disagree.

- `integrityUnavailable`: no integrity was recorded to verify a fetch against.

- Every other failure leaves it absent. [#843][#843]

#### Validate SRI integrity hashes with SriIntegrityHash

- `SriIntegrityHash` is `IntegrityHash` narrowed to the SRI `<algo>-<base64>` form: the form lockfiles record, and the form pnpm's legacy inline `configDependencies` integrity carries. A corepack `sha512.<hex>` or yarn `10c0/<hex>` hash fails it. It decodes to the same `IntegrityHashBrand`, so a value it accepts can go anywhere an `IntegrityHash` is expected. It joins `CorepackIntegrityHash`, the existing narrowing to the corepack form.

- `SriIntegrityHash` checks only the SRI shape. It doesn't decode or length-check the digest, so a value it accepts can still fail `CorepackIntegrityHash.fromSri`.

#### Render a PackageManagerPin without its integrity

- `PackageManagerPin.bare` renders `<name>@<version>` and leaves off any integrity: the bare form pnpm writes to the `packageManager` field. [#843][#843]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#843]: https://github.com/spencerbeggs/effected/pull/843

## 0.16.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/semver | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.15.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.7.2 | 0.8.0 |
| @effected/semver | dependency | updated | 0.7.1 | 0.8.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.14.2

### Bug Fixes

- Fixed `PackagePublish.pack` and `dryRun` rejecting every `npm pack --json` result on npm 12, where `pack --json` emits an object keyed by package name instead of npm 11's array of entries. Both shapes now decode correctly. [#785][#785]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#785]: https://github.com/spencerbeggs/effected/pull/785

## 0.14.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.7.1 | 0.7.2 |
| @effected/semver | dependency | updated | 0.7.0 | 0.7.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.14.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/semver | dependency | updated | 0.6.0 | 0.7.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.13.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/semver | dependency | updated | 0.5.1 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.12.1

### Documentation

- Corrected the README's description of `CorepackIntegrityHash.fromSri`'s base64 reader: it was documented as "strict and canonical," but the reader in fact accepts both the padded and unpadded spelling of a digest — both decode to the identical corepack pin. Padding is its one latitude; a stray character, an interior `=`, or non-zero trailing bits still fail [#526][#526]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#526]: https://github.com/spencerbeggs/effected/pull/526

## 0.12.0

### Breaking Changes

#### `setupAuth` takes a `credential`, not a `token`

- `PackagePublish.setupAuth` no longer accepts a bearer `token`. It now takes a `credential: RegistryCredential`, the same closed union `NpmRegistry`'s read probe already used — so a probe and a publish can no longer authenticate differently against the same registry.

```ts
// before
yield* packagePublish.setupAuth({ registry, token, npmrcPath });

// after
yield* packagePublish.setupAuth({
	registry,
	credential: { kind: "token", token },
	npmrcPath,
});
```

- For HTTP basic auth, use `{ kind: "basic", encoded }` — or build one from a username/password pair with the new `basicCredentialFromPair`.

#### `RegistryTarget.token` is a deprecated tripwire

- `RegistryTarget.token` is now typed `never` for one minor rather than removed outright. Passing it through a conditional spread (`...(token ? { token } : {})`) now fails to compile instead of silently dropping the field — an untyped drop would have turned an authenticated read into an anonymous one against a private registry. Migrate to `RegistryTarget.credential: RegistryCredential`.

### Features

- `PackageTarball` — a new service that downloads, verifies and extracts a published tarball, returning the directory its `package/` root was unpacked into. Fails typed (`TarballError`) on a missing version, a transport error, an integrity mismatch, or an extraction failure.
- `RegistryCredential` — the `TokenCredential` / `BasicCredential` union shared by `NpmRegistry` and `PackagePublish.setupAuth`, plus `basicCredentialFromPair` for building a basic credential from a username/password.
- `registryShortLabel`, `registryDisplayName` and `registryHost` — label projections for a registry URL or bare host, for use in publish reports and summaries.
- `NpmExecutor.withCacheDir` — redirects npm's cache directory (`--cache <dir>`), for runners whose default npm cache is partially root-owned.
- `NpmExecutor.withExtraArgs` — appends extra flags to every generated invocation. [#497][#497]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#497]: https://github.com/spencerbeggs/effected/pull/497

## 0.11.1

### Performance

- Speed up `CorepackIntegrityHash.FromSri` decoding by replacing per-character base64 alphabet scans with a precomputed ASCII lookup table.
  - The conversion output and validation behavior stay the same; only the character-to-sextet lookup path changed. [#441][#441]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#441]: https://github.com/spencerbeggs/effected/pull/441

## 0.11.0

### Features

- `CorepackIntegrityHash` gains a bridge between npm's SRI integrity form and corepack's own spelling, via a new `FromSri` codec and its `fromSri` `Effect` convenience:
  ```ts
  import { CorepackIntegrityHash } from "@effected/npm";

  // npm registry SRI form -> corepack packageManager pin form
  CorepackIntegrityHash.fromSri("sha512-3q2+7w==...");
  // Effect.succeed("sha512.deadbeef...")
  ```
  `fromSri` converts npm's registry `sha512-<base64>` SRI form (what `NpmRegistry.version()` returns) into the corepack `sha512.<hex>` form a `packageManager` pin carries. It tolerates one layer of surrounding JSON quotes and fails typed with the new `InvalidSriIntegrityHashError` on any non-sha512 algorithm, non-canonical base64, a digest that isn't 64 bytes, or an input already in corepack form — the conversion is deliberately one-way from SRI. Encoding through the codec emits the canonical padded SRI spelling.

## 0.10.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/semver | dependency | updated | 0.4.0 | 0.5.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.9.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `DependencySpecifier` and `PackageManagerPin`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.3.1 | 0.4.0 |
| @effected/semver | dependency | updated | 0.3.2 | 0.4.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.8.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.2.1 | 0.3.0 |

## 0.8.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.1 | 0.3.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/semver | peerDependency | updated | 0.3.1 | 0.3.2 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/semver | dependency | updated | 0.3.0 | 0.3.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.8.0

### Features

- `PackageManagerCache.defaultDirectory(manager, { platform, home })` is a
  pure, no-IO facts table answering where each package manager caches by
  default: `npm`, `pnpm`, `yarn-classic`, `yarn-berry` (split from a bare
  `yarn` because the two majors document different cache locations) and
  `bun`. Every cell is verified against the manager's own documentation or
  source, cited on the member — two of the three rows this replaces in prior
  art were wrong (pnpm's macOS store is not the Linux XDG path, and yarn
  Classic's cache was never `~/.yarn/cache`).

````ts
import { PackageManagerCache } from "@effected/npm";

PackageManagerCache.defaultDirectory("pnpm", { platform: "darwin", home: "/Users/ci" });
// => "/Users/ci/Library/pnpm/store"
``` [#219](https://github.com/spencerbeggs/effected/pull/219) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!

## 0.7.0

### Features

* ### `sha224` recognized as a valid integrity algorithm

  `IntegrityAlgorithm` and `IntegrityHash`'s corepack-form regex now accept `sha224`, matching corepack's own transparent default pins (e.g. `yarn@4.x+sha224.<hex>`). The SRI form is unaffected — the SRI specification itself never includes `sha224`.

  ### `CorepackIntegrityHash`

  `IntegrityHash` narrowed to the corepack `<algo>.<hex>` form only — an SRI (`sha512-<base64>`) or yarn (`10c0/<hex>`) hash, both otherwise-valid `IntegrityHash` values, fails this schema. It decodes to the same brand `IntegrityHash` does, so a corepack-validated value assigns anywhere an `IntegrityHash` is expected.

  ```ts
  import { CorepackIntegrityHash } from "@effected/npm";
  import { Schema } from "effect";

  const decode = Schema.decodeUnknownExit(CorepackIntegrityHash);

  decode("sha512.deadbeef"); // success
  decode("sha512-3q2+7w=="); // failure — SRI form
````

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.2.1 | 0.3.0 |

### `PackageManagerPin`

A new schema for the corepack pin grammar itself — `<name>@<version>[+<integrity>]`, closed to the four package managers the kit can provision (`npm`, `pnpm`, `yarn`, `bun`) via `PackageManagerPinName`. Consumed by `@effected/github-actions`' `PackageManagerInstaller` to provision an exact package-manager version on a runner, and shares its version and integrity schemas with `@effected/package-json`'s `PackageManager` field model. [#215][#215]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#215]: https://github.com/spencerbeggs/effected/pull/215

## 0.6.0

### Breaking Changes

- `PublishOutcome.provenanceUrl` is now a plain optional field instead of an
  `Option.Option<string>`. Read it as `outcome.provenanceUrl` (possibly
  `undefined`), not `Option.getOrUndefined(outcome.provenanceUrl)`.
  ```ts
  // Before
  const url = Option.getOrUndefined(outcome.provenanceUrl);

  // After
  const url = outcome.provenanceUrl;
  ```

### Bug Fixes

- `NpmRegistry.version` now reads a `github-packages` target through the
  packument instead of the per-version endpoint. GitHub Packages answers the
  per-version route with `405` regardless of credentials, so a lookup against a
  GitHub Packages registry previously failed outright. Any other registry that
  answers `405` on the per-version path is retried the same way, so the fix is
  not GitHub-specific. [#191][#191]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.1.0 | 0.2.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#191]: https://github.com/spencerbeggs/effected/pull/191

## 0.5.0

### Features

- ### `NpmRegistry` — registry reads over `HttpClient`
  `version` / `versions` / `distTags` / `publishTimes`, each taking a per-call
  `RegistryTarget` (`{ registry?, token? }`) so one program can probe two
  registries for the same package. A 404 decodes to `Option.none()` rather than
  being classified from response text. Test doubles: `NpmRegistry.layerTest`
  (unstubbed members die) and `NpmRegistry.layerSeeded` (a working fake keyed by
  `registries[registry][name][version]`).
  ### `PackagePublish` — pack and publish over `@effected/commands`
  `setupAuth` / `pack` / `publishTarball` / `dryRun`. The auth token is written
  to a caller-supplied `.npmrc` path, never passed as an argv flag. `pack`
  reports both an SRI `integrity` digest (compares against the registry) and a
  local `sha256Hex` digest (the attestation subject) — the two are not
  interchangeable. A failed `dryRun` is a result, not a thrown error.
  ### `NpmExecutor` — ambient npm or a pinned `dlx`
  `NpmExecutor.ambient` or `NpmExecutor.dlx(spec)`, replacing repeated
  `packageManager?:` options scattered across call sites. With no launcher
  configured it fails typed rather than silently degrading to whatever `npm` is
  on `PATH`.
  ### `RegistryKind` and `PublishError`
  `classifyRegistry` sorts a registry URL into `npm | github-packages | jsr | custom` — subdomain matching requires a leading dot, so a lookalike host is
  never mistaken for the real registry. `PublishError` carries `kind: auth | pack | publish | output | digest | executor`.

### Bug Fixes

- `PackagePublish` now extends the parent environment when passing caller
  environment variables to a spawned `npm`/`pnpm` process, rather than replacing
  it — a hermetic environment previously left the child unable to resolve its
  own executable through `PATH`. [#180][#180]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/commands | dependency | updated | 0.0.0 | 0.1.0 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/commands | dependency | added | — | 0.0.0 | [#180][#180] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.4.0

### Breaking Changes

- ### `ReleaseAgeGate.combine` returns a sorted exclude union
  The combined gate previously preserved the order in which exclude patterns were contributed. It now returns them deduplicated and lexicographically sorted, so the union is a canonical value that does not depend on the order the contributions arrived in.

  Assertions written against an insertion-ordered union need updating:
  ```ts
  const combined = ReleaseAgeGate.combine({ exclude: ["c", "b"] }, { exclude: ["b", "a"] });

  // before — order followed the contributions
  assert.deepStrictEqual(combined.exclude, ["c", "b", "a"]);

  // after — canonical order, whichever way the gates were combined
  assert.deepStrictEqual(combined.exclude, ["a", "b", "c"]);
  ```
  Consumers that only call `isExcluded` or `filterVersions` are unaffected. [#175][#175]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#175]: https://github.com/spencerbeggs/effected/pull/175

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.2.0 | 0.2.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.3.0

### Features

- ### `ReleaseAgeGate` / `PartialReleaseAgeGate`
  Adds shared vocabulary for pnpm's publish-time release-age gate — the
  `minimumReleaseAge` / `minimumReleaseAgeExclude` config pnpm uses to refuse
  installing a version younger than a cutoff
  (`ERR_PNPM_NO_MATURE_MATCHING_VERSION`). A resolver that picks the highest
  in-range version with no publish-time awareness can pick a version pnpm then
  rejects; mirroring the gate at resolution time avoids that.
  ```ts
  import { ReleaseAgeGate } from "@effected/npm";

  const gate = ReleaseAgeGate.combine({ ageMinutes: 1440 }, { exclude: ["@my-scope/*"] });

  const eligible = gate.filterVersions(
  	["1.0.0", "1.0.1"],
  	{ "1.0.0": "2020-01-01T00:00:00Z", "1.0.1": "2026-07-21T00:00:00Z" },
  	"prettier",
  	Date.now(),
  );
  ```
  `ReleaseAgeGate.combine` merges partial contributions from multiple config
  sources strictest-wins: the maximum of the contributed ages (clamped
  non-negative), and the exclude sets unioned. `matchesExclude` mirrors pnpm's
  own `@pnpm/matcher` name-matching semantics — a `*`-glob crosses `/`, unlike
  `@effected/glob`'s minimatch dialect — so `isExcluded` and `filterVersions`
  behave exactly like pnpm's own gate. `filterVersions` takes the caller's
  clock; a version with a missing or unparseable publish timestamp is dropped,
  matching pnpm's strict posture. [#139][#139]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#139]: https://github.com/spencerbeggs/effected/pull/139

## 0.2.3

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.2.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.1.1 | 0.2.0 |

## 0.2.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.1.0 | 0.1.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.2.0

### Breaking Changes

- ### `CatalogResolver.rangeOf` error channel widened
  `CatalogResolver.rangeOf` can now fail with `CatalogAssemblyError` in addition to `DependencyResolutionError`. A resolver implementation that fails to assemble its catalogs (an unreadable or malformed catalog source) now surfaces that failure typed, rather than folding it into a `DependencyResolutionError` defect. Code that pattern-matches on the error channel (`Effect.catchTag`/`Effect.catchTags`) needs to add a case for `CatalogAssemblyError`:
  ```ts
  import { CatalogResolver } from "@effected/npm";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const resolver = yield* CatalogResolver;
  	return yield* resolver.rangeOf("effect", Option.none());
  }).pipe(
  	Effect.catchTags({
  		CatalogAssemblyError: (error) => Effect.logError(`catalog assembly failed: ${error.message}`),
  		DependencyResolutionError: (error) => Effect.logError(`resolution failed: ${error.message}`),
  	}),
  );
  ```

### Features

- ### `Manifest` — a tolerant manifest model
  A new `Manifest` `Schema.Class` models a mid-build manifest: the four dependency fields (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`) are typed as string→string records, and every other top-level field is preserved verbatim in `rest` (flattened back to the top level on encode — no literal `rest` key on the wire). Unlike `@effected/package-json`'s strict `Package`, `Manifest.decode` only validates the four dependency fields, so it never rejects a manifest for a field this module has no business validating.
  ```ts
  import { Default, Manifest } from "@effected/npm";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const manifest = yield* Manifest.decode({ name: "app", dependencies: { effect: "^4.0.0" } });
  	const resolved = manifest.needsResolution ? yield* manifest.resolve() : manifest;
  	return resolved.toRecord();
  });

  Effect.runPromise(Effect.provide(program, Default)).then(console.log);
  // => { dependencies: { effect: "^4.0.0" }, name: "app" }
  ```
  - `Manifest.decode(input)` normalizes any `SchemaError` to a typed `ManifestDecodeError`.
  - `manifest.needsResolution` is a pure fast-path check: does any dependency field carry a `catalog:` or `workspace:` specifier?
  - `manifest.resolve()` projects every such specifier to a concrete range through `CatalogResolver` / `WorkspaceResolver`, returning a new `Manifest`. A specifier the resolvers cannot answer fails typed as `UnresolvedDependencyError`; mechanism failures surface as `CatalogAssemblyError` / `DependencyResolutionError`.
  - `manifest.toRecord()` encodes back to the wire shape.

  ### `CatalogAssemblyError` now lives here
  `CatalogAssemblyError` moved from `@effected/workspaces` to `@effected/npm`, next to the `CatalogResolver` contract that names it in its error channel. Import it from `@effected/npm` going forward.
  ### New `DependencySpecifier` statics and `WorkspaceSpecifier#resolve`
  `DependencySpecifier` gains statics covering the pnpm publish-time projection for `workspace:` specifiers, including the alias form:
  ```ts
  import { DependencySpecifier } from "@effected/npm";

  DependencySpecifier.catalogNameOf("catalog:react18"); // Some("react18")
  DependencySpecifier.catalogNameOf("catalog:"); // None (default catalog)

  DependencySpecifier.resolveWorkspace("workspace:^", "1.2.3"); // "^1.2.3"
  DependencySpecifier.resolveWorkspace("workspace:foo@*", "1.2.3"); // "npm:foo@1.2.3" (alias form)

  DependencySpecifier.workspaceTargetOf("workspace:foo@^1.0.0"); // Some("foo")
  DependencySpecifier.workspaceTargetOf("workspace:*"); // None (plain form)
  ```
  `WorkspaceSpecifier#resolve(version)` applies the same projection to an already-classified instance from `DependencySpecifier.FromString`, sharing one implementation with the `resolveWorkspace` static. [#83][#83]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#83]: https://github.com/spencerbeggs/effected/pull/83

## 0.1.0

### Features

- Effect service contracts for resolving pnpm `catalog:` and `workspace:` dependency specifiers, plus the kit-wide dependency vocabulary. `CatalogResolver.rangeOf` turns a package name plus an optional catalog name into the configured range; `WorkspaceResolver.versionOf` turns a workspace package name into its concrete version. Both are `Context.Service` contracts shipping a no-op default layer, and neither reads a file — the package is the seam, and something that can see the workspace supplies the implementation. An unmatched specifier is `Option.none()`, not an error; the error channel is reserved for the resolution mechanism failing.
  ### Resolver contracts
  The `Default` layer merges both no-op resolvers. Provide it when the contracts need satisfying but nothing should resolve.
  ```ts
  import { CatalogResolver, Default, WorkspaceResolver } from "@effected/npm";
  import { Effect, Option } from "effect";

  const program = Effect.gen(function* () {
    const catalog = yield* CatalogResolver;
    const workspace = yield* WorkspaceResolver;
    return yield* Effect.all([
      catalog.rangeOf("effect", Option.none()),
      workspace.versionOf("@effected/semver"),
    ]);
  });

  Effect.runPromise(Effect.provide(program, Default)).then(console.log);
  // => [Option.none(), Option.none()]
  ```
  A real resolver is a `Layer.succeed` over the shape — `@effected/workspaces` implements these against a discovered monorepo, but a fixed record is a legitimate implementation for a test or a tool that already knows its own catalog. Both contracts raise `DependencyResolutionError`, carrying the `specifier` and a structural `cause`.
  ### Dependency vocabulary
  The package also holds the shared vocabulary second consumers pulled in: `DependencySpecifier` (a branded string with an eleven-protocol taxonomy and a `FromString` codec decoding to a `ClassifiedSpecifier` union that re-encodes byte-for-byte), `DependencySection` (`DependencyKind` / `DependencyField` with the bidirectional `fieldOf` / `kindOf` mapping), and `IntegrityHash` (a brand over the SRI, corepack and yarn textual forms). [#81][#81]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
