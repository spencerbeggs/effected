---
type: Module
title: github-actions
description: The GitHub Actions runner runtime — environment, inputs/outputs/state, workflow commands, storage, reporting and the sbom attestation seam.
status: stable
x-okfit-kind: package
resource: ../../packages/github-actions
tags:
  - architecture
  - bundle
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T04:40:19Z
x-okfit-integrity:
  generated:
    body: badcecbef2d4f2c8
---

# github-actions

## Purpose

`@effected/github-actions` is the GitHub Actions runtime for the kit: the
services an action needs to talk to the runner it is executing inside. The
line against [`github`](github.md) is sharp: `github` talks to the GitHub
API, `github-actions` talks to the runner. Nothing here reads a `GITHUB_*`
variable on `github`'s behalf, and nothing in `github` imports a workflow
command. The two meet at exactly two seams, both living here: the App-token
bridge and the `Logger` that maps Effect logs onto workflow commands. The
workflow-command grammar itself, `WorkflowCommand` and the `CommandNeutralizer`
the logger uses, is the pure [`@effected/github-commands`](github-commands.md),
a regular dependency (it has no shared-instance contract, so a duplicate is harmless) that this entrypoint re-exports `WorkflowCommand` and `CommandNeutralizer` from.

The package covers four subsystems, each with its own contract doc: the
runner runtime ([`actions-runtime`](../interfaces/actions-runtime.md)),
storage and provisioning ([`actions-storage`](../interfaces/actions-storage.md)),
the reporting suite ([`actions-reporting`](../interfaces/actions-reporting.md))
and the attestation seam ([`actions-attestation`](../interfaces/actions-attestation.md)).

## Tier and dependencies

Integrated tier by construction, and the one package in the kit where
`@effect/platform-node` is a required peer — see
[the platform-node peer decision](../decisions/platform-node-peer-in-one-package.md).
A GitHub Action always compiles into a Node process on a GitHub-provided
runner, so there is no second platform to abstract over.

