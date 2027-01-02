# The capability map

Which `@effected` package and which page own each capability an action-shaped program needs. Find the row before
you write the code. The router's rules hold for every row.

## I need to… → reach for…

For a need no row names, grep the kit's construct index by what you want done, as the
router's lookup command shows. A runner capability built by hand on `process.env` or `@actions/*` skips the typed
errors, masking and test doubles the kit ships.

| I need to… | Reach for | Page |
| --- | --- | --- |
| scaffold a new action's build files in a package | `effected action init` (or the `action_init` MCP tool): `effected.toml`'s `[action]` tables, `action.yml`, `src/main.ts`, `src/program.ts` and a `tsconfig.json` on the kit's preset, ready for `effected action build` | [structuring an action](structuring.md) |
| turn a fresh copy of the template into my action | the interview: identity, phases, access, inputs, outputs, capabilities, reporting, self-dogfood → a plan file | `bootstrapping-an-action` |
| decide where a piece of code belongs in the repo | the canonical tree: entries, `program.ts`, `steps/`, `services/`, `shims/`, `schema/`, `state.ts`, `format.ts` | [structuring an action](structuring.md) |
| write `main.ts` / `pre.ts` / `post.ts`, wire layers | `Action.run`, `ActionRuntime.layer`, `ActionServices` | [actions runtime](runtime.md) |
| read an input, validate it, apply a default | `ActionInput` + Effect `Config` | [action inputs and outputs](inputs-outputs.md) |
| set an output, export a variable, add to PATH | `ActionOutputs` | [action inputs and outputs](inputs-outputs.md) |
| emit a machine-readable output contract | `ActionOutputs.setJson` + the same `Schema` codec | [action inputs and outputs](inputs-outputs.md) |
| publish and drift-test that contract's JSON Schema | `HostedSchema` beside the schema, `defineSchemastore` in `lib/scripts/schemastore.config.ts`, `effected schema build` / `check` | [action inputs and outputs](inputs-outputs.md) |
| make the run log readable | `ActionLogger` (`phase`, `step` with quiet windows, `command` for child processes, `group`, `notice`, `annotated`) | [action reporting](reporting.md) |
| assert on the log's structure in a test | `ActionLogger.recording()` and its `StepLogEntry` values | [action reporting](reporting.md) |
| call an HTTP API that is not GitHub's, with a credential and retries | core's `HttpClient`, which `Action.run` provides: `HttpClient.mapRequestEffect` attaches the credential and runs again on every attempt, `HttpClient.retryTransient` retries timeouts, transport errors and transient statuses on a `Schedule`. Never a hand-written retry loop around `fetch` | the `effect` skill's module index |
| check a repository out inside the action | the `Checkout` service: `checkout` (main), `cleanup` (post, for a `"job"` credential), with `Checkout.fromInputs` + `Checkout.inputs` | [actions runtime](runtime.md) |
| test a program that checks out, without real git | `Checkout.recording(answer?)`, `Checkout.layerTest` | [actions runtime](runtime.md) |
| write the job summary | `ActionOutputs.summary` | [action reporting](reporting.md) |
| read a published package's contents before installing it | `PackageTarball.extract` (scoped) + `resolveEntryPoint` | [release and publish](release-and-publish.md) |
| create a check run or annotate a PR | `CheckRun`, and `withCheckRun` on `CheckRun.CheckRun` | [action reporting](reporting.md) |
| post or update a sticky PR comment | `PullRequestComment.upsert` + `CommentMarker` | [action reporting](reporting.md) |
| write GitHub-flavored markdown / a findings table | `GitHubMarkdown`, `GitHubMarkdown.tableFor` | [action reporting](reporting.md) |
| maintain a sticky-comment or PR-description document | `ManagedDocument` (marker-delimited regions) | [action reporting](reporting.md) |
| reconcile check state onto a living document | `CheckDocument` + `CheckState` / `projectCheckState` | [action reporting](reporting.md) |
| read the webhook event payload | `ActionEnvironment.payload` | [actions runtime](runtime.md) |
| pass a value from `pre` to `main` to `post` | `ActionState` | [action state and secrets](state-and-secrets.md) |
| handle a secret without leaking it | `Secret`, `Redacted`, `Redaction` | [action state and secrets](state-and-secrets.md) |
| decide whether a failure should fail the run | `Action.run`'s contract, `DryRun` | [action state and secrets](state-and-secrets.md) |
| kill a background process started in `main` | `DetachedProcess.reap` | [action state and secrets](state-and-secrets.md) |
| safely prepend a directory to a spawned child's PATH | `ChildEnv.prependPath` | [action state and secrets](state-and-secrets.md) |
| run a command without the action's inputs, state and runner tokens in its environment | `ActionEnvironment`'s `all` + `ChildEnv.withhold` | [action state and secrets](state-and-secrets.md) |
| call any GitHub REST or GraphQL endpoint | `GitHubClient.request` / `.graphql` / `.paginate` | [GitHub API](github-api.md) |
| create a branch, tag, release, commit, PR | the resource services (`GitBranch`, `GitTag`, …) | [GitHub API](github-api.md) |
| write an Actions / Dependabot / Codespaces / environment **secret** | `RepositorySecret` — encrypts client-side with a sealed box; the value is `Redacted` and GitHub never returns it | [GitHub API](github-api.md) |
| read or write an Actions or environment **variable** | `RepositoryVariable` | [GitHub API](github-api.md) |
| create or update a repository **ruleset** | `Ruleset.upsert` — matches on name **and** `source_type`, so a repository-scoped write cannot overwrite an inherited organization ruleset | [GitHub API](github-api.md) |
| manage deployment **environments** | `DeploymentEnvironment` | [GitHub API](github-api.md) |
| toggle vulnerability alerts, automated fixes, private reporting | `RepositorySecurity` — each has its own endpoint | [GitHub API](github-api.md) |
| configure CodeQL default setup, or read repository languages | `CodeScanning` | [GitHub API](github-api.md) |
| change repository settings | `GitHubRepository.updateSettings` (the typed PATCH) or `applySettings` (an open map routed across REST **and** the GraphQL mutation, returning the fields it actually sent) | [GitHub API](github-api.md) |
| ask whether a repository owner is a user or an org | `GitHubRepository.ownerType` | [GitHub API](github-api.md) |
| ask whether a repository has **workflows** | `WorkflowDispatch.list` — repository *languages* come from linguist and can never report `actions`, which GitHub validates against workflow files | [GitHub API](github-api.md) |
| **re-run** or cancel a workflow run | `WorkflowDispatch.rerun` (`"rerun"` or `"refused"`, with a lost reply settled by reading the run) and `WorkflowDispatch.cancelRun` | [GitHub API](github-api.md) |
| render a DCO sign-off trailer on a bot commit | `BotIdentity.signoff` | [GitHub API](github-api.md) |
| authenticate as a GitHub App | `GitHubApp`, `GitHubApp.layerClient` | [GitHub App tokens](github-app-tokens.md) |
| mint a token in `pre` and revoke it in `post` | `GitHubToken` provision → read → dispose | [GitHub App tokens](github-app-tokens.md) |
| cache a directory between runs | `ActionCache` | [action caches and artifacts](cache-and-artifacts.md) |
| upload or download a workflow artifact | `Artifact` | [action caches and artifacts](cache-and-artifacts.md) |
| store a blob (Actions cache or S3-compatible) | `BlobStore`, `GitHubCacheBlobStore`, `BlobEnvelope` | [action caches and artifacts](cache-and-artifacts.md) |
| install a toolchain on the runner | `ToolInstaller` | [action caches and artifacts](cache-and-artifacts.md) |
| pin and install an exact npm/pnpm/bun | `PackageManagerInstaller` | [action caches and artifacts](cache-and-artifacts.md) |
| compute a cache key from file contents | `CacheKey` | [action caches and artifacts](cache-and-artifacts.md) |
| run a subprocess and get a typed result | `Run.collect` / `text` / `lines` / `json` | [running commands and tools](../../effected-packages/references/commands/running-commands.md) |
| ask whether a CLI tool is installed | `ToolDiscovery` | [running commands and tools](../../effected-packages/references/commands/running-commands.md) |
| run a local binary in a workspace or a bare repo | `LocalExec` | [running commands and tools](../../effected-packages/references/commands/running-commands.md) |
| read a registry: latest version, dist-tags, times | `NpmRegistry` | [release and publish](release-and-publish.md) |
| pack and publish a package | `PackagePublish`, `NpmExecutor` | [release and publish](release-and-publish.md) |
| derive a release tag or a tracking tag | `ReleaseTag`, `VersioningStrategy` | [release and publish](release-and-publish.md) |
| hold a release back by age | `ReleaseAgeGate` | [release and publish](release-and-publish.md) |
| emit an SBOM | `Sbom.generate` / `toJson` / `write` | [supply-chain attestation](supply-chain-attestation.md) |
| sign an artifact and attest a build | `SigstoreSigner`, `SlsaProvenance`, `Attestation.upload` | [supply-chain attestation](supply-chain-attestation.md) |
| get an OIDC token from the runner | `OidcTokenIssuer` | [supply-chain attestation](supply-chain-attestation.md) |
| publish with a workload credential minted from the runner's identity | `ActionsRegistryCredential.workload` → `PackagePublish.setupAuth` | [release and publish](release-and-publish.md) |
| capture SLSA provenance from the runner's claims | `ActionsProvenance.capture` | [supply-chain attestation](supply-chain-attestation.md) |
| serve `jwt`'s identity contract (what `sbom`'s signer needs) from the runner | `ActionsIdentityToken.layer` | [supply-chain attestation](supply-chain-attestation.md) |
| test any of the above | `makeTest` / `layerTest` on every service | [testing actions](testing.md) |

