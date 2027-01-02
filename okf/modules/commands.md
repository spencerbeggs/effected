---
type: Module
title: "@effected/commands"
description: The kit's tool-and-output layer over core's subprocess contract — structured running, CLI tool discovery, run-once serialization across processes, prebuilt-binary resolution, launcher argv parsing, and (behind ./node) anchored module resolution.
status: stable
x-okfit-kind: package
resource: ../../packages/commands
tags: [bundle, dx]
sources:
  - id: scripted-spawner
    resource: ../../packages/commands/src/testing/ScriptedSpawner.ts
  - id: scripted-spawner-test
    resource: ../../packages/commands/__test__/ScriptedSpawner.test.ts
  - id: tool-resolution-ts
    resource: ../../packages/commands/src/internal/toolResolution.ts
  - id: tool-discovery-sync-ts
    resource: ../../packages/commands/src/ToolDiscoverySync.ts
  - id: node-ts
    resource: ../../packages/commands/src/node.ts
  - id: node-bounded-ts
    resource: ../../packages/commands/src/node-bounded.ts
  - id: node-bounded-test
    resource: ../../packages/commands/__test__/node-bounded.test.ts
  - id: entrypoints-test
    resource: ../../packages/commands/__test__/entrypoints.test.ts
  - id: run-once-ts
    resource: ../../packages/commands/src/RunOnce.ts
  - id: prebuilt-binary-ts
    resource: ../../packages/commands/src/PrebuiltBinary.ts
  - id: module-resolution-ts
    resource: ../../packages/commands/src/node/ModuleResolver.ts
  - id: executable-lookup-ts
    resource: ../../packages/commands/src/ExecutableLookup.ts
  - id: executable-lookup-test
    resource: ../../packages/commands/__test__/ExecutableLookup.test.ts
  - id: module-import-ts
    resource: ../../packages/commands/src/ModuleImport.ts
  - id: module-import-e2e
    resource: ../../packages/commands/__test__/e2e/ModuleImport.e2e.test.ts
  - id: local-exec-ts
    resource: ../../packages/commands/src/LocalExec.ts
  - id: effect-stream
    resource: ../../.repos/effect/packages/effect/src/Stream.ts
  - id: veil-ts
    resource: ../../packages/telemetry/src/SpanVeil.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T00:48:45Z
x-okfit-integrity:
  generated:
    body: d4913c7334e6c6e9
---

# @effected/commands

`@effected/commands` is the kit's tool-and-output layer over core's
subprocess contract. It owns two concerns every consumer repository had
re-invented:

- **Structured running** (`Run`) — take a core `ChildProcess.Command`, run
  it to completion, and get a typed result: collected stdout/stderr/exit
  code, trimmed text, lines, schema-decoded JSON, a boolean probe, or a
  stream — with a non-zero exit as a typed error where that is the right
  reading, an optional timeout, an optional live tee, and secrets redacted
  out of both the error and the captured output.
- **Tool discovery** (`ToolDiscovery`) — is this tool available here,
  globally on `PATH` or project-locally through the package manager's
  exec, what version is each, and which copy should run?

