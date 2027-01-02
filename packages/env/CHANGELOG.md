# @effected/env

## 0.16.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.16.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.16.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.15.1

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.15.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.env` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.env.Module.operation`: `InnermostAgent.resolve` is now `effected.env.InnermostAgent.resolve`. Span attributes and log annotations move to `effected.env.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `agents` (a count) is now `effected.env.agent_count`

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.14.0

### Features

#### `RuntimeEnv.agentSession`

- `RuntimeEnv` now reports the agent session the process runs in: the id of the conversation whose agent started it, as an `Option` of `{ source, variable, id }`.

- `source` is `"claude"` or `"copilot"`, the same agent family `RuntimeEnv.agent` reports

- `variable` is the host's variable name, verbatim: `CLAUDE_CODE_SESSION_ID` for Claude Code, `COPILOT_AGENT_SESSION_ID` for GitHub Copilot CLI

- `id` is that variable's raw value

- The value is read only from the detected agent's own variable, so a host started from another host's shell never pairs an inherited session id with the wrong agent

- It is `None` when no agent is detected or the host exported no session id, and `make` defaults it to `None`

- New exported types `AgentSession` and `AgentSessionSource`

- `CurrentRuntimeEnv.layerTest` accepts an `agentSession` override

#### `RuntimeEnv.agents`

- `RuntimeEnv.agents` lists every agent host whose markers are present, each as `{ name, session }`, with `agent` first. More than one entry means one host started another. The environment cannot say which is inner: each host overwrites only its own variables, and Copilot CLI sets no `AI_AGENT`, so `agent` reads `claude` whichever host is inside the other. It defaults to `[]` on decode and in `make`, and `layerTest` accepts an `agents` override. New exported type `AgentHost`.

#### `InnermostAgent`

- A new service that names the agent host nearest the running process, for nested hosts. `resolve` returns `Option<{ agent, method, pid }>`, computed once and never failing.

- With zero or one detected host it answers from the environment and reads nothing else

- With more it walks the parent processes and returns the first detected host: Claude Code by `CLAUDE_PID` or a process named `claude`, Copilot CLI by a process named `copilot`

- On Linux it reads `/proc` through `FileSystem`; elsewhere it runs one `ps` through `ChildProcessSpawner`

- When it cannot read the process table, or finds no host among the ancestors, it falls back to `agents[0]` with `method: "environment"`

- `InnermostAgent.layer` requires `CurrentRuntimeEnv`, `ChildProcessSpawner` and `FileSystem`; `CurrentRuntimeEnv.layer` still requires nothing

- `InnermostAgent.layerTest(result?)` fixes the answer

#### Persisted snapshots

- Snapshots persisted before this release still decode, with `agentSession` and `agents` absent. The JSON encoding of every snapshot now ends with `"agentSession":null,"agents":[]` when both are empty, so a consumer that compares encoded snapshots byte for byte will see the new keys.

## 0.13.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.12.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.11.0

### Features

- `Sgr` (#1197) adds terminal text helpers for colour and attribute sequences: `Sgr.strip` removes SGR sequences from text, and `Sgr.paint` wraps text in basic styles (bold, dim, italic, underline and the 16 base colours) for a given colour level. [#1239][#1239]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.10.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.9.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.8.0

### Features

- `ShellExports.quote` takes `{ dialect: "posix" }` to keep control characters literal inside `'…'` instead of `$'…'`, and `{ always: true }` to single-quote words that would otherwise be bare.
- `ShellExports.quoteResult` returns a `Result` and fails with the new `ShellQuoteError` (`reason: "nul" | "lone-surrogate"`) instead of throwing a `RangeError`. [#1160][#1160]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1160]: https://github.com/spencerbeggs/effected/pull/1160

## 0.7.0

### Features

- `ShellExports.quote` is exported: a one-word shell quoter for a caller that builds its own `export` lines. It has no POSIX-sh-only mode.

- `TerminalEnv.colorLevelFrom(env, isTTY)` reads a colour level from an environment record and a TTY flag, with no `Stdio` service and no Effect runtime. It applies the same rule as `TerminalEnv.layer`: `FORCE_COLOR` first, then `NO_COLOR`, `NODE_DISABLE_COLORS` and `TERM=dumb`, then the terminal table.

- `TerminalEnv.capabilities(terminal, term?)` projects a `TerminalEnv` snapshot into core's `TerminalCapabilities` value: `canColor` from the kit's colour rule, `canAnimate` from stdout being a terminal, and `canPrompt` from both stdin and stdout being terminals. `TERM=dumb` clears animation and prompting.

- Closes #1139 [#1145][#1145]

### Bug Fixes

- `ShellExports` now rejects `PIPESTATUS` as a special variable, like the other shell-managed names. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.6.0

### Breaking Changes

- `CiName` now names 40 CI providers (GitLab, Buildkite, CircleCI, Azure Pipelines, Jenkins, Travis, Vercel, Netlify and more) instead of `github-actions` and `generic`. An exhaustive `switch` or a `Record<CiName, …>` stops compiling, and a snapshot that names a new provider cannot be decoded by a 0.5.0 reader.
- Detection follows std-env, so a single provider variable is enough to read as CI. Runtime hosts (Cloud Run, Render, Railway, Deno Deploy and similar) are deliberately not CI unless `CI=true` is also set.
- `CI=false`, `0`, `off` or `no`, and a provider marker set to one of those, still mean not CI. This departs from std-env on purpose so `CI=false` keeps restoring interactive output.

### Features

- `RuntimeEnv` gains `session` (terminal or multiplexer session identity), `ciRun` (provider-neutral run id, attempt, job, sha, ref and runner coordinates, `Some` exactly when `ci` is) and `termProgram` (the raw `TERM_PROGRAM` and version). Existing `RuntimeEnv.make` calls still compile and old encoded values still decode.
- `ShellExports` parses and writes files of literal `export NAME=VALUE` lines with `parse`, `parseResult`, `parseBytesResult` and `format`. It is a strict dialect, not a shell interpreter: any expansion or unknown statement rejects the whole file with a located `ShellExportsError`. Read files through `parseBytesResult`, which decodes each `$'…'` as UTF-8 on its own. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.5.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.4.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.3.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.2.0

### Features

- `TerminalEnv.layer` now reads core's `Stdio.stderrIsTerminal` by default instead of mirroring stdout. The `stderrIsTerminal` option stays as an override. Consumers that relied on the stdout mirror see stderr's own terminal state. [#1000][#1000]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.1.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.1.1

### Maintenance

- Republished to re-verify the package's npm trusted publishing setup. No code changes. [#986][#986]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#986]: https://github.com/spencerbeggs/effected/pull/986

## 0.1.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Features

- First release. `@effected/env` answers three questions for any front end of an Effect v4 tool: **who is running it** (an AI agent, a CI job, or neither), **what the terminal can do** (colour level, OSC 8 hyperlinks and width, per stream), and **who the output is for** (a human, an agent or CI). Every answer is read once through `Config`, never from `process`, and every service has a `layerTest`, so a test fixes the environment without touching a global. `effect` is the only peer: there are no runtime dependencies, no platform import and no `@effected/*` edge.

#### Runtime snapshot

- `RuntimeEnv` — a schema-class snapshot of the agent, the CI provider and the terminal program, persistable as plain JSON. `RuntimeEnv.fromRecord(env)` builds one as a pure function.
- `CurrentRuntimeEnv` — the snapshot as a service. `layer` reads the ambient `ConfigProvider` once; `layerFrom(source)` reads a record or provider of your own, fresh on every use, for a long-lived host; `layerTest(overrides)` fixes it.
- Agent detection follows std-env's table and reports the agent family (`AI_AGENT=claude-code_…` gives `"claude"`). `ci` is `"github-actions"` (a truthy `GITHUB_ACTIONS`, even with `CI=false`) or `"generic"` (`CI` or `CONTINUOUS_INTEGRATION`, unless `false` or `0`). An empty variable always counts as unset.

#### Terminal capabilities

- `TerminalEnv` — per-stream `isTerminal`, colour level (`none`, `basic`, `256`, `truecolor`), `hyperlinks` and `columns`, plus `width(fallback)`. `layer()` needs core's `Stdio` and `Terminal`; `layerStdio()` needs only `Stdio`; `colorLevel("stdout")` decides colour alone.
- Colour follows Node's `getColorDepth` precedence: `FORCE_COLOR` first (so it beats `NO_COLOR`), then a non-empty `NO_COLOR` or `NODE_DISABLE_COLORS` and `TERM=dumb`, then the TTY check, then Windows (`OS=Windows_NT`, truecolor, as Node gives on Windows 10 build 14931 and later), then Node's terminal table.
- Hyperlink support uses std-osc8's detector: `FORCE_HYPERLINK` and `NO_HYPERLINK`, the terminal and version table, and tmux or screen as unsupported.

#### Audience

- `Audience` — `human`, `agent` or `ci`, and the `source` that decided it. `layer({ envVar })` decides from `CurrentRuntimeEnv` and an override variable you name: a valid override wins, then an agent, then CI, then a human.
- `EnvOverride` — reads a variable that picks a mode within an audience, accepting only the literals you list per audience. `readResult` reports without logging; `read` logs one warning for a rejected value. [#905][#905]

```ts
import { Audience, CurrentRuntimeEnv } from "@effected/env";
import { Effect, Layer } from "effect";

// A valid MYTOOL_AUDIENCE beats detection; then an agent, then CI, then a human.
const AudienceLive = Audience.layer({ envVar: "MYTOOL_AUDIENCE" }).pipe(Layer.provide(CurrentRuntimeEnv.layer));

const program = Effect.gen(function* () {
  const audience = yield* Audience;
  if (audience.kind === "agent") {
    // plain text, no escapes
  }
});
```

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910
