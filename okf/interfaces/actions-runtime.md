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
  at: 2027-01-01T23:03:58Z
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
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-10T07:17:29Z
  - by: human:spencer
    at: 2026-12-10T08:10:27Z
  - by: human:spencer
    at: 2026-12-10T15:37:14Z
  - by: human:spencer
    at: 2027-01-02T01:24:01Z
x-okfit-integrity:
  generated:
    body: 7747eaf17002ec40
  verified:
    by: human:spencer
    at: 2027-01-02T01:24:01Z
    content: 99e3849e05ba6b68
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

Cancellation runs the program's cleanup. While the program runs,
`Action.run` holds a listener for `SIGINT` and `SIGTERM`, and the first one
interrupts the program: every scope it opened closes, so a child spawned
through core's `ChildProcessSpawner` is terminated and a finalizer runs, and
then the run layer is released. The run leaves `130` (`SIGINT`) or `143`
(`SIGTERM`) in `process.exitCode`, keyed on the first signal received, and the
process exits by itself rather than dying of the signal. An interruption and
nothing else is one plain log line, not an `::error::` annotation, since the
runner reports the cancellation itself; a signalled run that also failed for
another reason keeps its `::error::` line and still takes the signal's code. A
later signal does not restart or abandon the interruption. A signal inside an
uninterruptible region takes effect when the region ends, and one that arrives
after the program succeeded, during the layer's release, leaves the success
alone. Both listeners are removed when the run ends, on every path.
`{ interruptOnSignal: false }` installs none and leaves both signals to
Node's default, which ends the process with no finalizer run. `pre`, `main`
and `post` entries behave alike: `Action.run` cannot tell which it is running.
The runner sends `SIGINT`, then `SIGTERM` about 7.5 seconds later, then kills
the process tree about 2.5 seconds after that, so a finalizer has that window
and no more.

`Action.run` holds nothing open. A program that waits on nothing (an
`Effect.never`, a `Deferred` no fiber completes) leaves Node an empty event
loop, and an entry that awaits `Action.run` exits `13` at once. Why the
signals are handled here and not through core's `runMain` is
[its own decision](../decisions/action-run-signal-handling.md).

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

Beside `get`, `getOptional` and the context accessors, `all` answers every
variable verbatim, empty values included, as a child process would inherit
it: the seeded snapshot with any enclosing `withEnv` overrides merged over it.
It is the base for a child environment built by removal
(`ChildEnv.withhold`, below).

`github` and `runner` read every variable their context has, and fail for
the first one absent or malformed. A caller that needs one or a few context
values reads them with `pickGitHub(...keys)` or `pickRunner(...keys)`, which
read only the named fields' variables, decode each as the full context does,
and fail only for a variable a named field needs; at least one key is
required, so a pick can never be typed as the whole context. The test double
fails a read the same way the live layer does: an override of `""` unsets a
variable and a value the context cannot decode makes it malformed, so every
member that reads the variable fails alike with the real
`ActionEnvironmentError`. A stubbed `github` member would leave `get` and the
picks answering from the variables, so the double offers no member stubs.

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

`ActionInput.trimmed` widens absence by one case for an input whose
surrounding whitespace is never meaningful: it trims with
`String.prototype.trim`, the stock toolkit `getInput`'s default trim, and a
whitespace-only value is *missing data* like an empty one, so a default or
the option form falls back from it. It resolves that value as absent rather
than failing, because a failure raised from a mapping is a hard failure no
default swallows, and core names no public constructor for absence; the
reader reaches it through the documented rule that a schema read with
nothing of its shape at the path is absent. The checkout's input reader
reads every trimmed input through it. `ActionInput.trimmedRedacted` is
the same rule for a secret: the value is trimmed before it is wrapped in
`Redacted`, so nothing unwraps a secret to trim it, and a whitespace-only
token is unsupplied.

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
package takes as a regular dependency and re-exports it from, with
`CommandNeutralizer` beside it, so existing imports keep working; the grammar left so a package that is not an Actions runtime can
use it without that package. `ActionLogger` owns groups, phases, the step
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

An entry's cause is written after its message, as `message: reason`, at every
level, in a step's detail and in `ActionLogger.recording()`'s, and it joins the
message before the escaping or neutralizing, so an error's text cannot be a
command. The kit puts a failure in the cause slot of a log call (see the
[observability standards](../conventions/observability-standards.md)), so a
logger that dropped the cause would drop why. The reason carries no stack
trace, and an empty or interrupt-only cause adds nothing. There is no option to
turn it off: `ActionLogger.logger` and `layerLogger` are constants that take
none. `internal/causeReason.ts` repeats the reading of `@effected/kit`'s
`ErrorText.of`, because this package takes no edge to `kit`, and the root
`log-cause-copies` test holds it to [`cli-kit`](../modules/cli-kit.md)'s
`CliLogger` line for line.

