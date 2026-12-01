---
name: effect-cli-and-mcp
description: >-
  Use when building, testing or reviewing a command-line program or an MCP server on Effect v4: effect/cli flags
  and exit codes, @effected/cli-kit output, prompts and Ink screens, effect/ai MCP tools, or one tool that ships
  several bins.
---

# CLIs and MCP servers on Effect v4

Core owns the frameworks. `effect/cli` holds `Command`, `Flag`, `Argument`, `Prompt`, help and the exit-code mapping.
`effect/ai` holds `McpServer`, `Tool` and `Toolkit`, which parse requests, serve JSON Schema and shape a `tools/call`
result. The kit adds the boundaries core leaves open:

- `@effected/cli-kit` decides who the output is for: a person, an agent or a CI job. It also decides what the terminal
  can do, how a document and a failure are drawn, and when a run may prompt. Its Ink screens and live views sit behind
  `@effected/cli-kit/ui`, whose `ink` and `react` peers are optional.
- `@effected/mcp-kit` keeps every log line and crash report off stdout, which is the JSON-RPC wire. It also shapes
  tool failures for an agent and makes tool registration strict by default.
- `@effected/kit` holds what a CLI and an MCP front end of one tool share, such as the distribution identity behind
  `--version`.

## Look it up first

Grep the kit's construct index before you hand-write any of these:

- colour, a table, a spinner, a prompt, a `--json` mode or a `process` read
- stdout handling, a tool-error shape, a crash handler or a test client

```bash
grep -i "<intent words>" "${CLAUDE_PLUGIN_ROOT}/skills/effected-packages/references/constructs/cli-kit.md" "${CLAUDE_PLUGIN_ROOT}/skills/effected-packages/references/constructs/env.md"
grep -i "<intent words>" "${CLAUDE_PLUGIN_ROOT}/skills/effected-packages/references/constructs/mcp-kit.md" "${CLAUDE_PLUGIN_ROOT}/skills/effected-packages/references/constructs/kit.md"
```

Confirm a core name in the Effect source before you call it: `cli/Flag.ts`, `cli/Argument.ts`, `ai/McpServer.ts` or
`ai/Tool.ts`. Core constructors are PascalCase (`Flag.Boolean`), and a camelCase guess does not exist. With no vendored
source, search the installed `node_modules/effect/dist/` declarations by symbol, never by line.

## Rules for every task

- **Build a CLI on `effect/cli`, never `@effect/cli`.** Its releases still peer on `effect` 3.
- **Wire a CLI one way.** Share `CliAudience.flags()` on the root command, run it with `CliAudience.run`, and pass
  `env` to `CliRuntime.main` with `NodeServices.layer` as its `platform`. Without `env` nothing ever prompts.
- **Keep the streams apart.** Program output goes through `Console.log` or `Doc.print`, a one-line outcome through
  `CliMessage`, and diagnostics through `Effect.log*`. An MCP server's stdout carries JSON-RPC and nothing else.
- **A findings command exits non-zero by succeeding.** Call `CliExit.set(code)` and succeed. Fail only a usage error,
  and succeed a query that matches nothing. Never call `process.exit` in a handler.
- **Ask for input only with a non-interactive default:** `CliPrompt.fallback`, `CliUi.prompt` or `CliUi.fallback`.
  Keep JSX out of the command module and mount a screen with `CliUi.lazy`, so an agent or CI run never loads React.
- **An agent audience never gets an escape sequence.** Paint through the theme with `CliTheme.forAudience` and
  `CliLog.status`, never by hand.
- **Confine every `process` read to `bin.ts`, `main.ts` or `version.ts`**, and pass the value down.
- **Launch an MCP server with `McpStdio.launch`** and `NodeRuntime.runMain(program, { teardown: McpStdio.teardown })`,
  never a bare `Layer.launch`. Register toolkits through `McpToolkit.layer`, so every tool is strict.
- **Return an expected error the agent branches on through `ToolOutcome.catchAsEnvelope`.** Fold remediation into a
  declared failure's message with `ToolFailure`. Nothing else reaches the agent.
- **A tool with more than one bin is a carrier package.** The front ends and the engine point one way, down to the
  core. Never add an upward edge to make a pattern fit.
- **Test what ships.** Drive a CLI's screens with `CliUiTest` and a built bin with `CliTest`. Test an MCP server in
  process with `McpHarness` and a built bin with `McpProcess` or `McpProbe`.

