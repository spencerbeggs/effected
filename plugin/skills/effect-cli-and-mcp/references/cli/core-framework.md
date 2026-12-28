# Core CLI framework: Command, Flag, Argument

Loaded from [CLIs](../cli.md). Covers the module inventory, PascalCase constructors, `Flag.Boolean`'s missing default, `Command.Environment`, and the two different `Command`s.

**Do not install `@effect/cli`.** Its latest release is on the `0.77.x` line, it declares
`peerDependencies: { effect: "^3.22.x", "@effect/platform": "^0.97.x",
"@effect/printer": "^0.51.x", "@effect/printer-ansi": "^0.51.x" }`, and its
only dist-tags are `latest` and `snapshot` — **no `beta` tag, so there is no v4
line**. It keeps shipping releases, so "it was updated recently" is not evidence
of v4 support; check the `effect` peer range, which has never crossed to `^4`.
Installing it drags an `effect@3` and the `@effect/platform` / `@effect/printer`
peer chain into a v4 package.

The CLI framework lives **in core**:

| you might reach for | what actually exists |
| --- | --- |
| `@effect/cli` | **`effect/cli`** |
| `@effect/platform` `HttpClient` | **`effect/http`** |

`effect/cli` exports thirteen modules: `Argument`, `CliConfig`,
`CliError`, `CliOutput`, `Command`, `Completions`, `Flag`, `GlobalFlag`,
`HelpDoc`, `Param`, `Primitive`, `Prompt`, `TerminalCapabilities`. Note the vocabulary: an
option is a **`Flag`**, not an `Option` (the name `Option` belongs to the data
type).

## Constructors are PascalCase

Every `Flag`, `Argument`, `Prompt` and `GlobalFlag` constructor is a
PascalCase name (`cli/Flag.ts:62-452`, `Argument.ts:64-310`,
`Prompt.ts:892-1446`, `GlobalFlag.ts:111,130`). The lowercase spellings are
**`undefined`** on the namespace — a call type-errors, and a lookup probe
that prints `typeof Flag.string` and concludes "no string flag" is the
expensive misread. The roster:

| kind | constructors |
| --- | --- |
| `Flag` / `Argument` | `String`, `Int`, `Finite`, `Literals(["a", "b"])`, `ChoiceWithValue`, `Never`, `Boolean`\*, `Date`, `Path`, `File`, `Directory`, `Redacted`, `FileText`, `FileParse`, `FileSchema`, `KeyValuePair`\* (\* `Flag` only) |
| `Prompt` | `String`, `Int`, `Number`, `Confirm`, `Date`, `File`, `Hidden`, `List`, `Password`, `Select`, `MultiSelect`, `AutoComplete`, `Toggle` |
| `GlobalFlag` | `Action`, `Setting` |
| `Primitive` | `Choice`, `Never`, `isTrueLiteral`, `isFalseLiteral` |

Combinators stay lowercase (`Flag.optional`, `Flag.withHidden`,
`Argument.optional`, `Prompt.succeed`, `Prompt.makeTheme`). The same
convention applies to `Config` (`Config.String`/`Int`/`Boolean`/`Redacted`/
`Array`/`Record`…, `Config.mapEffect`) — the [idioms](../../../effect/references/idioms.md) and
[action inputs and outputs](../../../actions/references/inputs-outputs.md) pages show it.

`effect/http` carries `HttpClient` and `FetchHttpClient`.
**`FetchHttpClient.layer` is `Layer<HttpClient>` with no error channel and no
requirements** — it needs no platform package at all, so an HTTP-calling CLI does
not take a platform dependency on the HTTP client's account.

## `Flag.Boolean` has no implicit `false` — omission is `MissingOption`

