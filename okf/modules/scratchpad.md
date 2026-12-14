---
type: Module
title: scratchpad
description: A committed but never-published pnpm workspace member that lets agents write typed probes fast — the evidence ladder's rung 3 tooled instead of hand-rolled.
status: stable
x-okfit-kind: harness
resource: ../../scratchpad
tags:
  - dx
  - testing
sources:
  - id: scratchpad-claude-md
    resource: ../../scratchpad/CLAUDE.md
generated:
  by: "okfit/claude-code"
  at: 2026-12-14T20:46:32Z
x-okfit-integrity:
  generated:
    body: 5b598c8e8508795a
---

# scratchpad

## Purpose

`scratchpad/` lets agents write **typed** probes fast: [the evidence
ladder](../conventions/evidence-ladder.md)'s rung 3, "only a probe
settles semantics," tooled instead of hand-rolled. The bug class it
exists to kill is a hard question settled by an untyped `node -e` probe
against a dist path, one of which once silently misread a v4 `Result`
accessor — a typed probe catches that class of mistake at compile time
instead.

## Architecture: the ghost workspace

`scratchpad/` is a real pnpm workspace member — listed in the
`packages/*` glob's sibling entry in `pnpm-workspace.yaml` — so
`workspace:*` dependencies resolve and turbo, vitest-agent and pnpm treat
it like any other member. But it is a fixture, not a package: `"private":
true`, no `publishConfig`, no the bundler's default config, no build scripts. Its
only scripts are the three runners (`probe`, `check`, `reset`).

Its manifest lists `effect: catalog:effected` and every published
`@effected/*` package at `workspace:*` — the manifest **is** the probe
roster, so a package missing from it is simply unprobeable here, and a
new kit package has to be added to it explicitly. The one published
package left out is `@effected/plugin`, which must never be a package's
dependency; the root `__test__/scratchpad-roster.test.ts` fails when the
roster and the published set drift apart. Dev dependencies are
`@effect/vitest` (`catalog:effected`), `tsx`, `typescript` and `@types/node`
(`catalog:effected`). It carries no `vitest` devDependency of its own — the
project runs through the root vitest install, and adding one locally
would only invite version skew.

Three exclusions make it a "ghost": listed in the `ignore` array of
`.changeset/config.json` alongside `docs`; left out of the vitest config's
project list when `CI` is set; and `scratchpad/**` is in the root coverage
`exclude`. The manifest itself is committed — a fully gitignored
workspace member would cause lockfile importer churn on fresh clones —
only the probe working areas are gitignored.

## Layout

```text
scratchpad/
  package.json                 # committed — ghost-workspace manifest
  tsconfig.json                # committed — extends root; includes probes/, lib/scripts/, __test__/
  CLAUDE.md                    # committed — the in-directory contract for agents
  lib/
    scripts/reset.ts           # committed — reset script
    templates/                 # committed — pristine seeds: probe.ts, artifact-probe.ts, probe.test.ts
  __test__/
    utils/                     # committed — reviewed reusable helpers (assert-result.ts, oracle.ts)
    probe.test.ts              # GITIGNORED — seeded demo suite; agent test-probes live here
  probes/                      # GITIGNORED — free-form tsx probes (seeded: probe.ts, artifact-probe.ts)
```

`.gitignore` excludes `scratchpad/probes/` and
`scratchpad/__test__/*.test.ts`; `__test__/utils/` stays tracked and
follows the house convention as the helpers-only folder — the
vitest-agent plugin warns if a `.test.ts` file lands there.

## Two probe venues

Workspace mode reads source and artifact mode reads built output, so only
artifact mode can go stale.

- **Workspace mode** (the default for API-semantics probes): a bare
  `@effected/<pkg>` import resolves through the workspace link to that
  package's `src/`, the target its source manifest's `exports` names. No
  rebuild is needed after a source edit, and `pnpm scratchpad:check`
  typechecks against the same source.
- **Artifact mode**: deep-import
  `packages/<pkg>/dist/prod/npm/pkg/...` to interrogate the built prod
  artifact, typed via
  `as unknown as typeof import("@effected/<pkg>")` — the double cast is
  required because source and built declarations of private-field classes
  are nominally distinct. `lib/templates/artifact-probe.ts` demonstrates
  it. Build the target first.

