# @effected/testing

Private test support for this workspace. It is never published: `"private": true` with no `publishConfig`, so it is not in the `effected` catalog and is not one of the kit's publishable packages. It has the two typecheck scripts, tests, and a `build` that exists only for its declarations.

**`SpanCapture` and `MetricSnapshot` are published, through `@effected/plugin/testing`.** The plugin re-exports them and its build inlines their code and declarations, so this is the one implementation and that entry its only public door. Their TSDoc is consumer text: `@public`, examples importing from `@effected/plugin/testing`, current behaviour only. `Depth`, `Corpus`, `Growth` and `SourceProcess` stay workspace-only.

Concept → `okf/modules/testing.md`. Tier and depth rules → `okf/decisions/vitest-test-tiers.md`, `okf/conventions/testing-standards.md`.

## Rules

- **Zero `@effected/*` dependencies of any kind.** `@effect/platform-node` is a devDependency for `SourceProcess`'s own test only; the module requires `ChildProcessSpawner` in `R` and imports no platform package. Any package whose tests need it takes this one as a devDependency (`workspace:*`), and turbo's `^types:check:src` graph must stay acyclic. `@effected/memfs` is the one package that never may: its own law allows no `@effected` edge, dev included.
- **No assertion library.** `Corpus.pin` and `Growth.assertOrder` throw through `node:assert/strict`; callers keep using `assert.*` from `@effect/vitest` for everything else.
- **The build is for `@effected/plugin` alone.** Its `./testing` partition names this package in `bundledPackages`, which inlines a sibling's declarations from its built `dist/prod/npm/pkg/index.d.ts`. `effected.toml` sets `meta = false` (nothing publishes, so no API model). `effect` is a peer as well as a devDependency so the built declarations import `effect` instead of inlining its types. `turbo.json` replaces the `build` task's `inputs` wholesale, because the root list excludes `packages/testing/**` and a negation cannot be re-included.
- It is distinct from the `./testing` subpaths other packages export (`@effected/cli-kit/testing` and the like), which are consumer-facing helpers for those packages.

## Modules

- `Depth` reads `EFFECTED_TEST_DEPTH` (`sample` or `full`; unset is `sample`; anything else throws).
- `Corpus` selects a committed sample of a corpus at sample depth and pins exact counts at full depth.
- `SourceProcess` (`run`, `command`, `register`) runs a TypeScript fixture in a real child process against the workspace's package sources: `node --import src/register-ts.mjs <script>`, where `register-ts.mjs` imports the workspace root's `tsx`, so the fixture may import any package's `src/` with `.js` specifiers and nothing is built. The child's environment is `PATH` plus `options.env`, never the test process's; stdin is `options.stdin` and then closed, or closed at once when omitted, so a child that reads it to its end never waits. A non-zero exit is data. It replaced the copies of `register-ts.mjs` plus a hand-rolled spawn helper in `@effected/kit` and `@effected/cli-kit`.
- `Growth` is the one scaling-ratio measurement. Its own `Growth.hostile.test.ts` is the positive control and runs in the hostile tier on every pull request. With `EFFECTED_GROWTH_REPORT` naming a file it appends every measurement there, and `lib/scripts/growth-report.ts` prints the checks nearest their bounds; the Hostile Tests job does both on every run.
- `SpanCapture` is a capturing tracer. `SpanCapture.run(effect)` runs an effect under a fresh capture and returns `{ exit, spans }`, never failing; `SpanCapture.layer` installs the tracer and provides the service (`spans`, `find(name)`) for reading while the program runs. A `CapturedSpan` is recorded when its span starts, so spans are in start order and an unended one is there: name, parent span name (`Option.none()` for a root or external parent), `sampled` as core computed it (so `Tracer.MinimumTraceLevel` shows), attributes and `outcome` (`success`, `failure`, `defect`, `interrupt`, `unended`). `run` builds its own capture and never goes through `layer`, so two runs cannot share spans through memoization.
- `MetricSnapshot` reads the metrics an effect recorded: `isolated(effect)` runs it against a fresh, empty `Metric.MetricRegistry` (a new one on every run of the effect), `series(id)` answers every series of one instrument as `{ attributes, state }` (`[]` for none), and `histogram(id)` answers the first series' histogram state, throwing through `node:assert/strict` when there is none or it is another type. The reads must run inside `isolated` too. It replaced the copies of these three in sixteen `*.metrics.test.ts` files.

A test file that reads `Depth` or `Corpus` is named `.parity.test.ts`, `.corpus.test.ts` or `.property.test.ts`. A test file that reads `Growth` is named `.hostile.test.ts`. The root `__test__/test-kinds.test.ts` holds both rules.