Two consequences follow from that tier that the rest of the kit does not
get: a direct `node:` import is sanctioned here, and the platform layer is
composed here rather than left to the consumer, which is the point of
`Action.run`. **Sanctioned is not unlimited** — the list is closed and
small. `node:crypto` lives in `internal/digest.ts` alone (every
`createHash`, spelled once), for two kinds of call site core's
`Digest.Digest` cannot serve: the streamed file digest a
multi-gigabyte archive needs, since no core or WebCrypto primitive
hashes a stream, and the synchronous digests behind `CacheKey`, which
would become effectful with `Digest.Digest` in `R` if moved. Those are the
recorded per-site verdicts of effected#767. HMAC is no longer here: the
S3 blob store signs through [`crypto`](crypto.md)'s `SigV4`;
`node:fs` in `DetachedProcess.ts` to open the log file whose descriptor a
detached child writes to, plus `process.kill` for reaping a bare pid. The
detached spawn itself is core's: `DetachedProcess.spawn` hands the descriptor
to core's Node spawner, which it provides for itself, so its `R` stays empty
and a caller's spawner that cannot take a descriptor (core's proxy-process
layer) is never used. Everything else goes through a core contract: `ToolInstaller`
downloads over `HttpClient` and extracts over `ChildProcessSpawner` in
`R`, the artifact and tool archives are `zip`/`unzip`/`tar` commands
spelled in `internal/archiveCommands.ts` and the cache's `tar` and `zstd` in
`internal/cacheArchive.ts`, all run through the same spawner, and `CacheKey` reads
over `FileSystem`. Every child the package spawns for its own work (those
archivers, the ambient `npm --version` probe, the checkout's `icacls`)
carries `forceKillAfter` of five seconds (`FORCE_KILL_AFTER` in
`internal/archiveCommands.ts`): an interrupt closes the spawn's scope,
which sends `SIGTERM` and otherwise waits on the child without limit. Each
runs in the environment `internal/helperEnvironment.ts` builds: what
`ActionEnvironment` holds, less `ChildEnv.actionAndStepPrivate`, with nothing
merged back in from `process.env`. A
command handed to `ActionLogger.command` keeps the caller's own kill
options, and the checkout's git spawns run through [`git`](git.md), whose
per-run timeout sets none and which gives git the whole environment. No `@actions/*` package is a
dependency: the cache, artifact and tool-cache protocols are implemented
directly against their HTTP APIs, because the official cache client alone
drags a dependency tree larger than this package; globbing is
[`glob`](glob.md), never `@actions/glob`.

Kit edges: [`git`](git.md) (for `Checkout`), [`github`](github.md), [`glob`](glob.md), [`markdown`](markdown.md),
[`npm`](npm.md), [`sbom`](sbom.md), [`templates`](templates.md),
[`walker`](walker.md) and [`yaml`](yaml.md). The blob transfer against a
signed url is the package's own `internal/blobTransport.ts` over `HttpClient`
and `FileSystem`; no Azure SDK is a dependency. `ActionCache.layer`,
`Artifact.layer` and `GitHubCacheBlobStore.layer` require `HttpClient` in `R`
(the package provides no platform client of its own).

## Checkout

`Checkout` rebuilds the stock `actions/checkout` on [`git`](git.md), and it is
a service (see [the decision](../decisions/checkout-is-a-service.md)): its
shape, `CheckoutShape`, has `checkout(options)`, which requires only `Scope`,
and `cleanup(options?)`, the post entry's one call, with no error and no
requirements. `fromInputs` and `inputs` (the stock input surface and its
`action.yml` declarations) and `writeOutputs` stay statics, since they need
no service. `Checkout.layer` requires `Git`, `FileSystem`, `Path`,
`ChildProcessSpawner`, `SecureRandom`, `ActionEnvironment`, `ActionOutputs`,
`ActionState` and `ActionLogger`, and no HTTP or GitHub API client. It picks
exactly those out of the context once, at construction (`Context.pick`, never
the whole context), and provides them to each call, so everything else is
still read per call: the current span and log level,
`ActionEnvironment.withEnv` overrides, `Git.withRunOptions` and the retry
policy, which a call's own `options.retry` schedule overrides for the
remote listing, the fetch and the LFS fetch (a refused call, a missing ref
and refused credentials are never retried, whatever the schedule: each of
the three steps maps refused credentials to `CheckoutAuthError` inside the
retry, so a credential the remote refused fails on the first attempt; a
bare HTTP 403, which GitHub also answers when throttling, is retried and
becomes `CheckoutAuthError` only once the retries are spent).
`ActionRuntime.layer` does not provide `Checkout`, because it needs `Git`: an
action passes `Checkout.layer.pipe(Layer.provide(Git.layer))` as `Action.run`'s
extra layer, or `Layer.provideMerge` when the program also uses `Git`. Its
implementation lives in `internal/checkout/`. The on-disk state matches the stock action's v6 layout, a
credentials file under `$RUNNER_TEMP` reached by `includeIf.gitdir:` entries,
so a later step cannot tell the two apart. The credentials' lifetime is
`"job"` (recorded in `ActionState`, removed by `cleanup` in the post
entry), `"action"` (removed by a scope finalizer, so on success, failure and
interruption) or `"none"` (removed before `checkout` returns); `checkout`
therefore requires a `Scope` under all three, the caller's own. Under `"job"` and `"action"` both
the token and an SSH key's `core.sshCommand` are persisted in the repository and
its submodules, so token and SSH auth behave the same while the action runs; the
`"action"` finalizer removes them with the rest. The runner keeps one state value
per key, so a second `"job"` checkout of another path under a `stateKey` already
in use is refused before it writes anything. `fromInputs` reads every boolean as
the stock action does: a case-insensitive `true` or false, an empty value taking
the stock in-code default (`persist-credentials` false). `cleanup` is uninterruptible and
never fails, so a cancelled job leaves no credentials behind and a post step
cannot turn a green job red. An action that uses `"job"` without calling
`Checkout.use((checkout) => checkout.cleanup())` in its post entry leaves the token on the runner, and the
[canon](../conventions/github-action-canon.md) and the plugin's `actions` skill
(its runtime page) say so. The runner's git must be at least the floor, checked once before
any other git runs, and a fork pull request under a privileged event is refused
unless the caller opts in. Each failure is its own tagged error class, per
[the per-reason errors decision](../decisions/github-actions-per-reason-tagged-errors.md);
one raised after the default branch is resolved names that branch, not `""`.
`CheckoutFailure` is the whole of `checkout`'s error channel (those classes,
git's errors and the runner's), and `Checkout.classify` maps any member to the
closed `CheckoutFailureKind` (`notFound`, `commitMismatch`, `auth`, `options`,
`runner`, `git`), from a table keyed by every member's `_tag`, so the union
cannot grow a member the table leaves out; a `GitCommandError`, and a
`CheckoutDefaultBranchError` whose remote listing failed with one, takes its
`access` reading (an unreachable host is `git`, not `notFound`). A
`CheckoutDefaultBranchError` without one is told apart by its closed
`reason`: `noHead` (the remote answered and names no default branch) is
`notFound`, and `listingFailed` (a TLS error, a timeout or a spawn failure)
is `git`. A consumer coarsens the channel with it instead of matching `_tag`
strings. A `CheckoutServerUrlError` carries its `origin`: the caller's
`serverUrl` is `options`, the runner's own `GITHUB_SERVER_URL` is `runner`.

`Checkout.show(error)` is the printing counterpart of `classify`: total and
pure over `CheckoutFailure`, a static because the union holds classes the
checkout does not own, it answers one line safe to write to the log
yourself: line breaks become spaces and the line is neutralized with
`CommandNeutralizer.text`, so text from the remote (a `remote:` line) or the
caller (a ref) cannot become a workflow command, and the kit logger's own
pass over it changes nothing. In a job summary the line is still live
Markdown (an `@mention`, a `#123` or emphasis renders), so it goes in
`GitHubMarkdown.code` or `GitHubMarkdown.text` there. A `GitCommandError` shows its `display` (never
git's stderr, an argument's value or a path), `NotARepositoryError` and
`UnknownRefError` a line naming no directory, and every other member its
`message`. The checkout boundary makes that safe: the token and its base64
`x-access-token:` basic credential are scrubbed from the git text every
member carries (a `GitCommandError`'s stderr, arguments and details, a
`CheckoutDefaultBranchError`'s or `CheckoutAuthError`'s `detail`) before
`checkout` fails with it. `CheckoutFailure`'s TSDoc says whose words each
member's `message` is in. Every secret is masked in an order a consumer may
rely on: the token, its basic credential and an SSH key are registered with
the runner's log filter before the phase heading and before any git runs.

`checkout` reads only the runner variables it uses: `GITHUB_REPOSITORY`,
`GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`, `GITHUB_EVENT_NAME`,
`GITHUB_WORKSPACE` and `RUNNER_TEMP` are required; `GITHUB_EVENT_PATH` is
required under `pull_request_target` and `workflow_run`; `GITHUB_SERVER_URL`
is optional and defaults to `https://github.com`. The full list, the SSH
and Windows extras included, is `CheckoutShape.checkout`'s TSDoc.

