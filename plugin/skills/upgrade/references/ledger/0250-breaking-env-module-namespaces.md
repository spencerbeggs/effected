---
id: "0250"
title: "env: one namespace per module, a service is Audience.Audience, CurrentRuntimeEnv and its layers are in RuntimeEnv, and readResult, quote, parseBytesResult and capabilities are renamed, and colorLevelFrom takes { isTTY }"
kind: breaking
shows: typed
applies:
  "@effected/env": ">=0.17.0"
detect: ["(^|[^A-Za-z0-9_.\"'])(AudienceKind|AudienceShape|AudienceOptions|InnermostAgentMethod|InnermostAgentResult|InnermostAgentShape|CurrentRuntimeEnv|RuntimeEnvOverrides|SgrStyle|ShellExportsError|ShellExportsErrorReason|ShellQuoteError|ShellQuoteOptions|TerminalEnvOptions|TerminalEnvShape|TerminalEnvTestOptions|StreamEnv|AgentSessionSource)([^A-Za-z0-9_]|$)", "(import|export).*([^A-Za-z0-9_])(SessionSource|TerminalSession|AgentSession|AgentHost|CiRun|TermProgram|CiName|ColorLevel)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/env[\"']", "^[[:space:]]*(type[[:space:]]+)?(SessionSource|TerminalSession|AgentSession|AgentHost|CiRun|TermProgram|CiName|ColorLevel)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_.\"'])(EnvOverride\\.readResult|ShellExports\\.(quote|parseBytesResult)|TerminalEnv\\.capabilities)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])colorLevelFrom\\((([^(){}]|\\{[^{}]*\\}|\\([^()]*\\))*,[[:space:]]*[^{[:space:]][^,{}]*\\)|[[:space:]]*$)", "yield[*][[:space:]]*[(]?[[:space:]]*(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_.\"'])(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)\\.(make|makeOption|makeEffect|of|use|useSync|key|fields|identifier|mapFields|extend|annotate|check|Type|Encoded|Service)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)\\[", "(:|<|[|]|&|=|=>|[(])[[:space:]]*(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_])(readonly|keyof|typeof|extends|implements|satisfies|instanceof|new)[[:space:]]+(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)([^A-Za-z0-9_.]|$)", "([^A-Za-z0-9_*])(as|is)[[:space:]]+(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)([^A-Za-z0-9_.[:space:]]|[[:space:]]+[^f[:space:]]|$)", ",[[:space:]]*(Audience|CiName|ColorLevel|InnermostAgent|RuntimeEnv|TerminalEnv)[[:space:]]*[>|&]", "import\\([[:space:]]*[\"']@effected/env[\"']"]
exclude: ["*.md"]
---

