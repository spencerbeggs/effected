# @effected/commands

[![npm](https://img.shields.io/npm/v/@effected%2Fcommands?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/commands)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Structured command running and CLI tool discovery over Effect's core `ChildProcessSpawner` contract. `Run.collect` / `text` / `lines` / `json` turn a spawned process into a typed result instead of a bag of streams to check by hand, and `ToolDiscovery` answers "is `biome` here, and which copy should I run" without a shell probe. `effect` is the only peer, and the only dependencies are two pure kit packages: `@effected/source` (the bounded line splitter) and `@effected/telemetry` (span and metric helpers).

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on stable
> Effect v4 (`effect` `~4.1.0`) and still in `0.x` development. Stable Effect
> makes a kit `1.0.0` possible, not automatic. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version — even a
> package marked *stable* before `1.0.0` can introduce a breaking change by
> accident, and an exact pin turns that into a type-check error rather than a
> runtime surprise. Full policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/commands

Every subprocess concept in this package is core's, and no implementation of one is. `Run` is free functions over core's `ChildProcess.Command` and `ChildProcessSpawner`, never a second runner service wrapping them, and this package supplies only what core deliberately leaves unclassified: a typed outcome for a non-zero exit, secret redaction, transience vocabulary, and tool discovery.

Two of core's sharper edges get one clean fix each. `ChildProcess.setEnv` merges values into the command's environment but never sets `extendEnv`, so a command built with bare `setEnv({ TOKEN: x })` spawns a child whose *entire* environment is that one variable — no `PATH`, no `HOME`, silent at the type level. `Run.extendEnv` adds variables without losing the parent environment. And a non-zero exit, which core reports as a plain success, becomes a typed `CommandFailedError` for `Run.text`, `Run.lines` and `Run.json` — the three combinators whose callers actually want to branch on failure.

## Install

```bash
npm install @effected/commands effect
```

```bash
pnpm add @effected/commands effect
```

Requires Node.js >=24.11.0. `effect` v4 is the only peer dependency; the two regular dependencies, `@effected/source` and `@effected/telemetry`, have none of their own — no `node:child_process` import on the main entry, no platform package, no parallel command vocabulary.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

`ChildProcessSpawner` comes from `effect` core, not from a platform package, so a consumer provides it once at the edge (`NodeServices.layer` from `@effect/platform-node` on Node) and a test scripts it directly with `ScriptedSpawner` from `@effected/commands/testing`.

## Quick start

Each name below is a module. Import it from the package, or from its own subpath: `import * as Run from "@effected/commands/Run"`.

Run a command and get back trimmed stdout, with a non-zero exit as a typed failure instead of a stray stderr string to parse:

```ts
import { Run } from "@effected/commands";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";

const program = Run.text(ChildProcess.make("git", ["rev-parse", "--short", "HEAD"]));

Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer))).then(console.log);
// example output (varies by environment): "a1b2c3d"
```

Resolve a CLI tool before running it, globally or through a project's package manager:

```ts
import { Run, Tool, ToolDiscovery, LocalExec } from "@effected/commands";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect, Layer } from "effect";

const program = Effect.gen(function* () {
  const discovery = yield* ToolDiscovery.ToolDiscovery;
  const biome = yield* discovery.resolve(Tool.make("biome"));
  return yield* Run.text(biome.command("--version"));
});

const AppLayer = ToolDiscovery.layer.pipe(Layer.provide(LocalExec.layerNoop), Layer.provideMerge(NodeServices.layer));

Effect.runPromise(program.pipe(Effect.provide(AppLayer))).then(console.log);
// example output (varies by environment): "Version: 1.9.4"
```

## Features

- `Run` — `collect` / `collectTee` / `text` / `lines` / `json` / `jsonLine` / `exitCode` / `succeeds` / `stream` / `detach` / `detachSettled` over a core `ChildProcess.Command`, plus the `extendEnv` combinator that adds environment variables without dropping `PATH`/`HOME`.
- `Run.collect` is the kit's **one** spawn-and-collect primitive — spawn, drain stdout and stderr concurrently under one scope, await the exit code, and hand back all three as data (a non-zero exit is a result, not an error). Reach for it whenever you need a typed subprocess wrapper the kit does not already ship: it is what `@effected/git`'s README points a consumer at for a git command `Git` itself does not have. Hand-rolling the triple-collect gets you an unbounded-memory capture and, sooner or later, a deadlock the moment either OS pipe buffer fills.
- `Run.jsonLine` — the framing variant for a child that speaks a JSON protocol on stdout: it decodes the last non-empty line, so the child's own logging before the payload is tolerated, and it decodes regardless of the exit code, because an envelope that carries its own `ok` field has already reported. `Run.json` remains the whole-stdout, exit-code-first form.
- `CommandError` — `CommandFailedError` and `CommandOutputError`, structurally routable failures (`kind: "nonZero" | "signaled" | "spawn" | "timeout"`, `"notJson" | "schema" | "tooLarge"`) instead of a `reason: string` to substring-match. An output error from a combinator that parsed independently of the exit code carries that code and both redacted streams, so a bad payload is diagnosable without a second run.
- `ToolDiscovery` — resolves a tool globally or project-locally by spawning it (never a shell `command -v`), with an evidence cache so two callers with different constraints never share a stale answer.
- `LocalExec` — the narrow, inverted contract for "how do I run a project-local binary here", implemented by `@effected/workspaces` so a single-package consumer never installs a workspace-detection engine to ask whether `tar` exists. The resulting `LocalExec.ExecContext` carries all three launcher spellings — `apply` for a project-local binary, `applyDlx` for a fetched one, `applyScript` for a `package.json` script (npm's is `npm run --`, since a bare `npm run <script> --flag` claims the flag for npm itself).
- `ExecutableLookup` — which file does `PATH` name for this executable, without running anything and leaving out files inside directories you exclude, with a reason for each file it refused.
- `ModuleImport` — re-imports a module file that changes while the process runs, one import per digest, with a cap on the versions kept, because an imported module is never unloaded.
- `Redaction` — value-based secret scrubbing from captured output and argv, with a flag-heuristic backstop for secrets a caller forgot to declare.
- `Retry` — transience classification (`isTransient`, `transient()`) as vocabulary for core's `Effect.retry`, not a retrying runner.
- `ModuleResolver`, `NodeRunOnce`, `NodePrebuiltBinary` and `NodeToolDiscoverySync` from `@effected/commands/node` — loading a project's own copy of a package, and the Node bindings for the forms that run without an Effect runtime.
- `runBounded` from `@effected/commands/node-bounded` — a bounded child process for a plain Node program that does not load Effect: an argv and a deadline in, `SIGTERM` then `SIGKILL` after a grace period, the child stopped when the parent itself receives `SIGTERM` or `SIGINT`, captured output capped with a truncated flag, and a tagged result (`Exited`, `Killed`, `TimedOut`, `Stopped`, `SpawnFailed`) from a promise that never rejects. The entry imports `node:` built-ins only; `effect` is still installed as the package's peer, and is never loaded by this entry.
- `ScriptedSpawner` from `@effected/commands/testing` — a public test double that provides core's own `ChildProcessSpawner` from a scripted outcome table, with zero casts required at the call site.

## License

[MIT](LICENSE)
