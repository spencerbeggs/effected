# `DetachedProcess.reap` and `ChildEnv`

## The reap guard: a guard only a well-typed caller can trip is not a guard

`DetachedProcess.reap` takes a **plain `number`**, not the branded
`ProcessId`, and that's deliberate:

```ts
static readonly reap = Effect.fn("effected.github_actions.DetachedProcess.reap")(function* (pid: number, signal: NodeJS.Signals = "SIGTERM") {
  yield* Effect.annotateCurrentSpan({ [Attr.processId]: pid });
  if (!Number.isInteger(pid) || pid <= 0) {
    return yield* Effect.fail(new InvalidPidError({ pid }));
  }
  return yield* Effect.suspend(() => {
    try {
      process.kill(pid, signal);
      return Effect.succeed(true);
    } catch (cause) {
      return isErrno(cause, "ESRCH") ? Effect.succeed(false) : Effect.fail(new DetachedSignalFailedError({ pid, cause }));
    }
  });
});
```

`DetachedProcessError` is a **union type alias**, not a class: one class
per failure (`DetachedLogUnavailableError`, `DetachedSpawnFailedError`,
`InvalidPidError`, `DetachedSignalFailedError`, `DetachedNotReadyError`).
Construct the member, never `new DetachedProcessError({ reason })`, and
discriminate on `_tag` rather than a `reason` field — which also means
`Effect.catchTag` recovers from **one** of these failures at a time, not
all five.

The value arrives as **text**, read back out of `GITHUB_STATE` by a `post`
phase that holds no `ChildProcess` handle to the child it started in
`main` — the type system stopped applying the moment the pid crossed that
process boundary, so a parameter typed `ProcessId` would only prove the
guard exists for callers careful enough not to need it.
`process.kill(0, …)` signals the caller's **entire process group**;
`process.kill(-1, …)` signals **every process the runner's user owns**. An
absent state key, a truncated file, or a failed numeric parse all decode
to `0` — the exact value most likely to arrive unguarded — so on a GitHub
runner, an unguarded reap of a bad pid takes down the job that's running
it, not just the child.

The test that proves the guard asserts on the **spy**, not the failure:

```ts
it.effect("refuses pid 0 WITHOUT signalling anything", () =>
  withKillSpy(
    () => true,
    (calls) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(DetachedProcess.reap(0));
        assert.instanceOf(error, InvalidPidError);
        assert.lengthOf(calls, 0, "process.kill must not have been called at all");
      }),
  ),
);
```

A test that only checked the effect failed would pass against an
implementation that signalled the whole group and *then* reported the
error — exactly the bug this guard exists to prevent. A sibling test
proves a **positive** pid *does* reach `process.kill`, so the zero-calls
assertion above isn't passing because the guard refuses everything — the
control matters as much as the assertion it's controlling for.

**`ProcessId` is the other half**, and it's core's brand, not this
package's own:

```ts
export const ProcessId = Schema.Number.pipe(
  Schema.check(
    Schema.makeFilter((value) =>
      Number.isInteger(value) && value > 0 ? undefined : "Expected a positive integer process id",
    ),
  ),
  Schema.brand("ProcessId"),
);
```

It decodes to `ChildProcessSpawner.ProcessId` — the subprocess vocabulary
belongs to core, and this package doesn't get to re-declare it — but
core's own constructor applies **no runtime check**: producing a
`ProcessId` from a value the spawner just handed back succeeds
unconditionally, correctly, because there's nothing to validate about a
pid the OS just returned. That's exactly wrong for one that's been
through a text file. This package's own `ProcessId` schema is the missing
validating constructor, refusing the bad value **on the way out of
`ActionState`** — before it can ever reach `reap` — so the runtime guard in
`reap` is the second of two defenses, not the only one.

## `ChildEnv`: safely prepending directories to a child's `PATH`

`ChildEnv` is a pure, total, service-free class. Its first job is the one recurring
need a `DetachedProcess.spawn` caller (or any spawn call adding a
directory to `PATH`) hits three ways at once:

- **`env` without `extendEnv: true` replaces the child's whole
  environment** — core's spawn options treat `env` as a replacement, not a
  merge, unless `extendEnv` says otherwise, so a bare `{ env }` costs the
  child everything, including the `PATH` being extended.
