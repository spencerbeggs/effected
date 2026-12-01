# The exit-code contract

Loaded from [CLIs](../cli.md). Covers why a non-zero exit comes from the program failing, the `CliError` union, the WRONG/RIGHT shape of a usage-error check, `CliRuntime.main`'s assembly order, the code table, and exit codes by tag (`exitCodes`, `FailureDetails.exitCode`).

## The exit-code contract

`effect/cli` never calls `process.exit`. The non-zero exit comes from
the **program failing** — the runtime maps a failed effect to a non-zero status.
Everything follows from that one fact:

> **A usage error must FAIL. A no-match result must NOT.**

`CliError.UserError` is the general-purpose failure for "the user asked for
something invalid". The full `CliError` union is nine members
(`CliError.ts:157`): `UnrecognizedOption`, `DuplicateOption`, `MissingOption`,
`MissingArgument`, `UnexpectedArgument`, `InvalidValue`, `UnknownSubcommand`,
`ShowHelp`, `UserError`. An exhaustive `catchTags` or `Match` that omits any
one of these nine will not compile — write the exhaustive check against the
full union rather than a partial list assembled from memory.

~~~ts
import { Effect } from "effect"
import { CliError } from "effect/cli"

declare const input: string
declare function isValid(value: string): boolean

// WRONG — logs the problem and returns void. The effect SUCCEEDS, so the
// process exits 0 and CI treats the broken invocation as a pass.
Effect.gen(function* () {
  if (!isValid(input)) {
    yield* Effect.logError(`bad --target: ${input}`)
    return
  }
  yield* Effect.log("target is valid")
})

// RIGHT — a usage error is a FAILURE.
Effect.gen(function* () {
  if (!isValid(input)) {
    return yield* Effect.fail(new CliError.UserError({ cause: `bad --target: ${input}` }))
  }
  yield* Effect.log("target is valid")
})
~~~

This is not a hypothetical: a review found usage errors exiting 0 in exactly this
shape. Logging feels like reporting; to the shell it is silence.

The other half of the rule is just as load-bearing. **A query that legitimately
matches nothing is a success, not a usage error.** "No versions satisfied the
range" is a *result* — print it and exit 0. Failing it teaches users' CI to treat
an honest empty answer as a broken invocation. Ask: did the *user* do something
wrong (fail), or did the *world* simply not contain what they asked for (succeed)?

## `CliRuntime.main` assembles the whole program, in one order

`CliRuntime.main(program, { platform, env?, logger?, render?, exitCode?,
exitCodes?, usageExitCode?, helpOnUsageError?, renderUsageError?, distribution? })` wraps an `effect/cli` program so every failure — a parse error, a
layer-build failure, a domain error, a findings exit — reports the same way.
The order it assembles in is the whole point, not an implementation detail:

1. A fresh `CliExit` is provided innermost, so `CliExit.set` inside the
   program writes to the cell `main` reads back after success.
2. The `platform` layer is provided **inside** failure reporting, so a
   layer-build failure (an unset `HOME`, say) renders as one line through the
   configured `render` and exits with the configured `exitCode` fallback,
   instead of escaping to an unhandled stack trace.
3. `CliRuntime.reportFailures` catches every failure, remaps `ShowHelp` and an
   already-rendered `CliError.UserError` to `usageExitCode`, and re-fails with
   a marked, exit-coded error.
4. The `logger` is provided **outermost** (default `CliLogger.layer()`, or
   `CliLog.layer(env.log)` when `env.log` is given), so it is present no matter
   which of the layers above fails.

With `env`, the environment services (`CliEnv.layer(env)`) and a coloured
formatter are provided beside the platform, inside failure reporting, so a
failure to build them renders one line too. `helpOnUsageError: "stderr"` moves
the help core prints alongside a usage error onto stderr, beside the errors;
`--help`, a bare group invocation and `--version` stay on stdout. It is a
`CliOutput.Presenter` provided around the program, so the help is rendered by
whichever `CliOutput.Formatter` is in effect where `Command.runWith` runs, one
provided inside the program included. A `CliOutput.Presenter` provided inside
the program replaces it. Customise the formatter `main` installs (the version
line, say) through `env.formatter`.

`render` is never called for a usage error, so a program that prints a JSON
envelope under `--format json` passes `renderUsageError: { command, render }`
for one. `render({ errors, commandPath, setting })` is called only for a
`ShowHelp` carrying errors, and `setting(Format)` returns the global setting's
value as core would have provided it to the handler: `Option.none()` when the
setting is out of scope for `commandPath`, when its value fails to parse or when
a local flag on the path shares its name, and its default when it is absent.
Return a document and stdout carries only that document, with the help and the
errors on stderr and the exit still `usageExitCode`. Return `undefined` and the
output is exactly what it would be without the option. Do not scan argv for
`--format` yourself: that also fires for a subcommand that has no such setting.

Two settings cannot share a flag name on one tree, even with scopes that never
overlap: core collects every global flag into one registry and dies at startup
with `Duplicate flag name`. A subcommand whose `--format` takes other choices
declares a local flag instead, and `render` reads it with `flag(f)`, which
answers as `setting` does for a `Local` or inherited flag of that name on
`commandPath`:

~~~ts
render: ({ commandPath, errors, flag, setting }) => {
  const format = commandPath.at(-1) === "graph" ? flag(GraphFormat) : setting(Format);
  return Option.contains(format, "json") ? JSON.stringify({ ok: false, usage: errors.map(String) }) : undefined;
}
~~~

