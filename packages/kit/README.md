# @effected/kit

[![npm](https://img.shields.io/npm/v/@effected%2Fengine?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/kit)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Platform-free primitives shared by every front end of an Effect v4 tool. A carrier-pattern tool (a CLI, an MCP server, an LSP server) ships more than one bin behind one meta-package, and every one of those front ends needs to answer the same handful of questions the same way: which carrier was I installed through, and what version line does that make me. This package holds those primitives once, so a consumer's own `engine` package can depend on them without also depending on `@effected/cli-kit` or any other front end.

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

## Install

```bash
npm install @effected/kit effect
```

```bash
pnpm add @effected/kit effect
```

Requires Node.js >=24.11.0.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

`effect` v4 is the only peer dependency, and the only regular ones are `@effected/source` and `@effected/telemetry`, neither with a dependency of its own — no parser, no polyfill, no platform package rides in behind them. There is no IO here: every export is a schema, a reference with a default, or a pure function.

## Distribution

`Distribution` is the carrier package a tool's bins were installed through — its `name` and `version`. A plain `Schema.Struct` rather than a `Schema.Class`, because it travels as a plain object inside a machine-readable envelope and is compared structurally, never constructed on its own.

```ts
import { Distribution } from "@effected/kit";
import { Schema } from "effect";

const decoded = Schema.decodeUnknownSync(Distribution)({ name: "@okfit/plugin", version: "0.5.1" });
console.log(decoded);
// => { name: "@okfit/plugin", version: "0.5.1" }
```

`DistributionField` is the `distribution` field of an envelope: `Schema.NullOr(Distribution)`, where `null` means the front end was installed directly rather than through a carrier — not "not yet known."

## CurrentDistribution

`CurrentDistribution` is a `Context.Reference<Option<Distribution>>`, not a `Context.Service`: it carries its own default (`Option.none()`), so reading it never appears in an effect's `R` and a direct install needs no provision at all. A front end's `main` provides it once, at the top of the program, once it has resolved what installed it.

```ts
import { CurrentDistribution } from "@effected/kit";
import { Effect, Option } from "effect";

const program = Effect.gen(function* () {
  const current = yield* CurrentDistribution;
  return Option.isSome(current) ? current.value.name : "direct install";
});

console.log(Effect.runSync(program));
// => "direct install"
```

Providing a value scopes it to the sub-effect, the same way any `Context.Reference` scopes:

```ts
program.pipe(
  Effect.provideService(CurrentDistribution, Option.some({ name: "@okfit/plugin", version: "0.5.1" })),
);
```

## distributionSuffix

`distributionSuffix` turns a `CurrentDistribution` read into the trailing text a `--version` line or a startup log line appends — `""` for a direct install, `" via <name> <version>"` for a carrier. A free function, not a static on `Distribution`, because a `Schema.Struct` value carries no statics to hang it from.

```ts
import { distributionSuffix } from "@effected/kit";
import { Option } from "effect";

distributionSuffix(Option.none());
// => ""

distributionSuffix(Option.some({ name: "@okfit/plugin", version: "0.5.1" }));
// => " via @okfit/plugin 0.5.1"
```

## StdoutDivert (`@effected/kit/node`)

A process whose stdout is a protocol channel (a Claude Code or Copilot hook answering with one JSON object, an MCP or LSP server over stdio) must keep every other write off it: a `console.log` in a module's top-level code, a timer that fires after the handler returned, a dependency that prints. `StdoutDivert.install` replaces the stream's `write` for the whole process, so every write is diverted from any module, any async context and at any time, and hands back the original writer for the payload. `console.log`, `info`, `debug`, `dir` and `table` write through `process.stdout.write` and are diverted with it.

```ts
import { StdoutDivert } from "@effected/kit/node";

const { original } = StdoutDivert.install(process, { to: process.stderr });
const { run } = await import("./program.js"); // top-level writes are diverted too
original.write(`${JSON.stringify(await run())}\n`);
```

Pass `process` (or any `{ stdout }` with a Node-shaped `write`) in from `main`. The sink is anything with a `write`: `process.stderr`, or `StdoutDivert.buffer()`, a `StdoutBuffer` that keeps the bytes a real stream would have written (a string chunk encoded with its encoding, a `Buffer` copied) and `drain`s them to text.

`StdoutDivert.scoped(process, { logLevel })` diverts into a buffer for the life of a `Scope`, then restores and logs what it caught once through the Effect logger. Core's default logger writes through `console.log`, so drain into a logger that writes stderr, or run the scope inside a process-wide `install`, which diverts that line too.

A diverted write always returns `true`, so a `pipeline(…, process.stdout)` never waits for a `drain` that stdout will not emit; a stream sink such as `process.stderr` buffers what it cannot write yet. `original.write` keeps the real stream's return value.

Installing twice stacks on one patch: the newest diversion catches, restoring one (in any order) hands writes back to the next, `restore` is idempotent, and every diversion's `original` is the `write` from before the first. Writes that never call `process.stdout.write` are not diverted: a child process inheriting file descriptor 1, `fs.writeSync(1, …)`, native code. Unlike `StdioCapture` in `@effected/mcp-kit/node`, which diverts one async context only, this is process-wide, and needs no `@effected/mcp-kit`.

## Tier

Pure tier: `effect` is the only peer, no `process`, no `node:` import, no platform package. The one exception is the `./node` subpath, whose `StdoutDivert` imports `node:buffer` for chunk encodings and still reads no `process`: the host is passed in. The root and `./guard` never reach it. Within the kit, the two front-end libraries build on it: `@effected/cli-kit` as a regular dependency and `@effected/mcp-kit` as a peer. They never depend on each other — both are consumed by a front end, side by side.

## License

[MIT](LICENSE)
