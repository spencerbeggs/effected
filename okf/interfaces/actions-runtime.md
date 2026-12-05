---
type: Interface
title: actions-runtime
description: The runner runtime a GitHub Action composes through Action.run — environment, config-backed inputs, logging, outputs/state, secrets and the App-token bridge.
status: stable
x-okfit-kind: runtime
resource: ../../packages/github-actions/src/Action.ts
tags:
  - architecture
  - security
generated:
  by: "okfit/claude-code"
  at: 2026-12-04T22:19:25Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:31.377Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-21T00:44:55Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
x-okfit-integrity:
  generated:
    body: 1a053eecacff32ad
  verified:
    by: human:spencer
    at: 2026-11-25T21:38:57Z
    content: 1272962c2a78e8de
---

# actions-runtime

## Contract

`Action.run(program, options?)` (`packages/github-actions/src/Action.ts`) is
the entry point every action calls: it provides the runtime layer, renders
a failure, sets the exit code and never rejects. The runtime layer provides
the environment, the logger (plus the workflow-command `Logger`), outputs,
state, the platform services and an HTTP client, and deliberately excludes
the cache, artifact and blob services — see
[bundle reachability](../modules/github-actions.md#bundle-reachability).

The layer option a caller passes is **not** self-contained: it is typed so
it may require anything the runtime already provides (the platform, the
HTTP client, every runner service), which lets a consumer's own
requirements travel upward instead of being sub-provided redundantly. The
composition inside is `provideMerge`, not a flat merge, because state
needs outputs (it masks before it persists) and outputs needs the
environment.

The layer option is also where an action's telemetry enters (a tracer and
an exporter whose finalizer flushes it). `Action.run` builds the layer in a
scope it holds itself rather than through `Effect.provide`: the program
runs, the failure report (the `::error::` line and the exit code) is
written inside that scope, and the scope closes last, handed the run's real
exit, before the returned promise resolves. So the flush sees every span,
and a finalizer that branches on the exit sees a failure. A finalizer that
fails is reported as one `::warning::` line and leaves the exit code
unchanged. A layer that adds a `Logger` must merge with the existing
loggers, and the trace level is set in the same layer with core's
`Tracer.MinimumTraceLevel`; `Action.run` leaves it alone.

Failure rendering is one error line carrying tag and message, plus the
exit code, with the full pretty-printed cause behind the runner's own
debug switch — never a JS stack spliced into the visible error, since in a
bundled action it points at one line of the bundle. `Action.run` does not
wrap the program in a log buffer: an unhandled defect inside such a buffer
would swallow the whole transcript.

### `ActionEnvironment`

The webhook payload's `R` carries no `FileSystem` requirement: the layer
resolves it once at construction. A scoped environment override never
touches the process environment — it seeds an immutable map once at
construction, held in a `Context.Reference` (v4's replacement for a v3
`FiberRef`), so an override is fiber-scoped and two fibers overriding the
same variable concurrently never see each other's values. The trade-off is
explicit: a variable exported mid-run, or set by a child process, is not
observed by an already-seeded reader — the correct trade, since an
action's environment is fixed at start by GitHub's own model. That the
layer is the package's **only** reader of ambient process state is pinned
by [an invariant](../invariants/ambient-process-state-read-once.md).

`GitHubContext.headRef` is an `Option<string>`, not a string: outside a
pull request the runner does not merely omit `GITHUB_HEAD_REF`, it may
write the **empty string**, and both spellings of absence decode to
`None` — the trap lives in the type, not in a call-site check. The
derived `branch` accessor owns the universal fallback (`headRef` when
present, else `refName`), so no consumer hand-rolls the chain. The
encoded form is `string | null` (`Schema.OptionFromNullOr`), so an
encoded context stays plain JSON.

### `ActionInput`

Inputs are read through a `ConfigProvider` that owns the `INPUT_` name
mangling — never through the process environment directly, which closes a
production bug where a consumer read `INPUT_SBOM_CONFIG` and silently got
nothing because the runner uppercases the name and replaces **spaces**
with underscores while leaving dashes alone.

Beyond the toolkit-faithful accessors: a **list** accessor absorbing JSON
arrays, bullet lists and comma-separated values in one implementation, and
a **key-value pairs** accessor whose key is validated unconditionally (an
empty key like `=value` is rejected, because the damage lands far from the
typo) while its value is accepted empty by default (`requireValue` opts
into rejecting it). Every rejection names the offending line.