- **Windows spells it `Path`, and casing decides who wins** — the
  environment block is case-insensitive on `win32`, and Node's merge keeps
  the lexicographically first spelling, an undocumented internal detail
  nothing obliges it to keep. `ChildEnv.pathKeyOf(base, platform)` finds the base's
  own casing on `win32` (`Path`, `PATH`, or `PATH` when absent) and writes
  through it, rather than gambling on the dedupe. Off `win32` it answers the
  exact `PATH`, because a POSIX child reads no other spelling.
- **`.cmd` shims need a shell** — the Node/Windows spawn hazard tracked as
  CVE-2024-27980: spawning a `.cmd`/`.bat` shim without a shell lets
  argument content reach `cmd.exe`'s own parsing rules, an injection risk
  a shelled spawn closes. `ChildEnv.needsShell(platform)` is that
  predicate, kept separate because it belongs on the spawn call, not in
  the environment.

`ChildEnv.prependPath(dirs, { base, platform })` answers a `PathPrependEnv`
— `{ env, extendEnv: true }` as **one value**, never `env` alone — with
the platform's delimiter (`;` on `win32`, `:` elsewhere) and no empty
trailing entry for an absent inherited `PATH`. `base` and `platform` are
**required**, not defaulted: this module reads nothing ambient, the same
invariant `ActionEnvironment` enforces for `process.env` generally. Two
compositions: spread the whole pair into a spawner call's options, or
merge `.env` alone over the parent's own block (`DetachedProcess.spawn`'s
shape).

## `ChildEnv.withhold`: keeping the action's own variables out of a child

An action's process holds variables the runner set for the action alone:
every `INPUT_*`, every `STATE_*`, and the job's service credentials
(`ACTIONS_RUNTIME_TOKEN`, `ACTIONS_ID_TOKEN_REQUEST_TOKEN` and the URLs
they are spent at). A command the action spawns inherits all of them
unless the action builds its environment by removal.

**Overriding a variable to `""` under `extendEnv: true` does not unset
it.** The name is still set, so `[ -v NAME ]` and `"NAME" in os.environ`
still find it, and an override cannot reach a name the action does not
know in advance, such as an `INPUT_*` the workflow passed but `action.yml`
never declared.

Build the whole environment instead, from `ActionEnvironment`'s `all`
(every variable verbatim, with any enclosing `withEnv` merged over it):

```ts
const environment = yield* ActionEnvironment;
const child = ChildEnv.withhold(yield* environment.all, {
  ...ChildEnv.actionPrivate,
  platform: process.platform,
});
const command = ChildProcess.make("npm", ["test"], child);
```

- `ChildEnv.withhold(base, { names?, prefixes?, platform })` answers a
  `WithheldEnv`, `{ env, extendEnv: false }` as **one value**: spread the
  whole pair, because `extendEnv: true` merges the parent's block back in
  and every withheld variable returns with it.
- `ChildEnv.actionPrivate` is the ready-made set, `{ names, prefixes }`:
  the six `ACTIONS_*` credential and endpoint names and the prefixes
  `INPUT_` and `STATE_`. It lists what the runner sets, not what a
  workflow adds: withhold a secret the workflow passed through `env:` by
  adding its name (`names: [...ChildEnv.actionPrivate.names, "NPM_TOKEN"]`).
- A name matches whole and a prefix matches the start of a name. On
  `win32` both match whatever the casing, as a child's own lookup does;
  elsewhere they match exactly.
- Add variables through the `set` option, never by spreading over `env`
  afterwards: the answer stays one pair, so no hand-built
  `{ env, extendEnv }` can drop the flag. `set` is applied after the
  removal and after `prependBasePath`, so it can re-grant a withheld name (the caller's explicit
  grant), and an `undefined` value in it removes the variable. On `win32`
  an addition replaces every spelling of its name and is written under
  the spelling the environment already holds, so the child never gets two
  case-colliding keys; elsewhere names match exactly.
