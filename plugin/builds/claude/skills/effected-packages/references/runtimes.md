# @effected/runtimes

Resolve semver-compatible Node.js, Bun and Deno versions from live release feeds with a bundled offline snapshot fallback — three resolver services × three cache strategies over one shared engine. Boundary tier: peers on `effect`, depends on `@effected/semver`; HTTP goes through core's `HttpClient` so no platform package ever enters your tree. The `runtime-resolver` CLI binary ships from a separate repo — this library is import-only.

## Import

```ts
import { BunResolver, DenoResolver, GitHubClient, NodeResolver, NodeSchedule } from "@effected/runtimes";
```

Two entrypoints. The root holds the resolvers. **`@effected/runtimes/distribution`** holds where a release is downloaded from, and imports none of the resolvers, their HTTP client or their bundled snapshots, so an action bundle that needs only download URLs carries none of them:

```ts
import { RuntimeDistribution, RuntimeHost } from "@effected/runtimes/distribution";
```

**Platform**: no platform package — provide an `HttpClient` at the edge; `FetchHttpClient.layer` (`effect/http`) works on any fetch-capable runtime. `.layerOffline` needs nothing at all.

## Core API

- **`NodeResolver` / `BunResolver` / `DenoResolver`** (`Context.Service`s) — `.resolve(options?: { range?, phases?, increments?, defaultVersion?, date? })` → `ResolvedVersions` (`source: "api" | "cache"`, `versions`, `latest`, `lts?`, `default?`) with honest provenance; typed errors `InvalidRangeError` (from `@effected/semver`), `NoMatchingVersionError`, `UnresolvableDefaultError`. Each ships three layer consts: `.layer` (live, snapshot fallback with a logged warning), `.layerFresh` (live or typed `FreshnessError`; a failure is retried by the next `resolve`, and concurrent resolves share one fetch and its failure), `.layerOffline` (bundled snapshot; no IO, no requirements).
- **`GitHubClient` / `GitHubAuth`** — the authenticated REST seam Bun/Deno need. `GitHubAuth` ships `.anonymous`, `.token(redactedPat)` and `.layer` (env-detected: `GITHUB_PERSONAL_ACCESS_TOKEN`, then `GITHUB_TOKEN`, then anonymous, read through `Config` so a test swaps the `ConfigProvider` rather than mutating `process.env`). `GitHubClient.layerDefault` pre-wires `GitHubAuth.layer` over `FetchHttpClient.layer`; `GitHubClient.layer` takes your own `HttpClient | GitHubAuth`. `NodeResolver` needs only `HttpClient` (nodejs.org is unauthenticated).
- **`NodeSchedule` / `NodeRelease`** — Node release-line lifecycle, deliberately non-mutable: `NodeSchedule.fromData(rawScheduleJson)` parses the upstream feed shape; `schedule.phaseFor(version, now)` and `schedule.entryFor(version)` take a `{ major, minor? }`-shaped release line (a `SemVer` satisfies it structurally). `NodeRelease` is a plain `Schema.Class` (`version`, `npm`, `date`) whose `release.phase(schedule, now)` / `release.isLts(schedule, now)` ask the same question of a specific release — phase is a function of `(release, schedule, now)`, not a property either object carries.

- **`RuntimeDistribution`** (`./distribution`) — pure, no IO and no release data. `nodeResult`, `bunResult`, `denoResult` and `resolveResult(runtime, request)` map `{ version, os, arch }` to a `Result` of `{ url, format, subdirectory?, binary }`; `resolve(runtime, request)` is the same as an `Effect` in a span. The four fields are exactly what `@effected/github-actions`' `ToolInstaller.provisionArchive` takes beside `tool` and `version`, so the answer spreads straight in. `os` and `arch` use Node's `process.platform` and `process.arch` spelling (`RuntimeOs`, `RuntimeArch`); `RuntimeHost.fromProcess(platform, arch)` and `RuntimeHost.fromRunner(RUNNER_OS, RUNNER_ARCH)` narrow raw strings to a host, each answering `Option`. A host the runtime does not publish for at that version fails `UnsupportedHostError` (Node.js's macOS x64 tarball ends with `26.x`, 32-bit ARM Linux with `23.x`), and a version older than the table's floor (Node.js 16, Bun 1.0, Deno 1.0) fails `UnsupportedVersionError`, never a guessed URL. Prereleases: a Node.js `alpha`, which `nodejs.org/dist` publishes, resolves; every other Node.js prerelease, and every Bun or Deno prerelease, fails `UnsupportedVersionError` with `reason: "prerelease"`. A prerelease has the targets of the release it precedes. No fallback host is chosen: a Windows on ARM caller that wants the x64 build asks for `arch: "x64"` itself.

## Usage

```ts
import { BunResolver, GitHubClient, NodeResolver } from "@effected/runtimes";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const RuntimesLive = Layer.mergeAll(
 NodeResolver.layer.pipe(Layer.provide(FetchHttpClient.layer)),
 BunResolver.layer.pipe(Layer.provide(GitHubClient.layerDefault)),
);

const program = Effect.gen(function* () {
 const node = yield* NodeResolver;
 return (yield* node.resolve({ range: ">=20", phases: ["active-lts"] })).latest;
}).pipe(Effect.provide(RuntimesLive));
```

Install the resolved version on a runner with the distribution subpath and `ToolInstaller`:

```ts
import { ActionEnvironment, ToolInstaller } from "@effected/github-actions";
import { RuntimeDistribution, RuntimeHost } from "@effected/runtimes/distribution";
import { Effect, Option } from "effect";

const installNode = (version: string) =>
 Effect.gen(function* () {
  const env = yield* ActionEnvironment;
  const runner = yield* env.pickRunner("os", "arch");
  const host = Option.getOrThrow(RuntimeHost.fromRunner(runner.os, runner.arch));
  const distribution = yield* RuntimeDistribution.resolve("node", { version, ...host });
  const installer = yield* ToolInstaller;
  return yield* installer.provisionArchive({ tool: "node", version, ...distribution });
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
 const release = NodeRelease.make({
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
- GitHub App auth (JWT/installation tokens) is deliberately not included — supply your own `Layer<GitHubAuth>` if you need it.
- Layer factories memoize by reference — bind to a `const`.
- An invalid range is a typed `InvalidRangeError` (import it from `@effected/semver`; not re-exported here), never a silent "no versions found".