## Call sequences — when the capability is a chain, not one service

| I need to… | Call sequence | Packages |
| --- | --- | --- |
| sign and store an attestation | `SlsaProvenance.forGitHubWorkflow` → `InTotoStatement.forSubject` → `SigstoreSigner.sign` → `Attestation.upload` | `sbom` + `github` |
| publish a package, integrity-checked | `NpmRegistry.version` (already-published probe) → `PackagePublish.setupAuth` → `PackagePublish.pack` → `PackagePublish.publishTarball` | `npm` |
| publish with provenance to a registry other than npmjs | `PackagePublish.pack` → `PackagePublish.publishWithProvenance` (`pnpm publish --provenance`, config-isolated) | `npm` |
| read a config dependency before install runs | `NpmRegistry.version` → `PackageTarball.extract` (scoped) → `resolveEntryPoint` | `npm` + `package-json` |
| hold a token across the three phases | `GitHubToken.provision` (pre) → `GitHubToken.read` (main) → `GitHubToken.dispose` (post) | `github-actions` |
| emit an SBOM and attest it | `Sbom.generate` → `Sbom.toJson` → `InTotoStatement.forSubject` → `SigstoreSigner.sign` → `Attestation.upload` | `sbom` + `github` |

## What the kit deliberately does not ship

