# @effected/runtimes

## 0.26.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/http | dependency | updated | 0.1.4 | 0.1.5 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1905][#1905]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

[#1905]: https://github.com/effected-dev/effected/pull/1905

## 0.26.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/http | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.26.0

### Breaking Changes

#### The GitHub release feed has a new name

- The `GitHubClient` service is now `GitHubReleaseFeed`, and the release schema `GitHubRelease` is now `GitHubReleaseEntry`. There are no aliases for the old names.

| Before | After |
| :-- | :-- |
| `GitHubClient` | `GitHubReleaseFeed` |
| `GitHubClientShape` | `GitHubReleaseFeedShape` |
| `GitHubRelease` (schema identifier included) | `GitHubReleaseEntry` |
| service key `@effected/runtimes/GitHubClient` | `@effected/runtimes/GitHubReleaseFeed` |
| span `effected.runtimes.GitHubClient.listTags` | `effected.runtimes.GitHubReleaseFeed.listTags` |
| span `effected.runtimes.GitHubClient.listReleases` | `effected.runtimes.GitHubReleaseFeed.listReleases` |

- **Migration:** rename the imports and every layer reference, such as `GitHubClient.layerDefault` to `GitHubReleaseFeed.layerDefault`. Update any dashboard or alert that selects the old span names. [#1833][#1833]

#### Three exports have new names

- Each old name was also exported by another kit package. There are no aliases for the old names.

| Before | After |
| :-- | :-- |
| `GitHubError` (type) | `GitHubReleaseFeedError` |
| `ListOptions` (interface) | `GitHubReleaseFeedListOptions` |
| `Source` (schema value and type) | `ResolutionSource` |

- `Source` is a runtime export, so JavaScript that imports it breaks as well as TypeScript that names it. No error tag, service key or span name changes with these renames.

- **Migration:** rename the imports. [#1836][#1836]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Bug Fixes

- The warning logged when the live release feed is unavailable is now a plain string that names the runtime (`Live bun release feed unavailable; falling back to the bundled snapshot`), with the failure in the log entry's cause and the runtime in the `effected.runtimes.runtime` annotation. A custom logger that read `runtime` or `cause` from the message object must read those instead
- `NetworkError` and `ResponseParseError` now have a message, which was empty before. It names the URL without its userinfo, query or fragment, and the HTTP status when there is one
- `AuthenticationError`, `RateLimitError`, `NoMatchingVersionError`, `UnresolvableDefaultError`, `FreshnessError` and `InvalidScheduleDateError` now have a message too. Each is built from the error's own fields and holds no token, header or response text
- `ChecksumFetchError` and `ChecksumFileError` now show the checksum URL without its userinfo, query or fragment, so a token in a mirror URL is not printed. The `url` field still holds the URL as given [#1839][#1839]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/http | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1836]: https://github.com/spencerbeggs/effected/pull/1836

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.25.5

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1799][#1799]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1799]: https://github.com/spencerbeggs/effected/pull/1799

## 0.25.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.1 | 0.1.2 |

## 0.25.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.0 | 0.1.1 |

## 0.25.2

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1748][#1748]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1748]: https://github.com/spencerbeggs/effected/pull/1748

## 0.25.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1746][#1746]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1746]: https://github.com/spencerbeggs/effected/pull/1746

## 0.25.0

### Features

#### An arm64 host with no native build answers the x64 build

- On an arm64 Windows or macOS host, a release with no native arm64 build now answers its x64 build with `emulated: true` instead of failing with `UnsupportedHostError`. Windows 11 on ARM runs x64 programs under emulation and macOS on Apple silicon runs them under Rosetta 2. The rule is the same for every runtime: Windows on ARM before Node.js `19.9.0`, Bun `1.3.10` and Deno `2.6.8`, and Apple silicon before Deno `1.6.0`.

- The answer's new optional `emulated` field is present and `true` only on such a build, and absent on every native answer, never `false`. A caller that must not run emulated checks the field and refuses; the x64 build runs slower, Windows 10 on ARM cannot run it, and a Mac needs Rosetta installed.

- Linux on ARM has no emulation layer, so a missing native build there is still `UnsupportedHostError`, as is a host whose x64 build is missing too (Bun on Windows before `1.1.0`). A caller that handled `UnsupportedHostError` to ask for `arch: "x64"` itself no longer needs to for these hosts. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.24.0

### Breaking Changes

#### `RuntimeChecksum.sha256` returns `Sha256Hex` and accepts any digest case

- `RuntimeChecksum.sha256` now answers `Option<Sha256Hex>` instead of `Option<string>`, so code that stored the digest in a `string` variable keeps compiling but code that declared `Option<string>` for the result may need its annotation widened or removed.

- Upper-case and mixed-case digests are now accepted and lowered. They used to fail as malformed

- A checksum file that is not valid UTF-8 now fails `ChecksumFileError` with reason `malformed` and no line number

- The `ChecksumFetchError` timeout message no longer names a fixed 10 s, because the bound is now per call

- **Migration:** annotate the result as `Option<Sha256Hex>` (import the type from `@effected/crypto`), or leave it unannotated. A caller that matched on the old timeout message text should match on `reason` instead.

### Features

- `RuntimeChecksum.sha256(distribution, options?)` takes per-call bounds through the new `RuntimeChecksumOptions` type. Each defaults to the matching static on `RuntimeChecksum`, and an invalid value is a defect. [#1716][#1716]

```ts
import { RuntimeChecksum } from "@effected/runtimes";

const digest = RuntimeChecksum.sha256(distribution, { timeout: "30 seconds", retries: 1 });
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/http | dependency | added | — | 0.1.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.23.0

### Features

#### A runtime distribution says where its checksum is

- `RuntimeDistribution` from `@effected/runtimes/distribution` gains an optional `checksum`, a new `RuntimeChecksumSource` of `{ url, name }`. It names the publisher's checksum file for the archive and the archive's entry in that file. The subpath stays pure: this is a location, not a digest.

- Node.js names the release's `SHASUMS256.txt`, for every release from `16.0.0` on, `/dist`'s alpha builds included

- Bun names the release's `SHASUMS256.txt` asset, for every release from `1.0.0` on

- Deno names the archive's own `.zip.sha256sum` asset from `2.0.1` on. Before `2.0.1` the key is absent: 1.x publishes no checksum, and the `.sha256sum` assets of 2.0.0 hash the executable, not the zip

#### Fetch the digest with `RuntimeChecksum.sha256`

- A new subpath, `@effected/runtimes/checksum`, fetches the file and answers the archive's SHA-256 as 64 lowercase hex digits, ready for `ToolInstaller.provisionArchive`'s `sha256`. Its only requirement is `HttpClient`. Like `./distribution`, it imports none of the resolvers, the GitHub client or the bundled snapshots, so an action bundle can carry it.

```ts
import { RuntimeChecksum } from "@effected/runtimes/checksum";
import { RuntimeDistribution } from "@effected/runtimes/distribution";
import { Effect, Option } from "effect";

const program = Effect.gen(function* () {
  const node = yield* RuntimeDistribution.resolve("node", { version: "24.11.0", os: "linux", arch: "x64" });
  const sha256 = Option.getOrUndefined(yield* RuntimeChecksum.sha256(node));
  return { ...node, sha256 };
});
```

- The three outcomes are kept apart, so a caller can fall back on a fetch failure without mistaking it for a missing checksum:

- `Option.none()`, with no request, when the publisher ships no checksum for the release

- `ChecksumFetchError` when the file could not be fetched: `reason` is `network`, `timeout`, `status` or `too-large`

- `ChecksumFileError` when the file arrived but does not name exactly one valid digest for the archive: `reason` is `malformed` (with the `line`), `missing` or `ambiguous`

- It reads `sha256sum` lines, and the PowerShell `Get-FileHash` blocks that Deno publishes for its Windows archives. Each attempt has 10 seconds for the response and its body. The body is capped at 64 KiB, checked against `content-length` and counted as the body arrives. A network failure, a timeout, a `5xx` or a `429` is retried twice, backing off from 500 ms. The statics `RuntimeChecksum.timeout`, `maxBytes` and `retries` state these bounds. Every attempt counts in the package's HTTP metrics, and the operation runs in the span `effected.runtimes.RuntimeChecksum.sha256`. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.22.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1683][#1683]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1683]: https://github.com/spencerbeggs/effected/pull/1683

## 0.22.0

### Features

#### `@effected/runtimes/distribution`

- A new subpath answers where a Node.js, Bun or Deno release downloads from. `RuntimeDistribution` maps `{ version, os, arch }` to `{ url, format, subdirectory?, binary }`, which spreads straight into `ToolInstaller.provisionArchive` from `@effected/github-actions`.

- `RuntimeDistribution.nodeResult`, `bunResult`, `denoResult` and `resolveResult` answer a synchronous `Result`, and `RuntimeDistribution.resolve` answers an `Effect`

- `RuntimeHost.fromProcess(platform, arch)` and `RuntimeHost.fromRunner(RUNNER_OS, RUNNER_ARCH)` build the host, as an `Option`

- A host a runtime does not publish for fails `UnsupportedHostError`, and a version it does not publish fails `UnsupportedVersionError`. Neither ever guesses a URL

- Node covers 16.0.0 onward, including the `alpha` prereleases on `nodejs.org/dist`; other Node prereleases are refused. Bun and Deno cover 1.0.0 onward, with no prereleases. Bun resolves its standard build, not the baseline or musl variants

- The subpath does no IO and imports none of the resolvers or their bundled snapshots, so it adds little to an action bundle. It is not exported from the package root. `Runtime` is exported from both. [#1661][#1661]

```ts
import { RuntimeDistribution } from "@effected/runtimes/distribution";

const distribution = RuntimeDistribution.nodeResult({ version: "22.11.0", os: "linux", arch: "x64" });
// Success: url https://nodejs.org/dist/v22.11.0/node-v22.11.0-linux-x64.tar.gz,
// format "tar", subdirectory "node-v22.11.0-linux-x64/bin", binary "node"
```

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1654][#1654]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1654]: https://github.com/spencerbeggs/effected/pull/1654

[#1661]: https://github.com/spencerbeggs/effected/pull/1661

## 0.21.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.runtimes` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.runtimes.Module.operation`: `BunResolver.resolve` is now `effected.runtimes.BunResolver.resolve`. Span attributes and log annotations move to `effected.runtimes.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `owner` and `repo` are now `effected.runtimes.github_owner` and `effected.runtimes.github_repo`

- `runtime` is now `effected.runtimes.runtime`, and `range` is `effected.runtimes.version_range`

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

#### No trace context to release hosts

- The release-feed requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a third-party host. Your application's own requests are unaffected.

### Features

- New metrics `effected.runtimes.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.runtimes.http.duration` (seconds per attempt, until its response headers arrive), plus `effected.runtimes.http.retries` [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.20.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |

## 0.19.5

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds

## 0.19.4

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds

## 0.19.3

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds

## 0.19.2

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds

## 0.19.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds

## 0.19.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.18.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |

## 0.18.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.5.0 | 0.6.0 |

## 0.18.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.21.0 | 0.22.0 |

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/semver | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.17.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/semver | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.16.2

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1165][#1165]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1165]: https://github.com/spencerbeggs/effected/pull/1165

## 0.16.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1158][#1158]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1158]: https://github.com/spencerbeggs/effected/pull/1158

## 0.16.0

### Bug Fixes

#### Security

- `NetworkError` and `ResponseParseError` keep redacted copies of HTTP causes, so no GitHub token is readable from a kept request. `@effected/runtimes` now depends on `@effected/crypto`. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.2.1 | 0.3.0 |
| @effected/semver | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.15.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.17.0 | 0.18.0 |

## 0.15.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.16.0 | 0.17.0 |

## 0.15.0

### Breaking Changes

#### Concurrent resolves share one population

- Concurrent resolves on `layerFresh` (Node, Bun and Deno) now share one in-flight population and its outcome. When the feed fetch fails, every concurrent waiter receives the same `FreshnessError`; previously each waiter retried the fetch in turn. The next sequential resolve still retries. A waiter also keeps an interrupted first caller's population running instead of restarting it.

- Types are unchanged. Code that relied on concurrent callers retrying the fetch one after another should retry explicitly.

#### Wildcard constraints

- Following `@effected/semver`, a constraint written as `^*`, `~*` or `^x` now resolves to the latest version instead of stopping below `1.0.0`. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.15.0 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.14.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.14.0 | 0.15.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]
- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1036][#1036]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1036]: https://github.com/spencerbeggs/effected/pull/1036

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.13.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1025][#1025]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1025]: https://github.com/spencerbeggs/effected/pull/1025

## 0.13.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.12.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#1015][#1015]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#1015]: https://github.com/spencerbeggs/effected/pull/1015

## 0.12.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.12.0 | 0.13.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.11.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.11.1 | 0.12.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.10.3

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.11.0 | 0.11.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.10.2

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#993][#993]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#993]: https://github.com/spencerbeggs/effected/pull/993

## 0.10.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#973][#973]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#973]: https://github.com/spencerbeggs/effected/pull/973

## 0.10.0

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
| @effected/semver | dependency | updated | 0.10.1 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.9.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.8.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#819][#819]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#819]: https://github.com/spencerbeggs/effected/pull/819

## 0.8.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.7.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#809][#809]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#809]: https://github.com/spencerbeggs/effected/pull/809

## 0.7.0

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

## 0.6.2

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.7.0 | 0.7.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.6.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#759][#759]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#759]: https://github.com/spencerbeggs/effected/pull/759

## 0.6.0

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
| @effected/semver | dependency | updated | 0.6.0 | 0.7.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.5.2

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#674][#674]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#674]: https://github.com/spencerbeggs/effected/pull/674

## 0.5.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#665][#665]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#665]: https://github.com/spencerbeggs/effected/pull/665

## 0.5.0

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
| @effected/semver | dependency | updated | 0.5.1 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.4.7

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#620][#620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#620]: https://github.com/spencerbeggs/effected/pull/620

## 0.4.6

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#596][#596]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#596]: https://github.com/spencerbeggs/effected/pull/596

## 0.4.5

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#564][#564]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#564]: https://github.com/spencerbeggs/effected/pull/564

## 0.4.4

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#553][#553]

### Thanks

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#553]: https://github.com/spencerbeggs/effected/pull/553

## 0.4.3

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#450][#450]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#450]: https://github.com/spencerbeggs/effected/pull/450

## 0.4.2

### Performance

- Reduced allocation overhead while building runtime release lists in `@effected/runtimes` by avoiding an intermediate `Option[]` and second-pass flatten step in feed-to-model projection.
  - Output ordering and filtering semantics are unchanged.
  - Public API and compatibility guarantees are unchanged. [#442][#442]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#442]: https://github.com/spencerbeggs/effected/pull/442

## 0.4.1

### Performance

- `ReleaseIndex.resolve` now short-circuits on the first matching release instead of materializing a full filtered array first.

  In a local microbenchmark over 20,000 releases, this reduced resolve time by about 9.5x when the first match was mid-list and about 1.8x when no release matched.
  - Output and ordering are unchanged: resolution still returns the newest matching release.
  - Public APIs and compatibility guarantees are unchanged. [#420][#420]
- `NodeResolver` now fetches the Node dist index and the Node schedule feed concurrently instead of serializing two independent network requests.
  - Resolution results, errors, public API, and offline fallback behavior are unchanged; only the live-feed load path overlaps the two HTTP calls. [#414][#414]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#414]: https://github.com/spencerbeggs/effected/pull/414

[#420]: https://github.com/spencerbeggs/effected/pull/420

## 0.4.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.4.0 | 0.5.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.3.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.2 | 0.4.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.2.7

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#307][#307]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#307]: https://github.com/spencerbeggs/effected/pull/307

## 0.2.6

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#303][#303]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#303]: https://github.com/spencerbeggs/effected/pull/303

## 0.2.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.1 | 0.3.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/semver | dependency | updated | 0.3.1 | 0.3.2 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

## 0.2.4

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#245][#245]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#245]: https://github.com/spencerbeggs/effected/pull/245

## 0.2.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.3.0 | 0.3.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.2.1 | 0.3.0 |

## 0.2.1

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#205][#205]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#205]: https://github.com/spencerbeggs/effected/pull/205

## 0.2.0

### Breaking Changes

- ### Resolver layers fetch on first resolve rather than at acquisition
  `NodeResolver.layer`, `BunResolver.layer` and `DenoResolver.layer` performed their release-feed fetch when the layer was acquired. Merging all three into one application layer therefore fetched three feeds even when only one runtime was ever resolved, which cost rate limit against the anonymous GitHub quota and logged a snapshot-fallback warning for runtimes nobody asked about.

  Population now runs behind a once-gate on the first `resolve` call:
  ```ts
  const layer = Layer.mergeAll(
    NodeResolver.layer.pipe(Layer.provide(FetchHttpClient.layer)),
    BunResolver.layer.pipe(Layer.provide(GitHubClient.layerDefault)),
    DenoResolver.layer.pipe(Layer.provide(GitHubClient.layerDefault)),
  );

  // before: building this fetched all three feeds
  // after: nothing is fetched until a resolver's resolve() is called
  ```
  Concurrent first calls share one fetch. A successful population is memoized for the layer's lifetime, including the auto strategy's fall back to the bundled snapshot, so a dead feed is not re-hammered. A failed fresh population is not memoized, leaving the next `resolve` free to retry.

  **Migration.** The freshness error moves out of the layer's error channel and into `resolve`'s, so code that handled it while building the layer now handles it at the call site. Consumers that worked around the old behavior by providing each resolver narrowly inside the branch that used it can merge the layers again. [#175][#175]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#175]: https://github.com/spencerbeggs/effected/pull/175

## 0.1.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.2.0 | 0.2.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Maintenance

- Refreshed the bundled Node.js, Bun and Deno version defaults from the upstream release feeds [#158][#158]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#158]: https://github.com/spencerbeggs/effected/pull/158

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.1.4

### Maintenance

- Refreshed the bundled offline snapshot data used by `layerOffline` and the `layer` auto-fallback, picking up newly released Deno versions. [#152][#152]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#152]: https://github.com/spencerbeggs/effected/pull/152

## 0.1.3

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.1.1 | 0.2.0 |

## 0.1.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.1.0 | 0.1.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.0

### Features

- Resolve semver-compatible Node.js, Bun and Deno versions from the live release feeds, with a bundled offline snapshot as a fallback. Every answer carries an honest `source` — `"api"` when the feed replied, `"cache"` when the snapshot did.
  ### Per-runtime resolvers
  `NodeResolver`, `BunResolver` and `DenoResolver` each resolve a semver range against a runtime's releases, newest first, with the LTS pick and an optional nominated default.
  ```ts
  import { NodeResolver } from "@effected/runtimes";
  import { Effect } from "effect";
  import { FetchHttpClient } from "effect/unstable/http";

  const program = Effect.gen(function* () {
    const node = yield* NodeResolver;
    return yield* node.resolve({ range: ">=20", phases: ["active-lts"] });
  });

  Effect.runPromise(
    program.pipe(Effect.provide(NodeResolver.layer), Effect.provide(FetchHttpClient.layer)),
  );
  // ResolvedVersions { source: "api", versions: [...], latest: "...", lts: "..." }
  ```
  ### Cache strategy is a layer, not a flag
  Each resolver exposes three layer constants: `layer` fetches live and falls back to the snapshot (logging a warning and reporting `source: "cache"`), `layerFresh` fails with `FreshnessError` rather than serve stale data, and `layerOffline` reads the bundled snapshot only — no IO, no requirements.
  ```ts
  import { BunResolver, DenoResolver, GitHubClient, NodeResolver } from "@effected/runtimes";
  import { Layer } from "effect";
  import { FetchHttpClient } from "effect/unstable/http";

  export const ResolversLive = Layer.mergeAll(
    NodeResolver.layer.pipe(Layer.provide(FetchHttpClient.layer)),
    BunResolver.layer.pipe(Layer.provide(GitHubClient.layerDefault)),
    DenoResolver.layer.pipe(Layer.provide(GitHubClient.layerDefault)),
  );
  ```
  Node reads the unauthenticated nodejs.org index and `nodejs/Release` schedule, so it needs only an `HttpClient`; Bun and Deno read GitHub releases through `GitHubClient`, with anonymous, explicit-token (`GitHubAuth.token`) and environment-detected (`GitHubClient.layerDefault`) auth. Tagged errors throughout — `NoMatchingVersionError`, `FreshnessError`, `RateLimitError` and the rest — each carry their cause structurally. [#81][#81]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
