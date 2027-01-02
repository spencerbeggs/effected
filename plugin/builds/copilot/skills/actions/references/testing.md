# Testing GitHub Actions, GitHub API and supply-chain code

This is the domain companion to [effect-testing](../../effect-testing/SKILL.md), which owns `it.effect`,
`Effect.flip`/`.result`/`.exit`, `layer(...)` and its memoization trap,
`TestClock`, property tests, the false-greens catalog, the structural-check
anatomy, the two-latch concurrency rule, and the mutate-the-edges
discipline. Read that skill first for the general rule — this page carries
only the instance specific to `@effected/github-actions`, `@effected/github`,
`@effected/sbom` and `@effected/commands`.

## What you have

| Construct | Where | Reach for it when |
| --- | --- | --- |
| `makeTest(overrides?)` / `layerTest(overrides?)` | every service in the four packages | Building a partial double where every unstubbed member dies when run, naming itself; `ActionCache.makeTest`'s `restore` is the exception and answers a miss |
| `GitHubFixtures.layer(fixtures)` | `@effected/github/testing` | Recording canned responses — paginated ones through the same engine the live client uses — and **asserting the params a method sent**, not only the route it hit |
| `TestArtifactServer.make({ artifacts })` | `@effected/github/testing` | Running the real `WorkflowArtifact.download` against GitHub's API and its storage host in memory |
| The scripted-`fetch` harness | `@effected/github`'s test suite | Driving the *real* client end to end against canned HTTP |
| `BlobStore.layerMemory` | `@effected/github-actions` | A real-framing in-memory blob store, not a stub |
| `OidcTokenIssuer.layerFor(claims)` | `@effected/github-actions` | A real, decodable unsigned JWT double |
| `ActionInput.layer(env?)` | `@effected/github-actions` | Injecting inputs without mutating `process.env` |
| `ActionManifest.runnerInputs(manifest, supplied?)` | `@effected/github-actions` | The runner-shaped input baseline for a node or docker action: every declared input present with its `with:` value, manifest default or `""`; an undeclared supplied name passes through, as on a runner |
| `ActionManifest.runnerInputsStrict(manifest, supplied)` | `@effected/github-actions` | The same baseline for a test, as a `Result` failing `ActionManifestUndeclaredInputsError` (`names`) when a supplied name is not declared, so a typo fails instead of leaving the input on its default; `Result.getOrThrow(...)` where a helper wants a throw |
| `Action.layerStepDebug` | `@effected/github-actions` | Running a program directly, not through `Action.run`, as under step debugging: the layer `Action.run` provides under `RUNNER_DEBUG=1` |
| `TestOidcRunner.make({ claims?, presign? })` | `@effected/github-actions` | The runner's OIDC token route in memory under the live issuer: `env`, `envFor(origin)` for a server of your own, `audiences()`, `tokens()`; recipe in [the doubles catalog](testing/doubles-catalog.md) |
| `ToolInstaller.makeTest(overrides?, { cached })` | `@effected/github-actions` | A tool cache under the live hit rule: `{ tool, version, files: [] }` is a tool cached without its binary, which a `provision*` call reinstalls over; `files` is a list of paths or a record of path to contents; `directory` points an entry at a directory the test made, `remove` evicts a seeded entry, and `installs` says what a missed call leaves (with none declared, an empty file at each path the call checks, so the next call hits); the double models `verify`, `requires`, `place` and the integrity record (a seeded `sha256` is the digest an entry records; a call with a `sha256` hits only a matching entry; every answer carries `verified`) as the live layer does; an override of `provisionFile` or `provisionArchive` is a plain function given the options without `verify`, and the double runs `verify` over its answer |
| `ToolInstaller.recording(overrides?, { cached })` | `@effected/github-actions` | The `makeTest` double with the cache model on that records each successful `place`: `{ layer, placements() }`, each placement `{ tool, version, entry, target }`; recipe in [the doubles catalog](testing/doubles-catalog.md) |
| `ToolInstaller.layerTestOnDisk(overrides, { root, cached })` | `@effected/github-actions` | The cache model of `makeTest` with each seeded entry's `files` written under a scratch `root` (mode `0o755`, a record's contents as written), so a seeded binary runs, and an install writes what `installs` declares; `root` is required and the runner's tool cache is never touched |
| `PackageManagerInstaller.layerTestOnDisk(overrides, { root, cached })` | `@effected/github-actions` | The cache model of `layerTest` with each seeded entry's `files` written under a scratch `root` and its `.bin` shims, so a seeded bin runs, and `installs` says what a missed install writes; `root` is required and the runner's tool cache is never touched |
| `TestActionCacheService.make()` | `@effected/github-actions` | The runner's cache service in memory under the **live** `ActionCache.layer`: `env`, `envFor(origin)`, `httpClient`, `handle(request)`, `entries()`, `calls()`, `missNextLookups(count)`; recipe in [the doubles catalog](testing/doubles-catalog.md) |
| `ActionManifest.diff(manifest, { inputs, outputs })` | `@effected/github-actions` | Asserting the code and `action.yml` agree on input and output names, both directions |
| `ActionInput.recording(env?)` | `@effected/github-actions` | Journaling the inputs a program actually reads, to feed `ActionManifest.diff`: run under `recording.layer`, then `ActionManifest.diff(manifest, { inputs: yield* recording.names })` |
| `Checkout.recording(answer?)` | `@effected/github-actions` | Standing in for a checkout: journals each call's `CheckoutOptions` and answers a supplied `CheckoutResult` or error, so a program's test never drives real `git`; recipe in [checkout.md](runtime/checkout.md). A test of the real checkout against a failing remote passes `retry: Schedule.recurs(0)` |
| `ScriptedSpawner` | `@effected/commands/testing` (no re-export from `@effected/github-actions`: add `@effected/commands` as a devDependency) | A scripted `ChildProcessSpawner` double for a fixed command sequence |
| `it.live` vs `it.effect` | `@effect/vitest` | Real filesystem/subprocess IO vs a virtual clock |

