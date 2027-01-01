# @effected/runtimes

Resolve semver-compatible Node.js, Bun and Deno versions from the live release feeds, with a bundled offline snapshot as a fallback. Twelfth migration, ported from the v3 `runtime-resolver` repo — which is also one of the five applications that define the release gate, so this package *is* that repo's business logic.

Three resolver services (`NodeResolver`, `BunResolver`, `DenoResolver`), each in three cache strategies, over one parameterized internal engine, plus the pure `RuntimeDistribution` module that answers where a release downloads from and the `RuntimeChecksum` module that fetches its digest. The `runtime-resolver` binary lives in its own external repo, not this workspace, and is not this package's problem.

**Shape:** every file in `src/` but `index.ts` and `internal/` is one module with a subpath of its own, and `index.ts` holds `export * as X` lines only. What `internal/` constructs is declared there and re-exported by name from one module: the four transport errors (`internal/httpErrors.ts`, from `GitHubReleaseFeed`), what a resolution answers and fails with (`internal/resolvedVersions.ts`, from `ResolvedVersions`) and the Node release (`internal/nodeRelease.ts`, from `NodeRelease`). The class identifiers (`"BunRelease"`, `"GitHubTag"`, `"RuntimeHost"` and the rest) are older than the member names and never change: stored values and messages hold them, and `__test__/surface.test.ts` pins them.

**Design doc:** `@./okf/modules/runtimes.md` — load before changing the strategies, the error ladder or the release index.

## Dependencies and IO

`peerDependencies` is `effect` alone; `dependencies` is `@effected/semver`, `@effected/crypto`, `@effected/http` and `@effected/telemetry` (all `workspace:^`) and nothing else. `@effected/crypto` supplies `HttpRedaction`: every `HttpClientError` kept as a `NetworkError` or `ResponseParseError` cause goes through `HttpRedaction.cause`, so the GitHub token is not a readable field on it; and `Sha256Hex.Sha256Hex`, through which every digest `RuntimeChecksum` reads is validated and lowered (never a private hex regex). `@effected/http` supplies `ResponseBody.readLimitedText`, the checksum file's capped read (never a hand-written streamed cap). **No external runtime dependency, and it must stay that way** — that is the whole reason the `runtime-resolver` binary ships from a separate external repo rather than living here, so this library's consumers never pull in `@effect/platform-node`.

IO goes through `HttpClient` from `effect/http`, which arrives via the `R` channel; the consumer provides `FetchHttpClient.layer` at the edge, and that layer has no requirements of its own. `layerOffline` requires nothing at all.

**Octokit is gone.** `octokit` + `@octokit/auth-app` were the v3 library's entire runtime-dependency weight, funding exactly two REST GETs. R1 forbids them here outright. The seam they abstracted is now `FetchHttpClient.Fetch`, a `Context.Reference<typeof globalThis.fetch>` a test overrides with a fake `fetch`.

**GitHub App auth is deliberately not ported.** JWT signing plus installation-token exchange would mean a runtime dependency. `GitHubAuth` is a pluggable service with three in-package layers (`layerAnonymous`, `layerToken`, `layer`); a consumer wanting App auth supplies their own `Layer<GitHubAuth.GitHubAuth>`. The v3 CLI's `--app-*` flags went with it. Recorded deviation — do not "fix" it by adding a dependency.

## `RuntimeDistribution`

