# CLAUDE.md

## Project Overview

This is **effected**, a pnpm monorepo (npm org `@effected`) building an **Effect v4 app kit**: a coherent set of libraries designed v4-first. Scope is closed by five consuming applications, not by how many source repos remain.

The monorepo holds libraries, one companion and one tool, `effected` (see `okf/decisions/one-tool-beside-the-libraries.md`) — every other application stays in an external repo.

**Releases are changeset-driven: CI builds the changesets and releases the packages they name.** A release may be the whole kit or a single package — both are ordinary. Everything published is `0.x` and unstable. Effect v4 is now stable, which makes a kit `1.0.0` possible, not automatic: the kit takes it when it chooses to.

## Knowledge bundle

Durable project knowledge lives as OKF concepts under `okf/`, not in prose here. Start at `okf/index.md` — it lists every concept — then load the specific one a task needs:

- Project purpose, scope, packages table, consumers → `okf/project.md`.
- Workspace root (layout, build pipeline, dependency resolution, vendored source) → `okf/modules/workspace.md` — Load when: changing repo structure, build pipeline, tooling, or workspace/catalog setup.
- Effect standards (schema, services/layers, error handling, observability, input hardening, testing, dependency policy, requiring core in `R`) → `okf/conventions/schema-standards.md`, `service-and-layer-standards.md`, `error-standards.md`, `observability-standards.md`, `input-hardening-standards.md`, `testing-standards.md`, `dependency-policy.md`, `require-in-r-default.md`, `peer-dependency-discipline.md`, `lookups-return-option.md` — Load when: designing or porting a library API (including whether a lookup returns `Option` or `T | undefined`), asking whether core already owns a primitive *and whether its shape fits the call site*, choosing a test double, or making dependency/peer-closure decisions.
- Kit telemetry (span names `effected.<segment>.<Module>.<operation>`, the per-package `Attr` registry and the `span-index-allow` exemption, span levels, the metric families, library log levels, the carriers' telemetry options, and the scanner and root tests that enforce them) → `okf/conventions/observability-standards.md`, `okf/limitations/uncounted-subprocess-paths.md`, `okf/gotchas/mcp-telemetry-stdout.md` — Load when: adding or renaming a span, attribute, log annotation or metric, reading a `pnpm spans:check` or `telemetry-imports` / `library-log-levels` test failure, or wiring an application's tracer through `cli-kit`, `mcp-kit` or `github-actions`. The generated index is `plugin/skills/effected-packages/references/spans/<pkg>.md` (`pnpm spans:generate`); never hand-edit it.
- `@effected/github`'s transport (every live layer requires `HttpClient`; no `fetch` option) → `okf/decisions/github-httpclient-transport.md` — Load when: constructing a GitHub layer, or touching `packages/github/src/internal/http.ts`.
- Release model and catalog sync → `okf/decisions/release-model.md`, `okf/decisions/dependent-re-release.md`, `okf/interfaces/catalog-sync-cli.md`, `okf/gotchas/catalog-sync-check-goes-red-when-it-repairs.md` — Load when: reasoning about how a release is cut or versioned, why a patch re-releases its dependents, scoping a package against its consumers, or touching the published `effected` catalog literal, the `catalog:sync` / `catalog:check` scripts, or `.github/workflows/catalog-sync.yml`.
- Consumer upgrade ledger (the `upgrade` skill's per-change entries, their format and selection, rounds and resets) → `okf/models/renovate-ledger-entry.md`, `okf/decisions/upgrade-ledger-in-the-plugin.md` — Load when: writing or reviewing an upgrade-ledger entry, running `/effect-upgrade --record` or `--reset`, or changing the upgrade skill.
- Manager packages (`@effected/npm` shared vocabulary and the `/node` transport, `@effected/pnpm` and its `./settings` catalog, `@effected/bun`; who owns a concept) → `okf/modules/npm.md`, `okf/modules/pnpm.md`, `okf/modules/bun.md`, `okf/decisions/catalog-and-workspace-protocol-owner.md` — Load when: deciding which manager package owns a concept, or touching a manager's lockfile document, settings or npmrc transport.
- Package-manager support window → `okf/conventions/package-manager-support-policy.md`, `okf/gotchas/pnpm-12-placeholder-bin-runs-under-node.md` — Load when: touching package-manager provisioning in `github-actions`, the `package.json` model in `npm` / `package-json`, or deciding which manager majors to test.
- Fork pull requests → `okf/runbooks/enable-fork-pull-request-review.md`, `okf/gotchas/unprotected-environment-runs-fork-code-with-secrets.md` — Load when: a PR arrives from a fork, or re-enabling the gate. The `pull_request_target` gate is currently switched off in `release.yml`.
- Adding a package → `okf/runbooks/add-a-kit-package.md`, `okf/runbooks/add-a-workspace-package.md` — Load when: starting a new `@effected` library or scaffolding a new workspace package.
- Format packages (parse/format/edit surface, fidelity guarantee, sync-vs-effectful primitives) → `okf/conventions/format-package-convention.md`, `okf/conventions/sync-primitive-policy.md` — Load when: designing a formatting or parsing entry point, or reasoning about a formatter's fidelity guarantee.
- The `effected` tool's schemastore commands (`effected schema build|check|validate`, the `schema_*` MCP tools, flags, exit codes, drift, catalog, the version check) → `okf/interfaces/schema-commands.md`, `okf/decisions/schema-commands-live-in-the-tool.md`, `okf/decisions/schema-version-mismatch-check.md`, `okf/limitations/mcp-config-reload-cache.md` — Load when: changing `packages/cli/src/commands/schema`, `packages/engine/src/schema` or `packages/mcp/src/tools/schema.ts`, or the tool's `workspace:*` pin chain.
- Plugin → `okf/modules/ai-plugin.md`, `okf/conventions/author-the-plugin-once.md` — Load when: working in `plugin/` on the "effected" agent plugin, the one pluginfinity source of its Claude Code and Copilot builds.
- Consumer-facing text (plugin skills, agents, hooks, TSDoc) names no Effect prerelease version and tells no since-version history → `okf/conventions/consumer-text-states-current-effect-behaviour.md` — Load when: writing or reviewing a skill, agent, hook or TSDoc comment.
- Construct index → `okf/models/construct-annotations.md`, `okf/conventions/construct-index-is-generated.md` — Load when: adding or annotating an exported construct, or touching `generate-constructs.mts` / `construct-annotations.json`. Regenerate with `pnpm constructs:generate` and gate with `pnpm constructs:check`.
- GitHub Action canon → `okf/conventions/github-action-canon.md` — Load when: building or reviewing a GitHub Action repository on the kit, or editing the Actions skill suite that teaches it.
- Scratchpad → `okf/modules/scratchpad.md` — Load when: changing the scratchpad workspace's committed shell or its ghost-workspace exclusions.
- Consumers (the external applications that scope the kit) → `okf/consumers/` — Load when: reasoning about who a capability serves, or surveying what a consumer already exercises.
- A specific package → `okf/modules/<pkg>.md` (one per `packages/*`) — Load when: working inside that package.

### Detail folded into the bundle

- Package roster with tiers and provenance → `okf/project.md` — Load when: choosing which package owns a capability, or checking a package's tier or scope.
- The `effected` tool's build commands, config and artifacts (`effected package build`, `effected action build`, `effected action init`, the `package_build`, `action_build` and `action_init` MCP tools, every `effected.toml` key, `dist/prod`, `targets.json`, `issues.json`, the journals and who reads each) → `okf/interfaces/build-commands.md`, `okf/interfaces/effected-toml.md`, `okf/interfaces/build-artifacts.md` — Load when: changing `packages/cli/src/commands/{package,action}`, `packages/engine/src/build`, `packages/mcp/src/tools/{package,action}.ts` or a load-bearing bundler output, or reading a build's result.
- Build and test mechanics (turbo/bundler pipeline, typechecking, vitest pre-build and gates, turbo cache keys, the fast, slow, hostile and full test tiers, test depth, the private `@effected/testing` kit, what the pull request run costs) → `okf/modules/workspace.md`, `okf/conventions/build-through-turbo-only.md`, `okf/conventions/testing-standards.md`, `okf/conventions/evidence-ladder.md`, `okf/conventions/state-the-reason-when-a-gate-count-moves.md`, `okf/gotchas/root-workspace-devdeps-hash.md`, `okf/decisions/build-task-hash-inputs.md`, `okf/decisions/vitest-test-tiers.md`, `okf/modules/testing.md`, `okf/measurements/ci-test-duration.md`, `okf/measurements/corpus-sample-test-time.md` — Load when: asking how the turbo/bundler pipeline, typechecking or the vitest setup actually works, editing the root `package.json`'s dependencies or `turbo.json`'s inputs, reading a CI run with no cache hits, adding a test file to `SLOW_TESTS`, naming a test file `.hostile`, `.parity`, `.corpus` or `.property`, writing a growth check, or reading a Slow Tests or Full Tests run.
- Dependency catalogs and peer closure → `okf/modules/workspace.md`, `okf/conventions/peer-dependency-discipline.md`, `okf/conventions/one-resolved-effect-copy.md`, `okf/gotchas/expected-peers-check-occupant.md` — Load when: reading a `pnpm peers check` warning, or touching catalogs and peer declarations.
- Vendored repos → `okf/modules/workspace.md`, `okf/runbooks/sync-vendored-repos.md`, `okf/runbooks/advance-the-effect-pin.md` — Load when: consulting, syncing or re-pinning `.repos/effect` or a sibling vendored submodule.

### Kit composition

The roster (libraries, the companion `pnpm-plugin-effected`, and the four `effected` tool packages) lives in `okf/project.md`; see `okf/decisions/one-tool-beside-the-libraries.md`. New packages follow `okf/runbooks/add-a-kit-package.md`: an `okf/modules/<pkg>.md` Module concept first, then port.

**The carrier libraries are `@effected/cli-kit`, `@effected/mcp-kit` and `@effected/kit`; `@effected/cli`, `@effected/mcp` and `@effected/engine` are the `effected` tool's own packages.** The old names were renamed with no shim, and `@effected/app` kept its name → `okf/decisions/carrier-libraries-take-kit-names.md`. A stale import of an old name fails at build, not at install.

`@effected/config-file` holds every config **codec**; the `jsonc`, `yaml` and `toml` **format** packages stay independent. The four codecs are **free-standing named exports** — `JsonCodec`, `JsoncCodec`, `YamlCodec`, `TomlCodec`, one module each — with `ConfigCodec` the interface only. `JsonCodec` is on the root; the other three ship from the `./jsonc`, `./yaml` and `./toml` subpaths, whose engines are optional peers the root must never reach. **Never collect them into a namespace object**: it would drag every parsing engine into a JSON-only consumer's bundle, killing tree-shaking silently. Read `okf/modules/config-file.md` and `okf/decisions/codecs-are-free-standing-named-exports.md` before touching it.

`okf/project.md` is authoritative on packages and consumers — read it before starting work.

## Repository Layout

- `packages/` — the 59 workspace packages: the 58 publishable ones and `@effected/testing`, the private test kit, which never publishes and is in no catalog → `okf/modules/testing.md`.
- `plugin/` — the "effected" agent plugin (skills, specialist agents, a SessionStart briefing): one source that `pluginfinity` builds into committed Claude Code and Copilot plugins under `plugin/builds/`, which are **never hand-edited**. Its private tracking package `@effected/ai-plugins` versions and tags both builds but **never publishes to npm**; a plugin release is a git tag plus a GitHub release. Read `plugin/CLAUDE.md` before working there.
- `website/` — RSPress docs site; per-package api-extractor models live in `website/lib/models/`. **The website is frozen: write no docs pages, nav entries or website content for new or changed packages.** It ships as-is and will move to its own repo, so don't spend effort keeping it current.
- `scratchpad/` — private agent-probe workspace: every kit package at `workspace:*`, three runners, never published, invisible to CI. Read `scratchpad/CLAUDE.md` before working there.
- `.repos/effect` — read-only vendored Effect v4 source; the authority on what v4 exports. Sibling submodules vendor spec inputs for specific packages (the CommonMark/mdast set). **Never write to anything under `.repos/`** — silk's PreToolUse guards deny it. Detail → `okf/modules/workspace.md`, `okf/conventions/no-writes-under-repos.md`.
- **A generator's data input is a committed file, not a submodule.** `@effected/spdx` and `@effected/schema-org` each read one published document from their own `lib/data/`. Vendoring those as submodules cost every clone and every CI checkout the upstream repos' full history — 1.86 GB and 254 MB — to reach 332 KB and 1.5 MB of JSON, and roughly tripled CI checkout time. Submodule a source repo when the package needs to *read the repo*; commit the file when it needs one file.
- `.claude/skills/improve` — project-level skill that maintains `plugin/skills/`.

### Package context files

Each package has its own `CLAUDE.md` and documents itself. Read it before working there; do not duplicate its content here. The roster of all 58 — what each one is, and the parenthetical tier tag every **library** carries (pure / boundary / integrated, per `okf/glossary/library-tier.md`) — lives in `okf/project.md`'s packages table. Load it when: choosing which package owns a capability, or checking a package's tier or scope before working in it.

## Build Pipeline

Mechanics → `okf/modules/workspace.md`, `okf/conventions/build-through-turbo-only.md`. The rules:

**Build through `pnpm build --filter <pkg>`.** It runs `effected package build` through turbo, after the package's `types:check:src` (`effect-tsgo tsc --noEmit -p tsconfig.src.json`): the typecheck of what the package ships, chained over its workspace dependencies' own. It reads no `__test__` file, so a type error in a test blocks no build, the package's or a dependent's, and a test edit moves no build's hash; the full `types:check` is what `pnpm typecheck`, the commit hook and CI run → `okf/decisions/one-build-target-from-source-links.md`. A direct `effected package build` in a package directory is allowed, but it skips the typecheck gate and the cache.

**There is one build target.** Artifacts land in `dist/prod/<group>/{pkg,meta}`, with `dist/prod/targets.json` and `dist/prod/issues.json` beside them. Each build also appends to `.cache/effected/build.jsonl` and `.cache/effected/issues.jsonl` at the workspace root.

**Workspace links resolve to `src/`.** There is no dev build and no `prepare`, so a sibling never needs building before a typecheck or a test. Only tests that read their own `dist` build first, through `vitest.setup.ts`.

**The config is `effected.toml`, and only a few packages need one** (keys → `okf/interfaces/effected-toml.md`). Within a tier the first file found is the only one read: root `.config/effected.toml`, then `effected.toml`; package `.config/effected.toml`, then `effected.toml`, then `lib/configs/effected.toml`. The package tier merges over the root: objects per key, arrays and scalars replace.

**The `effected` bin runs from source.** In a pnpm script or turbo task, `nodeOptions` in `pnpm-workspace.yaml` loads tsx. A direct run of `node_modules/.bin/effected` or `effected-mcp` registers tsx itself. Why → `okf/decisions/bundler-bootstraps-from-source.md`.

**`@effected/plugin` is a root devDependency and must never be a package's dependency.** `tsx` is the workspace root's alone too. It bundles the tool packages, so a dogfood loop links it alone, rebuilt, and `pnpm carrier:check` gates the handoff.

**`typescript` is peered only by `@effected/bundler` and the tool packages `@effected/engine`, `@effected/cli`, `@effected/mcp` and `@effected/plugin`**, at `7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`.

**A clean build log does not prove a build ran** — a turbo cache hit replays the previous run's output verbatim. The tell is `dist/prod/issues.json`'s `generatedAt`, which must postdate your last source edit; a hit also adds no line to `.cache/effected/build.jsonl`.

**A public member initialized with a bare non-exported local is declared `typeof local` under TypeScript 7.1's declaration emit** — `ae-forgotten-export`, fatal in CI. Fix the site (inline, static method, or an annotation with its reason); never suppress, never export the local → `okf/gotchas/typeof-local-forgotten-export.md`.

**Source `package.json` files are `"private": true`** — intentional; never set `"private": false`, and never infer from it that a package will not publish. The bundler's `publishConfig` transform produces the publishable manifest at build time, and publishability is `publishConfig.access === "public"`.

**The root `tsconfig.json` sets `skipLibCheck: true`, and that override is deliberate — do not remove it.** The silk preset sets no `skipLibCheck`, so it defaults false and the root program typechecks dependencies' shipped declarations. `vitest@5.0.0` ships a broken one — `dist/chunks/plugin.d.ts` imports `MarkOptions` from `vitest/browser`, which `dist/browser.d.ts` does not export — and it was the ONLY error in the whole root program, failing the pre-commit hook's `tsc --noEmit` on every commit in the repo. Drop the override once vitest ships a consistent `.d.ts`; per-package `types:check` is unaffected either way.

## Commands

**User-run only:** `pnpm pnpm:up`, `pnpm pnpm:preview` and `pnpm pnpm:export` advance and export the Effect catalogs, mutating the lockfile and the root `pnpm-workspace.yaml`. **Agents must not invoke them** — surface the command and let the user run it (advancing the Effect pin is `pnpm:up` then `pnpm:export`; the family moves with `pnpm:up --family effect`, per `okf/runbooks/advance-the-effect-pin.md`).

**Agents may run** `pnpm catalog:check` (read-only drift gate) and `pnpm catalog:sync`, both `rolldown-pnpm-config sync` over the `sync` block in `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`. `catalog:check` writes nothing; `catalog:sync` writes nothing but that file, the running-list changeset `.changeset/catalog-sync.md` (merged into, never replaced, #1386), the derived `.changeset/breaking-floor-<pkg>.md` files and the gitignored `.changeset/catalog-sync.commit.txt`. An exit of 1 is not proof of drift: read `--format json`'s `evaluated` first. The offline pre-push gate is `sync --local`, never `catalog:check --local` (exit 64). They keep the published `effected` catalog current — do not lump them in with the `pnpm:*` class.

**A release that publishes a peer floor across a dependency's breaking line is raised to break its own line too.** Changesets bumps every dependent `patch`, so under `workspace:^` a peer dependent released beside a 0.x minor shipped as a patch requiring the new minor (`@effected/lockfiles@0.24.1` needing `@effected/npm@0.34`, #1333). `pnpm changeset:floors` writes one derived `.changeset/breaking-floor-<pkg>.md` per raised package and re-plans until nothing crosses; `catalog:sync` raises the same floors first (the `sync` block's `floors: true`) and `catalog:check` (and `pnpm changeset:floors:check`) fails on drift. Agents may run both. Never hand-edit a floor file: the next run rewrites or deletes it. Regular dependencies are not gated, but they are re-released: `.changeset/config.json` sets `updateInternalDependents: "always"`, so every kit dependent, regular or peer, releases with its dependency and floors on its latest version (pinned by `__test__/release-ripple.test.ts`) → `okf/decisions/dependent-re-release.md`, `okf/incidents/kit-floor-split.md`. The gate reads each range as `changeset version` will write it, and this repo's config rewrites a held peer range to the new version's caret, so widening a peer (`^0.33.0 || ^0.34.0`) does not avoid a raise here: it publishes as `^0.34.0`.

**A pending changeset with a `## Breaking Changes` section must be named in an upgrade-ledger entry's `changesets` list.** `plugin/__test__/upgrade.bats` (`pnpm test:bats`, CI's Shell Tests) fails until one names it, a derived `breaking-floor-<pkg>` file included, and nothing says so when the changeset is written: run `/effect-upgrade --record` in the same pass.

**A release does not need a hand-run `catalog:sync` — CI runs it on the `changeset-release/main` PR, checks out and commits to `main` (not the PR head), and its check goes RED when it repaired drift — that red is not a failed sync.** A catalog **membership** gap (a package absent from the `PnpmConfigPlugin(...)` literal) is yours to close by hand; a dependency **ripple** gap closes itself on the next sync — never hand-edit one. Detail → `okf/interfaces/catalog-sync-cli.md`, `okf/runbooks/close-a-catalog-membership-gap.md`, `okf/gotchas/catalog-sync-check-goes-red-when-it-repairs.md`.

## Code Quality and Hooks

Biome, commitlint, lint-staged and markdownlint take their presets from `@savvy-web/silk` (configs at the repo root and in `lib/configs/`), which is in active development — read `node_modules/@savvy-web/` when behavior surprises you.

**Every package's `types:check` is `effect-tsgo tsc --noEmit`: the typecheck with the Effect language service's rules.** It covers sources and tests; `types:check:src` is the same compiler and rules over the same program without `__test__` (`tsconfig.src.json`, which extends the package's `tsconfig.json` and then `lib/configs/tsconfig.src.json`), and it is the one a build waits on. The rules come from `@effected/plugin/tsconfig/effect.json`, which every package's `tsconfig.json` extends after `ecma.json`. An Effect error fails the typecheck, and in `src` or `lib` so the build; a warning does not, and turbo hides it on a pass, so read them with `pnpm lint:effect` (`--verbose` lists them, `--strict` fails on them); the kit reports none, so keep it that way. Silence a deliberate finding with `// @effect-diagnostics-next-line <rule>:off` and a reason; `@ts-expect-error` does not silence an Effect rule. `@effect/tsgo` is the root's devDependency and never a package's. **`typescript` and `@effect/tsgo` advance together:** `effect-tsgo` silently runs an older compiler when the installed `typescript` is not one its release ships, and `__test__/effect-tsgo-compiler.test.ts` fails on such a pair. Never run `effect-tsgo patch` → `okf/decisions/effect-language-service.md`, `okf/measurements/effect-tsgo-kit-sweep.md`.

**Scope a lint run in a shared checkout.** `pnpm lint` and `pnpm lint:effect` cover the whole repository by default, so they go red on another agent's unfinished work. `pnpm lint:effect <pkg>...` takes package directory names (`pnpm lint:effect files memfs`), and `pnpm lint <path>...` passes paths through to the root script's `biome check`.

**Never invoke `markdownlint-cli2` directly — run `pnpm lint:md` or `pnpm lint:md:fix`.** The tool *merges* explicit path arguments with the config's repo-wide `globs` rather than narrowing to them, so "lint just my file" lints the whole repo. The config deliberately omits `fix` (present, it overrides `--fix`) so the flag decides.

**Never run `git checkout` / `git restore` / `git stash` to undo unexpected working-tree changes** — other agents and earlier steps hold uncommitted work there. Inspect the diff and repair what is actually wrong.

## Conventions

### Dependencies

Shared dependency versions come from pnpm catalogs in `pnpm-workspace.yaml`, managed via `packages/pnpm-plugin-effected`. Catalog detail, the one catalog consumers see (`effected`, with its `:peers` and `:exact` twins), and the expected peer-warning class → `okf/modules/pnpm-plugin-effected.md`, `okf/decisions/consumer-catalog-fold.md`, `okf/decisions/one-declared-effected-catalog.md`, `okf/decisions/build-chain-catalog-fold.md`, `okf/conventions/peer-dependency-discipline.md`, `okf/gotchas/expected-peers-check-occupant.md`.

**One catalog, `effected` (plus `effected:peers`), holds the Effect family, the kit and the build chain; manifests write `catalog:effected` / `catalog:effected:peers`, never `catalog:effect`, `catalog:effected:build` or silk's `catalog:build`.** The Effect family is a locked rolldown-pnpm-config family: every member EXACT at `effect`'s version, peers `~<minor>.0` under `lock-minor`, and the plugin generates one owner-scoped override per member (`@effected/*>effect:prod`, an owner's regular dependencies only, so its peer range and its optional or dev members stand), never a graph-wide pin — never hand-write those, the plugin authors no `overrides` of its own, and no `@effected/*` package is ever an override's target. The build chain and toolchain are npm entries in no family: they derive no override and move only through `pnpm:up`. The plugin serves no `peerDependencyRules` at all: the authored `tsdown>typescript` rule went when the catalog reached stable TypeScript 7.1, which tsdown's own peer admits. Silk's `lint`, `test`, `silk` and `docs` catalogs stay on `@savvy-web/pnpm-plugin-silk`. **The Effect family moves only through `upgrade --family effect` (the user's `pnpm:up`), never on the release PR's sync and never as a hand-written range**: a moving family once let the unattended sync carry the catalog onto Effect 4.1 under a kit built on 4.0, which died at import; bring every Effect move only through `okf/runbooks/advance-the-effect-pin.md`. Re-pin `.repos/effect` whenever the lockfile's `effect` moves, or vendored source and installed package drift apart silently. Why and detail (the families, sync scoping, `pnpm:export` keeping removed catalogs, the retired 4.1 `.pnpmfile.cjs` bridge) → `okf/decisions/effect-family-lock.md`, `okf/decisions/build-chain-catalog-fold.md`, `okf/gotchas/export-keeps-removed-catalogs.md`, `okf/incidents/catalog-crossed-effect-minor.md`, `okf/conventions/one-resolved-effect-copy.md`.

**Always check the lockfile diff after an install** — a plain `pnpm install` can strip turbo/biome/tsgo platform binaries from it. After renaming a workspace package, the next `pnpm run` of any script installs first → `okf/gotchas/verify-deps-before-run.md`.

### Commits

All commits require conventional commit format (`feat`, `fix`, `chore`, ...) and a DCO signoff (`Signed-off-by: Name <email>`).

Commit bodies allow dash bullets (the preferred shape) but no markdown headers, numbered lists, code fences, links, or more than two inline-code spans (`silk/body-no-markdown`). `design:` is not a valid commit type.

## Testing

Vitest with the `@vitest-agent/plugin` `AgentPlugin`; tests live in each package's `__test__/` directory, never co-located in `src/`. Test Effect code with `@effect/vitest` and assert with `assert.*` — **never `expect`**. Setup detail → `okf/modules/workspace.md`, `okf/conventions/testing-standards.md`.

**A test file's kind is its suffix, and no test asserts an elapsed time.** A `.hostile.test.ts` file bounds how work grows with input through `Growth` from `@effected/testing` and runs in the hostile tier, one file at a time; `.parity`, `.corpus` and `.property` files read `Depth` or `Corpus` and run a sample unless `EFFECTED_TEST_DEPTH=full`. A plain `pnpm test` skips the hostile files: run `pnpm test:hostile` for them and `pnpm test:full` for full depth. One hostile file is `EFFECTED_TEST_TIER=hostile pnpm vitest run <file>`. The root `__test__/test-kinds.test.ts` enforces the names and the no-clock rule, and its `ALLOWED_CLOCKS` lists the few files that may read one. Rules → `okf/conventions/testing-standards.md`; tiers → `okf/decisions/vitest-test-tiers.md`.

**A per-package run skips the root gates.** `pnpm vitest run packages/<pkg>/` and `--project @effected/<pkg>` never run the root `__test__/` project, whose tests read every package's source (`bundle-safe-literals`, `test-kinds`, `release-ripple`): run `pnpm vitest run --project effected` before pushing.

**A test needing `FileSystem` provides `@effected/memfs`, never a hand-rolled `FileSystem.layerNoop` double** — `layerNoop` is deny-by-default, so a stub encodes only what its author remembered. Inject misbehaviour as a fault handler, not a stub body; riders in `effect-standards.md`.