Around those two sit six smaller tools the same consumers kept
re-inventing, each on the same no-new-subprocess-vocabulary footing:
`RunOnce` (do a piece of work once across concurrent processes),
`PrebuiltBinary` (find the platform binary an `optionalDependencies`
fan-out installed), `LocalExec.parse` (read a launcher argv back),
`ExecutableLookup` (which file does `PATH` name, leaving out files inside
given directories), `ModuleImport` (import successive versions of a changing
module, up to a cap), and,
Node-only behind `./node`, `ModuleResolver` (resolve and load
someone else's copy of a package, and notice when it is reinstalled).

One export stands outside all of that: `runBounded`, behind
`./node-bounded`, runs a command on a deadline for a plain Node program
that does not load Effect at all (see
[a bounded child without Effect](#a-bounded-child-without-effect)).

The two are one package because `ToolDiscovery` is `Run`'s first consumer:
discovery is a spawn plus a classification, and splitting them would put a
probe on one side of a package boundary and the runner it probes with on
the other. `Redaction` and `Retry` are policies `Run` applies or hands to a
caller, and `LocalExec` is the seam discovery resolves through — every
module in the package is on the same dependency chain.

The package is designed against core's `effect/process`
vocabulary, never around it: a caller builds a `ChildProcess.Command` with
core's own constructors and combinators and hands it here to be run.

## The one rule

**Every subprocess concept in this package is core's, and no
implementation of one is.** The only new vocabulary is the *outcome*
(collected output, typed failure), the *policy* (timeout, redaction,
transience), and the *tool* (discovery, version, source).

This rule is stated sharply because it has two failure modes and the
second is subtle. Inventing a parallel `Command` / `CommandRunner` /
`CommandSpawnError` vocabulary is the obvious one; implementing core's
contract — porting a platform spawner backend in here — is the one that
still looks correct, because a package can speak core's types faithfully
and be wrong by supplying them. Concretely, never add: a `Command` type, a
service wrapping `ChildProcessSpawner`, a spawner backend, a platform
layer, a `node:child_process` import on the main entry, or a shell helper.
`NodeToolDiscoverySync.spawnSync` under `./node` is not a backend for core's contract:
it binds the sync facade's own `SyncSpawn` port, the way
`@effected/workspaces/node-sync` binds its sync file operations. `Run` is free
functions, not a service, for exactly this reason — core's spawner *is*
the runner service.

A previous `@effected/commands` was deleted for violating this rule twice:
first by inventing `Command`/`CommandRunner`/`CommandSpawnError`, then by
deleting that and porting `@effect/platform-node-shared`'s spawner
directly into the package. The second attempt is the subtle one, and the
reason the rule is phrased to cover implementation as well as invention.

## Dependencies and IO

`commands` stays free of the `workspaces` dependency tree only because the workspaces edge
inverts — see
[contract inversion is the default answer to a dependency-dragging edge](../decisions/contract-inversion-default.md)
and [the commands-specific rationale](../decisions/commands-workspaces-edge-inverts.md).

- `effect` is the only peer, and there are two regular dependencies, both
  pure: [`@effected/source`](source.md), the line splitter behind
  `Run.stream`, and [`@effected/telemetry`](telemetry.md), the span veil and
  the subprocess recording rule. Zero `node:` imports on the main entry.
  Under `src/`, only the four modules in `src/node/`, `src/node/internal/anchor.ts`
  (the one `createRequire` call, shared by `ModuleResolver` and
  `NodePrebuiltBinary.makeHost`) and `node-bounded.ts` (the `./node-bounded`
  entry) import `node:`. Everything in `src/node/` is reachable from `./node`
  only, which `.` never reaches (see
  [the sync facade](#the-sync-facade)); `node-bounded.ts` is an entry of its own
  that imports no other module of the package.
- `./node-bounded` loads without `effect`: its built module imports
  `node:child_process` and `node:process` and nothing else. `effect` is
  still this package's required peer, so a consumer that uses only that
  entry installs `effect` and never loads it (see
  [a bounded child without Effect](#a-bounded-child-without-effect)).
- IO arrives through `R`: core's `ChildProcessSpawner` for every run,
  core's `Stdio` for the teeing variant only, and core's `FileSystem` and
  `Path` for `ExecutableLookup` and `ModuleImport`.
- `@effect/platform-node` is a devDependency for the e2e suite only —
  never a dependency or peer.

## The workspaces edge inverts

`ToolDiscovery`'s local resolution needs to know how to run a
project-local binary (`pnpm exec`, `npx --no --`, `bun x
--no-install`), which means knowing the workspace root and the package
manager — both `@effected/workspaces`' knowledge, and `workspaces` is
a much larger dependency tree. Taking that edge directly would give this package that tree
integrated, and through the `@effected/npm` → `commands` edge would drag
`npm`, `lockfiles` and `package-json` into the same dependency tree — four
packages, including a pure one.

So the contract inverts: `commands` declares `LocalExec` in
`packages/commands/src/LocalExec.ts` and requires it in `R`;
`@effected/workspaces` ships the layer that implements it. The contract is
deliberately smaller than "the workspaces surface" — it is an argv prefix
and a directory (`LocalExec.ExecContext`), not a workspace model.

- **`commands` never touches a path or an ambient `cwd`.** The whole
  question moves behind the contract.
- **The prefix table lives here, once.** `LocalExec.prefixes(launcher)` is
  the single home of the argv of the three launchers, npm, pnpm and bun; `LocalExec.makeExecContext(launcher,
  { directory })` turns it into a plain `LocalExec.ExecContext` value, and `layerFromLauncher`
  delegates to it — `exec`, `dlx` and
  script-runner prefixes. `scriptPrefix` is a required `LocalExec.ExecContext`
  field: an optional one would hand every implementation the question
  "what does absent mean?", which an execution context has no honest
  answer to. npm's script prefix carries a trailing `--`
  (`["npm", "run", "--"]`), live-probed: bare `npm run <script> --flag`
  silently claims the flag for npm itself, while the other two managers
  forward post-script arguments without help — see
  [npm run eats a flag meant for the script](../gotchas/npm-run-eats-flags.md).
- **`LocalExec.command(launcher, binary, args?, { kind?, cwd? })` is the
  ready command.** It splits the canonical prefix into executable and
  arguments, so no caller writes `const [command = pm, ...rest] = prefix`
  again, and its `cwd` is where the launcher runs, which decides whose
  `node_modules` it resolves. It emits the canonical table only, never an
  alias, and a binary that is empty or starts with `-` throws, the same
  rule `parse` and `ToolRefusedError` apply.
- **A consumer with no monorepo pays nothing.** A single-package checkout
  wires `LocalExec.layerNoop` or `LocalExec.layerFromLauncher("npm")` and never
  installs `@effected/workspaces`.

The graph stays acyclic by construction: `workspaces` takes the edge on
`commands`, and `commands` has two `@effected/*` edges, to
[`source`](source.md) and [`telemetry`](telemetry.md), which have none.

## Module map

The package has [the module shape](../conventions/module-shape.md): each
module in `src/` is a namespace on `.` and a subpath of its own, the modules in
`src/node/` and `src/testing/` come from `./node` and `./testing` alone, and
`./node-bounded` is the one flat entry. See `packages/commands/src/`:

| Module | Owns |
| --- | --- |
| `Run.ts` | the structured run combinators, `Run.CommandOutput` and each member's error alias |
| `CommandError.ts` | `CommandFailedError`, `CommandOutputError`, their narrowed types, and the functions that build a `CommandFailedError` (`nonZero`, `signaled`, `spawn`, `timedOut`) |
| `OutputVeil.ts` | the veil for a span over a command run, and its stand-ins |
| `Redaction.ts` | value-based secret scrubbing plus the secret-flag heuristic backstop |
| `Retry.ts` | transience classification and the retry policy — vocabulary for `Effect.retry`, not a retrying runner |
| `LocalExec.ts` | the inverted contract: `LocalExec`, `LocalExec.ExecContext`, `LocalExecError`, the layers, and `LocalExec.parse` with `LocalExec.ExecKind` and `LocalExec.ParsedInvocation` |
| `Tool.ts` | `Tool`, the `Tool.VersionProbe` union, the `Tool.Source` / `Tool.MismatchPolicy` literals |
| `ToolDiscovery.ts` | the service and its layer, `ToolDiscovery.ResolvedTool`, the tool errors, the evidence cache |
| `ToolDiscoverySync.ts` | `ToolDiscoverySync.make`, the `ToolDiscoverySync.SyncSpawn` / `ToolDiscoverySync.SyncSpawnResult` port |
| `RunOnce.ts` | `runSync`, `commandSync`, the `Effect` `run`, its options, outcome and host ports, and the `RunOnce.ProcessLiveness` contract |
| `internal/runOnceMachine.ts` | the run-once protocol as one generator yielding IO requests; every rule lives here and the drivers only answer it; not exported |
| `PrebuiltBinary.ts` | `candidates`, `resolveSync`,  `PrebuiltBinary.ResolvedPrebuilt`, `PrebuiltBinaryError`, `PrebuiltBinary.Reason`, and the `PrebuiltBinary.PrebuiltHost` / `PrebuiltBinary.PrebuiltTarget` / `PrebuiltBinary.Spec` shapes |
| `node/ModuleResolver.ts` | `./node` only: anchored `resolve`, `isStale`, `load` and `loadOptional`, with `ModuleResolver.ModuleLoadError` and `ModuleResolver.LoadReason` |
| `ExecutableLookup.ts` | `ExecutableLookup.find`, its answer (`ExecutableLookup.ExecutableSearch`, `ExecutableLookup.FoundExecutable`, `ExecutableLookup.RefusedExecutable`) and `ExecutableLookupError` |
| `ModuleImport.ts` | `ModuleImport.versioned`, the process-wide import table, `ModuleImportError` and `ModuleImportBudgetError` |
| `internal/importer.ts` | the one computed `import()`, shared by `ModuleResolver` and `ModuleImport`; platform-free; not exported |
| `node/NodeRunOnce.ts` | `./node` only: `liveness`, `layerLiveness`, `fileSystem`, `runCommandSync` and `host` |
| `node/NodePrebuiltBinary.ts` | `./node` only: `makeHost` |
| `node/NodeToolDiscoverySync.ts` | `./node` only: `spawnSync` |
| `node-bounded.ts` | the `./node-bounded` entry, one self-contained module: `runBounded`, `BoundedOptions`, `BoundedHost` and the `BoundedResult` variants |
| `node/internal/anchor.ts` | `./node` only: anchored CommonJS resolution, the one `createRequire` call; not exported |
| `internal/installed.ts` | whether a package is installed, over a `require.resolve`-shaped function, shared by `PrebuiltBinary` and `ModuleResolver`; platform-free; not exported |
| `node/internal/nodeRunSync.ts` | `NodeRunOnce.runCommandSync` over injected Node operations, so its cleanup paths are testable; not exported |
| `internal/commandError.ts` | the two command errors and the stand-in every span ends with; `CommandError` publishes the errors and `OutputVeil` the stand-in |
| `internal/childSignaled.ts` | the carrier of a child a signal ended, and its streams, kept where nothing reaches them from the carrier; not exported |
| `internal/describeCommand.ts` | what an error and a span may say about a command, pipelines included; not exported |
| `internal/launcher.ts` | the prefix table, its aliases and the parse table; `LocalExec` publishes `Launcher`, `LocalExec.ExecKind` and `LocalExec.LauncherPrefixes` |
| `internal/resolvedTool.ts` | `ToolDiscovery.ResolvedTool`, the two errors a policy ends in, the evidence key and `resolveFromEvidence`; `ToolDiscovery` publishes the classes |
| `internal/toolResolution.ts` | the pure resolution core both discovery surfaces share: name refusal, probe args, the presence rule, version reading, the copy decision; not exported |
| `testing/ScriptedSpawner.ts` | `./testing` only: the public scripted `ChildProcessSpawner` double |
| `internal/capture.ts` | bounded stream capture; not exported |
| `internal/lines.ts` | `Run.stream`'s bounded lines: `@effected/source`'s `LineSplitter` over the raw bytes, an over-long line failing typed; not exported |

`Run`, `Redaction`, `Retry`, `RunOnce`, `PrebuiltBinary`, `ExecutableLookup`,
`ModuleImport`, `ModuleResolver` and `OutputVeil` are modules of free functions.
A service sits in the module of its name (`ToolDiscovery.ToolDiscovery`,
`LocalExec.LocalExec`) with its layers and doubles beside it as functions.

## What `Run` decides

- **`Run.Options` carries only what a core `Command` cannot.** `cwd`,
  `env`, `extendEnv`, `stdin`, `shell`, kill signals and fd wiring are all
  `ChildProcess.CommandOptions` fields with core combinators; duplicating
  them here is exactly the re-declaration the one rule forbids. What is
  left is genuinely ours: a deadline (no default — an install and a
  `rev-parse` cannot share one) and the `killGrace` that bounds stopping the
  child at it, a redaction set, and a capture bound.
- **The deadline is the run's own, on the Effect `Clock`.** `timeout` runs
  from the spawn (`internal/deadline.ts`), so a `TestClock` drives it. At
  expiry the run sends the child the command's `killSignal` (`SIGTERM` by
  default), keeps draining both pipes while it waits for the exit, and only
  then fails, so a child that writes as it exits never blocks on a full pipe.
  Once the stop has finished the drain is interrupted, so a grandchild holding
  a pipe open cannot hold the run. The failure is `CommandFailedError { kind:
  "timeout" }` carrying the child's `exitCode` or `signal` as far as either
  could be read, and no child output. `killGrace` adds the forced kill. Under
  a `timeout` it defaults to `Run.KILL_GRACE` (five seconds, the same as
  `@effected/git`'s forced kill) unless the command sets its own
  `forceKillAfter`; an explicit value wins, and `Duration.infinity` waits
  without limit: the child that outlives the grace after its first
  signal is sent `SIGKILL`, and the run waits at most one more grace for its
  exit status. `escalated` on the error says whether `SIGKILL` was needed. The
  same stop, with the same grace, runs when captured output passes
  `maxOutputBytes`, so an overflow does not leave a child that ignores
  `SIGTERM` running. `Run.exitCode` and `Run.succeeds` are not stopped by the
  cap, so there only the timeout starts the grace, and a child that may never
  end needs a `timeout`. For every other member the
  cap fails rather than truncates:
  `CommandOutputError { kind: "tooLarge" }` the moment the extra bytes arrive,
  and a stream the command sends elsewhere (`inherit`, `ignore`) is never
  captured or counted. The stop is one Debug span,
  `effected.commands.deadline.stopChild`, attributed with `stop_reason`
  (`deadline`, `output_limit`, or `closed` for a `Run.stream` whose
  consumer stopped reading first) and `escalated`. Two things stay on native
  time, outside the `Clock`: core's Node spawner gives the rest of the child's
  process group up to one second to exit after each signal, and an
  interruption from outside the run (a caller's own `Effect.timeout`, a fiber
  interrupt) closes the run's scope, whose release is the spawner's. For that
  path the grace is copied onto the command as its `forceKillAfter` when the
  command sets none, so the release is bounded too: an explicit `killGrace`
  does this with or without a `timeout`, and the default does it under one.
  When the run holds no grace (no `killGrace`, and no timeout or a command
  `forceKillAfter`) the first signal carries the command's own
  `forceKillAfter` and the wait is as long as the spawner makes it.
- **`Run.setKillOptions` sets the kill fields core has no combinator for.**
  Core's default kill is `SIGTERM` with no `SIGKILL` follow-up: the Node
  spawner then waits on the child with no time limit, so a tool that ignores
  `SIGTERM` holds the run. `forceKillAfter` bounds that wait, on native time.
  The combinator is dual, merges over the command's own fields (an unset field
  keeps the command's value), applies through a pipeline like `extendEnv`, and
  works on `ToolDiscovery.ResolvedTool.command`'s output, so no caller rebuilds a
  `StandardCommand` from its fields. It stays a command combinator rather
  than a `Run.Options` field because the kill is the command's, not the
  run's: `Run.detach` takes no options, and it remains the bound for a child
  spawned any other way. An e2e test pins it against a
  child that ignores `SIGTERM`.
- **`Run.extendEnv` exists because core's `setEnv` is a trap.** `setEnv`
  merges into `options.env` but never sets `extendEnv`, and the Node
  spawner resolves the child environment as `extendEnv ? { ...process.env,
  ...env } : env` — so a command built with a bare `setEnv({ VAR: x })`
  spawns a child whose entire environment is that one variable: no
  `PATH`, no `HOME`, silent at the type level. `Run.extendEnv` merges like
  `setEnv` and forces `extendEnv: true` even over a construction-time
  `false`, because inheriting the parent environment is its whole
  purpose; a hermetic environment is what bare `setEnv` remains for. A
  unit control pins core's own `setEnv` behaviour so a beta that changes
  it fails loudly.
- **A non-zero exit is a result for `collect`, `exitCode`, `succeeds` and
  `jsonLine`, and a typed failure for `text`, `lines`, `json` and
  `bytes`.** The
  split is deliberate. The interpreting helpers also trim — `Run.text`
  trims the whole result, which silently corrupts fixed-column output
  whose first column can be whitespace (`git status --porcelain` is the
  canonical case) — see
  [`Run.text`'s trim silently corrupts fixed-column output](../gotchas/run-text-trims-fixed-columns.md).
  Parse that from `collect`'s untrimmed `stdout` instead.
- **Collection is concurrent, and that is load-bearing.** `collect` reads
  stdout, stderr and the exit code under `{ concurrency: "unbounded" }`:
  sequential collection deadlocks the moment either OS pipe buffer fills,
  because the child blocks writing to a full pipe while the reader that
  would drain it waits on the other stream. A mock spawner over
  in-memory streams cannot reproduce it, and pressure on one stream
  alone does not discriminate, which is why the e2e backpressure test in
  `packages/commands/__test__/e2e/Run.e2e.test.ts` is not optional — see
  [`Run.collect` drains both pipes concurrently](../invariants/collect-drains-both-pipes-concurrently.md).
  Every helper, `Run.bytes` included, goes through that one drain: core's
  `ChildProcessSpawner` helpers drain unread pipes themselves, but on a raw
  handle an output stream only moves while it is consumed.
- **`Run.bytes` hands back stdout undecoded.** Every other helper decodes
  stdout as UTF-8, which replaces invalid sequences with U+FFFD; a check
  that inspects a blob (`git show :path`, looking for NULs or invalid
  UTF-8) needs the bytes. It keeps `Run.text`'s exit, timeout and capture
  semantics. Redaction scrubs stderr and every error, a failure's `stdout`
  being the bytes decoded as text, but never the returned bytes, because
  rewriting a blob corrupts it.
- **Teeing is a separate combinator, not an option.** Only `collectTee`
  requires core `Stdio` in `R`, and an option cannot vary the `R`
  channel — a boolean would tax every plain `collect` caller with a
  requirement it never uses.
- **Capture is bounded.** Unbounded collection of a child's output is a
  memory-exhaustion vector, so an overflow fails typed as
  `CommandOutputError` rather than dying. Genuinely large output is
  `Run.stream`'s job, which holds one bounded line at a time (see
  [`Run.stream` fails at its end](#runstream-fails-at-its-end-and-bounds-every-line)).
- **The cap is the package's own, not core's `Stream.limitBytes`.** The two
  agree at the cap, one byte under it and one over, on an empty stream, on a
  single chunk larger than the cap and on invalid UTF-8 split across chunks. They
  differ when the cap is not a non-negative safe integer: `limitBytes` reads it as
  a `ByteSize` and dies with `Invalid ByteSize` on a fraction, `Infinity`, `NaN`
  and a negative number.[^effect-stream] Here a fraction compares as a number,
  `Infinity` and `NaN` mean no cap, and a negative cap lets an empty stream
  through and fails on the first byte. `Infinity` decides it: it is the natural way to ask for
  no cap, and it would become a defect. Probed against Effect 4.2.2 on
  2027-01-01. `Stream.mkUint8Array` matched the chunk join in every case, so that
  part could move to core alone. Probe again when core's `limitBytes` accepts an
  unlimited size.
- **`Run.collect` is the kit's one spawn-and-collect implementation, and
  it is public on purpose.** A consumer needing `@effected/git`-shaped
  discipline for a command `Git` does not model composes `Run.collect`
  rather than re-deriving the triple-collect; `@effected/git`'s own
  private internal runner is deliberately parallel, not a second
  sanctioned copy.

### `Run.jsonLine` is framing, not a lenient `Run.json`

`json` parses the whole of stdout and requires a zero exit, which is right
for a child that prints a document and wrong for a child that talks a
protocol. `jsonLine` scans stdout lines from the end and takes the first
that both parses and decodes under the schema, so a child's own logging is
tolerated on both sides of the payload — including a line written from an
exit hook after the payload flushed.

If multiple lines decode, the last wins, so a child must not emit two
schema-valid lines and a consumer's envelope should be discriminated (a
required `ok` literal). It parses regardless of the exit code, because a
protocol payload discriminates success in-band and therefore outranks the
code. When nothing decodes anywhere, the typed `CommandOutputError` carries
the run's context — exit code and both redacted streams — with `kind:
"schema"` plus the last parseable line's decode failure when at least one
line was JSON, and `"notJson"` only when none was.
`@effected/workspaces`' `ConfigDependencyHooks.layerSubprocess` is the
in-kit consumer; do not hand-roll last-line parsing at a call site.

### `Run.stream` fails at its end and bounds every line

`Run.stream` spawns the child itself, in the stream's scope, rather than
through core's `streamLines`, which reads the output and never the exit.
Three decisions follow, each taken from a precedent already in the module:

- **A failed exit fails the stream, after every line.** A zero exit ends
  it; a non-zero exit fails it with `CommandFailedError { kind: "nonZero" }`
  and a signal the run did not send with `kind: "signaled"`, as `Run.text`
  fails. This was a deliberate break (#1677): before it a failed child
  ended the stream like a clean one. The module's opt-out from exit
  checking is a different member, never an option (`collect` beside
  `text`), and there is no non-failing streaming member, so a consumer for
  whom a non-zero exit is a result recovers it on the stream
  (`Stream.catchIf` on `kind === "nonZero"`). The error carries no `stdout`
  or `stderr`: the lines reached the consumer already, and a kept tail of
  stderr could open mid-secret, past what value redaction matches, so the
  output-veil rule holds with nothing to veil.
- **Every line is bounded, and an over-long one fails typed.**
  `Run.StreamOptions.maxLineBytes` (default `Run.MAX_OUTPUT_BYTES`,
  16 MiB) counts each line's raw bytes before decoding, as `maxOutputBytes`
  counts a captured stream's, and a line that passes it fails
  `CommandOutputError { kind: "tooLarge" }` the moment the extra bytes
  arrive, after the lines before it, and stops the child; nothing is
  truncated, as nothing is under `maxOutputBytes`. Core's
  `Stream.splitLines` has no bound, so `internal/lines.ts` splits the bytes
  with [`LineSplitter`](source.md#the-line-splitter) from
  `@effected/source`, which `mcp-kit` and `github-actions` use over decoded
  text with other policies. The break rules are core's (LF, CRLF and a lone
  CR, a CRLF split across chunks one break, an empty line kept). LF and CR
  never occur inside a UTF-8 sequence, so each line decodes whole, and
  only the stream's own leading BOM is dropped, as core's decoder drops it.
- **The child never outlives the stream.** The stream takes
  `Run.StreamOptions`, which is `Run.Options` without `maxOutputBytes` plus
  `includeStderr` and `maxLineBytes`, so `timeout`, `killGrace` and
  `redact` carry over with their meanings (`redact` also scrubs each
  emitted line). The child's end is settled once, by the first of: the
  exit read after the last line, the timeout's stop (from the spawn, on
  the `Clock`, whatever pace the consumer reads at), an over-long line's
  stop, or the scope's close. A consumer that stops early (`Stream.take`,
  an interruption, a downstream failure) closes the scope, and a finalizer
  added after the spawn, so it runs before the spawner's release, stops a
  child still running and waits for its exit with the same `stopChild`
  and grace every other member uses (`stop_reason` `closed`). Without a
  grace that wait is as long as the command's own `forceKillAfter` makes
  it, as for an interrupted collecting run. stderr, when not emitted, is
  drained beside both the lines and the exit wait, or a child that fills
  its stderr pipe would never exit.

No span covers the stream, since its life is the consumer's, and the stop
of a child is the usual Debug `stopChild` span.
`__test__/Run.stream.test.ts` pins each decision over a scripted spawner
and the e2e suite against real children; the splitter's own tests, its
growth included, are `@effected/source`'s.

### `Run.detach` encodes an ordering invariant

Core can already spawn a child that outlives its parent.
`CommandOptions.detached` defaults to `true` off Windows, and the Node
backend's `acquireRelease` release checks an `isReferenced` flag and skips
the kill for an unref'd child. So `detach` is spawn → `unref` → pid, and
the ordering *is* the point: reversed, the child dies with the scope. An
e2e pair pins it both ways, because the survival half alone would pass
even if scope close never killed anything.

A standard stream the command leaves unset, or sets to `undefined`, is
`"ignore"` and not core's default pipe, for `detach` and `detachSettled`
alike; in a pipeline that is the first command's stdin and the last one's
stdout and stderr. Neither member hands the handle back, so nobody could read
that pipe: a child that filled it would block, and `unref` covers the process
and not its pipes, so Node would not exit while the child held them open. A
stream the command sets is passed on as it is, a `"pipe"` with both of those
costs included. `__test__/e2e/Run.e2e.test.ts` pins it with a child that writes
past the buffer and with a program that must end before its child does.

One half of a detached child's lifecycle is deliberately not here:
signalling a bare pid later. No handle survives an Actions `main` → `post`
and it needs `node:process.kill`, which this package's main entry may
not import. It belongs to `@effected/github-actions`, which is licensed for
`node:` imports. Routing a detached child's output to a log file needs no
member: core's `CommandOptions` takes a caller-owned descriptor for `stdin`,
`stdout` and `stderr`, and only opening the file is the caller's.

### `Run.detachSettled` reports a failure that comes at once

`detach` never looks at the child again, so a helper that starts and fails
straight away (`xdg-open` with no display) reads as a success.
`Run.detachSettled(command, { settle })` watches the child for `settle`, on
the Effect `Clock`, and the first of its exit and the window decides:

- a zero exit answers `Option.none()`, because the pid names nothing any more
  and a caller that kept it could signal a stranger;
- a non-zero exit fails `"nonZero"` and a signal `"signaled"`, with no captured
  stream;
- the window answers `Option.some(pid)` and the child runs on.

`settle` is required: no default fits both a browser helper and a server. The
child is unref'd as soon as it starts rather than when the window passes,
because the Node backend ends what is left of a referenced child's process
group when the scope closes, even after a clean exit, and that can be the very
thing the child was run to start. So an interruption during the window leaves
the child running.

### A failed start's error shows a plain argument and no declared secret

The platform's error for a process that could not start repeats the command
line as it was given: core's `PlatformError` in its `pathOrDescriptor` and so
its message, shell-quoted, and Node's error under it in `spawnargs`. So the
`cause` a `"spawn"` error keeps is never that object. `internal/spawnCause.ts`
rebuilds it at the two places that absorb one, `CommandError.spawn` (every
`Run` member) and `RunOnce.commandSync`, and the rule is that `cause` shows no
more of the command than `command` and `args` do. An argument no rule matches is
in all of them; the value of a `Redacted` argument, a `redact` match and the
value of a secret-looking flag are in none, spans included, because the span's
stand-in keeps this `cause`.

- **It rebuilds rather than edits.** `pathOrDescriptor` becomes the error's own
  scrubbed argv. Matching secrets against the platform's text would miss one
  holding a quote or a line break, which the shell quoting splits.
- **What a caller branches on stays:** the `PlatformError` class, the reason's
  tag, module, method and description, and the thrown error's message, stack,
  `code`, `errno`, `syscall` and `path`. So `notFound` reads as before. Every
  other field goes, `spawnargs` and a nested `cause` with it, and the copy's
  class is `Error`'s. For `ERR_INVALID_ARG_VALUE` the message loses its
  `Received …` tail, where Node quotes the refused argument escaped.
- **A failed start can be a defect.** A finalizer that dies beside it makes core
  elect the raw `PlatformError` to a `Die`, which no typed handler sees, so the
  classifier rebuilds a platform error among the defects too and leaves it one.
- **`redact` reaches `command` as well,** on every kind of failure, because a
  shell string is the command. `Run.detach` and `Run.detachSettled` take no
  options, so a `Redacted` argument is their only declared secret.

The runners that answer an error rather than fail with one keep the rule too.
`NodeToolDiscoverySync.spawnSync` and `NodeRunOnce.runCommandSync` put their `error` through the same
`spawnCause.ts`, and `NodeToolDiscoverySync.spawnSync` catches the throw for an argument Node
refuses. They take plain strings, so no secret is declared to them, and the
`error` shows no argument at all. `ToolDiscoverySync.make` drops the spawn's error
outright. `runBounded` loads no Effect and may import no module of this package,
so it carries its own small form: it deletes `spawnargs` from Node's error and
cuts the quoted `Received …` tail, in place, which keeps the error's class.
`__test__/spawnFailureSync.test.ts` runs real failed starts through all of them.
`__test__/e2e/SpawnFailure.e2e.test.ts` searches the caller's exit and every span
of each member over the real spawner, and `__test__/spawnCause.test.ts` covers
the errors that spawner does not raise.

## Errors

Two, both structurally routable. They are declared in
`packages/commands/src/internal/commandError.ts` and published by the
`CommandError` module.
`CommandFailedError` carries `kind: "nonZero" | "signaled" | "spawn" | "timeout"` plus
the command and its redacted argv, with functions beside it (`CommandError.nonZero` and its siblings) filling the rest from the `Command` value the caller already has. `CommandOutputError`
carries `kind: "notJson" | "schema" | "tooLarge"`, and the combinators that
parse independently of the exit code also populate the run's exit code and
both streams, stored redacted, so a bad payload is diagnosable without
re-running the child.

There is no `reason: string` — a prose field invites consumers to match
substrings on it, so `kind` plus structured fields carry the routing and
`message` stays a rendering, never a routing surface. `stdout` is carried
alongside `stderr`: npm routes real errors to stdout often enough that
dropping it hid causes.

**A `message` carries no captured output.** It names the command (its
arguments redacted), the kind, and the exit code or signal. Every `Run` member
is a span, and a span ends with the run's exit, so output in the message
reached the span an exporter records before any caller could catch the error.
The streams stay on the error's `stdout` and `stderr` fields, redacted.
`messageWithOutput()` on either error is the opt-in: the `message` followed by
the last 2000 characters of stderr (`CommandFailedError` falls back to stdout
when stderr holds no text; `CommandOutputError` uses stderr alone), for a
caller that writes the failure to its own log. `@effected/workspaces`' pnpm
fetch failure opts in so the reason pnpm gave reaches its message. The
span's exit is a separate surface from the message, covered next.

**No span's exit holds a child's output.** A span ends with the exit of the
effect it wraps, and a tracer may inspect or serialize that exit, not only
render its message. So every `Run` member's span, `RunOnce.run`'s and
`ToolDiscovery.resolve`'s ends with a stand-in: an empty token in place of the
success value, and on failure an error of the same `_tag`, `kind`, message,
command, redacted argv, exit code and signal with no `stdout` or `stderr`. A
`"notJson"` or `"schema"` failure's stand-in also drops the `cause`, the parse
or decode failure whose text can quote the failing line; a `"tooLarge"`
failure keeps its byte-limit `cause`. A `ToolVersionMismatchError`'s two
versions are masked as `***` in the span's copy, since each was read out of
what a probe printed. The span still covers the whole run and still ends as a
failure. The caller owns its own spans and logs once it holds the output.

The mechanism is `SpanVeil.veil` from [`@effected/telemetry`](telemetry.md): inside the span the real value is parked
in a module-private `WeakMap` keyed by the token or stand-in, and outside the
span it is swapped back, so nothing reachable from the exit points to it. It
was chosen over stripping fields from the error because the caller's result
then stays identical, `stdout`, `stderr` and `cause` included.[^veil-ts] The
known edge: on a `"spawn"` failure the stand-in keeps the platform error as
its `cause`, which holds nothing the child wrote.

**The veil is total over the cause.** It maps every reason, not only the typed
failures: each `Fail`'s error and each `Die`'s defect goes through the
stand-in, and each reason keeps its kind and annotations (stack frames and
span, which the runtime writes and a run never does); an interruption carries
no value and passes. A failure can arrive as a defect: when a finalizer of a
scope dies as the scope closes, core puts the `Die` beside the failure and
elects the failure to a defect too, and a veil that mapped `Fail`s alone (as
`Effect.mapError` does) handed that defect, output and all, to the span. A
defect the stand-in does not recognise passes as it is: the veil cannot know
what an arbitrary defect holds, and a foreign defect is the platform's or the
caller's. So every stand-in in the kit falls back to `commandStandIn` for a
value it does not own, because a command error the code's own `mapError`
never saw can reach its span on its own.[^veil-ts] The same hazard is a
caller's: an `Effect.catch`, `catchTag` or `mapError` between a failure and
its veil never sees an elected defect, which `OutputVeil`'s TSDoc spells out
with the cause-based alternative.

**The internal carriers are classified on the cause, and hold no output.** A
drained run fails with package-private carriers (`ChildSignaledError`, holding the
signal; `DeadlineExceededError`, holding how the stopped child ended;
`OutputTooLargeError`, holding the byte limit) that `classify` maps to
`CommandFailedError` or `CommandOutputError`. None holds anything the child
wrote: a signalled child's streams wait in a module-private `WeakMap` keyed by
its carrier, and only `classify` reads them. So a carrier that leaves `Run`
unclassified, by a path nobody has thought of, is inert to inspection,
serialization and an own-property walk, and its message names the package
and says what it is. That is the root fix; the ordering of recovery handlers
then decides only how much a span and a caller learn, never whether output
leaks. It maps the whole cause with
`Effect.catchCause`, not the typed failure with `Effect.catch`, so a carrier
core elected to a defect beside a dying finalizer is classified too and never
leaves `Run` as itself. It keeps the reason's kind: an elected carrier stays a
defect, now the classified error, beside the finalizer's own defect.
Un-electing it would buy nothing, since core elects again at every recovery
(`findRecoverableError`), and would make the exit report a typed failure no
`catch` can reach. Any other typed failure is the spawner's (kind `"spawn"`);
any other defect is not the run's and passes. `__test__/Run.finalizer.test.ts`
pins it over a scripted spawner whose spawn scope holds a dying finalizer, and
one e2e case does over the real spawner.

**Classification and the veil run where an interruption cannot skip them.**
Core runs no recovery handler of an interruptible region once an interruption
of the fiber is pending: `exitFailCause` (`effect/src/internal/core.ts`) pops
every failure continuation, drops the `Fail` reasons, keeps the `Die` reasons
and adds the interruption, and stops at the edge of an uninterruptible region.
So a dying finalizer, a child a foreign signal ended and a pending
interruption together used to skip both `catchCause`s and hand the carrier,
with the child's stdout on it, to the span and the caller (found by
`@savvy-web/silk-action`). `classify` and the veil now map in
`SpanVeil.catchCauseAlways` (`@effected/telemetry`): `uninterruptibleMask` with the work
restored and only the pure mapping uninterruptible. The two must move
together: a guarded `classify` under an unguarded veil hands the span the
classified error, output and all. The unveil stays an ordinary `catchCause`,
deliberately: a skipped unveil withholds, a skipped veil would leak. What
results, pinned by the interruption variant in `Run.finalizer.test.ts` (each
carrier through every draining member, plus `ToolDiscovery.resolve` and
`RunOnce.run`) and one e2e case over the real spawner:

| Condition | Span ends with | Caller receives |
| --- | --- | --- |
| dying finalizer, no interruption | `Die(stand-in), Die(finalizer defect)` | `Die(real error, output included), Die(finalizer defect)` |
| dying finalizer, interruption pending | `Die(stand-in), Die(finalizer defect), Interrupt` | the same stand-ins: no output |
| no finalizer defect, interruption pending | `Fail(stand-in), Interrupt` | `Interrupt` alone |

The table's last row is an interruption pending when the run fails. An
interruption that ends a running child is a different scenario: the run never
fails, and the span and the caller both end `Interrupt` alone. Neither holds
output (`Run.finalizer.test.ts` pins both).

`OutputVeil.catchCauseAlways` is `SpanVeil.catchCauseAlways` made public, in dual form
and with a handler that may also succeed, for a caller whose own mapping of a
cause must run. It is the only form that replaces the cause. `Effect.onExit`
and `Effect.onError` always run, but they observe: the effect keeps its own
cause and the finalizer's is added beside it (probed:
`Die(real), Interrupt, Die(stand-in)` under a pending interruption,
`Die(real), Die(stand-in)` without one), so they suit a log line given the
cause through `commandStandInCause`, never a mapping.

When a caller's plain `catchCause` after the un-veiling can be skipped depends
on what sits between the two. Applied directly to the un-veiled effect, no
interruption is known to skip it while the cause holds the real error: one
already pending when the run fails skips the unveil too, so the cause holds
stand-ins, and one that arrives while the fiber is interruptible replaces the
failure in flight with the interruption alone (`interruptUnsafe`, the deferred
interrupt in `runLoop` and `getCont`, `effect/src/internal/effect.ts`). That
is a reading of core plus a sweep of 180 interruption points in
`__test__/OutputVeil.test.ts`, not a proof. With an uninterruptible region
between the two (an `ensuring` or `onExit` finalizer, a scope closing), an
interruption that arrives there is pending when the failure leaves it: the
plain handler is skipped with the real error, streams included, still in the
cause, and `SpanVeil.catchCauseAlways` maps it. The same test file pins both.

So an `Interrupt` reason in a caller's cause does not mean the errors beside
it are stand-ins: an interruption after the un-veiling leaves a command error
that arrived as a defect in place beside it (a typed failure is dropped only
when the interruption skips a recovery handler). A caller that records causes
maps them regardless. `OutputVeil.commandStandInCause` is the public
cause-level mapping (every `Fail` and `Die` through `commandStandIn`, kinds
and annotations kept, interrupts passed), built on
`SpanVeil.mapCauseValues`, for a caller that logs or records defects.

`OutputVeil` is the public form of the same mechanism, for a span outside this
package that encloses a command call: `OutputVeil.veil(standIn)` inside the span,
`OutputVeil.unveil` or `OutputVeil.unveiled` outside it, and `commandStandIn` for a wrapper error
that carries a command error as its cause. `@effected/npm`'s `PackagePublish`
spans and `@effected/workspaces`' catalog, snapshot and `PackedInstall.run`
spans use it, and inherit the guard: under a pending interruption their own
`mapError` that wraps a command error is skipped, so their span and caller get
`Run`'s stand-in rather than their wrapper error, and a wrapper error that
already exists still meets their guarded veil. A veil covers only the span it
is applied to: an error that carries output by design still reaches every span
above one that veils it, so each enclosing span applies its own. The
packages that veil their own spans without importing `OutputVeil` (`git`,
`github-actions`, `lsp`, `npm`, `package-json`, `bundler`, `http`) take the same
`SpanVeil.veil` from `@effected/telemetry`; `effected.npm.Manifest.resolve` is veiled that way, with
`CatalogResolver.standIn` as its stand-in.

Two traps when writing a stand-in or applying a veil. A `Schema.TaggedError`'s
`cause` is non-enumerable, so a stand-in built with `{ ...error }` silently
drops it and keeps every field you meant to drop; list the fields you keep,
as every stand-in in the kit does. And passing a generic `Effect.fn` to
`SpanVeil.unveiled` with the veil as its last argument loses the function's type
parameters, so a generic member veils inside its body instead
(`return yield* veiled(...)`), as `GitFixture.recordSpawns` does.

**Each `Run` member declares only the kinds it can raise.** The error channel
is an exported alias per member, a union with one member per kind, built from
`CommandError.CommandFailedErrorOf<K>` and `CommandError.CommandOutputErrorOf<K>`:

| Member | Failure | `CommandFailedError` kinds | `CommandOutputError` kinds |
| --- | --- | --- | --- |
| `collect`, `collectTee`, `exitCode` | `Run.CollectError` | `spawn`, `signaled`, `timeout` | `tooLarge` |
| `text`, `lines`, `bytes` | `Run.TextError` | all four | `tooLarge` |
| `json` | `Run.JsonError` | all four | all three |
| `jsonLine` | `Run.JsonLineError` | `spawn`, `signaled`, `timeout` | all three |
| `stream` | `Run.StreamError` | all four | `tooLarge` |
| `detach` | `Run.SpawnError` | `spawn` | none |
| `detachSettled` | `Run.DetachSettledError` | `nonZero`, `signaled`, `spawn` | none |

`Run.exitCode` shares `Run.CollectError` and never raises its `tooLarge`: it
and `Run.succeeds` answer how the child ended, so output past
`maxOutputBytes` is read to the end and dropped. Up to the cap it is held, for
the one error that carries it, a signalled child's, and a stream that passed
the cap is empty there rather than cut, because a cut can end inside a secret
that redaction by value would then miss. So a child that never stops printing
needs a `timeout`.

`Run.succeeds` never fails, and the functions that build one narrow the same way (`CommandError.nonZero` answers `CommandError.CommandFailedErrorOf<"nonZero">`). The
values are ordinary `CommandFailedError` and `CommandOutputError` instances,
so `catchTag`, `instanceof` and every field are unchanged. A `switch` on
`kind` needs an arm for exactly its member's kinds, and its `default` writes
`error satisfies never`: the union narrows the error itself, so
`error.kind satisfies never` does not compile there. `Run.types.test.ts`
pins each member's channel.

`"signaled"` is a child that ran and that a signal the run did not send ended
(its own `kill -KILL $$`, the OOM killer, another process): `signal` is set,
both captured streams are carried redacted, and `CommandError.signaled` builds it. The run reads the exit from the spawner's exit status, so a
signal exit is never mistaken for `"spawn"`, which stays a missing binary, a
bad `cwd` or a platform refusal. A child the run's own `timeout` stops stays
`"timeout"`, and an output overflow stays `CommandOutputError { kind:
"tooLarge" }`. `Run.succeeds` answers `false` for it, and `Retry.isTransient`
judges it by the transient patterns over what the process wrote, as it does a
`"nonZero"` exit, since a signal alone does not say another attempt would fare
better. `Run.stream` reports one at its end, after every line, with no
captured stream; `Run.detach` reads no exit, so it reports none.
`RunOnce.commandSync` reports one the same way: `RunOnce.SyncRunResult` carries an
optional `signal`, which `NodeRunOnce.runCommandSync` fills from `spawnSync`'s result, and a
`null` status with a signal fails `"signaled"`. A runner `error` is checked
first, so `spawnSync`'s own timeout kill, which reports `ETIMEDOUT` beside the
signal it sent, stays `"spawn"`; a `null` status with no signal (a hand-written
runner that cannot name one) stays `"nonZero"` without an `exitCode`.

An opted-in timeout is absorbed into `CommandFailedError { kind: "timeout"
}` rather than surfacing core's `Cause.TimeoutError`, the same absorption
`@effected/git` performs so consumers only ever see one taxonomy. A timeout error carries optional `signal` (the signal that ended the
child) and `escalated` (set whenever the run held a kill grace, its default included) beside the usual
`exitCode`, and none of the child's output, so neither the error nor its
message repeats what the child wrote.

## Redaction and retry

`Redaction` is value-based first: the caller already holds its secrets as
`Redacted`, passes them in `Run.Options.redact`, and `Run` scrubs them from
argv and from captured stdout/stderr before either reaches an error. The
flag heuristic (`--token <v>` and friends) stays on by default as a
backstop for secrets a caller forgot to declare — it is guesswork on its
own, since it protects `--token <v>` and misses `--registry-key=<v>`.

`Retry` is vocabulary, not a retrying runner: core's `Effect.retry` already
takes `{ while, schedule, times }`, and what was missing was the
classifier. `isTransient` and the exported pattern list let a consumer
extend rather than fork, and `Retry.transient()` is a ready-made options
bag. A caller needing a reset between attempts composes that itself — a
reset is domain logic and does not belong in a retry policy.

## Tool discovery

`ToolDiscovery.resolve(tool)` answers with a `ToolDiscovery.ResolvedTool` naming the
source it chose, the versions it saw, and whether they disagree; the
policy (`source`, `onMismatch`) is the caller's.

- **No shell, ever.** Probing availability by interpolating a tool name
  into `sh -c "command -v <name>"` is an injection hazard and broken on
  Windows.
- **The presence rule differs by location.** The global probe spawns the
  tool itself with its version flag: a `PlatformError` whose `reason._tag`
  is `"NotFound"` means absent, and any completed run means present — a
  global tool whose `--version` exits 1 exists. The local probe spawns the
  *launcher* (`pnpm exec`, `npx --no --`, …), which runs whether or not the
  tool exists and reports a missing one as a non-zero exit (`pnpm exec
  missing` exits 1, "Command not found"), so a local copy counts as found
  only on exit 0. Reading the local probe by the global rule made every
  tool locally present wherever pnpm existed.[^tool-resolution-ts] The
  launchers give a missing tool and a tool that rejects its arguments the
  same exit code (pnpm, npx and bun all exit 1 for both; only their
  launcher-specific stderr differs), so the probe's arguments must succeed
  too: a presence-only `Tool.VersionNone` probe runs `--version` unless its
  `flag` names an argument the tool accepts. The
  launcher also falls through to `PATH`, which this rule cannot see past —
  see [a global-only tool probes as local](../limitations/commands-local-probe-fallthrough.md).
- **Which copy runs.** An explicit `source` of `"global"` or `"local"`
  decides; otherwise, with both copies found and versions disagreeing,
  `onMismatch` decides; otherwise `Tool.prefer` (`"local" | "global"`, an
  `optionalKey`, absent meaning `"local"`) decides. `Tool.make(n, {
  prefer: "global" })` defaults `onMismatch` to `"preferGlobal"`, so the
  preference holds either way. The default stays local, so a `Tool`
  without `prefer` resolves exactly as before.
- **`ToolDiscovery.ResolvedTool.argv(...args)`** returns the launcher-prefixed argv as
  plain strings for a caller handing a command line to another runner (a
  lint-staged task). The working directory is not in it: a local
  resolution's `context.directory` says where it must run. Prefer
  `ToolDiscovery.ResolvedTool.command` whenever this package or core spawns the process.
- **A local `ToolDiscovery.ResolvedTool.command` runs in the discovery root.** Its cwd is
  the context's `directory`, so running it for a sibling worktree or a
  request's own cwd silently uses this root's launcher and `node_modules`.
  Build the command for the other directory with `LocalExec.command` and
  its `cwd`, or resolve against a discovery for that root.
- **Option-injection guard.** A tool name that is empty or begins with
  `-` is refused before any spawn, typed as its own `ToolRefusedError` —
  not `ToolNotFoundError`, which carries a `searched` list a refusal has
  no answer for.
- **The cache holds evidence, not answers.** The cached value is the
  probe outcome, keyed by `(name, version probe)` as a `Schema.Class`
  whose structural `Equal`/`Hash` the cache uses directly, and policy is
  applied per call — caching resolved values by name alone would let a
  second `Tool` with different constraints silently inherit the first
  caller's policy decision.
- **Core `Cache`, not a bare `Ref`,** for in-flight de-duplication: two
  fibers resolving one tool concurrently produce one probe. Core `Cache`
  memoizes a failed lookup for the entry's TTL, which is why the
  `timeToLive` function is load-bearing.
- **Only a positive result is memoized forever.** "Not found" is a
  successful lookup carrying negative evidence, and memoizing it would
  make a tool installed mid-process — an action that provisions a runtime
  and then uses it — permanently absent.

### The sync facade

`ToolDiscoverySync.make({ spawn, context? })` returns `{ resolveResult,
isAvailable, invalidate, invalidateAll }`, with `resolveResult` answering a
`Result` over `ToolNotFoundError | ToolVersionMismatchError |
ToolRefusedError` — `ToolDiscovery`'s taxonomy minus `LocalExecError`,
since the context is a value the caller already holds.[^tool-discovery-sync-ts]
It exists for a caller with no Effect runtime, such as a lint-staged
handler, and follows the kit's `*Sync` escape-hatch shape
([the escape-hatch decision](../decisions/workspaces-sync-facade-escape-hatch.md)):
IO comes from the caller as a `ToolDiscoverySync.SyncSpawn` (argv only, no shell, a process
that cannot start reported through `error`; a throw also reads as absence).

- **Same answers from the same code.** The refusal, the probe args, the
  presence rule, version reading and the copy decision are
  `internal/toolResolution.ts` and `internal/resolvedTool.ts`, shared with the
  Effect service; only the spawn and the cache are the facade's own. A
  parity matrix test pins identical answers across the two surfaces.
- **Same caching rule.** Each instance memoizes positive evidence keyed by
  name and version probe, never absence; hold one instance per process.
- **Context is optional.** Omitted, every tool resolves globally, like
  `LocalExec.layerNoop`. Build one with `LocalExec.makeExecContext`, or derive
  it from a workspace with `@effected/workspaces`' `localExecContextSync`.
- **`./node` exports `NodeToolDiscoverySync.spawnSync`** — `spawnSync` with utf8, stdin
  ignored, stderr discarded, no shell and no timeout (matching
  `ToolDiscovery`; a caller wanting one wraps `spawnSync` itself).[^node-ts]
  It also carries the Node bindings of the other sync surfaces:
  `NodePrebuiltBinary.makeHost`, `NodeRunOnce.liveness` (`process.pid`, `os.hostname()`
  and a signal-0 probe in which `EPERM` counts as alive),
  `NodeRunOnce.fileSystem` (an `O_EXCL` create whose failed write never
  removes the file by path), `NodeRunOnce.runCommandSync` (a `SyncRun` over `spawnSync`
  that captures each stream to a private temporary **file**, not a pipe, so
  no output volume trips `spawnSync`'s buffer limit; it reads back the
  trailing `maxOutputBytes`, removes the files, and passes
  `windowsVerbatimArguments` through for a `cmd.exe /d /s /c` argv),
  `NodeRunOnce.host` (all of these, with `Date.now`, an `Atomics.wait`
  sleep and a 96-bit `crypto.randomBytes` nonce), `NodeRunOnce.layerLiveness`, and
  `ModuleResolver`. A module behind `./node` can `{@link}` a symbol only `.`
  exports, because [the build checks links against one model of the whole
  package](bundler.md#links-checked-against-the-finished-model). It is an entry so its `node:` imports never reach `.`;
  `__test__/entrypoints.test.ts` pins that `.` reaches no module behind `./node` or `./testing`, nor any `node:` import,[^entrypoints-test] per
  [the second-entrypoint decision](../decisions/second-published-entrypoint.md).

## Finding an executable without running it

`ExecutableLookup.find(name, { env, exclude? })` answers which file `PATH`
names, reading core's `FileSystem` and `Path` and spawning
nothing.[^executable-lookup-ts] It exists for a caller that must choose the
file itself: okfit's editor extension must not start a `node` its workspace
supplies, and a bare name handed to `spawn` is resolved by operating-system
rules a workspace can shape. `ToolDiscovery` stays the answer to "does this
tool work, and which version is it".

The answer is an `ExecutableLookup.ExecutableSearch`: `found` (an `Option` of `path`, to
spawn, and `realPath`), `refused` (each path with a `reason`) and
`skippedEntries`. The only failure is `ExecutableLookupError`, for a name that
is not a bare name or an `exclude` that is not absolute.

- **The platform is the `Path` service's.** A backslash separator means
  Windows, so there is no `platform` option to disagree with it. `env` is an
  argument, because the main entry reads no `process.env`.
- **Entries.** Not absolute means skipped unread and counted. On Windows an
  entry with no drive is skipped too, since the current drive completes it.
  Windows entries may be quoted, and the `PATH` key matches in any case, the
  first spelling in sort order winning as in Node's spawn.
- **Windows names.** `.exe` is appended unless the name ends in `.exe` or
  `.com`. `PATHEXT` is not read, and a `.cmd` or `.bat` shim is neither
  answered nor reported: it runs only through `cmd.exe`, which parses the
  arguments again, and Node refuses to spawn one without a shell.
- **Executable** is a regular file with any execute bit; core's
  `FileSystem.access` has no execute check. Windows has no bit to read.
- **Exclusion compares three locations**, the path as spelled, its real path
  and its directory's real path, with each excluded directory as spelled and
  resolved. It then compares the device and inode of every directory above
  them, because `realPath` keeps the letter case it was given on macOS: without
  that step `/REPO/bin` passes an exclusion of `/repo`.
- **A failed read is a refusal**, `unreadable`, or `excludeUnreadable` for
  every match when an excluded directory could not be read. An excluded
  directory that does not exist is not a failure.[^executable-lookup-test]
- **What remains.** The file or a link to it can change between the lookup and
  the spawn. A link chain that passes through an excluded directory and leaves
  it again is judged by its ends. A hard link, or a network path to a local
  directory, is not recognised.

The containment test is this module's own. `@effected/walker`'s
`Confine.relativeWithin` answers `None` both for "outside" and for "could not tell",
which an exclusion must keep apart; `Confine.real` does tell them apart but
ignores the spelled path and opens a span per check, one for each location and
root. The edge would also hand `glob`, walker's peer, to every consumer here.
`@effected/files` has confinement for writes only.

## Run once across processes

`RunOnce` runs a piece of work at most once among concurrent callers that
share a `key` and a lock `dir`: a Vitest `globalSetup` in every worker, a
sidecar and its host. One caller runs it, and the others wait. A waiter
trusts the result only if the winner was an owner it watched hold the
lock. Past `waitTimeoutMs`, or when the lock cannot be created, a waiter
runs the work itself, unserialized, rather than hang.[^run-once-ts] The
protocol, and why each of its rules is there, is
[its own Decision](../decisions/run-once-trust.md).

- **Three drivers, one protocol.** `RunOnce.runSync(options, host, run)`
  answers the protocol's IO from a `RunOnce.SyncHost` (`fs`, `liveness`,
  `now`, `sleep`, `nonce` — a nonce must be non-empty, hold no `.`, `/`
  or `\`, and not be `lock` or `done`, or `runSync` throws a wiring defect
  before any create, so the key's own file names (`K.lock`, `K.done`,
  `K.lock.break.<nonce>`, `K.lock.tomb.<nonce>.<ms>`) never match another
  key's) and takes `run: () => Result<A, E>`; a `Result`
  failure and a throw both leave no done marker, and a throw releases the
  lock and is rethrown. `RunOnce.commandSync(options, host, command)` runs
  an argv through `host.run` (a `SyncRun`), never a shell, and fails as
  `CommandFailedError` (`"spawn"`, `"signaled"` for a signal exit, or
  `"nonZero"` for a non-zero exit) with redacted argv and, under `"capture"`, the redacted tail of
  both streams. `RunOnce.run(options, effect)` is the `Effect` form, over
  core's `FileSystem`, `Clock` (so `TestClock` drives the polling),
  `Random` for the nonce, and `RunOnce.ProcessLiveness`; `effect`'s failure is
  re-raised after the lock is released.
- **`RunOnce.Outcome<A>`** is `Ran { value }`, `Trusted { owner,
  finishedAt }` (the work did not run here) or `RanUnserialized { value,
  reason: "waitTimeout" | "lockUnavailable" }`.
- **`RunOnce.Options`**: `key` (letters, digits, `.`, `_`, `-`, at most 128
  characters; hash anything else), `dir` (host-local runtime state, never a
  network filesystem), `staleMs` (60000), `pollMs` (200, at least 10),
  `waitTimeoutMs` (600000), the opt-in `trustSequentialMs` and `mode`
  (`"once"`, or `"serialize"`). A bad value, or `trustSequentialMs` under
  `"serialize"`, throws (dies, in the `Effect` form) before any IO.
- **`mode: "serialize"` is a cross-process mutex.** The machine reads, trusts
  and writes no done marker, so every caller runs the work, one at a time,
  and the outcome is never `Trusted`. The rule is two guards in the one
  generator, not a driver flag. It is not what a "rebuild every run" build
  needs: under `"once"` a later, sequential call already re-runs, because
  it never trusts an earlier call's marker, so the key need not hash the
  inputs. `"serialize"` is for work every concurrent caller must run
  itself. Callers queue on one lock, so `waitTimeoutMs` bounds the whole
  queue ahead of a caller, not one turn.
- **`RunOnce.RunOnceFileSystem`** is the sync port: `makeDirectory`, `readText`,
  `createExclusive` (an `O_EXCL` create that answers `false` for
  "exists"), `writeText`, `remove`, `mtimeMs`, `rename` and
  `readDirectory`. A memfs-backed host satisfies it in tests.
- **`RunOnce.ProcessLiveness` is a kit-declared contract.** Core declares no
  process-identity or liveness service, and the probe needs a platform, so
  the package declares `RunOnce.ProcessLivenessShape` (`pid`, `host`,
  `isAlive(pid)`) and a `Context.Service` around it. The caller wires it:
  `NodeRunOnce.layerLiveness` from `./node` on Node, or
  `RunOnce.layerLiveness(shape)` over its own. Bind the second to a `const`; a
  parameterized layer memoizes by reference.
- **Testing.** The `Effect` driver runs over `@effected/memfs` and
  `TestClock`; the sync driver over an in-memory host whose `sleep` is
  where "another process" acts; a bounded model checker
  (`__test__/runOnceModel.ts`) explores the protocol's interleavings, in the
  suite at small bounds and at the review's full bounds through
  `lib/scripts/run-once-model-full.ts` (`pnpm --filter @effected/commands
  model:full`, offline only, never CI), and
  `__test__/e2e/RunOnce.e2e.test.ts` races four real `node` processes
  through a fixture that imports the built `dist/prod/npm/pkg`.

## Prebuilt binaries and launcher argv

`PrebuiltBinary.resolveSync(spec, host)` finds the binary a package's
`optionalDependencies` fan-out installed for this platform (the esbuild
shape). It is synchronous over a caller host, so it runs during config
evaluation or in a Node SEA sidecar.[^prebuilt-binary-ts]
`PrebuiltBinary.candidates(target)` gives the target keys most specific
first: `${platform}-${arch}-${libc}` when the libc is known, then
`${platform}-${arch}`. The first declared candidate that *resolves* wins,
so a declared musl package that is not installed falls back to the generic
one. `spec.binary` is a subpath, or a function of the target (`.exe` on
win32); when it is absent, the package's own `"."` export is the binary.
On success the result is a `PrebuiltBinary.ResolvedPrebuilt` (`path`, `packageName`,
`key`, and `command(...args)`, a core `Command` with no shell and no
launcher). When nothing resolves, `resolveSync` returns a
`PrebuiltBinaryError` describing the most actionable failure:

- `reason: "unsupportedTarget"`: no package is declared for any candidate.
- `"notInstalled"`: a `MODULE_NOT_FOUND` with the package itself absent.
- `"binaryMissing"`: the package is installed (its manifest or root
  resolves, `ERR_PACKAGE_PATH_NOT_EXPORTED` included) but holds no file at
  the subpath, or has no `"."` export when no subpath is given.
- `"unresolvable"`: any other failure, a packaging fault carried in
  `cause`.

`NodePrebuiltBinary.makeHost(anchor)` is the Node host. `anchor` must be a module of
the package that *declares* the optional dependencies (its
`import.meta.url`), because `require.resolve` finds an optional dependency
only from inside its declaring package. The target is `process.platform`
and `process.arch` plus, on Linux, the libc read once per process from the
process report header, with the report's network section excluded so slow
DNS cannot stall it.

`LocalExec.parse(argv)` is the inverse of `LocalExec.prefixes`: it returns
`Option<LocalExec.ParsedInvocation>` (`launcher`, `kind: LocalExec.ExecKind` (`exec`, `dlx` or
`script`), `binary`, `rest`).[^local-exec-ts] It is derived from the same
prefix table plus a recognition-only alias table: `npm exec` with or
without `--no --`, `npm x`, `npx -y` / `--yes`, `npx --no` /
`--no-install`, `npm run` without `--`, `npm run-script`, `pnpx`, `bunx`
with or without `--no-install`. The longest prefix wins, which tells
`npx --no -- tool` (exec) from `npx` (dlx). `prefixes` never emits an
alias. A binary that is empty or starts with `-` is no invocation (the
`ToolRefusedError` rule). Implicit forms (`pnpm vitest`) are deliberately
`Option.none()`: without the manifest they cannot be told from a script.

## Anchored module resolution

`ModuleResolver`, exported from `./node` only, is for a long-lived
Node process that loads *someone else's* copy of a package (a project's
own `vitest`, the `chalk` Ink itself imports) and has to notice when that
copy is reinstalled underneath it.[^module-resolution-ts]

- `resolve(specifier, { from, esm?, realPath? }): Option<string>`. With
  `esm`, the *calling* module's own `import.meta.resolve` is tried first,
  for packages whose `exports` have no `require` or `default` condition; a
  throw (Vite's module runner throws "not supported") or a non-`file:`
  answer falls through to CommonJS resolution from `from`. `from` is a
  module URL, a module path, or a directory (an existing one, or any path
  spelled with a trailing separator). `realPath: true` passes the answer
  through `realpathSync`, which matters only under `--preserve-symlinks`
  or with an `esm` resolver that does not follow symlinks: Node's own
  resolvers already answer with the real path. Every failure is
  `Option.none()`, and it never throws.
- `isStale(entry)`: whether a resolved absolute path or `file:` URL is
  gone from disk (a lockfile regeneration renamed the store directory). A
  bare specifier is never stale.
- `load(entry, { importer? })`: a dynamic import of a path (converted
  with `pathToFileURL`), a `file:` URL or a specifier, returning
  `unknown`; `importer` is the test seam, since a computed `import()`
  defeats `vi.mock`.
- `loadOptional(specifier, { from, esm?, realPath?, importer? })`:
  `Effect<Option<unknown>, ModuleLoadError>`, for an optional dependency
  the program works without. okfit asked for it, to load a native secrets
  scanner whose plain `Error`s name install paths.

The rulings behind `loadOptional`:

- **Not installed is `Option.none()`, never an error**, per the
  [lookup convention](../conventions/lookups-return-option.md). Resolution
  decides it, before any import, with the rule `PrebuiltBinary` uses
  (`internal/installed.ts`). So an `ERR_MODULE_NOT_FOUND` for a module the
  package itself imports is a load failure, with no reading of message
  text. An `esm` answer whose file does not exist is a miss, because
  `import.meta.resolve` never looks for the file.
- **`ModuleLoadError.reason` is `"unresolvable"` or `"loadFailed"`.** There
  is no reason for an unsupported platform: package managers skip a package
  whose `os` or `cpu` does not match (absent, so `none`), the generated
  loaders of native packages throw a plain `Error`, and
  `ERR_DLOPEN_FAILED` covers a missing shared library and an ABI mismatch
  as well as a wrong platform. `code` hands that signal on instead, and
  only when it is an upper-case constant, since a module may put anything
  in `code`.
- **The module's own text is in no default rendering.** `message` holds the
  specifier and the code. What was thrown is on `underlying`, a `Redacted`
  value, and not on `cause`, which `Cause.pretty` and `util.inspect` both
  print. `Redacted.value(error.underlying)` reads it, and encoding the error
  to JSON fails rather than carry it.
- **The namespace is `unknown`**, as for `load`: a type parameter would be
  a cast the call site does not show.

`@effected/cli-kit`'s `./ui` is the in-kit consumer: its Ink loader imports
`@effected/commands/node` lazily to resolve Ink's own chalk
([why](../decisions/ink-colour-via-inks-own-chalk.md)).

## Versioned module imports

`ModuleImport.versioned(path, { digest, maxVersions?, maxModules?, timeout?,
importer? })` imports `path?version=<digest>` when the process has not imported
that digest yet, for a long-lived process that runs code a user keeps
editing.[^module-import-ts] It is on the main entry: it needs only core's
`FileSystem` and `Path`, and `import()` is the language's.

The runtime never unloads a module, so each version is kept until the process
ends. That is why there is a cap, and why reaching it
(`ModuleImportBudgetError`, `limit` `"versions"` or `"modules"`) asks for a
restart.

- **The table is on `globalThis`, under
  `Symbol.for("@effected/commands/ModuleImport")`.** What it bounds belongs to
  the JavaScript realm, so the count must too. A service would give each layer
  build a budget of its own and module state would give each copy of the
  package one, and both raise the cap without saying so. It holds only `Map`s
  and plain promises, as
  [`NodeStore.migrateOnce`](../decisions/migrate-once-registry.md)'s registry does,
  since a copy on another Effect instance reads it; a change of shape takes a
  new key. A worker thread has its own modules and its own table.
- **The caps are each call's ceiling on the shared count**, not a private
  allowance: another caller's modules count against yours. Defaults are 64
  versions of a module and 256 modules, and a process may hold their product.
  A cap that is `NaN` refuses.
- **A module is counted by its real path**, as Node keys it, so a link is not
  a second module.
- **One import per digest.** The table keeps the promise, and concurrent and
  later calls share it. Interrupting a caller, or its timeout, stops that
  caller's wait only.
- **A failed import keeps its place**, because its source and whatever it ran
  may stay in memory. Its promise is dropped, so asking again imports the same
  URL at no further cost. Node remembers a module that threw and answers the
  same failure; one whose dependency was missing loads once it is there.

The limits its docs state are pinned against a real Node
process:[^module-import-e2e] an imported file's own imports are not versioned,
a CommonJS module answers its old exports under a new digest, and module code
runs on after a timeout. The file is read by the runtime after the caller took
the digest, so an edit in between loads under the older digest.

## A bounded child without Effect

`runBounded(command, args, options)` from `@effected/commands/node-bounded`
runs one command to completion under a deadline and resolves, never
rejects, with how it ended.[^node-bounded-ts] It exists for a program that
must not load the Effect runtime: a hook, a monitor or a launcher bundled
as plain Node. okfit's settle monitor hand-rolled it first (#1561). A
program already on Effect uses `Run` with a `timeout` instead.

It does not break [the one rule](#the-one-rule). It is not a backend for
core's `ChildProcessSpawner`, it adds no `Command` type and no service, and
nothing in the package builds on it. It is a plain function over
`node:child_process` on an entry of its own, the way `NodeToolDiscoverySync.spawnSync` is,
for the one caller core's contract cannot serve: one with no Effect
runtime to provide it. Why it is an entry of its own, beside `./node`, is
[a decision](../decisions/commands-node-bounded-entry.md).

- **The entry is one module with no relative import.** The built
  `node-bounded.js` imports `node:child_process` and `node:process` only,
  and its declarations import nothing. `__test__/entrypoints.test.ts`
  walks the built graph, with the built `./node` and `.` as the
  control that the walk finds `effect`, then copies the built package to
  a directory where `effect` cannot be resolved and runs a child through
  it there, with `./node` failing to load as that
  control.[^entrypoints-test] Never import another module of this package
  from it: `ModuleResolver` already puts `effect` behind `./node`.
- **`effect` stays a required peer of the package.** A consumer that
  imports only `./node-bounded` still installs `effect` (pnpm installs it
  automatically; npm does too) and never loads it. A bundled script
  carries none of it.
- **The result is a tagged union, and a failure to run is a value.**
  `Exited` (a code, zero or not), `Killed` (a signal the helper did not
  send), `TimedOut` (the deadline fired), `Stopped` (the caller's
  `AbortSignal`, a parent signal, or the output cap under
  `onOverflow: "terminate"`) and `SpawnFailed` (`ENOENT`, a refused
  argument, an option out of range). `TimedOut` and `Stopped` carry
  `escalated` and the child's own `code` or `signal`, since a child that
  handles `SIGTERM` may still exit cleanly.
- **`SIGTERM` at the deadline, `SIGKILL` after `graceMs`, then one more
  `graceMs` to be reaped.** Outside Windows the child is spawned
  `detached`, so it leads a process group, and both signals go to the
  group: a grandchild dies with it. A grandchild that left the group and
  holds the output pipe cannot hold the call: after the last grace
  period the pipes are destroyed and the call resolves.
- **The parent's own `SIGTERM` and `SIGINT` stop the child, and the
  signal is handed back.** A child in its own group is not reached by a
  terminal's Ctrl-C, so the helper listens while the child runs and
  removes its listeners when the call resolves. A listener replaces the
  signal's default action, so if a parent signal arrived and no other
  listener for it remains, the helper sends that signal to the parent
  again once the child is gone. A program with no handler still dies by
  the signal; one with a handler had it called as usual and is left
  alone. A second parent signal during the grace period sends `SIGKILL`
  at once. `parentSignals: []` turns all of it off.
- **Each captured stream keeps at most `maxOutputBytes`** (1 MB by
  default) and sets `stdoutTruncated` or `stderrTruncated`; the rest is
  read and dropped so the child never blocks on a full pipe.
- **Durations are validated, and a deadline past Node's longest timer is
  clamped.** `setTimeout` fires after one millisecond for a delay over
  2^31-1, which would turn a very long deadline into an immediate kill.
- **`host` is the test seam**, in the shape of `@effected/kit`'s
  `ProcessGuard` host: the process whose signals are heard and re-raised,
  and an optional `setTimer`. The tests fire the deadline and grace
  timers by hand once the child reports it is ready, so no test waits on
  or reads a clock.[^node-bounded-test]

What it does not do: no stdin, no shell, no streaming of output while the
child runs, no retry, no redaction, and a parent killed with `SIGKILL`
leaves the child running in its own group.

## Test doubles

`ToolDiscovery.makeTest` / `layerTest` follow the kit convention: every
unstubbed member dies naming itself, because a fabricated `ToolDiscovery.ResolvedTool`
would leak into consumer logic as fact. `LocalExec.makeTest` deliberately
does not, and that is a recorded exception: its one member has a correct
real answer for the unstubbed case (`Option.none()` *is* the global-only
wiring, not a fabrication). The test for whether a default is admissible is
"would a real implementation legitimately answer this?", never "is it
convenient".

`ScriptedSpawner`, from `./testing`, is a public scripted double of core's
`ChildProcessSpawner` — `make(script)` returns a layer plus the spawn log,
with functions building the two common spawn-failure `PlatformError`s, and a
`signal` field on a scripted result for a process a signal ended (`Signaled`
from `exitStatus`, a failed `exitCode`, as a platform backend reports one). A `hang: true` process stays running (`isRunning` true, `exitCode` never
resolving) until a kill ends it: a kill with a signal the result's `trap` does
not list settles it as `Signaled` with that signal, a trapped signal is
recorded and the process runs on (the shape of a child that ignores
`SIGTERM`), and `SIGKILL` cannot be trapped. Each `ScriptedSpawner.SpawnRecord` lists the
signals its handle's `kill` delivered to a running process in `kills`. A kill
of a process that has already ended (one that does not hang, or a hanging one
a kill already ended) fails with an `Unknown` `PlatformError` from `kill` and
is not recorded, because core's Node backend does the same: once the child's
exit is recorded its group signal fails with `ESRCH`, its fallback
`ChildProcess.kill` returns `false`, and the kill fails with no signal
delivered (probed against `@effect/platform-node` while closing the
test-double gap `Run.stream`'s bounds left). `Run.stream`'s finalizer reads
`isRunning` before it stops a child for that reason, and `stopChild` ignores a
failed kill. The scripted `kill` returns at
once and ignores `forceKillAfter`, so a test of an escalation drives the grace
from the run's side with a `TestClock`. `stdout` and `stderr` may be a list of
`ScriptedSpawner.ScriptChunk`s, each emitted as its own chunk (a line, a CRLF or a UTF-8
sequence split across a boundary), and a `{ data, delay }` chunk arrives once
its delay has passed on the `Clock`, counted from the chunk before it, so a
`TestClock` stages output that keeps arriving while a timeout's stop waits.
The handle's `all` merges two timed streams as their chunks arrive and serves
untimed ones stdout first. A delay never holds the exit of a process that
does not hang (pair it with `hang` for a child still running while it
writes), and a kill does not cut a chunk still to come. It is
not an exception to the one rule: it implements nothing for production, it
*provides* core's own contract from a caller's script, the test-side
analogue of `makeTest` on a service. The spawn log records whether `unref`
actually ran, which is what lets a consumer test pin `Run.detach`'s
ordering. Every recorder is `Effect.suspend` / `Effect.sync`-wrapped, so
a spawn is logged when the effect *runs*, never when it is merely
constructed — an eager recorder would report calls that never happened,
and the double's own suite pins the distinction along with the `unref`
flag.[^scripted-spawner][^scripted-spawner-test] A record holds what was
passed, not an unwrapped copy: `ScriptedSpawner.SpawnRecord.args` is
`ReadonlyArray<CommandLine.Word>` (`string | Redacted<string>`) and an `env`
value may be `Redacted<string>`, so a record never holds a secret as text
(`String` and `JSON.stringify` show `<redacted>`). A `ScriptedSpawner.SpawnScript` still
receives `ReadonlyArray<string>`, with a `Redacted` argument as
`"<redacted>"`. Standard commands only —
a piped command reaching it dies loudly naming the workaround, because
scripting a pipeline honestly means modeling core's `PipeOptions` routing
and dying beats a silently wrong answer.

## What this package deliberately does not do

- **No `Command` type and no runner service.** Core declares both;
  `ToolDiscovery.ResolvedTool.command(...)` returns a core `Command` and `Run` is free
  functions over it.
- **No spawner backend, no platform layer, no shell helper.** A
  misbehaving backend is fixed upstream, not shimmed here; a consumer
  running a configured command string builds `ChildProcess.make("sh",
  ["-c", str])` itself and owns the injection surface.
- **No `PrebuiltBinary` version check.** A resolved binary's own version
  is not compared with anything; an `expectVersion` check was considered
  and not built.
- **No package-manager detection, and no filesystem scan in
  `ToolDiscovery`.** The first is inverted to `LocalExec`; the second is
  unnecessary, because probing by spawn answers whether a tool is here.
  `ExecutableLookup` reads `PATH` for the other question, which file it names.
- **No process supervision, no readiness polling.** `detach` and
  `detachSettled` hand back a pid and stop. `runBounded` signals only the child it spawned itself,
  inside the one call that owns it. The reap half and the poll-until-predicate helper are
  `@effected/github-actions`'. `RunOnce`'s signal-0 liveness probe is not
  supervision: it only asks whether a lock owner exists.
- **No archive helper.** An honest archive API is not a `tar` wrapper — it
  has to answer determinism (mtimes, uid/gid, entry order), `bsdtar`
  -versus-GNU flag divergence and whether extraction is in scope — so
  shipping one here would sink that design into the wrong package.
- **No ambient `cwd`, no `process.env` reads, no `node:` imports** on the
  main entry.
- **Version constraints on a `Tool` stay deferred.** The hazard is
  asymmetric: refusing a tool that works because `tar (GNU tar) 1.35` is
  not a bare semver is worse than not checking at all.

See also
[`RunOnce` trusts only observed owners](../decisions/run-once-trust.md),
[the workspaces edge inverts rather than dragging four packages integrated](../decisions/commands-workspaces-edge-inverts.md)
and
[the limitations this package deliberately does not lift](../limitations/commands-no-process-supervision.md).

## Observability

Named `Effect.fn` spans on every public fallible boundary, stable
identifiers only in annotations — the executable name (`ExecutableLookup.find`
records it once it is known to be a bare name; `ModuleImport.versioned` records
nothing, its path being a location), argc, the resulting
exit code, the tool name and resolved source — and never argv values and
never captured output, since argv is where secrets appear; the span exits
hold none either (see [Errors](#errors)). Keys are
`effected.commands.*` from the `Attr` registry. Two metrics from
`src/internal/metrics.ts`, `effected.commands.spawn.count` (tagged
`exit_class`: `zero`, `nonzero`, `signal`, `cancelled`, `spawn_failed`; a
child a signal ended counts `signal`, read from its exit status) and
`effected.commands.spawn.duration`, record each process the collecting
`Run` members wait on. A spawn that produces no process (a missing
executable, a permission refusal) counts as `spawn_failed` and records no
duration. `Run.stream` counts its child once, by the exit it read at the
end or by how the stop ended a child its consumer abandoned; `Run.detach`
and `Run.detachSettled` record nothing (see
[uncounted subprocess paths](../limitations/uncounted-subprocess-paths.md)).
The stop of a timed-out or over-limit child is one more span at Debug,
`effected.commands.deadline.stopChild`, annotated with `stop_reason` and
`escalated`. No logging inside the combinators.

## Testing

`@effect/vitest`, `it.effect`, `assert.*` — never `expect`; tests in
`__test__/`, e2e under `__test__/e2e/`.

- Unit suites stub core's spawner with the public `ScriptedSpawner`, which
  is why the double is itself directly tested: it is load-bearing
  machinery for every suite here and downstream. The spawn log is what
  makes "cached", "concurrent resolves share one probe" and "the guard
  refuses before any spawn" real assertions about probe counts rather
  than plausible ones.
- Redaction gets a property test, not examples: no rendered message, no
  `args` array and no captured stream ever contains a secret's value.
- e2e runs real processes through `@effect/platform-node`: the ENOENT →
  `NotFound` mapping the whole absence classification rests on, the
  dual-stream backpressure deadlock, and `detach` surviving its scope both
  ways.
- Run vitest from the repo root. From inside the package vitest does not load
  the root config, so a project-filtered run fails at startup with
  `No projects matched the filter` (exit 1).

Build through `pnpm build --filter @effected/commands`, never the raw
script. The bundler's default config carries the narrow `_base` suppression for the
synthesized class-factory bases; never widen it. A genuine
`ae-unresolved-link` warning is fixed, not suppressed: correct the link, or
spell the name in backticks.

## Consumers

- **`@effected/workspaces`** — implements `LocalExec`, the inbound edge
  the inversion exists for; also a `Run` caller, since
  `ConfigDependencyHooks.layerSubprocess` runs its replay child through
  `Run.jsonLine`.
- **`@effected/npm`** — `PackagePublish` runs `npm publish` through `Run`,
  with the publish token in `Run.Options.redact`.
- **`@effected/github-actions`** — the general-purpose runner behind
  action work, plus the owner of the two lifecycle halves this package
  declines.
- **`@effected/cli-kit`** — a regular dependency; its `./ui` Ink loader
  imports `./node`'s `ModuleResolver` lazily, and nothing in cli
  imports the main entry.
- **[savvy-web/systems](../consumers/systems.md)** — `silk-effects`'
  lint-staged handlers (savvy-web/systems#471) run the sync facade, the
  consumer `ToolDiscoverySync.make` was built for (effected#1100).

[^scripted-spawner]: `packages/commands/src/testing/ScriptedSpawner.ts` — the
    module comment on lazy recorders, and the `unref: Effect.sync(...)`
    that flips the record's `unrefed` flag only when it runs.
[^scripted-spawner-test]: `packages/commands/__test__/ScriptedSpawner.test.ts`
    — "records spawns in call order, only when the effect actually runs"
    and "unrefed flips only when the handle's unref actually RUNS".
[^tool-resolution-ts]: `packages/commands/src/internal/toolResolution.ts` —
    `probeFromRun`, which reads a non-zero local exit as absent.
[^tool-discovery-sync-ts]: `packages/commands/src/ToolDiscoverySync.ts` —
    `ToolDiscoverySync.make`, `SyncSpawn`, `ToolSyncResolutionFailure`.
[^node-bounded-ts]: `packages/commands/src/node-bounded.ts` — `runBounded`
    and its option and result types; the only imports are
    `node:child_process` and `node:process`.
[^node-bounded-test]: `packages/commands/__test__/node-bounded.test.ts` —
    exit, deadline, escalation, process group, output cap, spawn failure,
    abort and parent-signal cases over real `node -e` children.
[^node-ts]: `packages/commands/src/node.ts`, over the modules in `packages/commands/src/node/`.
[^entrypoints-test]: `packages/commands/__test__/entrypoints.test.ts` — the
    main entry's module graph excludes the modules behind `./node` and every
    `node:` import, with a positive control that `./node` does import `node:`.
[^run-once-ts]: `packages/commands/src/RunOnce.ts` — `RunOnce.Options`, `RunOnce.Outcome`, `RunOnce.ProcessLiveness`.
[^prebuilt-binary-ts]: `packages/commands/src/PrebuiltBinary.ts` —
    `PrebuiltBinary.resolveSync` and `PrebuiltBinaryError`.
[^module-resolution-ts]: `packages/commands/src/node/ModuleResolver.ts` —
    `ModuleResolver.resolve`, `isStale`, `load`,
    `loadOptional`.
[^executable-lookup-ts]: `packages/commands/src/ExecutableLookup.ts` —
    `ExecutableLookup.find`, `isExcluded`.
[^executable-lookup-test]: `packages/commands/__test__/ExecutableLookup.test.ts`
    — the failed-read, Windows and real-disk cases.
[^module-import-ts]: `packages/commands/src/ModuleImport.ts` —
    `ModuleImport.versioned` and the `TABLE` key.
[^module-import-e2e]: `packages/commands/__test__/e2e/ModuleImport.e2e.test.ts`
    — each documented limit, over Node's own loader.
[^local-exec-ts]: `packages/commands/src/LocalExec.ts` — `LocalExec.parse`. Its
    alias table is in `packages/commands/src/internal/launcher.ts`.
[^effect-stream]: `.repos/effect/packages/effect/src/Stream.ts` — `limitBytes`,
    which converts the limit with `ByteSize.fromInputUnsafe`.
[^veil-ts]: `packages/telemetry/src/SpanVeil.ts` — `SpanVeil.veil`, `SpanVeil.unveil` and
    the `WeakMap` holding the real values.