## Standards

### The `GitHubFixtures.layer` contract

Three parts of the contract matter, and code written against an older shape is wrong rather than merely dated. Check the fixture's behaviour, not a version number.

**`requested` records every call, with params.** It is `Array<GitHubFixtures.RecordedCall>` — `{ kind: "request" | "requestDecoded" | "paginate" | "graphql", route, params, perPage? }` — not a `{ route, perPage }` pair — and it covers `request` calls too, so a suite can assert what each call sent, not only its route. A `graphql` call records its variables as the document's schema encodes them, which is what goes on the wire: a `Date` variable is its encoded string, and a key the schema does not declare is absent. A call that a recorded `GitHubError.GitHubError`, `GraphQL.GitHubGraphQLError` or `GitHubFixtures.makeRawFailure(...)` fails is recorded too, so one fixture both records and classifies; never classify by hand inside a `layerTest` handler. Assert the whole entry:

~~~ts
assert.deepStrictEqual(requested[0], {
  kind: "request",
  route: "GET /repos/{owner}/{repo}",
  params: { owner: "acme", repo: "widgets" },
})
~~~

**An unstubbed route DIES; it does not fail typed.** A missing fixture is test wiring, not a domain condition, so it is a defect naming the route — the same for a `request`, a `paginate` and a `graphql` fixture. The reason a typed default would be wrong is worth carrying: **a typed failure is only loud in code that does not catch.** A consumer whose methods each catch `GitHubError.GitHubError` and report it turns a missing stub into a *different execution path*, and the assertions then fail for a new reason with nothing naming a fixture. Two opt-outs when you need them: `unstubbed: "fail"` (a typed `notFound`) and `unstubbed: "empty"` (`{}` for a request or a `graphql` document, no items for a page) for a suite whose subject is decisions rather than endpoints. For `graphql` the typed failure is a `GraphQL.GitHubGraphQLError`, and the `{}` is not decoded, so record a fixture for any document whose answer the code reads.

**A recorded `GitHubError.GitHubError` value IS the response.** That is how you stub a 404 or a 422 deliberately, rather than by leaving a route absent:

~~~ts
GitHubFixtures.layer({
  request: { "GET /repos/{owner}/{repo}": GitHubError.notFound("read", "repo o/r") },
})
~~~

Under `graphql`, keyed by document name, record a `GraphQL.GitHubGraphQLError` the same way, as below. A `GitHubError.GitHubError` or a `GitHubFixtures.makeRawFailure(...)` is a REST failure, so it is refused there: the call dies, naming the document.

~~~ts
GitHubFixtures.layer({
  graphql: {
    ownerLogin: new GraphQL.GitHubGraphQLError({
      kind: "notFound",
      operation: "ownerLogin",
      reason: "no such owner",
      errors: [],
    }),
  },
})
~~~

Absence means unwired; a recorded error means *this route fails, and here is why*. Prefer the second — it names the reason and survives the die-default.

