# @effected/runtimes

Resolve semver-compatible Node.js, Bun and Deno versions from live release feeds with a bundled offline snapshot fallback — three resolver services × three cache strategies over one shared engine. It peers on `effect`, depends on `@effected/semver` and `@effected/telemetry`; HTTP goes through core's `HttpClient` so no platform package ever enters your tree. The `runtime-resolver` CLI binary ships from a separate repo — this library is import-only.

## Import

```ts
import { BunResolver, DenoResolver, GitHubReleaseFeed, NodeResolver, NodeSchedule } from "@effected/runtimes";
```

Each name is a module, imported as a namespace: a module's service or class has the module's own name (`NodeResolver.NodeResolver`, `NodeSchedule.NodeSchedule`), and its layers and functions stand beside it (`NodeResolver.layer`, `NodeSchedule.fromData`). The modules are `BunResolver`, `DenoResolver`, `GitHubAuth`, `GitHubReleaseFeed`, `JsRuntime`, `NodeRelease`, `NodeResolver`, `NodeSchedule`, `ResolvedVersions`, `RuntimeChecksum` and `RuntimeDistribution`. The root exports them all, and each has a subpath of its name, such as `@effected/runtimes/NodeResolver`. Two of the subpaths matter for load size. **`@effected/runtimes/RuntimeDistribution`** holds where a release is downloaded from, and imports none of the resolvers, their HTTP client or their bundled snapshots, so an action bundle that needs only download URLs carries none of them. **`@effected/runtimes/RuntimeChecksum`** fetches the publisher's SHA-256 for an archive; it needs `HttpClient` and still imports no resolver, GitHub client or snapshot, so an action bundle can carry it too. Import the two subpaths, not the root, in code that runs unbundled, because the root loads the snapshots:

```ts
import * as RuntimeChecksum from "@effected/runtimes/RuntimeChecksum";
import * as RuntimeDistribution from "@effected/runtimes/RuntimeDistribution";
```

**Platform**: no platform package — provide an `HttpClient` at the edge; `FetchHttpClient.layer` (`effect/http`) works on any fetch-capable runtime. `.layerOffline` needs nothing at all.

## Core API

- **`NodeResolver` / `BunResolver` / `DenoResolver`** (each module holds the `Context.Service` of its own name) — `.resolve(options?: { range?, phases?, increments?, defaultVersion?, date? })` → `ResolvedVersions.ResolvedVersions` (`source: "api" | "cache"`, `versions`, `latest`, `lts?`, `default?`) with honest provenance; typed errors `Range.InvalidRangeError` (from `@effected/semver`), `NoMatchingVersionError`, `UnresolvableDefaultError`, both members of `ResolvedVersions`. Each module exports three layers: `.layer` (live, snapshot fallback with a logged warning), `.layerFresh` (live or typed `ResolvedVersions.FreshnessError`; a failure is retried by the next `resolve`, and concurrent resolves share one fetch and its failure), `.layerOffline` (bundled snapshot; no IO, no requirements).
- **`GitHubReleaseFeed` / `GitHubAuth`** — the authenticated REST seam Bun/Deno need. `GitHubAuth` exports `.layerAnonymous`, `.layerToken(redactedPat)` and `.layer` (env-detected: `GITHUB_PERSONAL_ACCESS_TOKEN`, then `GITHUB_TOKEN`, then anonymous, read through `Config` so a test swaps the `ConfigProvider` rather than mutating `process.env`). `GitHubReleaseFeed.layerDefault` pre-wires `GitHubAuth.layer` over `FetchHttpClient.layer`; `GitHubReleaseFeed.layer` takes your own `HttpClient | GitHubAuth.GitHubAuth`. The four transport errors every feed fails with (`AuthenticationError`, `RateLimitError`, `NetworkError`, `ResponseParseError`) are members of `GitHubReleaseFeed`. `NodeResolver` needs only `HttpClient` (nodejs.org is unauthenticated).
- **`NodeSchedule` / `NodeRelease`** — Node release-line lifecycle, deliberately non-mutable: `NodeSchedule.fromData(rawScheduleJson)` parses the upstream feed shape; `schedule.phaseFor(version, now)` and `schedule.entryFor(version)` take a `{ major, minor? }`-shaped release line (a `SemVer.SemVer` satisfies it structurally). `NodeRelease.NodeRelease` is a plain `Schema.Class` (`version`, `npm`, `date`) whose `release.phase(schedule, now)` / `release.isLts(schedule, now)` ask the same question of a specific release — phase is a function of `(release, schedule, now)`, not a property either object carries.

