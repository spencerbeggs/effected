---
name: effect
description: >-
  Use when designing, writing or reviewing Effect v4 code: Schema, Context.Service and Layer, typed errors and
  recovery, Config, Scope and fibers, logging and spans, finding which core module ships a capability, or confirming
  an API exists before you call it.
---

# Effect v4

This project is Effect v4, a redesign whose API differs from the one most training data shows. There is no `Either`
module, no `Context.Tag` and no `@effect/cli` package. CLI, SQL, HTTP, AI and the platform contracts are modules of
core. A name that feels familiar is the signal to look it up, not to write it.

## Look it up before you write it

Most of what a task needs is already a construct in Effect core or in the `@effected` kit. The costly failures here
are helpers written beside an installed replacement.

1. **Read core's map.** The "Routing by task" table and the module rows of
   [the module index](references/module-index.md) say which core module owns a capability.
2. **Grep the kit's construct index** by what you want done, with two or three intent words, then a second phrasing:

   ```bash
   grep -ri "<intent words>" "<skill base directory>/../effected-packages/references/constructs/"
   ```

   Then read the package reference the hit names, in the `effected-packages` skill.
3. **Confirm the export and its signature in source** before you call it, by the evidence ladder below.
4. **Name the construct you chose,** or the words you grepped and why no hit fits, before you write the code.

## The evidence ladder

Climb only as far as the claim needs. [Source lookup](references/source-lookup.md) has the commands and the probe
protocol.

- **Effect's own notes settle a rename.**
- **The vendored or installed source settles existence and signature.** Grep by symbol, never by a cited line: the
  installed copy's lines differ from the vendored tree's.
- **Only a probe settles behaviour.** Run it from inside a package, because a workspace root can resolve a different
  `effect`. A probe that cannot fail proves nothing, so write its control first and watch it fail.
- **A runtime `typeof` test does not prove existence.** Many v4 symbols are type-only: `typeof Context.Key` is
  `undefined`. Read the source, or compile a probe file with `tsc`.

## Design before code

Before any non-trivial feature, read [planning](references/planning.md). Locate the mode and altitude, and walk the
four pillars. Then emit the design summary for buy-in before you write implementation code. It covers data types,
errors with their audience, services and layers, observability and testing. Reaching straight for `Schema.Struct` or `Context.Service`
with no summary is the failure the page exists to prevent.

## Rules for every task

- **Model named data with `Schema.Class`, `TaggedClass` and `TaggedError`.** Use `Struct` for an inline shape. The
  class is the schema. Construct with `X.make`, and use `new` only as a deliberate hot-path exception.
- **Never pass an explicit `undefined` for an `optionalKey` field.** v4 constructors validate, and that throws. Use a
  conditional spread.
- **Declare a service with `Context.Service<Self, Shape>()("id")`.** `Context.Tag` and `Effect.Service` are gone.
- **Bind a layer to a named `const` and provide one app layer at the boundary.** Layers memoize by reference, so a
  layer-returning function rebuilds its resources on every call.
- **Keep the error channel typed.** A failure is a `Schema.TaggedError`, never a `reason: string`. Recover with
  `catchTag`, and use `Result` or `Effect.result` for a success-or-failure value.
- **Require platform capabilities in `R`, and never own a backend.** A library asks for `FileSystem`, `Path`, `HttpClient`
  or `ChildProcessSpawner`, and the application provides one platform layer at the edge.
- **Name operations with `Effect.fn("name")`, and instrument public fallible boundaries only.** A library stays
  telemetry-agnostic, and an application composes an exporter at its edge.
- **Malformed input fails through the typed error channel, never as a defect.** Every recursion over untrusted input
  needs a depth guard. Read [hardening untrusted input](references/untrusted-input.md) before you port or write a
  parser, a lexer or a tree-walker.
- **Retry and poll with `Effect.retry` and `Effect.repeat` options**, never a recursive `Effect.sleep`.

Tests are the `effect-testing` skill, and command-line programs and MCP servers are the `effect-cli-and-mcp` skill.
Wiring an exporter into an application on the kit is the `telemetry` skill.

## Pages

Read the topic page for the work in front of you. Each one names its deeper pages with a condition for reading them,
and [the index](references/index.md) lists every page on one line. Grep the index for what you are about to do when
no row fits:

```bash
grep -i "<intent words>" "<skill base directory>/references/index.md"
```

| Page | Load when |
| :-- | :-- |
| [planning.md](references/planning.md) | About to design, build, add, extend or modify a feature, module, service or schema, before any implementation code |
| [module-index.md](references/module-index.md) | Finding which core module ships a capability: the "Routing by task" table, every module, the namespaces and the sharp corners |
| [source-lookup.md](references/source-lookup.md) | Confirming an export exists, reading its signature, resolving the source tree, or writing a probe that settles behaviour |
| [language-service.md](references/language-service.md) | Setting up `@effect/tsgo`: its tsconfig plugin and the kit's rule profile, running `effect-tsgo tsc` or `diagnostics`, silencing a finding, or pointing Claude Code or an editor at its language server |
| [house-style.md](references/house-style.md) | Laying out a module, naming things, the typed error taxonomy, sum types, the API surface, and the house habits for layers and tests |
| [schema.md](references/schema.md) | Designing, reading or debugging any Schema: Class or Struct, optionality, checks, unions, transformations and codecs, brands, JSON Schema |
| [services-layers.md](references/services-layers.md) | Defining a service or wiring layers: `Context.Service`, layer construction and composition, providing once, memoization, platform capabilities |
| [idioms.md](references/idioms.md) | Generators, typed error recovery, `PlatformError`, yieldables, `Config` inputs, `Cause`, retries and polling, Scope and fibers, fiber-local state, entrypoints |
| [observability.md](references/observability.md) | Logging, metrics, spans, a custom logger, or OpenTelemetry export at an application's edge |
| [reactivity.md](references/reactivity.md) | Memoizing derived values with `Atom` and `AtomRegistry`: a derivation graph with early cutoff, its one working configuration, keyed families and inspecting the graph |
| [untrusted-input.md](references/untrusted-input.md) | Porting or writing a parser, lexer, tree-walker or codec over untrusted text: depth guards, untrusted keys and values, regexps built from input |