A silent layer is a named constant, not a no-arg factory (which would mint
a fresh layer per call and defeat memoization). The step log is opt-in per
unit of work: a step holds its detail and writes it on every exit path
including a defect or interruption, and a failure is never folded away. The
failure result line is a plain `Console` line, deliberately not a second
`::error::` beside the one `Action.run` renders. Step debugging makes every
step's window zero, and reaches the log level too: under `RUNNER_DEBUG=1`,
`Action.run` lowers `References.MinimumLogLevel` from core's `Info` default to
`Debug` (never raising a lower one) so `Effect.logDebug` renders as
`::debug::`; `{ stepDebugLogLevel: false }` opts out. `Action.layerStepDebug`
is that very provision as a layer (`References.MinimumLogLevel` at `Debug`,
nothing else, and it does not read `RUNNER_DEBUG`), so a test that drives a
program directly runs it as under step debugging with the kit's own wiring.
Log annotations use a readable property
vocabulary set through a combinator, never a spelled-out wire key.

### Checkout

`Checkout` is the runner-side checkout service: its `checkout` member in the
main entry (requiring only a `Scope`), its `cleanup` member in the post entry
for a `"job"`-lifetime credential (no error, no requirements), and the statics
`fromInputs` / `inputs` / `writeOutputs` for the stock input and output
surface. It sits beside `ActionCache` and `Artifact` as an opt-in module, but
not inside `ActionRuntime.layer`: `Checkout.layer` requires `Git`, so an action
passes `Checkout.layer.pipe(Layer.provide(Git.layer))` as the extra layer
(`Layer.provideMerge` when the program also uses `Git`). Its log is one phase
with a step per piece of work. `Checkout.show(error)` prints any member of
its error channel as one neutralized line, safe to write to the log
yourself; in a job summary it is still live Markdown and goes in
`GitHubMarkdown.code` or `GitHubMarkdown.text`.
`Checkout.layerTest` and `Checkout.recording` are its doubles, and
`retry: Schedule.recurs(0)` in its options makes a failing remote fail at
the first attempt in a test. The contract and the three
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

The detached worker is one of two cases where a mask leaks. A mask can
only travel as a stdout command, so the `::add-mask::` line spells the
secret, and it protects only while the runner parses the step's stdout. An
action that lets other processes write to its own stdout cannot promise
that: a child that prints `::stop-commands::<token>` and exits without
resuming stops the parsing for the rest of the step, and every later mask
line prints its secret in clear. The OIDC issuer masks every token it
mints, so each mint after the stop is a fresh leak, and
`OidcTokenIssuer.layerUnmasked` issues without the line (see
[attestation](actions-attestation.md)); the action's own `ActionOutputs`
keeps masking. `Action.run`'s and `ActionLogger.command`'s TSDoc point there
too. A child run through `ActionLogger.command` is not such a process: its
output is piped and every line neutralized, so it cannot stop the parsing. Every other masking site still writes its line, among them
`ActionsRegistryCredential.workload`, which masks the token it is handed
whichever issuer minted it.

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
way out of state. `process.kill` is sanctioned here because core signals only
a process it holds a handle to. The detached spawn goes through core's Node
spawner, with the log file's descriptor as the child's stdout and stderr. A
failed start names the program and the platform's error code, and none of the
child's arguments. The pid guard is deliberately a
runtime check on a plain `number` rather than a brand: the value arrives
as text from another process, so the type system stopped applying the
moment it crossed that boundary. `ProcessId`, the schema that refuses the
bad value on the way out of `ActionState`, decodes to **core's** brand —
the subprocess vocabulary is core's, and this package only supplies the
validating constructor `Brand.nominal` is not.

`ChildEnv` is the pure value-builder for core's spawn options — zero
imports, an exact-empty-edge-set assertion in the reachability suite —
and its `base` and `platform` are **required** arguments, so it reads
nothing ambient. `pathKeyOf(base, platform)` answers the key a child on
`platform` reads its `PATH` from: on `win32`, the first key of `base` that
matches in any casing, spelled as `base` spells it (`PATH` when none does); on
every other platform exactly `PATH`, because a POSIX child reads only that
name and a `Path` in `base` is a different variable. `prependPath(dirs, { base, platform })` answers
`{ env, extendEnv: true }` as **one value**, because a bare `env` silently
replaces the child's whole environment. On `win32` it writes through the inherited
`PATH` key's own casing (Windows spells it `Path`, and emitting `PATH`
beside it leaves the winner to a Node-internal case-insensitive dedupe); elsewhere it writes `PATH` exactly,
uses the platform's delimiter, and adds no empty trailing entry for an
absent inherited value. `needsShell(platform)` is the win32 rule for
`.cmd` shims since CVE-2024-27980. Two compositions: a spawner call
spreads the whole pair; `DetachedProcess.spawn` merges over the parent
itself and takes `.env` alone.