- **`RuntimeDistribution`** — pure, no IO and no release data. `nodeResult`, `bunResult`, `denoResult` and `resolveResult(runtime, request)` map `{ version, os, arch }` to a `Result` of `{ url, format, subdirectory?, binary }`; `resolve(runtime, request)` is the same as an `Effect` in a span. The four fields are exactly what `@effected/github-actions`' `ToolInstaller.provisionArchive` takes beside `tool` and `version`, so the answer spreads straight in. `os` and `arch` use Node's `process.platform` and `process.arch` spelling (`RuntimeDistribution.Os`, `RuntimeDistribution.Arch`); `hostFromProcess(platform, arch)` and `hostFromRunner(RUNNER_OS, RUNNER_ARCH)` narrow raw strings to a `RuntimeDistribution.Host`, each answering `Option`. A host the runtime does not publish for at that version fails `UnsupportedHostError` (Node.js's macOS x64 tarball ends with `26.x`, 32-bit ARM Linux with `23.x`), and a version older than the table's floor (Node.js 16, Bun 1.0, Deno 1.0) fails `UnsupportedVersionError`, never a guessed URL. Prereleases: a Node.js `alpha`, which `nodejs.org/dist` publishes, resolves; every other Node.js prerelease, and every Bun or Deno prerelease, fails `UnsupportedVersionError` with `reason: "prerelease"`. A prerelease has the targets of the release it precedes. An arm64 Windows or macOS host with no native build at that version gets the x64 build it runs under emulation, marked `emulated: true` (Windows on ARM before Node.js 19.9.0, Bun 1.3.10 and Deno 2.6.8; Apple silicon before Deno 1.6.0); a native answer has no `emulated` key, and a caller that must not run emulated checks it. Linux on ARM has no emulation, so a missing native build there is still `UnsupportedHostError`. The answer also carries an optional `checksum` (`RuntimeDistribution.ChecksumSource`: `{ url, name }`), where the publisher's SHA-256 for the archive is published: Node.js's `SHASUMS256.txt` for every covered release, Bun's `SHASUMS256.txt` release asset for every covered release, and Deno's `<archive>.zip.sha256sum` asset from `2.0.1`. It is absent for Deno before `2.0.1`, whose releases publish none for the zip. It is a location, not a digest: the module does no IO.
- **`RuntimeChecksum.sha256(distribution, options?)`** — `Effect<Option<Sha256Hex.Sha256Hex>, ChecksumFetchError | ChecksumFileError, HttpClient>`, where `Sha256Hex.Sha256Hex` is `@effected/crypto`'s branded digest (a `string`). It fetches the file `checksum` names and answers the archive's digest as 64 lowercase hex digits. It reads `sha256sum` lines (`<hex>  <name>`, or one bare `<hex>`) and Deno's Windows files, which are PowerShell `Get-FileHash` blocks; a digest in either case is accepted and lowered. There are three outcomes, kept apart:
  - **`Option.none()`, with no request**, when the distribution has no `checksum`, because the publisher ships none.
  - **`ChecksumFetchError`** when the file could not be fetched. Its `reason` is `network`, `timeout`, `status` (with `status`) or `too-large`. A caller may fall back on it, to a `--version` probe say, but must never read it as absence.
  - **`ChecksumFileError`** when the file arrived and is wrong, which is an integrity problem. Its `reason` is `malformed` (with `line`, or without one for a file that is not valid UTF-8), `missing` (no entry names the archive) or `ambiguous` (two or more do, even when they agree).

  The bounds are exports: `RuntimeChecksum.timeout` is 10 s per attempt, response and body together, and `RuntimeChecksum.MAX_BYTES` is 64 KiB, checked against `content-length` and counted as the body arrives. A network failure, a timeout, a `5xx` or a `429` is retried `RuntimeChecksum.RETRIES` (2) times, backing off from 500 ms. No other `4xx` is retried, and neither is an oversized body. Pass `{ timeout, retries }` as the second argument to tighten a call: `timeout` is a `Duration.Input`, `retries: 0` makes one attempt, a timeout still fails as `ChecksumFetchError` with `reason: "timeout"`, and an invalid value (a non-positive or non-finite timeout, a negative, fractional or `NaN` retries) is a defect. Bound a caller's total wait this way, not with an outer `Effect.timeout`, so the failure keeps its type. The parameter is structural (`{ readonly checksum?: { url, name } }`), so the module reaches no table.

## Usage

```ts
import { BunResolver, GitHubReleaseFeed, NodeResolver } from "@effected/runtimes";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const RuntimesLive = Layer.mergeAll(
 NodeResolver.layer.pipe(Layer.provide(FetchHttpClient.layer)),
 BunResolver.layer.pipe(Layer.provide(GitHubReleaseFeed.layerDefault)),
);

const program = Effect.gen(function* () {
 const node = yield* NodeResolver.NodeResolver;
 return (yield* node.resolve({ range: ">=20", phases: ["active-lts"] })).latest;
}).pipe(Effect.provide(RuntimesLive));
```

Install the resolved version on a runner with the two subpaths and `ToolInstaller`. The publisher's digest makes a cache hit count only when its integrity record holds it:

```ts
import { ActionEnvironment, ToolInstaller } from "@effected/github-actions";
import * as RuntimeChecksum from "@effected/runtimes/RuntimeChecksum";
import * as RuntimeDistribution from "@effected/runtimes/RuntimeDistribution";
import { Effect, Option } from "effect";

const installNode = (version: string) =>
 Effect.gen(function* () {
  const env = yield* ActionEnvironment;
  const runner = yield* env.pickRunner("os", "arch");
  const host = Option.getOrThrow(RuntimeDistribution.hostFromRunner(runner.os, runner.arch));
  const distribution = yield* RuntimeDistribution.resolve("node", { version, ...host });
  // None when the publisher ships no checksum for this release; a fetch failure stays a typed error.
  const sha256 = yield* RuntimeChecksum.sha256(distribution);
  const installer = yield* ToolInstaller;
  return yield* installer.provisionArchive({ tool: "node", version, ...distribution, sha256: Option.getOrUndefined(sha256) });
 });
```

Lifecycle phase at a point in time — `now` is an explicit parameter, never a wall-clock read, so phase transitions are testable with `TestClock` instead of mocked time:

```ts
import { NodeRelease, NodeSchedule } from "@effected/runtimes";
import { SemVer } from "@effected/semver";
import { DateTime, Effect } from "effect";

const program = Effect.gen(function* () {
 const schedule = yield* NodeSchedule.fromData({
  v20: { start: "2023-04-18", lts: "2023-10-24", end: "2026-04-30" },
 });
 const release = NodeRelease.NodeRelease.make({
  version: yield* SemVer.parse("20.11.0"),
  npm: yield* SemVer.parse("10.2.4"),
  date: DateTime.makeUnsafe("2024-01-09"),
 });
 return release.isLts(schedule, DateTime.makeUnsafe("2024-06-01")); // true
});
```

## Testing machinery

None dedicated, but `.layerOffline` (no IO, no requirements, deterministic snapshot) is the natural test layer.

## Gotchas

- `source` is honest provenance: auto-strategy fallback sets `"cache"` and logs a warning — don't assume `"api"`.
- Node's schedule is keyed by release LINE (`"0.10"`), not bare major — major `0` returns `None` by design.
- GitHub App auth (JWT/installation tokens) is deliberately not included — supply your own `Layer<GitHubAuth.GitHubAuth>` if you need it.
- Layer factories memoize by reference — bind to a `const`.
- An invalid range is a typed `Range.InvalidRangeError` (from `@effected/semver`; not re-exported here), never a silent "no versions found".