`src/RuntimeDistribution.ts` maps `{ version, os, arch }` to `{ url, format, subdirectory?, binary }`, the fields `ToolInstaller.provisionArchive` in `@effected/github-actions` takes. Pure: no IO, no clock, no release data, only the publishers' layouts. **It never imports the resolvers**, their HTTP code or the bundled snapshots, because it goes into Action bundles that need URLs only. `src/JsRuntime.ts` holds the runtime names on its own for this reason: the tables then never reach `ResolvedVersions.ts` or the Node schedule. The module-isolation test in `__test__/RuntimeDistribution.test.ts` pins every file it reaches and that its only packages are `effect`, `@effected/semver` and `@effected/telemetry`, and the built-package test repeats the check on the build. Code that runs unbundled imports the module's subpath, because the root loads the snapshots. A host a runtime does not publish for is a typed `UnsupportedHostError`, never a guessed URL, except that an arm64 Windows or macOS host with no native build answers the x64 build with `emulated: true` (`EMULATED_BY`, one rule for all three runtimes, #1675; absent on a native answer, never `false`); a prerelease the publisher does not carry (every Bun and Deno one, every Node one but `/dist`'s alphas) is an `UnsupportedVersionError` saying where such builds live. Detail → `@./okf/modules/runtimes.md` (§The distribution module). The answer's optional `checksum` (`{ url, name }`) says where the publisher's SHA-256 for the archive is; it is a location, never a digest, and is absent where the publisher ships none (Deno before `2.0.1`).

## `RuntimeChecksum`

`src/RuntimeChecksum.ts` is the effectful half: `RuntimeChecksum.sha256(distribution, options?)` fetches the file `checksum` names through `HttpClient` (its only requirement) and answers `Option<Sha256Hex.Sha256Hex>`, a digest in either case read and lowered. Keep its three outcomes apart: `Option.none()` with **no request** when there is no `checksum`, `ChecksumFetchError` when the file could not be fetched (a caller may fall back on it), and `ChecksumFileError` when it arrived malformed, missing the entry, or with two entries for it (an integrity problem). The bounds are contract, stated as exports (`timeout`, `MAX_BYTES`, `RETRIES`) and in TSDoc: 10 s per attempt, a 64 KiB body cap counted as the body arrives, and two retries of a network failure, timeout, `5xx` or `429`. `options.timeout` and `options.retries` override the first and last per call (`retries: 0` is one attempt); an invalid one (non-finite, non-positive timeout; negative, fractional or `NaN` retries) is a defect, and a timeout is still a `ChecksumFetchError` with `reason: "timeout"`. A body that is not UTF-8 is a `malformed` `ChecksumFileError` with no `line`. It takes a distribution **structurally** (`RuntimeChecksum.Subject`), so it reaches no table and names no other module's type. It must never import a resolver, `GitHubReleaseFeed.ts`, `internal/http.ts` or the snapshots: the module-isolation test pins its files and packages too. Detail → `@./okf/modules/runtimes.md` (§The checksum module).

## Cache-strategy-as-layer

The package's signature DX idea, and the shape most worth not breaking. Each resolver exposes three layer **constants**:

- `layer` — auto: fetch live, fall back to the bundled snapshot **and say so**.
- `layerFresh` — live data or a typed `FreshnessError`.
- `layerOffline` — the snapshot. No IO, no requirements.

**Every layer is lazy** (issue #151): acquisition performs no IO, so merging all three resolvers fetches nothing. The first `resolve` runs the population behind `internal/once.ts` — core's `Effect.cachedWithTTL` with an exit-keyed TTL (infinite on success, zero otherwise). Bare `Effect.cached` is rejected: it memoizes a failed Exit forever, so one transient failure would poison a `layerFresh` resolver for its lifetime. Success is memoized, including the auto strategy's snapshot fallback; a failed `populateFresh` is **not** — the next resolve retries. Concurrent resolves join the one in-flight run and share its outcome, a failure included (one fetch per outage, not one per waiter). Interruption is never cached, and a waiter keeps an interrupted first caller's run alive. Do not replace the gate with bare `Effect.cached`, and do not move the fetch back into `Layer.effect`.

The lazy timing moves the strategy's error channel into `resolve`: the layers never fail, and `resolve`'s error union carries `FreshnessError` on all three resolvers (one `Context.Service` shape per resolver, so `layer`/`layerOffline` advertise it without ever producing it — the accepted cost of a shared shape). `internal/strategy.ts` is still one function per strategy taking a loader, each **typed exactly**: only `populateFresh` can fail, `populateAuto` falls back instead, and the requirement channels stay per-strategy so `layerOffline` requires nothing.

The requirement channels differ, and it is not an accident: **Node needs only `HttpClient`** (nodejs.org's dist index and the `schedule.json` on `raw.githubusercontent.com` are both unauthenticated), while **Bun and Deno need `GitHubReleaseFeed`** (authenticated REST). So `NodeResolver` works with zero GitHub credentials. `internal/githubRuntime.ts` is the layer builder those two share — Bun and Deno are the same resolver pointed at a different repository, which v3 expressed as six layers differing by a string.

## Invariants

- **Provenance is honest.** `source` is state on the release index, set by whichever strategy populated it (`"api"` live, `"cache"` snapshot, including the auto fallback), and the auto fallback additionally logs a warning. v3 advertised this field as a headline feature and hardcoded it to `"api"` in all three resolvers, so a stale snapshot served after a silent network failure was indistinguishable from a live answer. Do not let `source` become a constant again.
- **The Node schedule is keyed by release *line*, not by major.** `nodejs/Release` publishes `v0.8`, `v0.10` and `v0.12` as three distinct lines, and `Number.parseInt` maps all three to major `0`. A major-keyed entry collapses them onto whichever the iteration order yielded first. `NodeSchedule.Entry` carries a `line` (`"20"`, or `"0.10"`), and asking for the bare major `0` honestly returns `None`. A fixture of `v20`/`v21`/`v22` *structurally cannot* catch a regression here — the fixtures carry the dotted lines on purpose.
- **An invalid range is an `InvalidRangeError`, not "no versions found".** v3 `catchAll`ed a filter failure into an empty array, so a typo in a range reached the user as a not-found. `InvalidRangeError` is `@effected/semver`'s and is imported from there — the no-barrel rule forbids re-exporting a dependency's surface.
- **An unresolvable `defaultVersion` fails; an absent one falls back.** Different questions. Because Node alone falls back to the LTS pick when no default was requested, silently omitting an unmatched default would hand the caller LTS as though they had asked for it. It is an `UnresolvableDefaultError`.
- **`NoMatchingVersionError`, never `VersionNotFoundError`.** `@effected/semver` already exports a `VersionNotFoundError` with that `_tag`, for a different condition, and both meet in this package's error channel. Two classes sharing a `_tag` break `catchTag` routing.
- **`VersionCache` from `@effected/semver` is not used.** It is a singleton `Context.Service` and this package needs three independent indices live at once. `SemVer` and `Range` are used directly.
- **The domain model holds no `Ref`.** Phase is a function of `(release, schedule, now)`, with the schedule owned by the release index. v3 threaded a shared mutable `Ref<NodeSchedule>` through every immutable `NodeRelease`.
- **Wall-clock time comes from `Clock`** (`DateTime.now`), so `TestClock` drives phase logic. No `new Date()`.

## Hardening

No parser, no recursion — the depth-guard family has no surface here. What does apply, all of it about a remote server driving a local loop:

- **Pagination is bounded.** v3 defaulted `maxPages` to `Number.POSITIVE_INFINITY`. See `internal/limits.ts`; there is a hard page ceiling above whatever the caller asks for.
- **Numeric bounds are integer-guarded and die.** `!Number.isInteger(n) || n < 1`, never a bare `n < 1` — every relational comparison against `NaN` is `false`. These are developer wiring errors, so they are **defects**, not typed failures.
- **A server-supplied `retry-after` is bounded before it becomes a sleep.** It is honored (guessing a backoff against a header GitHub actually sent is both ruder and less effective), which makes it untrusted input on a control path: it is capped, and a negative value is discarded in favour of the exponential schedule.
- **A `403` is classified, not assumed.** GitHub returns `403` for an exhausted rate limit *and* for permission failures. Classification uses `x-ratelimit-remaining: 0` (primary) and `retry-after` (secondary); a `403` with neither stays a `NetworkError` and is **not retried**. Body-message sniffing is deliberately not used.
- **Malformed feed payloads fail typed** as `ResponseParseError`, never as a defect.

The four transport errors are declared in `internal/httpErrors.ts`, whose `mapHttpFailure` is the only code that builds them, and `GitHubReleaseFeed.ts` re-exports them. `internal/http.ts` returns raw records and never imports them.

## Testing and building

Tests in `__test__/`, `@effect/vitest`, `assert.*` — never `expect`. Suite-boundary `layer(...)`, never a per-test `Effect.provide` (which is exactly what the v3 suite did).

The seams: `FetchHttpClient.Fetch` for canned HTTP responses (this exercises the real request construction, status mapping and schema decoding — the v3 Octokit stub bypassed all three), `Layer.mock(GitHubReleaseFeed.GitHubReleaseFeed, {...})` for resolver tests that do not care about transport, a swapped `ConfigProvider` for auth precedence, and `TestClock` for the rate-limit retries.

Two assertions that look fine and are not: `assert.isTrue(exit._tag === "Failure")` on a `layerFresh` test stays green when a raw `NetworkError` leaks through, which is precisely what `FreshnessError` exists to wrap — assert the error *type*. And a retry test that asserts only "it eventually retried" passes whether the delay was the server's, the exponential one, or a negative value collapsed to zero — advance the clock to just short of the expected delay and assert the retry has **not** fired yet.

```bash
pnpm vitest run packages/runtimes     # from the repo root
pnpm build --filter @effected/runtimes
```

## Regenerating the bundled defaults

`pnpm --filter @effected/runtimes exec tsx lib/scripts/generate-defaults.ts` refreshes the three offline snapshots in `src/internal/defaults/`. It fetches the live feeds through the package's own `internal/feeds.ts` layers — the same tag-strip/skip/parse rules the library uses at runtime, never duplicated — and splices only each exported const's initializer byte-span via `oxc-parser`, leaving headers, imports and TSDoc untouched (the `@effected/spdx` generate-data pattern).

Every record is filtered through `tryParseSemVer` before writing, so a snapshot holds only resolvable versions, and records stay in feed order — no re-sort. The script refuses to write when any feed returns empty: a failed fetch must never wipe the offline fallback.

`oxc-parser` is a script-only devDependency and must never be imported from `src/**`; `tsx` comes from the `@savvy-web/silk` toolchain, not a per-package dependency. The script touches the network, so it is never run by the test suite.

CI runs it daily via `.github/workflows/update-runtime-defaults.yml`, which opens an auto-merging PR carrying a `patch` changeset under a `## Maintenance` heading.