`withhold(base, { names?, prefixes?, platform, set?, prependBasePath?, prependPath? })` builds a child's environment
by removal and answers `{ env, extendEnv: false }` as one value: `env` is the
child's whole environment, with the withheld variables absent rather than
blanked. Overriding one to `""` under `extendEnv: true` leaves the name set
(`[ -v NAME ]` still finds it) and cannot reach a name the caller does not
know in advance, such as an undeclared `INPUT_` variable. Names and prefixes
match exactly, except on `win32`, where casing is ignored because the
environment block there is case-insensitive. Other variables are carried
verbatim under their own spelling, and an `undefined` value is dropped. In an
action `base` is `ActionEnvironment`'s `all`, so `ChildEnv` stays pure and
imports nothing. `ChildEnv.actionPrivate` is the ready-made set of what the
runner sets for an action's own process: `ACTIONS_RUNTIME_TOKEN`,
`ACTIONS_RUNTIME_URL`, `ACTIONS_CACHE_URL`, `ACTIONS_RESULTS_URL`,
`ACTIONS_ID_TOKEN_REQUEST_TOKEN`, `ACTIONS_ID_TOKEN_REQUEST_URL` and the
prefixes `INPUT_` and `STATE_`. Workflow-supplied secrets (`env:`) are
deliberately not on it: a workflow's grant is its own, and a caller withholds
one by adding its name.

`set` adds variables to the same answer, so the pair is never rebuilt by hand
with its `extendEnv: false` dropped. Its entries are applied in order, after
the removal:

- A string value sets the variable, replacing any kept value. It may name a
  withheld variable: an entry in `set` is the caller's explicit grant, so it
  reaches the child even when `names` or `prefixes` match it.
- An `undefined` value removes the variable; a name that is not present stays
  absent.
- On `win32` a name matches whatever its casing. The entry is written under
  the spelling the environment already holds, in that variable's place, and
  every other spelling of the name is dropped, so the child never receives
  two variables that differ only in case: setting `PATH` over an inherited
  `Path` writes `Path`. A name the environment does not hold is written as
  given. Elsewhere names match exactly, so `path` and `PATH` are two
  variables.

`Secret.forChildEnv`'s answer fits `set`.

`prependPath` prepends directories to the child's `PATH`, in order, applied
last: after the removal and after `set`, to whatever `PATH` the child would
otherwise get, by `ChildEnv.prependPath`'s rules (the platform's delimiter,
no empty trailing entry, and on `win32` the spelling the environment already
holds). A `PATH` in `set` is the value prepended to; no `PATH` (absent,
withheld, or removed by `set: { PATH: undefined }`) gives the directories
alone; an empty list changes nothing. It is what
`set: ChildEnv.prependPath(dirs, { base, platform }).env` would give.
`prependBasePath` follows the same rules at the other end of the order: it
prepends to the `PATH` the removal left, before `set`, so a `PATH` in `set`
replaces it whole. It is for a default `PATH` that a caller's own `PATH`
overrides outright. The order is the removal, `prependBasePath`, `set`, then
`prependPath`.
`ChildEnv.prependPath(...).env` is the `PATH` entry alone, so passed to
`withhold` as `base` it gives a one-variable child.