~~~ts
CliRuntime.main(CliAudience.run(root, { version }), {
  platform,
  renderUsageError: {
    command: root,
    render: ({ errors, setting }) =>
      Option.contains(setting(Format), "json") ? JSON.stringify({ ok: false, usage: errors.map(String) }) : undefined,
  },
})
~~~

`CliRuntime.main` makes no platform choice of its own — pass `platform` and
still call your own runtime's runner:

~~~ts
import { CliExit, CliRuntime } from "@effected/cli-kit"
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { Effect } from "effect"
import { Command } from "effect/cli"

const demo = Command.make("demo", {}, () =>
  Effect.gen(function* () {
    // A findings command: the handler still SUCCEEDS. CliExit.set records the
    // code CliRuntime.main turns into a real process exit once the run ends.
    yield* CliExit.set(2)
  }),
)

NodeRuntime.runMain(CliRuntime.main(Command.run(demo, { version: "1.0.0" }), { platform: NodeServices.layer }))
~~~

Running this prints nothing and exits `2`.

## The exit-code table

| code | when |
| --- | --- |
| `0` | success — including a bare `--help` or root invocation (`ShowHelp` with no errors) |
| `64` | usage — `usageExitCode`'s default, BSD `EX_USAGE`: a `ShowHelp` carrying parse errors, or a `CliError.UserError` `Command.runWith` already rendered |
| `64` | `NotInteractive` — a screen reached in a run that cannot prompt, with no `otherwise` |
| `130` | interrupt — the default teardown maps an interrupt-only cause to `130` before any error-exit-code logic runs; also `Cancelled`, a prompt or screen the user quit with Esc or Ctrl-C |
| an `exitCodes` entry | a typed failure whose `_tag` is a key of `exitCodes` and that carries no `Runtime.errorExitCode` of its own — see below |
| the `exitCode` fallback (default `1`) | any other failure that carries no `Runtime.errorExitCode` of its own, defects included |
| an error's own `Runtime.errorExitCode` | always wins over `exitCodes` and both fallbacks — see below |
| 2, 3 | not reserved by the kit; a consumer's own taxonomy (conformance vs. lint, say) — `1` is already the kit's own `exitCode` fallback, above, not a free code to repurpose |

## Findings exit non-zero by succeeding, never by failing

A command whose non-zero exit reports a *result* — a linter that found
problems — must not fail to get there. **Call `CliExit.set(code)` from a
handler that still succeeds; never fail, and never call `process.exit` in a
handler.** A handler-level `process.exit` skips every finalizer scheduled
above it; `CliExit.set` instead records the code and lets `CliRuntime.main`
turn it into a marked failure the runtime's own teardown honours, with
finalizers intact.

`CliExit.report(code, line)` is `set` plus one stderr line, for a hook-style command that must say why it exits non-zero; `CliExit.reportCause(cause, codeOf)` does the same for a cause, writing `<code> <tag>: <message>` with the message sanitized (an interrupt-only cause reports nothing and re-interrupts). Both succeed and do not stop the program: the caller still has to return.

`CliExit.set` keeps the **highest** code seen during a run, not the last one,
so a later "all clean" step can never quietly downgrade an earlier finding.
It dies as a defect naming the value when the code is not an integer in
`0..255` — `256` would silently wrap to a passing `0` exit, and a fraction
makes the eventual `process.exit` throw after the program has already ended.
**A program failure always beats findings**: when the program fails, `main`
never reads the `CliExit` cell at all, and the failure's own exit code (or the
`exitCode` fallback) is what the process exits with.

**`CliExit.layer` is for in-process tests only — never provide it yourself
inside a program `CliRuntime.main` runs.** `main` already provides a fresh
cell (`Layer.fresh`, so every provide mints a new one); providing the layer a
second time creates a second, unrelated cell that `main` never reads back.
`CliExit.set` calls made against that shadow cell are silently discarded, and
a findings run exits `0` having found something.

A domain error that is itself a usage error carries the marker directly —
`override readonly [Runtime.errorExitCode] = 64` on the error class — or is
marked at the throw site with `CliRuntime.reported(error, 64)`.

## Exit codes by tag: `exitCodes`

A program with its own taxonomy maps typed failures to codes by tag instead
of marking every error class:

~~~ts
CliRuntime.main(program, { platform, exitCodes: { DataStoreError: 3, SidecarTimeoutError: 2 }, exitCode: 5 })
~~~

The order is: the error's own `Runtime.errorExitCode`, then its `_tag` in
`exitCodes`, then `exitCode`, then `1`. **Only a typed failure is looked up**:
a defect that happens to carry a `_tag` exits with `exitCode`. A usage error
(`usageExitCode`), a cancel (`130`) and `NotInteractive` (`64`) keep their own
codes. Each entry must be an integer in `1..255` — `0` would pass a failed
run — and anything else throws a `RangeError` when the options are passed,
since it is a wiring mistake.

The code is decided before `render` runs and handed to it as
`FailureDetails.exitCode`, so a report can print it. `FailureDetails` has no
tag field: a hook that writes a fixed stderr shape reads `_tag` off the error
itself.

~~~ts
import type { FailureDetails } from "@effected/cli-kit"
import { Fmt } from "@effected/cli-kit"
import { Predicate } from "effect"

const render = (error: unknown, details: FailureDetails) => {
  const tag = Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag) ? error._tag : "Defect"
  return `${details.exitCode} ${tag}: ${Fmt.sanitize(Fmt.describe(error))}`
}
~~~