- To prepend to the child's `PATH` as well, pass the directories as
  `prependPath`:
  `ChildEnv.withhold(base, { ...ChildEnv.actionPrivate, platform, prependPath: dirs })`.
  It is applied last, by `ChildEnv.prependPath`'s rules, to the `PATH` the
  child would otherwise receive: a `PATH` in `set` is the value prepended
  to, and an absent one (none in the base, withheld, or removed by `set`)
  gives the directories alone. `Secret.forChildEnv(...)`'s answer slots
  into `set`.
- **`prependBasePath` is the same prepend at the other end of the order.**
  The order is the removal, `prependBasePath`, `set`, then `prependPath`. A
  `PATH` in `set` replaces a `prependBasePath` prepend whole and is prepended
  to by `prependPath`. Pass the directories as `prependBasePath` for a default
  `PATH` that the caller's own `PATH` overrides outright:
  `prependBasePath: dirs` with `set: { PATH: own }` gives `own`, where
  `prependPath: dirs` would give `dirs` in front of `own`.
- **Never pass `ChildEnv.prependPath(...).env` to `withhold` as the base.**
  It is the `PATH` entry alone, so the child receives an environment of
  one variable.
- `ChildEnv.runnerFiles` names the runner's per-step command files
  (`GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE`,
  `GITHUB_STEP_SUMMARY`, `GITHUB_ARTIFACTS`, `GITHUB_ARTIFACTS_LIST`). It
  is not in `actionPrivate`, because a child meant to set outputs or
  write the job summary needs them. Withhold them from a child that has no
  business in the step's outputs:
  `names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles]`.

## `ChildSpawn`: the same defaults as one command-options value

`ChildSpawn.options({ base, platform, cwd?, withhold?, set?, share?, prependBasePath?, prependPath?, killGrace? })`
builds a child's whole `ChildProcess` command options from `ChildEnv.withhold`
over `base`, withholding `ChildEnv.actionAndStepPrivate` unless `withhold`
replaces it whole (start from the preset to add a name). The answer also
fixes `extendEnv: false`, `stdin: "ignore"`, `stdout` and `stderr`
`"inherit"`, and a `forceKillAfter` of `killGrace` (five seconds by default). It
sets no `shell`: add `shell: true` where `ChildEnv.needsShell` says so.
The environment is built in this order: the removal, `prependBasePath`, `set`,
`share`, then `prependPath`.

`ChildSpawn.isolateRunnerFiles(directory, { share? })` is scoped. It writes an
empty file for each of `ChildSpawn.replaceableRunnerFiles` (the runner files
but `GITHUB_ARTIFACTS_LIST`) that is not in `share`, under a fresh directory
inside `directory`, removes them when the scope closes, and answers a `set`
overlay that points the child at them, so its writes never reach the step.
Read what it wrote from those paths before the scope closes. **The removal is
best-effort and never fails the caller**: a child can leave the directory
impossible to remove (it took the write permission away, or a process it left
behind still writes there), and a removal that fails is one `Debug` log line
that names no path, with the caller's own result standing. The directory is
then left for the runner's cleanup of its temporary directory.

`ChildSpawn.isolated(directory, options)` makes both from one `share` list: a
scoped effect answering `{ files, options }` (an `IsolatedChildSpawn`), the
throwaway files it made, keyed by variable, and the command options from
`ChildSpawn.options(options)` with those files laid under `options.set`. Read
what the child wrote from `files` before the scope closes. Prefer it to pairing
the two primitives, since the two calls can then never be handed different
lists.

Share one of the step's own files on purpose by naming it in `share`, a
`RunnerFileName` list, in `isolated`, or in both primitives with the same list:
no stand-in is made for it and the child is handed `base`'s value, or none when
`base` holds none. **A name in `share` beats `set`**: the child gets the step's
own value whatever `set` says for that name, so a throwaway file made without
the same `share` list can never stand in for a file the child was meant to
share. To give the child a value of your own for a runner file, set it and
leave the name out of `share`. A `set` entry still replaces a throwaway file
from `isolated`, and a name that is not a runner file is ignored in `share`, so
`share` never hands a child a credential or an input. `GITHUB_STEP_SUMMARY` is
the usual one; sharing `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH` or
`GITHUB_STATE` lets the child write the action's outputs, the job's
environment and `PATH`, or the state its later phases read.