The checkout learns everything about the remote from git, never from the
GitHub API (see
[the decision](../decisions/checkout-reads-the-remote-with-git.md)): at most
one `git ls-remote --symref` of `HEAD` and the wanted ref, through
`@effected/git`'s `lsRemote` with `symref`. The default branch is the remote's
`HEAD`; a new repository's object format is the pinned full commit's length,
else an object id's length in the listing. A new repository must know its
format before `git init`, so its credentials are written first (`stage`, in
`internal/checkout/credentials.ts`) and the listing runs by URL with
`include.path` naming the credentials file and `GIT_CEILING_DIRECTORIES`
stopping git from reading an enclosing repository's config; `register` then
writes the `includeIf` entries after `init`. A reused repository lists
`origin` instead, and only when it needs the default branch. A remote that
lists no `HEAD` fails `CheckoutDefaultBranchError` before anything is
initialized or saved; a listing git could not complete fails it too, carrying
the `access` git reported, while refused credentials fail
`CheckoutAuthError`.
The server URL is checked once, before any git runs: a host with no scheme
(`ghe.example.com`) fails `CheckoutServerUrlError` saying to include `https://`,
as the stock action refuses it, rather than being given a scheme.
The log is one phase with a step per piece of work, and a step's detail is the
`git` Debug transcript: argv, exit code, duration and stream sizes, never
git's text. A step that fails with an error carrying git's output writes that
output's tail beneath its red line instead. A parity workflow, dispatched by hand, runs the stock
action and this service into two directories and compares the results. On the
persisted-credential rows it then runs both cleanups in the same job (the kit's
`cleanup` on a state record the harness writes under `RUNNER_TEMP`, the
stock action's bundled entry in post mode with the `STATE_*` values it reads) and
compares again, failing on any credential config or `RUNNER_TEMP` credential
material left behind; when the stock entry cannot be found only the kit side is
checked, and the step says so.

## Bundle reachability

A consumer that imports only an outputs accessor must be unable to link the
blob transport. Three rules hold the confinement and one measures it:

- The blob transport (`internal/blobTransport.ts`) is reached by exactly
  three modules — `ActionCache.ts`, `Artifact.ts` and
  `BlobStore.githubCache.ts` (three, not the two an outside reading
  suggests, because the Actions cache's own protocol hands back a blob URL
  for the payload) — and no module reaches any `@azure/*` package. See
  [the blob transport decision](../decisions/blob-transport-is-internal-httpclient.md).
- The three are separate named exports in `index.ts`, never gathered into
  a namespace object — see
  [no barrel re-exports](../conventions/no-barrel-re-exports.md).
- `@effected/markdown` is confined the same way: `GitHubMarkdown.ts` is the
  only module allowed to import the markdown engine, and every other
  reporting module composes strings. `@effected/npm` is confined to
  `PackageManagerInstaller.ts` on the same terms; it is not reachable from
  the composed runtime layer, so taking it costs a consumer one explicit
  layer line. `@effected/templates` and `@effected/sbom` are deliberately
  **not** confined — both are small, pure-or-contract-shaped kit packages
  whose presence in an import graph costs nothing worth measuring.
- `@effected/github` (and octokit behind it) is confined away from
  `Checkout.ts` and everything under `internal/checkout/`: a checkout reads
  the remote with git, so an action that only checks out bundles no API
  client. `GitHubToken.ts` is the module that does reach it, and is the
  suite's positive control.
- `@effected/yaml` is confined to `ActionManifest.ts`, the `action.yml`
  reader, and `Checkout.ts` and everything under `internal/checkout/` are on
  the list that must not reach it. `Checkout.inputs()` builds
  `ActionManifestInput` declarations, and a module-level `Schema.Class` is a
  call no bundler drops, so the class lives in `ActionManifestInput.ts` with
  no YAML edge; sharing the reader's module had put about 290 kB of rendered
  YAML engine into every action that checks out.
- `TestOidcRunner.ts`, the OIDC test double, is imported by no other module,
  and it is the only module that reaches `@effected/jwt/testing`, so an action
  that imports `OidcTokenIssuer` bundles no test code. A test double that
  must not ride into an action's bundle ships this way, as a free-standing
  root export in its own module: a static on a class cannot be dropped by a
  bundler, so a double there travels with every use of the class.
- The confinement is checked, not promised, by
  [the bundle-reachability suite](../conventions/bundle-reachability-suite.md)
  at `packages/github-actions/__test__/reachability.test.ts`.

What that test does **not** prove: it constrains the runtime *import*
graph of `src`, not the *resolver* graph. Every heavy edge here —
`markdown`, `npm`, and through `sbom` the Sigstore stack — is a declared
dependency of this package, so it is installed for every consumer and a
bundler's resolver still walks it; only a consumer that actually bundles
and tree-shakes sees the benefit. The composed runtime layer
(`Action.run`) deliberately excludes the cache, artifact and blob
services for the same reason: folding them in would put the blob transport
in the bundle of every action that merely sets an output. It does carry
the `effect/crypto` services: `ActionServices` includes `Digest.Digest`,
`Mac.Mac`, `SecureRandom.SecureRandom` and `Signature.Signature`, and
`ActionRuntime.layer` provides all four from `NodeCrypto` (`layerDigest`,
`layerMac`, `layerSecureRandom`, `layerSignature`) beside `NodeServices.layer`, which carries no crypto. A
hand-composed `S3BlobStore.layer` must provide `Digest.Digest` and `Mac.Mac`
itself.

## Module topology

Module-per-concept, no barrels; `src/index.ts` re-exports only. `internal/`
holds the request signer, the Twirp client, the results-backend reader,
the archive commands and the digests, and is import-restricted by the
reachability rule above. The blob envelope, cache-key derivation, the
secret declassification seam, the detached-process lifecycle and the
whole reporting suite each absorb a consumer-side hand-roll found in real
actions rather than a new invention.

Two properties of the source tree are pinned structurally rather than
followed by convention: `ActionEnvironment` is the only reader of ambient
process state ([invariant](../invariants/ambient-process-state-read-once.md)),
and `Secret.ts` is the only module that unwraps a `Redacted`
([invariant](../invariants/redacted-value-only-in-secret.md)). A new
default that must read `process.env` goes on the first test's allowlist
with its reason; a new reason to hold plaintext is a new `Secret` member.

## Errors

Typed errors per concept module, with foreign failures wrapped
structurally rather than stringified. Input failures surface as
`ConfigError` — not a bespoke error class — because inputs are
`Config`-backed, which gives a strictly better message naming the missing
key for one fewer error class.

`ActionOutputError`, `BlobEnvelopeError`, `CacheKeyError` and
`DetachedProcessError` are **per-reason tagged unions**, not one class
carrying a `reason` field. Every exported name survives as a union type
alias, so no signature changed when the shape moved. The collapsed
classes still split a `reason` literal when a consumer needs to recover from
one case alone. `OidcTokenError` is the
[same-tag union variant](../decisions/github-actions-per-reason-tagged-errors.md#the-same-tag-union-variant):
`OidcTokenRefusedError` (`refused`, with a required `status`) and
`OidcTokenFailedError` (the other five reasons) share the `_tag`
`"OidcTokenError"`, and the name is also a value whose `isTransient(error)`
tells a retryable failure (`unreachable`, or a 429 or 5xx refusal) from a
permanent one; `isTransientStatus(status)` is that status rule on its own
(429 or any 5xx, so 501 and never 408, unlike core's transient set).
`ToolInstallerError`'s `reason` includes `integrityMismatch` (a download
that hashed to something else, with `expected` and `actual`),
`integrityUnverifiable` (a `sha256` that is not 64 hex digits, or a download
that cannot be read back to hash) and `layoutUnexpected` (which carries the
`binary` and `subdirectory` that were looked for, or the `required` file
that was missing) and `placeFailed` (`place` could not put a copy of an entry
at its target, `subject` the target). Its reasons stay a subset of
`PackageManagerInstallerError`'s, `placeFailed` excepted because that
installer never calls `place`, which maps them reason for reason
([storage](../interfaces/actions-storage.md#tool-and-package-manager-installation)).
`PackageManagerInstallerError` adds `integrityMissing` and
`unsupportedPlatform`. It is the second [same-tag union](../decisions/github-actions-per-reason-tagged-errors.md#the-same-tag-union-variant):
`PackageManagerIntegrityError` (the three integrity reasons, with a required
`artifact`, `"package"` or `"native"`) and `PackageManagerInstallFailedError`
(every other reason, no `artifact`) share the `_tag`
`"PackageManagerInstallerError"`, and the name is a type plus a dispatching
constructor value with a `schema`, no longer a class. Both installers print an
error with a total, pure `show(error)`: one line, the `reason` and the
`subject` quoted so a line break, `::`, `##[` or invisible character in it is
spelled out, a url subject without its userinfo, query or fragment (a
`registry` option's url passes through the same redaction), the HTTP status of
a download failure and the expected and measured digests of an integrity
failure, and never the `stderr` an extraction tool wrote or the `cause`. The
line builder is `internal/showLine.ts`, shared with `Checkout.show`.
The installer's temporary files live under `RUNNER_TEMP` (else the OS temp
directory), a download is removed on every ending but a successful bare
`download`, and a cached binary must resolve inside its entry.
Every error channel
is audited for whether it can actually fire — a pure body wrapped in
`Effect.try` has a dead catch arm, and a channel that cannot fire forces
every caller to handle a case that does not exist.

## Shared vocabulary with `github`

Recorded per concept rather than defaulted: the repo coordinate,
installation tokens, bot identity and the API client are canonical in
[`github`](github.md) and consumed here. The GitHub and runner *contexts*
(run id, attempt, workflow, job, runner OS and temp directory) are
canonical here, since `github` has no use for them. The workflow-command
protocol is canonical here and duplicated nowhere. The check-run
*conclusion* literals are canonical in `github` and mirrored here
structurally — the one deliberate exception, pinned by a test against the
real union, because importing the API client to name a string would put
octokit on the graph of every module that reports progress.

## Observability

Named spans on every public fallible member of every service, uniformly —
partial coverage reads as signal to whoever is tracing. Annotations are
stable identifiers only (a cache or blob key, a tool and version, a pid,
an input or output name), never a value, a secret or a payload, since this
package handles tokens by definition and a span annotation is the easiest
place to leak one. The pure modules carry no spans. Spans are
`effected.github_actions.<Module>.<operation>` (the hyphen becomes an
underscore) and keys come from the `Attr` registry; `ActionLogger.annotated`'s
caller-supplied keys are a documented span-index exemption. The package
emits Effect logs and ships the `Logger` that renders them as workflow
commands; as a carrier it may log at any level, and it imports no exporter.
Child processes the package waits on (`ActionLogger.command`, and the
internal spawn helper behind `ActionCache`, `Artifact` and `ToolInstaller`) count in `effected.github_actions.spawn.count`
and `effected.github_actions.spawn.duration`, and a spawn of theirs that
produces no process counts as `spawn_failed` with no duration;
`DetachedProcess` and `PackageManagerInstaller` count nothing (see
[uncounted subprocess paths](../limitations/uncounted-subprocess-paths.md)).
The recording rule is [`@effected/telemetry`](telemetry.md)'s `observeSpawn` and
`observeExit`, over the instruments `src/internal/metrics.ts` declares.

The package's own HTTP clients (`ActionCache` and `Artifact` with the blob
transport behind them, `GitHubCacheBlobStore`, `S3BlobStore`, `ToolInstaller`
and `OidcTokenIssuer`) send through `internal/outbound.ts`'s
`outboundClient`: `@effected/http`'s `HttpMetrics.instrument` over
`HttpTracing.withoutPropagation`. Every attempt counts in
`effected.github_actions.http.requests` (by `http.request.method` and
`status_class`) and `effected.github_actions.http.duration`, timed until the
response headers arrive (a download streams to disk after the attempt), and
every retry the Twirp client, the blob transport and the tool download
perform counts in `effected.github_actions.http.retries`. No trace context
reaches any of those hosts; core's own client span still records, except
for the OIDC token request, whose response is the token: `OidcTokenIssuer`
turns tracing off around it, and its own span times the request.
`DetachedProcess.httpProbe` runs on the ambient client with propagation off
and is not counted: it polls the action's own child. The HTTP helpers live
in `internal/outbound.ts`, apart from `metrics.ts`, so a module that records
only spawns (`ActionLogger`, `ChildSpawn`) never reaches `@effected/http`.

No span exit here holds what a child printed, under the kit rule in
[observability standards](../conventions/observability-standards.md#data-safety).
`ToolInstallerError`, `ActionCacheError` and `ArtifactError` keep the tool's
output (`tar`, `unzip`, `zip` or PowerShell, stdout and stderr interleaved)
on `stderr` and never in `message`; each has `messageWithOutput()`, the
message then `:\n` and the last 2000 characters of `stderr`. An
`ActionCacheError` `archiveFailed` message renders its `detail`, which is
the kit's own sentence about the path resolution (no path matched, a `~` with
no home directory, an unusable pattern, an unreadable directory), never
`tar`'s text. The spans over a tool (`ToolInstaller.extractTar`,
`extractZip` and `provisionArchive`, `PackageManagerInstaller.install`,
`ActionCache.save` and `restore`, `Artifact.upload` and `download`) are
veiled with `veil` from [`@effected/telemetry`](telemetry.md): inside the span a withheld success value and a stand-in
error without `stderr` (`PackageManagerInstaller`'s with its `cause` passed
through the `ToolInstallerError` stand-in), swapped back outside so the
caller receives the real ones. `ActionLogger.command` writes the child's
lines through `Console` rather than Effect's logger, so none becomes a span
event ([step log](../interfaces/actions-step-log.md#commands-masking-and-tests)).
`Checkout` writes git's output tail, scrubbed and neutralized, beneath a
failed step's red line or a recovered failure's warning, also through
`Console`; an error that carries no output (`UnknownRefError` for a missing
ref) writes nothing beneath its line. Pinned by
`__test__/spawn.leak.test.ts` and `__test__/checkout/Checkout.leak.test.ts`.

Telemetry enters through `Action.run`'s `layer` option, which holds the
application's tracer and exporter. `Action.run` builds that layer's scope
itself, runs the program, writes the failure report (the `::error::` line
and the exit code) inside the scope, then closes the scope with the run's
real exit, so an exporter's flush sees every span and a finalizer that
branches on the exit sees a failure. A release that fails prints one
`::warning::` and leaves the exit code unchanged; telemetry must never fail
a run. A tracer the layer installs is handed no live value in the exit a
span ends with (`internal/spanResults.ts`, no opt-out): a success is empty,
and a failure holds each error's text in place of the error. It is a copy of
`kit`'s `TelemetryRedaction.withoutValues`, because this package takes no
edge to `kit`; the root `span-results-copies` test holds the two together. GitHub API clients (`GitHubToken.clientLayer`) send through the
runtime's `HttpClient`, which `ActionRuntime.layer` already provides;
`ClientLayerOptions` has no `fetch` option.

`ActionLogger` structures the log the runner shows, as the step log: `phase`
writes a plain bold heading, `step` holds a unit of work's detail behind a
quiet window and writes one result line (folded when it finishes inside the
window, live and unfolded past it, never folded on failure), and
`ActionLogger.command` runs a child process into the current step's detail,
collecting its output unless `collect: false` and failing typed with
`CommandOutputLimitError` when one collected stream outgrows what a string
can hold. A failure of the spawner says no more of the command than the
`$ …` line does (`internal/commandFailure.ts`): the error shows `display`
when it was given and the same command line otherwise, and its cause names
the program (or `display`) and the errno `code`, never an argument. The
mapping sits inside the spawn's scope, because a finalizer that dies there
turns the failure into a defect no outer handler sees. A logged line longer than 1 MiB is cut into pieces, each later one marked `↪` and a space,
never refused, so `collect: false` stays bounded by that line limit.
`group` remains the raw collapsible the runner allows one of at a time (a
nested call writes a `▸ <name>` header line, since a second `::group::` would
end the first), and `ActionLogger.recording()` is the test double that
records the log's structure. The rendering contract is
[the step log interface](../interfaces/actions-step-log.md). The
open-group count is the fiber-local keyed by
[`github-commands`](github-commands.md)' `WorkflowCommand.groupDepthKey`, not
a key of this package's own, so [`cli-kit`](cli-kit.md)'s `Render.context` built
inside a group sees it and `Doc.print`'s collapsible stays plain there.

Step debugging reaches the log level, not just the renderer. When the
runner sets `RUNNER_DEBUG=1`, `Action.run` lowers core's
`References.MinimumLogLevel` from its `Info` default to `Debug` for the
whole program, so `Effect.logDebug` from the action or any kit library
arrives as `::debug::` instead of being filtered before the `Logger` sees
it. It only ever lowers — a `layer` that already set `Trace` keeps it —
and `ActionRunOptions.stepDebugLogLevel: false` opts out.
`Action.layerStepDebug` is the provision itself as a layer, for a suite that
drives a program without `Action.run`. Before this,
every consuming action hand-wired the same few lines
([#853](https://github.com/spencerbeggs/effected/issues/853)); the four
cases (set, unset, opt-out, never-raise) are pinned in
`__test__/Action.test.ts`.

`Action.run` also owns cancellation. The first `SIGINT` or `SIGTERM`
interrupts the program, so its scopes close and its finalizers run before the
run layer is released, and the run exits `130` or `143`, keyed on the first
signal; an interruption alone is a plain log line, never `::error::`. A second
signal does not restart it, the listeners are removed on every path, and
`ActionRunOptions.interruptOnSignal: false` opts out. The report and the
release run masked, so only the layer build and the program are
interruptible, and the run layer's release, an exporter's flush included,
still runs on a cancelled job for as long as the runner's window allows.
`Action.run` holds no keep-alive and does not use
core's `runMain`; see
[the signal-handling decision](../decisions/action-run-signal-handling.md).
The contract is in [`actions-runtime`](../interfaces/actions-runtime.md),
pinned in process by `__test__/Action.signals.test.ts` and under real signals
by `__test__/Action.signals.int.test.ts`.

## Testing

`@effect/vitest`, `it.effect`, `assert.*` — never `expect` — tests live in
`__test__/`. No `./testing` subpath, and no behaviour-reimplementing
doubles. A double that must not ride into an action's bundle is a
free-standing root export in a module of its own, as `TestOidcRunner` is,
because a static on a class cannot be dropped by a bundler. Every service ships `makeTest(overrides?)` and
`layerTest(overrides?)`, with unstubbed members dying loudly and naming
themselves; four doubles carry an honest-default exception because dying
would make them useless (the cache double's `restore` answers a miss, the environment double seeds the standard
context variables, the logger double defaults to silent, the dry-run
double defaults to on). Real IO is used where the claim is about the
filesystem (`ToolInstaller` runs under `NodeServices.layer` against real
`tar`), HTTP is tested through `FetchHttpClient.Fetch` so request
construction, status mapping and body decoding all execute, and the two
network protocols get opt-in integration tests, skipped rather than green
without credentials. A test of a failed scoped cleanup under `memfs` faults
`makeTempDirectoryScoped` itself, because a `remove` fault never reaches its
release ([the gotcha](../gotchas/memfs-scoped-temp-release.md)).

The doubles worth knowing before writing a test:

- `ActionEnvironment.makeTest(overrides?, payload?)` / `layerTest` take
  the webhook payload as a **second argument** and serve it directly.
  `layerTest` hard-provides `FileSystem.layerNoop({})` and `make`
  captures the filesystem at construction, so seeding `GITHUB_EVENT_PATH`
  through `overrides` sends the read to a noop filesystem, which answers
  `NotFound` (`payload` then fails `malformed`, its detail starting `could not
  read`). The stub is kept and documented in the TSDoc rather than replaced by
  `@effected/memfs`: the payload read is the only file read
  `ActionEnvironment` makes and the stub never serves it, so a memfs edge
  would buy nothing, while code under test that reads any other path needs a
  `FileSystem` the suite provides itself; `undefined`
  means *not served*, so an unarranged payload still fails typed naming
  the variable. A failing read is injected through the variables, never by
  stubbing a member: `""` unsets a variable and an undecodable value makes it
  malformed, so `github`, the `pickGitHub` / `pickRunner` reads and `get` all
  fail alike with the real `ActionEnvironmentError`.
- `ActionManifest.runnerInputs(manifest, supplied?)` is the input
  baseline, not `ActionInput.layer({})`: the runner publishes every
  declared input (its default or `""`), so an empty record tests a state
  production never produces. Supplied names match by runner variable and
  an undeclared one passes through as an extra `INPUT_` variable (the
  runner warns and publishes it); it never throws.
  `ActionManifest.runnerInputsStrict(manifest, supplied)` is the same
  builder for a test, where an undeclared supplied name is a typo: a
  synchronous `Result` failing `ActionManifestUndeclaredInputsError` with
  the names, matched as `diff` matches them. Composite actions get no `INPUT_` environment
  from the runner. Decoding is lenient where published manifests are: a
  bare `default:` is `""`, `required` accepts `"true"`/`"false"`, and
  scalar defaults, docker `args` and `env` stringify any YAML scalar
  (`.inf`/`.nan` keep YAML's spelling). `ActionManifest.diff` checks the code's
  input and output names against `action.yml` in both directions, fed
  by `ActionInput.recording`, which wraps the real provider's lookup and
  journals every `INPUT_` read. The
  yaml engine (a regular dependency, pure and contract-free) is confined
  to `ActionManifest.ts`, pinned by the reachability suite;
  `ActionManifestInput` lives apart from it, in `ActionManifestInput.ts`.
- The runner-file doubles are a real in-memory volume from
  [`memfs`](memfs.md) (a devDependency). `ActionOutputs` and
  `ActionState` both append (`flag: "a"`), and the `Map` stubs they
  replaced were re-implementing append by concatenation — filesystem
  behaviour hand-modelled inside the test of something else. Build the
  pair eagerly (`makeHandle` + `Layer.succeed`, never the
  re-seeding `layer*` form, per memfs's isolation contract) so the
  assertions read the volume the run wrote to, and seed the runner-file
  directory, since a write needs its parent.
- `Checkout.makeTest(overrides?)` / `layerTest` die on an unstubbed member
  like every other double. A test of the live checkout against a failing
  remote passes `retry: Schedule.recurs(0)` so it fails at the first
  attempt instead of waiting out the delays. `Checkout.recording(answer?)` is the sibling for a
  program that composes a checkout: it returns `{ layer, checkouts(),
  cleanups() }`, journalling the options of each call, and answers each
  `checkout` with a supplied `CheckoutResult`, fails with a supplied error, or
  with no answer succeeds with a placeholder result (the options' repository,
  a commit of forty zeros, the options' path or `"."`). Nothing touches git or
  the filesystem. It is a sibling rather than a recording `layerTest` because
  the doubles here are override-and-die and a recorder is a different
  contract, as with `ActionOutputs.recording`.
- `OidcTokenIssuer.recording(claims)` answers like `layerFor` and
  journals every audience a call asked for — the double for asserting
  that `ActionsRegistryCredential.workload` forwarded the registry's
  audience verbatim.
- `OidcTokenIssuer.layerFor(claims)` answers a **real, decodable**
  unsigned JWT built from the same claims `claims()` reports, which is
  what makes the provenance path reachable under test. The claims are
  [`github`](github.md)'s `ActionsOidcClaims`, the one Actions claims
  class (see [one Actions OIDC claims class](../decisions/actions-oidc-claims.md)),
  and the token is read back through [`oidc`](oidc.md)'s
  `Oidc.decodeUnverified`, which replaced this package's private JWT
  segment codec.
- `TestOidcRunner.make(options?)` replaces the runner under the **live**
  `OidcTokenIssuer.layer` rather than the issuer: an `HttpClient` answering
  the token route with the runner's bearer check and audience default, the
  two token-request variables, and an `@effected/jwt/testing` `TestIssuer`
  made under `ActionsOidc.issuer`, whose `resolverLayer` verifies the token
  with `ActionsOidc.verify`. Its `handle(request)` is the same route as a
  web-standard handler, matched on path, for a real server when the action
  under test runs as a separate process, and `envFor(origin)` the
  variables for that server. `tokens()` answers what it minted, and
  `make({ presign })` signs the tokens up front so a `TestClock` test needs
  no `it.live`. See
  [actions-attestation](../interfaces/actions-attestation.md).
- `ToolInstaller.makeTest(overrides?, options?)` / `layerTest` take a
  seeded tool cache as the second argument (`{ cached: [{ tool, version,
  files? }] }`), and `find` and both `provision*` calls then answer from it
  under the live hit rule, so a test can model a hit without its binary. An
  entry's `directory` names where it is when a test made the directory
  itself, and `cachePath`, `find` and the `provision*` answers all name it for
  that tool and version, so no call points at the made directory and another
  elsewhere. `remove(tool, version)` evicts an entry the caller's own check
  found wrong. `installs` (the second argument's other key, a seeded entry's
  shape) says what an install leaves: a missed `provision*` call records it, or
  an empty file at each path the call checks (the binary and each `requires`
  path), so the next call is a hit, and a declared install lacking a checked
  file fails `layoutUnexpected`. A `verify` is modelled as the live layer
  models it, and `place` succeeds for an entry the model holds and fails
  `placeFailed` otherwise. `ToolInstaller.recording(overrides?, options?)`
  is the same model with every `place` call recorded in `calls()` (entry,
  target and `exit`, refused and override-answered calls included, no model
  check) and each successful `place` of a model entry in `placements()`.
  `provisionFile` and `provisionArchive` overrides are plain non-generic
  functions handed the options without `verify`, named
  `ToolInstallerTestProvisionFile` and `ToolInstallerTestProvisionArchive`;
  the double runs `verify` over their answer and, on a failing hit, evicts and
  calls them again with `reinstall: true` (a `PackageManagerInstaller`
  `install` override, `PackageManagerInstallerTestInstall`, is likewise handed
  no `verify`). Each `ToolInstaller` double also takes a
  `Partial<ToolInstallerShape>` by a second signature, so service-typed
  members go through as they are, handed no `verify` either, with `verify`
  run once by the double; one object mixing the two spellings matches
  neither. A process killed between `place`'s two renames leaves no target and
  the old copy under a `.place-` name, which the next successful `place`
  sweeps. `ToolInstaller.layerTestOnDisk(overrides, { root })` writes the
  seeded entries' `files` (a list of paths, or each path mapped to its
  contents) under a required `root`, for a test that runs the binary it was
  handed; it also writes what an install leaves and copies on `place` as the
  live layer does.
- `PackageManagerInstaller.makeTest(overrides?, options?)` / `layerTest`
  take `{ cached?, runnerOs?, arch?, root? }`; a `cached` entry is
  `{ name, version, files?, verified?: { package?, native? } }`, `verified`
  standing for the entry's integrity record. Seeded entries run the live
  hit check and answer a `CachedPackageManager`; anything the live layer
  would reinstall goes to the `install` override, dying with its name when
  there is none, unless `installs` (a seeded entry's shape, keyed by manager
  and version) declares what an install leaves, which the model then records.
  The seeded entries exist only as judged paths. For a test that
  runs what it was handed, `PackageManagerInstaller.layerTestOnDisk(overrides,
  { root, … })` writes every seeded entry's `files` (mode `0o755`) under a
  **required** `root`, so the double never writes into the runner's own tool
  cache, and writes the `.bin` shims the live cache-hit path writes; it needs
  `FileSystem` and `Path`.
- `ActionCache.makeTest(overrides?)` / `layerTest` answer an unstubbed
  `restore` as a miss and still die on an unstubbed `save`: a cold cache is
  what the live service answers most often and a caller must already handle
  it, where an unstubbed write would report a save that did not happen.
  `save` takes `restoreKeys` as `restore` does, for the lookup it makes before
  it packs ([decision](../decisions/cache-save-looks-up-before-packing.md)).
- `TestActionCacheService.make` is the other end of the cache: an in-memory
  Actions cache service (the Twirp RPCs and the signed blob urls) for a test of
  the **live** `ActionCache.layer`. `env`, `envAt(ref)` and `envFor(origin, ref?)` give the two
  variables the runner publishes (`ACTIONS_RESULTS_URL`, `ACTIONS_RUNTIME_TOKEN`),
  the token scoped to a ref (the default branch for `env`), so entries are
  scoped by ref as on the real service,
  `httpClient` serves them in process, `handle(request)` is the same service as
  a web-standard handler for an action's bundle running as a separate process,
  `entries()` and `calls()` journal what it holds and was asked, and
  `missNextLookups(count)`, which only a lookup that would have hit spends, models another job saving the key between a restore
  and a save (`1`), or still writing it at the save's own lookup (`2`). That holds
  with one entry for the key; with one under each version a restore's second lookup
  spends a forced miss too, so a test calls it again before the save. Like `TestOidcRunner` it is a free-standing root export in a
  module of its own, and the reachability suite pins that no other module
  reaches it.
- `BlobStore.layerMemory` runs the real envelope framing, so a round trip
  through it proves metadata survives storage rather than asserting the
  double.

Disciplines the suite holds itself to: a concurrency test over
`withEnv` needs **two** latches minimum, because a single-latch
interleaving passed against a deliberately wrong save/restore (nested
overrides are LIFO-correct by accident) — the order must force one fiber
to read while the other's override is applied and unrestored; a spy on a
process global is released with `acquireUseRelease`, never
`try`/`finally` inside `Effect.gen`, since a failing assertion leaves
through the error channel and leaks the spy into the next test; the pid
guard, the envelope magic, the `INPUT_` mangling, the `withEnv` scoping,
the hex-vs-binary digest and the tool-cache swap all carry recorded,
discriminating mutants; an effect driven through the virtual clock by
`__test__/results.ts`'s `settle` does **no real I/O**, because its
adjustments run back to back: a real disk call still in flight sees them
all land, the attempt's timeout fires and waits on the uninterruptible
call, and the retry's sleep is registered after the last adjustment — a
hang to the vitest timeout, which `ToolInstaller.download`'s temp
directory caused on a slow CI disk until that case moved onto `memfs`.
`settle` now dies naming the cause instead of hanging. Two structural suites — the ambient-read
allowlist and the `Redacted.value` scan — are described under module
topology; the reachability suite additionally asserts exact edge sets
for the light modules (`CheckState.ts` reaches `effect` alone and in
particular not `github`, `ManagedDocument.ts` and `CheckDocument.ts` reach
`templates`, `telemetry` and `effect` only, `ChildEnv.ts` reaches nothing,
`ChildSpawn.ts` reaches `effect` and `telemetry` (and `ChildEnv.ts` inside the
package), `Action.ts` reaches `@effect/platform-node`, `telemetry`, `effect`
and `effect/http`).

## The class of feedback this package absorbs

What adoption against real actions asks for is almost never a missing
service — it is a projection a consumer had to write between two things
the kit already owned and got wrong in a way that typechecked (a
many-field claim rename, GFM escaping, a step-summary shape, a table's
columns respelled per call site). That is why the reporting suite's
formatters are type-required rather than defaulted: the defect these
modules delete is never "no API for it", it is "the obvious spelling is
silently wrong". `optionalDependencies` is rejected for the heavy
dependencies and stays rejected — all of them are hard static imports
that throw at module load rather than degrade, and several sit on the
common reporting path.

## Deliberately not here

- The `./testing` subpath and every behaviour-reimplementing double.
- A command runner — superseded by [`commands`](commands.md), which this
  package consumes.
- A glob engine — the kit owns [`glob`](glob.md); only file hashing lands
  here, and conditionally.
- A config-file loader — that dissolves into
  [`config-file`](config-file.md); the environment service is what stays.
- SBOM assembly and signing — [`sbom`](sbom.md)'s, with only the seam
  adapters here (see
  [`actions-attestation`](../interfaces/actions-attestation.md)).
- Workspace discovery, package-manager adapters and changeset analysis —
  the kit already owns all three.

See also [the github-split glossary entry](../glossary/github-split.md)
and [the GitHub Action canon convention](../conventions/github-action-canon.md).