- `@effected/env` exports nine namespaces, one per module, from the root and from the subpaths of the same names: `Audience`, `CiName`, `ColorLevel`, `EnvOverride`, `InnermostAgent`, `RuntimeEnv`, `Sgr`, `ShellExports` and `TerminalEnv`. Check the names against the installed `.d.ts`.
- What the package detects, paints and parses is unchanged, and so are the instance members, the error and warning messages (a `RangeError` from `quoteUnsafe` still starts `ShellExports.quote:`), the span names, the service keys, the `_tag`s and the schema identifier. A stored snapshot decodes as before.
- The service, class or type a module is named after is inside it, so it takes both parts wherever it is yielded, provided, a type, a schema or the right side of `instanceof`: `yield* Audience.Audience`, `Layer.succeed(TerminalEnv.TerminalEnv, ...)`, `Schema.fromJsonString(RuntimeEnv.RuntimeEnv)`, `: ColorLevel.ColorLevel`. The layers and functions stand beside it, so `Audience.layer(...)`, `Audience.layerTest(...)`, `Audience.detect(...)`, `TerminalEnv.layer()`, `TerminalEnv.colorLevel("stdout")`, `InnermostAgent.layer`, `RuntimeEnv.fromRecord(...)`, `EnvOverride.read(...)`, `ShellExports.parseResult(...)`, `ShellExports.format(...)`, `Sgr.strip(...)` and `Sgr.paint(...)` need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `Audience`, `InnermostAgent`, `TerminalEnv` (the services), `RuntimeEnv` (the class), `CiName`, `ColorLevel` (the types) | the same name twice, such as `Audience.Audience` |
| `RuntimeEnv.make` | `RuntimeEnv.RuntimeEnv.make` |
| `CurrentRuntimeEnv` | `RuntimeEnv.CurrentRuntimeEnv` |
| `CurrentRuntimeEnv.layer`, `CurrentRuntimeEnv.layerTest` | `RuntimeEnv.layer`, `RuntimeEnv.layerTest` |
| `CurrentRuntimeEnv.layerFrom` | `RuntimeEnv.layerFromEnv` |
| `RuntimeEnvOverrides` | `RuntimeEnv.Overrides` |
| `AgentHost`, `AgentSession`, `AgentSessionSource`, `CiRun`, `SessionSource`, `TerminalSession`, `TermProgram` | the same names, in `RuntimeEnv` |
| `AudienceKind`, `AudienceShape`, `AudienceOptions` | `Audience.Kind`, `.Shape`, `.Options` |
| `InnermostAgentMethod`, `InnermostAgentResult`, `InnermostAgentShape` | `InnermostAgent.Method`, `.Result`, `.Shape` |
| `TerminalEnvOptions`, `TerminalEnvShape`, `TerminalEnvTestOptions` | `TerminalEnv.Options`, `.Shape`, `.TestOptions` |
| `StreamEnv` | `TerminalEnv.StreamEnv` |
| `TerminalEnv.capabilities` | `TerminalEnv.makeCapabilities` |
| `TerminalEnv.colorLevelFrom(env, isTTY)` | `TerminalEnv.colorLevelFrom(env, { isTTY })`, with the options type `TerminalEnv.ColorLevelFromOptions` |
| `EnvOverride.read` | unchanged, as an export of `EnvOverride`, with the options type `EnvOverride.ReadOptions` |
| `EnvOverride.readResult` | `EnvOverride.readOutcome`: it returns an `Effect`, not a `Result`. Its options type is `EnvOverride.ReadOutcomeOptions` |
| `ShellExports.quote` | `ShellExports.quoteUnsafe`: it throws on a NUL or a lone surrogate. `ShellExports.quoteResult` is unchanged and returns the failure |
| `ShellExports.parseBytesResult` | `ShellExports.decodeResult` |
| `ShellExportsErrorReason`, `ShellQuoteOptions` | `ShellExports.ErrorReason`, `ShellExports.QuoteOptions` |
| `ShellExportsError`, `ShellQuoteError` | the same names, in `ShellExports` |
| `SgrStyle` | `Sgr.Style` |

- No pattern finds an import that names only modules whose calls did not change, such as `import { Audience } from "@effected/env"`: the line is correct, and what changes is each use of the service. List the files with `git grep -nE "@effected/env"` and read them.
- No pattern finds: a service or class passed as a plain value after another argument (`Effect.provideService(program, Audience, value)`, `Context.getOption(context, TerminalEnv)`), after the `?` of a conditional, in an array literal or after `return`; `AgentHost`, `AgentSession`, `CiRun`, `SessionSource`, `TerminalSession` or `TermProgram` away from its import; a module's name alone on a line of a type written over several lines; a name under an import alias; or several old names on one line of an import of several lines. The typecheck reports each of these. In an untyped file the four renamed functions are `undefined`, so a call throws, and `colorLevelFrom(env, true)` runs as if the stream were not a terminal: it answers `none` unless `FORCE_COLOR` decides.
- The patterns also match correct code: a member imported by name from its subpath, such as `import { TerminalEnv } from "@effected/env/TerminalEnv"` and then `yield* TerminalEnv`, a word in a comment, and a name of your own or of another package. Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace. The `colorLevelFrom` pattern also finds a call broken after its opening parenthesis: read its second argument.
- A package that inlines these declarations with `bundledPackages` in its `effected.toml` has to cover the subpaths. An entry without a glob matches only the specifier it spells, and a declaration now imports `@effected/env/TerminalEnv`, so `"@effected/env"` alone leaves that import external, and the build still passes. Name each subpath your declarations import, or write `"@effected/env/*"` beside `"@effected/env"`. Find the entries with `git grep -n "bundledPackages" -- "*.toml"`.
- `Effect.catchTag("ShellExportsError", ...)` and every other tag need no change.
- No other package of the kit exports these names, so a consumer holds them through `@effected/env` alone. `@effected/cli-kit` names them in its own types (`CliEnvServices`, `CliLogOptions`), which need no change at a call.
- A test that replaces `Audience.detect`, `ShellExports.parseResult` or another of these functions with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/env/Audience", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use. `@effected/env/Sgr` and `@effected/env/ShellExports` load no agent, CI or terminal detection.