**Paginated routes need the `paginate` key, not `request`.** Every list read in the resource services pages, so a fixture under `request` will die with "no fixture for …". The recorded value is the **whole collection as a bare array**; the fixture pages it through the real engine, which is what makes a two-page test a genuine two-page test.

- **Every service ships `makeTest`/`layerTest`; every unstubbed member dies
  WHEN RUN, naming itself.** Calling the member only builds an `Effect` (or
  `Stream`) whose `Exit` carries the defect, so assert on the `Exit`
  (`Cause.hasDies`, `Cause.isDieReason`), never with `assert.throws` around
  the call. Build a new double the same way: `Effect.die(...)` as the
  member's effect, never a bare throw at definition or call time — a throw
  escapes the Effect runtime and surfaces in the wrong place.
- **Stub the one member a test is about; let the rest die to prove the
  test touches nothing else.** Reimplementing several members to exercise
  one is exactly what the canonical single-member-stub shape avoids.
- **Judge a non-dying default by "would a real implementation legitimately
  answer this?", not "is it convenient."** Two KINDS of member are exceptions
  by default, so do not re-derive them per service: **infallible bookkeeping
  members** (a `refresh` that drops a memo — a double holds no memo, so
  `Effect.void` is the truthful answer, not a fabricated one) and **pure
  derivations off a supplied primary stub** (a member that is a total function
  of the override you were handed runs the live derivation over it, so the two
  cannot disagree — and still dies when the primary is *not* supplied). A
  handful of services are recorded exceptions on top of those — the kinds, the
  derivability boundary, and the per-service table are in
  [`references/doubles-catalog.md`](testing/doubles-catalog.md).
- **Never stub `GitHubClient` in `@effected/github`'s own tests.** Provide
  the application's `HttpClient` as `FetchHttpClient.layer` over a scripted
  `fetch` instead, so route interpolation, retry, classification and
  pagination all execute for real.
- **Round-trip a file-backed service's claims through the real layer, not
  only through an in-memory double.** An in-memory double is strictly more
  permissive than the runner — it will happily store what a real
  serialization step would reject.
- **Put a real platform services layer first in a merge, and the scripted
  double after it.** The last provider of a duplicated service wins in a
  merge — reversed, a scripted spawner silently gets replaced by the real
  one, and a suite can go green while quietly shelling out for real.
- **Inject action inputs by provider, per case — never by mutating
  `process.env` between reads.** The environment is seeded once, at layer
  construction; mutating it mid-suite is a quiet false green, not a loud
  failure.
- **Start every input test from the runner-shaped environment, not an
  empty one.** The runner publishes every declared input — its default, or
  `""` — so `ActionInput.layer({})` arranges a state production never
  produces and exercises the code's `Config.withDefault` fallbacks rather
  than the manifest defaults. Build the baseline with
  `ActionManifest.runnerInputsStrict(manifest, { …with: values })`, which
  fails on a supplied name `action.yml` does not declare, and check name
  drift with `ActionManifest.diff` fed by `ActionInput.recording(…).names`;
  never hand-parse `action.yml` or proxy the env record in a suite.
- **Exercise at least one input read with the runner-mangled key.** A
  suite that only ever stubs its own `ConfigProvider` keyed by the plain
  input name can't fail the way production does — see
  [`references/mutants.md`](testing/mutants.md).
- **Read the reporter's unhandled-errors list, not just the pass count.**
  Some defects — an async error event nothing is listening for — carry
  through a fully green suite with nothing in the pass/fail counts showing
  it.
- **Give a reachability/structural-scan comment-stripper its own
  discriminating test, stripping line comments before block comments.**
  Getting the order backwards fails in the *safe* direction, which is the
  *worst* direction for a confinement test.
- **Run subset suites from the repo root, with coverage disabled for
  parallel agents.** From inside a package vitest does not load the root
  config: `--project <name>` fails with `No projects matched the filter` and
  a positional filter finds no test files. From the root, prefer
  `--project <name>`; a positional filter is a substring of each test path.

## Footguns

- Mutating `process.env` between reads inside one test file is a quiet
  false green, not a loud failure — every later read in the process
  returns the first case's seeded value.
- A test double that seeds the same default value production code falls
  back to makes a default-on-absence test pass whether or not the default
  logic actually exists.
- A single-latch concurrency test can pass against a deliberately broken
  save/restore implementation — two latches are the minimum that actually
  discriminates.