`ChildEnv.runnerFiles` is the second ready-made list, of names only: the
seven variables naming the runner's per-step command files, `GITHUB_OUTPUT`,
`GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`,
`GITHUB_ARTIFACTS` and `GITHUB_ARTIFACTS_LIST`. A process that holds one can
write into the step's outputs, environment, `PATH`, saved state, job summary
or declared artifacts. It is kept apart from `actionPrivate` because a child
is often meant to write them (a tool that sets its own outputs, a script that
appends to the job summary): a caller withholds them by adding
`...ChildEnv.runnerFiles` to `names`, or replaces them through `set` with
files the action reads itself. `ChildEnv.actionAndStepPrivate` is the two
together (`actionPrivate`'s names and prefixes plus `runnerFiles`), for a
child that should reach none of it: every program the package starts for its
own work (the archivers, the ambient `npm --version` probe, the checkout's
`icacls`) runs under `ChildEnv.withhold(env, ChildEnv.actionAndStepPrivate)`.
The checkout's `git` is the exception: it gets the whole environment.

`ChildSpawn` is the second pure builder, over `ChildEnv`: core `ChildProcess`
command options with an action's defaults, and throwaway runner files. It
reaches `effect` alone (and `ChildEnv` inside the package), while `ChildEnv.ts`
itself still imports nothing. `ChildSpawn.options({ base, platform, withhold?,
set?, share?, prependBasePath?, prependPath?, cwd?, killGrace? })` answers a whole options value for
`ChildProcess.make`: the environment is `ChildEnv.withhold` over `base`
(withholding `actionAndStepPrivate` unless `withhold` says otherwise, which
replaces the default whole), `extendEnv: false`, `stdin: "ignore"` (an action
has no terminal to hand a child), `stdout` and `stderr` `"inherit"` into the
step's log, and `forceKillAfter` (`killGrace`, `ChildSpawn.defaultKillGrace`
of five seconds by default, because a closing scope otherwise waits on a group
that ignores `SIGTERM` with no limit). `detached` is left unset, so the Node
spawner gives a POSIX child its own process group, and no `shell` is set: add
it where `needsShell` says so. Under `@effected/commands`' `Run` the same grace
goes in as `Run.Options.killGrace`, which bounds the run's timeout on the
Effect `Clock` and, because the run copies it onto a command with no
`forceKillAfter`, an interruption from outside the run too; the command's own
`forceKillAfter` is what the spawner's release uses. A child given the default
holds no path to the step's outputs, environment, `PATH`, saved state, job
summary or declared artifacts.
`ChildSpawn.isolateRunnerFiles(directory, { share? })` is a scoped effect, with `FileSystem`
and `Path` in `R`, that creates an empty file for every name in
`ChildSpawn.replaceableRunnerFiles` (every runner file but
`GITHUB_ARTIFACTS_LIST`, the runner's read-only view of the declared
attestation subjects, which an empty stand-in would misreport as none) in a
fresh directory of its own under `directory`, and answers the `set` overlay
that points a child at them. `set` re-grants a withheld name, so the child
receives the stand-ins even under `actionAndStepPrivate`. **Closing the scope
removes the directory best-effort, and the removal never fails the caller.** A
child can leave the directory impossible to remove (it took away its write
permission, left a file another user owns, or left a process still writing into
it), and core's `makeTempDirectoryScoped` would die on that failed removal
after the child had already exited. So the directory is made with
`makeTempDirectory` under an `acquireRelease` whose release catches every
cause of the removal and logs one fixed `Debug` line that names no path: the
caller's own success or failure stands, and the directory is left for the
runner's cleanup of its temp directory.

Sharing one of the step's own files is a deliberate act: name it in `share`, on
`isolateRunnerFiles` (no stand-in is made, and the overlay leaves it out) and
on `ChildSpawn.options` (the child is handed `base`'s value, or none when `base`
holds none; on `win32` under whatever casing `base` spells it), the same list
to both, or `ChildSpawn.isolated(directory, options)`, which takes the list once
and answers `{ files, options }`: the stand-in paths it made (to read what the
child wrote, before the scope closes) and the command options built from the
same `share`, with the stand-ins laid under the caller's `set`. A pair made by
hand from two lists could be handed different ones, and a name shared on one
side only left the child a throwaway file, or no value, with nothing raised.
`share` is typed as `RunnerFileName`, the union of the seven
`ChildEnv.runnerFiles` names, and a name that is not one (from JavaScript or a
cast) is ignored at runtime, so `share` can never re-grant an input or a
credential. The environment is built in the order removal, `prependBasePath`,
`set`, `share`, `prependPath`, so **a name in `share` always reaches the child
with the step's own value, whatever `set` says**; to point a child at a file of
your own for a runner file, set it and leave it out of `share`. (`set` stays
free to re-grant a withheld name that is not shared, and a `set` entry in
`isolated`'s options still wins over a stand-in.) `isolated`'s
`scratchCwd: true` also makes an empty directory beside the stand-ins and
passes it as `cwd`, removed with them, for a command that must not run in the
workspace; the options type refuses a `cwd` of the caller's own beside it.
Sharing `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH` or `GITHUB_STATE`
lets the child write the action's outputs, the job's environment and `PATH`, or
the state its later phases read.

`ActionState.get` and `getOptional` are not a trusted channel once the step
has run a child that shares its output: a child with inherited stdout can
print a `save-state` command, and one that holds `GITHUB_STATE` can append to
the file, so a later phase reads the child's value as the action's own.
Decoding through the schema proves only the value's shape. A `post` that
spends credentials or deletes something on what it reads checks the value
against what the action expects, and a child with no business there is
spawned without the step's command files and without inherited stdout.

## Stability

This is the runner-shaped half every action always pays for, so it stays
light: the cache, artifact, blob, reporting and attestation surfaces are
opt-in layers a consumer composes on top (see
[actions-storage](actions-storage.md), [actions-reporting](actions-reporting.md)
and [actions-attestation](actions-attestation.md)). `ActionInput`,
`ActionOutputs`, `ActionState`, `ActionEnvironment`, `ActionLogger`,
`WorkflowCommand`, `Secret`, `DetachedProcess`, `ChildEnv`, `ChildSpawn` and `GitHubToken`
are the stable surface; `internal/` is not part of the contract.
