# Actions state and secrets

Everything in `@effected/github-actions` that crosses a phase boundary, or that must not leak. Each phase (`pre`/`main`/`post`) is a **separate process**; GitHub's own mechanism for carrying a value between them is a write-only file (`GITHUB_STATE`) whose entries the runner republishes to the next phase as `STATE_<key>` environment variables. That asymmetry — write through a file, read through the environment — is why `ActionState` is a service rather than a pair of helper functions.

Load [services and layers](../../effect/references/services-layers.md) before you shape a service or layer, [idioms](../../effect/references/idioms.md) before you handle a typed error, a `Cause` or a `Scope`, and [Schema](../../effect/references/schema.md) before you encode state. This page carries only the Actions-specific instance of those rules.

## What you have

| Construct | Import | Reach for it when |
| --- | --- | --- |
| `ActionState.save` / `.get` / `.getOptional` | `import { ActionState } from "@effected/github-actions"` | round-tripping an ordinary, non-secret value across `pre`/`main`/`post` |
| `ActionState.saveSecret` | same | persisting a value that came from a `Redacted` across the phase boundary |
| `Secret.forChildEnv` / `.forRunnerFile` / `.forSigning` / `.forProcessEnv` / `.mask` / `.adopt` | `import { Secret } from "@effected/github-actions"` | the one module that turns a `Redacted` into a plaintext string, masking first |
| `DryRun.guard` | `import { DryRun } from "@effected/github-actions"` | running a mutation for real, or logging and returning a fallback in a rehearsal |
| `DetachedProcess.reap` | `import { DetachedProcess } from "@effected/github-actions"` | signalling a child process by a pid read back out of `GITHUB_STATE` |
| `ChildEnv.prependPath` | `import { ChildEnv } from "@effected/github-actions"` | safely extending a spawned child's `PATH` across platforms |
| `ChildEnv.withhold` + `ChildEnv.actionPrivate` | same, with `ActionEnvironment`'s `all` as the base | running a command that must not inherit the action's inputs, state or runner tokens; its `prependPath` option prepends to that child's `PATH` in the same call |
| `BlobEnvelope` | `import { BlobEnvelope } from "@effected/github-actions"` | framing bytes with caller-owned metadata before they reach a cache or blob store — full treatment in [action caches and artifacts](cache-and-artifacts.md)' `references/blob-stores.md` |

## Standards

- **Choose `ActionState` vs `ActionOutputs` mechanically, not stylistically.** `ActionState` crosses `pre → main → post` of the *same* action and never persists past the run; `ActionOutputs` crosses one step to a *later* step (possibly a different action) via `with:` outputs. A provisioned token or a detached child's pid is state; a value the workflow author wired into `steps.<id>.outputs.<name>` is an output.
- **Design every state field's encoded form as plain JSON.** Use `Schema.OptionFromNullOr`, never `Schema.Option`, for an optional field — the latter's encoded form is an `Option` instance, not a JSON primitive, and the failure lands one phase later than the mistake.
- **Call `saveSecret` for anything that came from a `Redacted`, ever; call plain `save` for everything else.** Only `saveSecret` masks before persisting. `GITHUB_STATE` is plaintext by GitHub's protocol, so the mask coupled to the write is the only defense a persisted secret gets.
- **Let `Secret.ts` be the only place a `Redacted` becomes a string.** When a genuine third need for a raw secret shows up, add a member to `Secret` rather than granting an exception elsewhere — masking and declassifying are the same call by design.
- **Give `DryRun.guard` a real fallback, always.** The fallback is required, not optional, so a rehearsal's return value is a design decision, not an afterthought.
- **Validate a pid on the way *out* of `ActionState`, and again in `DetachedProcess.reap`.** A pid that crosses a text-file boundary has already lost whatever type safety it had; guard it at both ends rather than trusting the second guard alone.
- **Audit every ported error channel for whether it can actually fire.** A channel wrapped around a body that can never throw is worse than no channel — delete the reason from the signature, or write a test that fires it.

## Footguns

