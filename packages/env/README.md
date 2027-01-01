# @effected/env

[![npm](https://img.shields.io/npm/v/@effected%2Fenv?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/env)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Effect-native environment detection for any front end of a tool: **who is running it** (an AI agent, a CI job, or neither), **what the terminal can do** (colour level, OSC 8 hyperlinks and width, per stream), and **who the output is for** (a human, an agent or CI). Every answer is read once through `Config`, never from `process`, and every service has a `layerTest`, so a test sets the environment it wants without touching a global.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on stable
> Effect v4 (`effect` `~4.1.0`) and still in `0.x` development. Stable Effect
> makes a kit `1.0.0` possible, not automatic. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/env

Every tool that prints ends up asking these questions, usually by reading `process.env` and `process.stdout.isTTY` wherever the answer is needed. The answers then drift (the help text and the report disagree about colour), they cannot be tested without mutating globals, and the rules are subtle: `FORCE_COLOR` beats `NO_COLOR`, an empty `NO_COLOR` means unset, `TERM=dumb` is a terminal that cannot move the cursor, a Windows console sets no `TERM` at all yet draws truecolor, and an agent running inside CI should get agent output.

This package makes each decision once, as a service, from rules taken from established sources: colour depth from Node's own `getColorDepth` (with `OS=Windows_NT` standing in for its platform check, which gives a Windows terminal truecolor as Node does from Windows 10 build 14931), hyperlink support from std-osc8's terminal table, and agent detection from std-env's table.

## Install

```bash
npm install @effected/env effect
```

```bash
pnpm add @effected/env effect
```

Requires Node.js >=24.11.0. `effect` v4 is the only peer. The one runtime dependency is `@effected/telemetry` (which itself depends only on `effect`), and there is no platform import, so it runs unchanged on Node, Bun and Deno.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED`. Import from an ES module.

## Quick start

Decide the audience once, as a service, and let anything that prints ask it:

```ts
import { Audience, RuntimeEnv } from "@effected/env";
import { Effect, Layer } from "effect";

// A valid MYTOOL_AUDIENCE beats detection; then an agent, then CI, then a human.
const AudienceLive = Audience.layer({ envVar: "MYTOOL_AUDIENCE" }).pipe(Layer.provide(RuntimeEnv.layer));

const program = Effect.gen(function* () {
  const audience = yield* Audience.Audience;
  if (audience.kind === "agent") {
    // plain text, no escapes
  }
});

Effect.runPromise(program.pipe(Effect.provide(AudienceLive)));
```

What the terminal can do comes from `TerminalEnv`, which reads core's `Stdio` and `Terminal` from your platform layer:

```ts
import { TerminalEnv } from "@effected/env";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";

const describe = Effect.gen(function* () {
  const terminal = yield* TerminalEnv.TerminalEnv;
  return `${terminal.stdout.color} colour, ${terminal.width()} columns`;
});

Effect.runPromise(describe.pipe(Effect.provide(TerminalEnv.layer()), Effect.provide(NodeServices.layer)));
```

In a test, fix the answers instead:

```ts
import { Audience, TerminalEnv } from "@effected/env";
import { Layer, Option } from "effect";

const Environment = Layer.mergeAll(
  Audience.layerTest("agent"),
  TerminalEnv.layerTest({ stdout: { isTerminal: true, color: "256", columns: Option.some(120) } }),
);
```

## What it exports

Each module is a namespace on the package root and a subpath of the same name, `@effected/env/Audience`. A service, class or type named after its module is a member of it, so the service is `Audience.Audience` and its layer `Audience.layer`. An esbuild consumer imports the subpath to drop unused members: esbuild keeps every member of a namespace it reaches through the root.

- **`RuntimeEnv.RuntimeEnv`**: a schema-class snapshot of the agent, the CI and the terminal program, persistable as plain JSON. `RuntimeEnv.fromRecord(env)` builds one as a pure function.
- **`RuntimeEnv.CurrentRuntimeEnv`**: that snapshot as a service. `RuntimeEnv.layer` reads the ambient `ConfigProvider` once; `RuntimeEnv.layerFromEnv(source)` reads a record or provider of your own, fresh on every use, for a long-lived host; `RuntimeEnv.layerTest(overrides)` fixes it.
- **`TerminalEnv.TerminalEnv`**: per-stream `isTerminal`, colour level (`none`, `basic`, `256`, `truecolor`), `hyperlinks` and `columns`, plus `width(fallback)`. `layer()` needs `Stdio` and `Terminal`; `layerStdio()` needs only `Stdio`; `colorLevel("stdout")` decides colour alone.
- **`Audience.Audience`**: `human`, `agent` or `ci`, and the `source` that decided it. `layer({ envVar })` decides from `RuntimeEnv.CurrentRuntimeEnv` and an override variable you name.
- **`EnvOverride`**: reads a variable that picks a mode *within* an audience, accepting only the literals you list per audience. `readOutcome` reports without logging; `read` logs one warning for a rejected value.
- **`InnermostAgent.InnermostAgent`**: which agent host is nearest the running process, when one runs inside another.
- **`ShellExports`**: reads and writes shell export files in one strict dialect, and quotes one word for generated shell.
- **`Sgr`**: paints and strips the colour and weight escapes of terminal text, with no detection.
- **`CiName.CiName`** and **`ColorLevel.ColorLevel`**: the literal unions of CI providers and colour levels. These two modules hold types alone.

## Documentation

The guides and the full API reference are at [effected.spencerbeg.gs/env](https://effected.spencerbeg.gs/env). [`@effected/cli-kit`](https://www.npmjs.com/package/@effected/cli-kit) builds its whole presentation layer on these services.

## License

[MIT](LICENSE)