- A config-error assertion has been observed to render as an
  unserializable-cause line in the reporter's output — the failure is
  still real; check the captured console output rather than assuming the
  test silently didn't fail.
- An `Effect.catch` whose target's error channel is `never` is dead code,
  and the compiler will not tell you — `catch` over `never` is well-typed,
  it just never fires. Before writing a handler, check the callee's
  declared `E`; if it is `never`, the handler and every branch downstream
  of it (the `null` result, the `❌` log line, the failure verdict) are
  unreachable, and no test can exercise them because the type system has
  already ruled the path out. A failure path that cannot fire is worse
  than none: it reads as coverage to every reviewer who scans past it.
  This is the catch-side mirror of [structuring an action](structuring.md)'s declaration
  rule (a tagged error only when the step can actually fail) — audit both
  directions.
- A hand-rolled `FileSystem.layerNoop({ … })` over a `Map` is a stub that
  encodes only what its author remembered; the filesystem double for
  action code is `@effected/memfs`, with faults injected on the real
  volume (`options.faults`). Runner-file assertions run AFTER the action,
  so build the volume with `makeSync`/`makeHandle` and provide its pinned
  `handle.layer` — a fresh `layerWith` re-seeds per provide and the read-back
  sees a volume nobody wrote to. Forms and traps → [effect-testing](../../effect-testing/SKILL.md)'s
  `references/memfs.md`.
- A layers test that asserts a runtime condition can regress silently;
  the discriminating form is a **compile-time** assertion that both the
  app layer's and the *program's* requirements minus the runtime's
  `ActionServices` are `never`. A service resolved inside a step method
  is the case the layer-side check alone misses.

## Migrating a suite: doubles first, runner second

When a port moves a suite onto the kit **and** onto `@effect/vitest`, those
are two migrations and they must not share a commit. Port the service
doubles first, keeping the existing runner; convert to `@effect/vitest` as a
separate follow-up.

The reason is specific. Converting the runner installs a `TestClock` **at the
epoch** and a shared `TestConsole` across every converted test in one move. Any
`Effect.sleep` still live in `src` — release-age gates, SBOM timestamps,
`@effected/github` `RetryPolicy` schedules — then stops advancing and hangs to
the Vitest timeout **naming nothing**: no service, no step, no clock. The
failure surfaces at the point furthest from its cause.

The deeper reason is that the existing passing suite **is** the characterization
gate for the port, and a gate rewritten alongside the thing it gates is not a
gate. [effect-testing](../../effect-testing/SKILL.md) documents TestClock-at-epoch as a false green in
isolation; this is its sequencing consequence.

Full process context: [designing an action](designing/porting.md).

## Additional resources

- [references/doubles-catalog.md](testing/doubles-catalog.md) — the
  full doubles landscape: the lazy-death shape, the recording-wrapper
  recipe, the admissibility table for non-dying exceptions, and the
  services whose doubles run a real engine on purpose. Load when: writing
  a new double or deciding whether one should die or answer.
- [references/octokit-harness.md](testing/octokit-harness.md) — the
  scripted-`fetch` harness in full, the real-IO-where-the-claim-is-about-IO
  rules, the platform-layer merge-order trap, the two-latch and
  acquire-release-spy patterns, and the subset-run commands. Load when:
  writing a `@effected/github` test, or deciding whether a test needs real
  IO.
- [references/mutants.md](testing/mutants.md) — the recorded
  discriminating mutants for this domain, each written as a scenario a
  passing suite must actually catch. Load when: writing or reviewing a
  test that claims to guard one of these specific behaviors.

## Sibling pages

Point at these by name rather than duplicating their content — they own
their own domain:

- [actions runtime](runtime.md) — the runner lifecycle, `Action.run`, workflow
  commands.
- [action inputs and outputs](inputs-outputs.md) — the full `INPUT_`/output contract.
- [action state and secrets](state-and-secrets.md) — `ActionState`, `Secret`, the
  declassification invariant.
- [action reporting](reporting.md) — logging and annotations onto the runner.
- [GitHub API](github-api.md) — the route-is-the-key REST/GraphQL surface.
- [GitHub App tokens](github-app-tokens.md) — the App JWT and installation-token bridge.
- [supply-chain attestation](supply-chain-attestation.md) — SBOM, in-toto, SLSA and Sigstore signing.
- [running commands and tools](../../effected-packages/references/commands/running-commands.md) — `Run`, `ToolDiscovery`, `LocalExec`.