- An `Option` field encoded with `Schema.Option` instead of `Schema.OptionFromNullOr` reports success in `main` and fails to decode in `post` — the mistake and its failure land in different phases. Before you add a field to a cross-phase state bundle, load [cross-phase-state.md](state-and-secrets/cross-phase-state.md).
- `DetachedProcess.reap` takes a plain `number`: an absent state key, a truncated file, or a bad parse all decode to `0`, and `process.kill(0, …)` signals the caller's entire process group. Before you reap a process from saved state, load [detached-processes.md](state-and-secrets/detached-processes.md).
- `env` passed to a spawn call without `extendEnv: true` replaces the child's whole environment, including the `PATH` a caller meant to extend. Before you pass `env` to a spawn or extend a child's `PATH`, load [detached-processes.md](state-and-secrets/detached-processes.md).
- A spawned command inherits every `INPUT_*`, every `STATE_*` and the job's `ACTIONS_*` tokens, and overriding one to `""` leaves the name set. Before you run a command that is not the action's own code, load [detached-processes.md](state-and-secrets/detached-processes.md) and build its environment with `ChildEnv.withhold`. `ChildEnv.actionPrivate` alone leaves the step's command files (`GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`) writable; withhold `ChildEnv.actionAndStepPrivate` for a child that must not speak for the step at all.
- A child raced against a timeout needs a kill grace, or it can outlive the SIGTERM: closing its scope sends `killSignal` and then, with no `forceKillAfter`, waits for the exit with no limit, so a child that ignores SIGTERM holds the step open. Build the command's options with `ChildSpawn.options({ base, platform, killGrace? })`, which sets `forceKillAfter` (five seconds by default) beside an action's other child defaults, and run it through `@effected/commands`' `Run` with the same grace as `Run.Options.killGrace`: `Run.exitCode(command, { timeout, killGrace })`. `Run.Options.timeout` and `killGrace` run on the Effect `Clock`, so a `TestClock` drives them; the command's own `forceKillAfter`, which bounds the release when an interruption from outside closes the run's scope, and core's one-second wait on the child's process group after each signal run on native time (`Date.now` and `setTimeout`). Load [detached-processes.md](state-and-secrets/detached-processes.md) for the environment half.
- An `::add-mask::` line spells its secret, so it leaks wherever the runner is not parsing the step's stdout: a detached worker, or an action whose children write to its stdout and can print `::stop-commands::`. Before you mask in a worker, or issue OIDC tokens in an action that runs other processes on its stdout, load [secrets.md](state-and-secrets/secrets.md).
- `BlobEnvelope`'s wire format, five-reason error union, and why a legacy raw blob decodes as a clean miss rather than garbage live in [action caches and artifacts](cache-and-artifacts.md), not here — don't re-derive the frame shape from this page's description alone.
- **A `Schema.Redacted` field persisted as JSON round-trips to the literal string `<redacted>`.** This is core Effect behavior, not a kit choice, and it is silent — the write succeeds, the read succeeds, and the value is garbage. Probed (`Schema.Redacted` encode → an object whose `JSON.stringify` is `"<redacted>"`; `Schema.RedactedFromValue` encode → `"s3cret"`):

  ```text
  Schema.Redacted(Schema.String)      encode -> a Redacted object
                                      JSON.stringify of that -> "<redacted>"
  Schema.RedactedFromValue(Schema.String)  encode -> "s3cret"   (the real value)
  ```

  `Redacted`'s own `toString`/`toJSON` are what emit the sentinel, so **anything** that serializes a `Redacted` — `JSON.stringify`, a log line, a state field — gets `<redacted>` rather than the secret. That is the right default and the reason it exists. But it means `Schema.Redacted` is the wrong schema for a value you intend to read back: use **`Schema.RedactedFromValue`**, whose encoded form *is* the underlying value (and which takes `disallowEncode` when you want the write to fail loudly instead). In an Actions context that round trip is `ActionState.saveSecret` on the way in — it masks before persisting — and `ActionState.get` / `getOptional` on the way back out. One consumer lost real time to a token-theft theory before finding the sentinel was simply the encoder's output.

## Additional resources

- [references/cross-phase-state.md](state-and-secrets/cross-phase-state.md) — `ActionState`'s full shape and round-trip mechanics, the `ActionState`-vs-`ActionOutputs` decision table in full, `DryRun`'s safe-default contract, and the failure-channel discipline that decides demote-vs-die before a `Cause` ever reaches `Action.run`. Load when: designing a state bundle, choosing between state and outputs, or auditing an error channel.
- [references/secrets.md](state-and-secrets/secrets.md) — `Secret`'s six members in full, the two cases where a mask line is itself the leak (a detached worker, and a child that stops workflow commands) with `OidcTokenIssuer.layerUnmasked`, the v4 fact that keeps the seam small (`HttpClientRequest.bearerToken` accepting a `Redacted` directly), the structural scan that proves only `Secret.ts` unwraps one, and `@effected/commands`' `Redaction` for value-based scrubbing. Load when: adding a new place a secret needs to leave `Redacted`, or reviewing a suspected leak.
- [references/detached-processes.md](state-and-secrets/detached-processes.md) — `DetachedProcess.reap`'s bare-pid guard and its test discipline, `ProcessId`'s validating constructor, and `ChildEnv`'s three PATH-prepending traps (`extendEnv`, Windows casing, `.cmd` shim shells), and `ChildEnv.withhold` for a child environment without the action's inputs, state and runner tokens. Load when: spawning or reaping a detached child process, prepending to a child's `PATH`, or running a command that must not inherit the action's own variables.