Absence is one rule across every accessor: a missing input and an input
set to empty are both *missing data*, because the runner writes an empty
string for an input the workflow omitted. An input whose contract is
"empty disables it" needs the option form, not a default, because empty
is classified missing *before* a default is consulted — deleting a
manifest default silently flips every unsupplied run onto the disabled
branch rather than restoring a fallback.

`Action.run` installs an input-aware `ConfigProvider` by default, so a
program that bypasses the typed accessors degrades to the right answer
rather than to the default. It resolves a flat, single string-segment path
first through the `INPUT_` derivation, then through the ambient provider
unchanged; nested and numeric paths pass through untouched. A
caller-supplied provider in the layer option wins by normal last-wins
precedence. Never compose a bare environment provider beneath the input
accessors — it uppercases the config path and the read silently falls
back to its default.

The no-spelled-variable rule extends to tests. `ActionInput.provider` and
`layer` dual-accept **input-name keys** (`with:`-block style,
`{ "biome-version": "…" }`) and mangle them internally, an explicit
`INPUT_`-spelled entry winning on collision; `ActionInput.variable(name)`
exports the derivation for the rare test that must spell the variable —
a hand-written `INPUT_BIOME_VERSION` reads as absent on a real runner.

### Logging and the workflow-command protocol

`WorkflowCommand` is pure: it renders the wire protocol with the required
escaping and nothing else. It lives in the pure
[`@effected/github-commands`](../modules/github-commands.md), which this
package takes as a regular dependency and re-exports it from, so existing imports
keep working; the grammar left so a package that is not an Actions runtime can
use it without the integrated tier. `ActionLogger` owns groups, phases, the step
renderer (see [the step log](actions-step-log.md)) and annotations, and ships the `Logger` that maps every kit
package's `Effect.log*` calls onto workflow commands — the mapping belongs to
one `Logger` at the edge, not to each library. `group` is nesting-aware,
because the runner cannot nest groups: a fiber-scoped depth lets only the
outermost call write `::group::`/`::endgroup::`, and a nested call degrades
to a neutralized `▸ <name>` header line inside the open group.

The same logger neutralizes the plain text it writes (`CommandNeutralizer`):
the runner reads every line of stdout, so an `Info` message carrying `::` at the
start of a line, or `##[` anywhere, would be a command. The levels that render AS
a command escape their data instead, every held or live step line and the
step result lines are neutralized, and the deliberate commands (`group`,
`notice`, `setFailed`, `setSecret`) are not routed through it.

A silent layer is a named constant, not a no-arg factory (which would mint
a fresh layer per call and defeat memoization). The step log is opt-in per
unit of work: a step holds its detail and writes it on every exit path
including a defect or interruption, and a failure is never folded away. The
failure result line is a plain `Console` line, deliberately not a second
`::error::` beside the one `Action.run` renders. Step debugging makes every
step's window zero, and reaches the log level too: under `RUNNER_DEBUG=1`,
`Action.run` lowers `References.MinimumLogLevel` from core's `Info` default to
`Debug` (never raising a lower one) so `Effect.logDebug` renders as
`::debug::`; `{ stepDebugLogLevel: false }` opts out. Log annotations use a readable property
vocabulary set through a combinator, never a spelled-out wire key.

### Checkout

`Checkout` is the runner-side checkout service: `checkout` in the main entry,
`cleanup` in the post entry for a `"job"`-lifetime credential, and
`fromInputs` / `inputs` / `writeOutputs` for the stock input and output
surface. It sits beside `ActionCache` and `Artifact` as an opt-in module: it
requires `Git` (provide `Git.layer` as the extra layer) and a `Scope`, and its
log is one phase with a step per piece of work. The contract and the three
credential lifetimes are in [`github-actions`](../modules/github-actions.md).

### Outputs and state