A boolean flag is **not** "false unless `--x` is passed". `Flag.Boolean(name)`
is `Param.Boolean(Param.flagKind, name)` with no fallback (`cli/Flag.ts:82`;
its own docstring at `:74` says *"Omission fails unless the flag is made
optional or given a fallback"*), and the shared flag parser fails with
`CliError.MissingOption({ option: name })` the moment the flag is absent from
the parsed args (`cli/Param.ts:2246`) — the primitive's type never
enters into it. So a bare `Flag.Boolean("force")` turns every invocation that
*omits* `--force` into a usage error, which is the opposite of what a
boolean flag is for. Spell the default:

~~~ts
import { Flag } from "effect/cli"

const force = Flag.Boolean("force").pipe(
  Flag.withDefault(false),               // or Flag.optional for Option<boolean>
  Flag.withDescription("Shorthand for --drift=open"),
)
~~~

The trap this replaces: a plan and its first implementation both assumed the
default and shipped a CLI whose happy path — no flags at all — failed with
`MissingOption`. The test that pins it is the one that runs the command with
**no** flags and expects success.

A boolean flag also accepts `--no-<name>`. `Flag.withNegation("skip-cache")`
renames that form (`--skip-cache` sets the flag `false`, and `--no-cache` is
then an unrecognized flag), and `Flag.withoutNegation` removes it; both apply
to parsing and to shell completions.

A single-valued flag passed twice is a usage error, not "first one wins":
`--tag a --tag b` against `Flag.String("tag")` fails `ShowHelp` carrying
`InvalidValue` — `Invalid value for flag --tag: "2 occurrences". Expected: at
most 1 value`. A flag meant to repeat says so with `Flag.atLeast`,
`Flag.atMost` or `Flag.between`.

`Completions.fromCommand(command)` turns a `Command` tree into the
`CommandDescriptor` that `Completions.generate` takes, so a build script can
write shell completion scripts without running the CLI.

## Rules across flags — `Command.validate`, not the handler

A rule that spans parsed inputs, such as two mutually exclusive flags, belongs
in `Command.validate`, which runs on the parsed input before the handler. A
failure is a `CliError.ValidationError`, reported like a parse error: the
command fails with `ShowHelp` carrying the message, so the help is shown and
the run exits as a usage error.

~~~ts
import { Effect } from "effect"
import { CliError, Command, Flag } from "effect/cli"

const download = Command.make("download", {
  useApi: Flag.Boolean("use-api").pipe(Flag.withDefault(false)),
  useDocker: Flag.Boolean("use-docker").pipe(Flag.withDefault(false)),
}, () => Effect.void).pipe(
  Command.validate(({ useApi, useDocker }) =>
    useApi && useDocker
      ? Effect.fail(new CliError.ValidationError({ message: "--use-api and --use-docker are mutually exclusive" }))
      : Effect.void),
)
// ["--use-api", "--use-docker"] → fails ShowHelp: "--use-api and --use-docker are mutually exclusive"
~~~

`Command.validate` may also fail with your own error, such as a
`Schema.TaggedError` that sets `[CliError.userMessage]`. That failure is not
a usage error: `Command.run` reports it like a handler failure, with no help,
and the error stays in the command's error type. `Command.withHandler` keeps
that type too, including the errors of a handler it replaces, so annotate a
validated command with the whole union, or pass the final handler to
`Command.make`.

A check inside the handler runs after the command has started, and its failure
is the handler's error, not a usage error.

## `Command.Environment` — the fact that decides your package's dependencies

~~~ts
import type { Command } from "effect/cli"

// effect/cli/Command.ts:411 — the five members: FileSystem.FileSystem,
// Path.Path, Terminal.Terminal, ChildProcessSpawner, Stdio.Stdio
export type Environment = Command.Environment
~~~

Running a `Command` requires all five. **Core declares all five and implements
almost none of them for Node:**

| service | what core actually ships |
| --- | --- |
| `Path` | `Path.layer` — a real implementation (posix), `Path.ts:931` |
| `FileSystem` | only `FileSystem.layerNoop(partial)` — a deny-by-default **stub factory** (`FileSystem.ts:864`); never use it as a test double: a test's `FileSystem` is `@effected/memfs`'s `MemoryFileSystem.layer` |
| `Stdio` | `Stdio.layerTest(partial)` — **test-only**, by its name and its shape (`Stdio.ts:166`) |
| `Terminal` | **no layer at all** — `Terminal.ts` declares no `layer` export |
| `ChildProcessSpawner` | the contract and the `ChildProcess` command values, but **no layer** — see below |

So a CLI you actually intend to run needs `@effect/platform-node` for the real
`Terminal` / `FileSystem` / `Stdio` implementations. **That is what gives a CLI
package an external dependency** — and it is a structural fact about core, not
a naming detail you can design around. Budget for the dependency at design time;
do not discover it when the first `Effect.provide` fails to typecheck.

The corollary: **do not put a CLI in the same package as a pure library.** Split
the CLI into its own package so the library keeps its `effect`-only peer closure.

## Two different `Command`s — spawning lives in `effect/process`

`effect/cli`'s `Command` is the **CLI command declaration**. It is not
the process-spawning `Command`, and the shared name is the whole trap.

Spawning is **in core**, at `effect/process`, which exports exactly two
modules (`process/index.ts`):

| you want | v4 |
| --- | --- |
| `@effect/platform/Command` (build a command value) | **`effect/process` `ChildProcess`** — `ChildProcess.make("git", ["status"])`, plus `pipeTo` / `prefix` / `setCwd` / `setEnv` (`ChildProcess.ts:776,870,905,974,1014`). **Warning:** `setEnv` never sets `extendEnv` — it merges into `options.env` and leaves `extendEnv` untouched, so the child's env is ONLY what you pass; it loses `PATH`/`HOME` and can't find its own binaries. To add vars on top of the parent env, use `Run.extendEnv` from `@effected/commands` (or pass `{ env, extendEnv: true }` to `make`, where `extendEnv` is a real option at `ChildProcess.ts:523`). Arguments are `CommandLine.Word` (`string \| Redacted<string>`, `CommandLine.ts:60`) and `env` values may be `Redacted`, so code reading a command's `args` gets `ReadonlyArray<CommandLine.Word>`, not `string[]`. The template form is split by `CommandLine.template` when `make` is called, and shell syntax in the text (`\|`, `$HOME`, `*`, `~`, `FOO=bar cmd`) **throws** a `CommandLine.CommandLineError` (`UnsupportedSyntax`) — quote it, or pass the value through `${}`; with `shell`, a template cannot hold `${}` values, so build the script with `CommandLine.quote` |
| `@effect/platform/CommandExecutor` (run it) | **`effect/process` `ChildProcessSpawner`** — a `Context.Service` with `spawn` / `exitCode` / `string` / `lines` / `streamString` / `streamLines` (`ChildProcessSpawner.ts:292`) |

> **Do not hand-roll a `node:child_process` layer or a parallel
> `Command`/`CommandRunner` vocabulary.** One did survive four review gates in
> this repo before a source check found `effect/process` already
> declared the entire surface; the package was deleted the same day it was built.

What core does **not** ship is a **layer** for `ChildProcessSpawner` — the
contract is declared, the Node implementation is not (it arrives with
`NodeServices.layer` from `@effect/platform-node`). That is the same structural
class of gap as `Terminal`, with the same dependency consequence for a CLI that
actually shells out. Requiring `ChildProcessSpawner` in `R` is free; taking
`@effect/platform-node` as a dependency edge is not.