- No `@actions/core`, `@actions/cache`, `@actions/artifact`, or any `@actions/*` package — the protocols are implemented directly against their own APIs.
- No `MainLive`/`PreLive`/`PostLive` exports — those are an action's own naming convention for its per-entry layers, built from `ActionRuntime.layer` plus each service's `static readonly layer`; the kit ships no such consts.
- No standalone inputs service or a distinct input-error type — inputs are `Config`-based, and input failures are `ConfigError`.
- No rate-limiter subsystem or proactive throttling — one `RetryPolicy` lives inside the client, and `client.rateLimit` exposes the headers for a caller that wants to pace itself.
- No per-resource error classes — one `GitHubError` carries a `kind` discriminant.
- No separate GraphQL client construct — GraphQL is a member of the client.
- No report-shaping construct — but **`GitHubMarkdown` does ship the GFM writer** (`table`, `tableFor(schema)`, `heading`, `link`, `code`, `codeBlock`, `list`, `details`, `raw`), from `@effected/github-actions`, and `ManagedDocument` / `CheckDocument` ship the document surfaces. "Shaping" means the arrangement of a report — which facts, in which order — not the primitives. Never hand-roll a markdown writer: compose `GitHubMarkdown` pieces, or reach for `@effected/markdown` for a document you build as a tree. Load [action reporting](reporting.md) before you shape a report.
- No fan-out-and-accumulate construct — `Effect.partition(items, f)` returns `[successes, failures]` and never fails; `Effect.all(effects, { mode: "result" })` is the per-effect form.
- No ANSI/colour API — GitHub's log viewer colours the workflow commands itself; do not invent one.
- No shared `*Test` module family or a `./testing` subpath — every service ships its own `makeTest`/`layerTest`. Grep the installed packages for `makeTest` to see the current set; it is large, not a handful. A double that must not ride into an action's bundle is a free-standing root export in its own module (`TestOidcRunner`), because a bundler cannot drop a static on a class.
- No named log-level resolver — `Action.run` already lowers `References.MinimumLogLevel` to `Debug` under `RUNNER_DEBUG=1` (opt out with `{ stepDebugLogLevel: false }`). For the raw flag, obtain the service and read its member — `const env = yield* ActionEnvironment; const stepDebug = yield* env.isDebug` — never `ActionEnvironment.isDebug`, which is not a static. Load [actions runtime](runtime.md) before you gate debug output.

## Present, and easy to miss

These exist, and each one has been mistaken for a gap at least once. A capability filed under the absence list above when it actually ships is the expensive misreading — one build planned a hand-rolled markdown writer off exactly that mistake.

- **`GitHubMarkdown` (capital H)** — the GFM writer: `table`, `tableFor(schema)`, `heading`, `text`, `link`, `code`, `codeBlock`, `list`, `details`, `raw`. `text` makes untrusted plain text inert.
- **`ActionInput.string("x")`** — the accessor owns the `INPUT_` derivation; you never spell it yourself.
- **`Service.makeTest` / `Service.layerTest`** — on the service itself, not on a `/testing` subpath.
- **`ActionRuntime.layer`** — the composed runtime; never hand-compose a `MainLive`.