Reporting a failure emits the annotation but does not set the exit code —
that belongs to `Action.run`, so a recovered failure is not doomed by a
side effect it cannot undo. Runner-file delimiters are derived, never
random, so a value containing the delimiter cannot terminate its block
early. `ActionOutputError` and `DetachedProcessError` are per-reason
tagged unions (see [errors](../modules/github-actions.md#errors)). State
round-trips through the real runner file in tests, in a temp directory.

`ActionState.save` proves the round trip at save time: the encoded form
must survive `JSON.stringify`/`parse` and re-decode, and a value that
does not fails typed as `notPlainJson`, naming the key, instead of
leaving a `malformed` mystery for a later phase to hit. In practice that
means a schema's encoded side is plain JSON — `Schema.OptionFromNullOr`,
never `Schema.Option`.

### Secrets: the declassification seam

`Redacted` cannot survive serialization by design, so declassification is
made explicit, auditable and hard to do quietly: one module,
`Secret.ts`, is the only place `Redacted.value` appears in `src/` — a
structural test asserts it, see
[the invariant](../invariants/redacted-value-only-in-secret.md) — and it
masks through the runner's own secret command before returning
plaintext. A new reason to hold plaintext is a new `Secret` member, never
an exception to the scan. State persistence gets the same
treatment: the save-a-secret path masks then persists, because the
runner's state file is plaintext by GitHub's protocol. A detached worker
inverts the ordering rather than the invariant: it composes
`ActionOutputs.layerDetached` (the mask a documented no-op, since a
detached worker's stdout is a log file no runner parses) and the parent
masks **before** the spawn via `Secret.forChildEnv`.

### The App-token bridge

Five phase-oriented statics over [`github`](../modules/github.md)'s App
service: provision a token in `pre`, build a client layer from the
persisted token in `main` (`GitHubToken.clientLayer`, which requires the
`HttpClient` the runtime layer provides; its `ClientLayerOptions` add
`retry`, `baseUrl` and `userAgent` to the read options, and no `fetch`), read it, project a bot identity, dispose in
`post`. Failed provisioning revokes (an `acquireUseRelease` whose release
arm revokes on any failure), so a retried failing `pre` does not leave
unreferenced write tokens behind. The token is masked before it is
persisted, through the seam, so the ordering is structural. Reading an
expired token fails typed, naming the expiry, rather than silently
starting to answer 401 — the App's private key never reaches the
persisted state, because that would trade a one-hour token for a
permanent one. A phase that can outlive the hour calls `provision`
itself. `dispose` skips revoking an already-expired token: GitHub has
stopped accepting it, so the request could only turn a successful run
into a failed one on the way out. The member-usage table in the module's
TSDoc is executable — one test supplies exactly the documented members
of the App service and passes, another supplies one fewer and dies.

### Detached processes and the bare-pid guard

`DetachedProcess.reap` takes a plain `number` and guards it: signalling
pid `0` hits the entire process group and `-1` hits every process the
user owns, so a pid round-tripped through the runner's plaintext state
file that decodes to `0` would, unguarded, kill the runner. Reaping
refuses any non-positive pid as a typed failure on the way in **and** the
way out of state. The fd-level detached spawn and `process.kill` are both
sanctioned `node:` imports here because core cannot route a detached
child's stdio to a file descriptor. The pid guard is deliberately a
runtime check on a plain `number` rather than a brand: the value arrives
as text from another process, so the type system stopped applying the
moment it crossed that boundary. `ProcessId`, the schema that refuses the
bad value on the way out of `ActionState`, decodes to **core's** brand —
the subprocess vocabulary is core's, and this package only supplies the
validating constructor `Brand.nominal` is not.

`ChildEnv` is the pure value-builder for core's spawn options — zero
imports, an exact-empty-edge-set assertion in the reachability suite —
and its `base` and `platform` are **required** arguments, so it reads
nothing ambient. `prependPath(dirs, { base, platform })` answers
`{ env, extendEnv: true }` as **one value**, because a bare `env` silently
replaces the child's whole environment. It writes through the inherited
`PATH` key's own casing (Windows spells it `Path`, and emitting `PATH`
beside it leaves the winner to a Node-internal case-insensitive dedupe),
uses the platform's delimiter, and adds no empty trailing entry for an
absent inherited value. `needsShell(platform)` is the win32 rule for
`.cmd` shims since CVE-2024-27980. Two compositions: a spawner call
spreads the whole pair; `DetachedProcess.spawn` merges over the parent
itself and takes `.env` alone.

## Stability

This is the runner-shaped half every action always pays for, so it stays
light: the cache, artifact, blob, reporting and attestation surfaces are
opt-in layers a consumer composes on top (see
[actions-storage](actions-storage.md), [actions-reporting](actions-reporting.md)
and [actions-attestation](actions-attestation.md)). `ActionInput`,
`ActionOutputs`, `ActionState`, `ActionEnvironment`, `ActionLogger`,
`WorkflowCommand`, `Secret`, `DetachedProcess`, `ChildEnv` and `GitHubToken`
are the stable surface; `internal/` is not part of the contract.