## Pages

This router names every page. Read the topic page first: its standards and footguns hold for every task of that kind.

### Command-line programs

| Page | Load when |
| :-- | :-- |
| [cli.md](references/cli.md) | Building or reviewing any CLI: the constructs table, the one wiring, the standards and every footgun |
| [presentation.md](references/cli/presentation.md) | Wiring `main`, deciding which channel a line goes to, rendering a report, or customising the failure report or diagnostics |
| [prompts-and-screens.md](references/cli/prompts-and-screens.md) | Setting up Ink screens, asking a person for input, or writing or reviewing an Ink screen |
| [live-view.md](references/cli/live-view.md) | Progress that updates in place, a live view hosted from a test reporter or bundler plugin, or an Ink tree the kit did not mount |
| [core-framework.md](references/cli/core-framework.md) | Writing or reviewing the `Command`, `Flag` and `Argument` declarations themselves |
| [output-and-logging.md](references/cli/output-and-logging.md) | Wiring a logger by hand, or debugging a duplicate or missing failure report |
| [bin-only-package.md](references/cli/bin-only-package.md) | Building a package whose only surface is a `bin`, or `Cannot merge zero API models` |
| [exit-codes.md](references/cli/exit-codes.md) | Deciding whether a code path fails or succeeds, assembling `main.ts`, or handling `CliError` exhaustively |
| [testing-a-cli.md](references/cli/testing-a-cli.md) | A test that asserts on CLI output, a prompt, a screen, a wizard, a live view, or a real subprocess's exit code and streams |
| [gotchas.md](references/cli/gotchas.md) | A handler that does not see the value you expect, or an exit code that does not match what the handler did |
| [recipes.md](references/cli/recipes.md) | Wiring a new CLI front end from scratch: the main assembly, `--version` and the carrier, a JSON failure tap, stdin, an injectable clock |

### MCP servers

| Page | Load when |
| :-- | :-- |
| [mcp.md](references/mcp.md) | Building, wiring, testing or reviewing any MCP server: the constructs table, the standards and every footgun |
| [server-wiring.md](references/mcp/server-wiring.md) | Assembling or reviewing a server's `main.ts`, or a failure or log line that reached the wire |
| [tools.md](references/mcp/tools.md) | Declaring a `Tool.make`, wiring a `Toolkit`, the wrong failure shape at the client, an idempotency key, or a handler that runs a library writing to stdout |
| [resources.md](references/mcp/resources.md) | Registering an MCP resource, or a read missing the `mimeType` a client expects |
| [testing.md](references/mcp/testing.md) | Testing an MCP server, or choosing between `McpHarness`, `McpProcess`, `McpProbe` and `McpToolAudit` |

### Tools that ship more than one bin

| Page | Load when |
| :-- | :-- |
| [design-patterns.md](references/design-patterns.md) | Splitting a tool into CLI, MCP and LSP packages, shipping its bins, or the kit exports that implement the carrier pattern |
| [carrier-package.md](references/design-patterns/carrier-package.md) | Deciding whether a multi-bin tool needs a carrier, or reviewing a package's `dependencies` and `peerDependencies` split |
| [carrier-entry-contract.md](references/design-patterns/carrier-entry-contract.md) | Scaffolding a new front-end package or a carrier's bin shims |
| [carrier-version-threading.md](references/design-patterns/carrier-version-threading.md) | A tool that reports which package it was installed through, or two front ends that disagree about the version |
| [carrier-plugin-loader.md](references/design-patterns/carrier-plugin-loader.md) | A plugin's `mcpServers` or `lspServers` loader script, or a hook that shells out to a project's own CLI |
| [carrier-verification.md](references/design-patterns/carrier-verification.md) | Adding the manifest DAG test, the source boundary tests or the packed-install e2e to a multi-package tool |
| [carrier-closure.md](references/design-patterns/carrier-closure.md) | Choosing `workspace:*` or `workspace:^` for a tool package, a tool breaking on a newer kit release, or a library release that moves a peer floor |
| [carrier-app-and-schemas.md](references/design-patterns/carrier-app-and-schemas.md) | A tool with a user config file a person edits, or a published JSON Schema for it |
| [carrier-case-studies.md](references/design-patterns/carrier-case-studies.md) | Wanting a worked example from okfit, vitest-agent or systems instead of the rule alone |