## Three runners

- **Free-form probes**: `pnpm scratchpad:probe probes/<name>.ts` from the
  repo root (`pnpm --filter scratchpad probe` under the hood, backed by
  tsx — bare Node cannot resolve the workspace TS setup).
- **Test-shaped probes**: `__test__/*.test.ts` with `@effect/vitest`
  (`assert.*`, never `expect`). The standard `__test__/` shape means the
  root vitest config lists it as an ordinary project, so probes
  run through the root vitest CLI and the vitest-agent MCP `run_tests`,
  with persisted results and history. The documented invocation is `pnpm
  exec vitest run --project scratchpad`, from the
  repo root — from inside `scratchpad/` vitest does not load the root config
  and `--project` matches nothing. A run collects coverage only with
  `--coverage`, which a probe run never needs; read both the Tests line and
  the exit code, since a filter that matches nothing prints
  `Tests: 0/0 passed` and exits 1. The seeded `probe.test.ts`
  demonstrates both shapes: `it.effect` for Effect-typed probes and plain
  `it` for sync ones — a yield-less `Effect.gen` would trip Biome's
  error-level `useYield` rule.
- **Type-check probes**: `pnpm scratchpad:check` (`"check": "tsc
  --noEmit"` in the scratchpad manifest). Neither tsx nor vitest
  type-checks — both strip types without checking — so this is the only
  compile-time proof, and the compile-time kill for the Result-accessor
  bug class. The script is deliberately not named `types:check`: that
  name would put it in turbo's repo-wide `types:check` task graph, and
  the scratchpad must stay out of it.

Root convenience aliases: `scratchpad:probe`, `scratchpad:check`,
`scratchpad:reset`.

## Freshness: turbo pre-build in the root globalSetup

The root `vitest.setup.ts`, wired as `globalSetup` in the root
`vitest.config.ts`, runs `turbo run build` for the packages whose tests read
their own `dist`, through the vitest-agent plugin's script runner, before
every vitest run, CLI or MCP, any project. It is a turbo-cache no-op when
nothing changed. Workspace mode reads source and does not depend on it; an
artifact probe of a package outside that filter builds its target first.

## Reset

`scratchpad/lib/scripts/reset.ts`, run via `pnpm scratchpad:reset` (tsx).
It deletes the contents of the two gitignored zones only (`probes/`,
`__test__/*.test.ts`), reseeds the three files from `lib/templates/` —
`probes/probe.ts`, `probes/artifact-probe.ts` and `__test__/probe.test.ts`
— and prints what it deleted. It runs **no git commands ever**;
committed files are outside its blast radius by construction.

## Dogfood harness landing path

A harness handed over from a dogfood loop (a sweep, a corpus runner)
lands in `probes/` — disposable by default. If part of one proves
durable, it is promoted into `__test__/utils/` as a reviewed commit.

## The name collision with the harness's own scratch directory

Most agent sessions are also handed a private scratch *directory* under
`/tmp`, named in the system prompt, which has no `node_modules` — a probe
written there dies with `ERR_MODULE_NOT_FOUND: Cannot find package
'effect'`. That failure is reached by a route that feels like *following*
the venue rule rather than breaking it, which is why the committed
`scratchpad/CLAUDE.md` names the distinction explicitly: the venue is a
`scratchpad/` directory **inside the repo**, resolved from the repo root
— see [the ghost-workspace glossary entry](../glossary/ghost-workspace.md).

## Deliberately excluded (YAGNI)

- No probe archival or numbering — gitignored means disposable; durable
  findings go to tickets or Decision/Module concepts instead.
- No turbo tasks for scratchpad itself — even the type-check ships as a
  root alias (`scratchpad:check`) precisely to stay out of the graph.

## Testing and build

Not applicable in the ordinary sense: `scratchpad/` has no `build` task, and CI never sees the project (skipped when `CI` is set).
Its own "tests" are the seeded `probe.test.ts` demonstration and whatever
test-shaped probes an agent writes in the gitignored `__test__/*.test.ts`
zone, none of which gate anything.
