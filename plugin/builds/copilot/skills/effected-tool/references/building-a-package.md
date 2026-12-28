# Building a package with the effected kit

A library package builds with `effected package build`, the command from `@effected/plugin` (the root devDependency that also brings `effected-mcp`). It reads an optional `effected.toml`, builds the package in the working directory and writes everything under `dist/prod`. There is one build target, no dev build, no `prepare` and no target flag. Most packages need no `effected.toml` at all: every key has a default, so no file is a complete config.

The authority for every key is `PackageBuildConfig` (the `[package.build]` table) and its siblings in `@effected/bundler`'s published declarations. Read the installed `index.d.ts` when a shape matters; this page restates it, the `.d.ts` decides.

| Construct | Where it lives | Reach for it when |
| --- | --- | --- |
| `effected package build [--format=human\|json] [--no-exe] [--quiet\|--verbose]` | `@effected/plugin` bin | building one package from its own directory |
| `package_build` MCP tool (`cwd?`, `noExe?`) | `effected-mcp` | an agent building without a shell; same result as data, builds serialized |
| `"build": "effected package build"` + turbo `build` with `dependsOn: ["types:check"]` | the package's `package.json` and `turbo.json` | the normal route: turbo holds the typecheck gate and the cache |
| `[package.build]` | `effected.toml` | formats, `declarations`, `pureCalls`, externals and bundling, `copy`, `plugins`, `overrides`, `looseFiles`, `exe`, `manifest` |
| `[package.build.meta]`, `[package.build.meta.tsdoc]` | `effected.toml` | the API model: `localPaths`, `optimistic`, `suppressWarnings`, `tagDefinitions` |
| `[package.bundle]` | `effected.toml` | the emitted `bundle.json`: `name`, `tagline`, `description`, `openGraph`, `registries` |
| `publishConfig.targets` | `package.json` | publishing more than one name or registry: it decides the publish groups |
| `dist/prod/issues.json` | the build's output | deciding whether the build passed, and what it reported |
| `effected action build` and `[action]` | `effected.toml` | a GitHub Action, not a library: load [capability map](../../actions/references/capabilities.md) instead |

## Standards

- **Run the build through the package's turbo `build` task** (`pnpm build --filter <pkg>` or `pnpm turbo run build --filter <pkg>`). A direct `effected package build` in the package directory is allowed, but it skips the typecheck gate and the cache. The MCP `package_build` tool runs the build itself and no typecheck either.
- **Write only the keys you change.** The merged document decodes once, strictly, so an unknown or misspelled key fails `EffectedConfigError` naming its dotted path (`package.build.formats`) instead of taking a default silently.
- **Put the file where discovery finds it.** Root tier: `.config/effected.toml`, then `effected.toml`. Package tier: `.config/effected.toml`, then `effected.toml`, then `lib/configs/effected.toml`. Within a tier the first file found is the only one read; the package tier merges over the root, tables per key, while an array or a scalar replaces the root's value whole.
- **Declare publish groups in `package.json`, not in `effected.toml`.** `publishConfig.targets` decides them; with none there is one group, `npm`.
- **Keep code in the two code keys.** `plugins` (module paths) and `manifest.drop`/`manifest.set` are the only ways code or manifest edits enter a build; everything else is data.
- **Read `issues.json`'s `buildOk` before any bucket**, then `ciFatal`, then the warnings. Check that the command did not exit 2 (a refused run may write none) and that `generatedAt` postdates your last source edit before trusting any of it.
- **Hand API Extractor diagnostics to the TSDoc pages.** `ae-*` and `tsdoc-*` codes are fixed in doc comments and the export surface, never with a new suppression: [TSDoc](tsdoc.md) owns the policy, [class-factory bases and links](api-extractor-bases.md) the class-factory `_base` rule and `{@link}` selectors, and the `tsdoc-fixer` agent the end-to-end fix loop.

## What CI changes

`effected package build` reads `CI` from the environment, and an agent in GitHub Actions, a cloud coding agent or any shell with `CI` set builds as CI does. Under CI an `ae-forgotten-export` is an error that fails the API Extractor pass, so the build ends `buildOk: false` with `failure.name` `MetaGenerationError`, and the artifact still lists every warning and every location a local build lists, with the CI-fatal entries in `errors` at error level instead of `warnings` marked `ciFatal: true`. A CI build writes no API model and fails the run, so build as local when you need the build to finish; locally, treat a `ciFatal: true` warning as the CI failure. Detection is `@effected/env`'s rule: `CI` or `CONTINUOUS_INTEGRATION` set to a value other than empty, `false`, `0`, `off` or `no`, or any CI provider's marker set the same way, whatever `CI` says. The markers are the provider table's detection variables, about forty of them, such as `GITHUB_ACTIONS`, `GITLAB_CI`, `CI_MERGE_REQUEST_ID`, `BUILDKITE`, `CIRCLECI`, `JENKINS_URL`, `TRAVIS`, `TEAMCITY_VERSION`, `CODEBUILD_BUILD_ARN` and `SYSTEM_TEAMFOUNDATIONCOLLECTIONURI`. No flag forces a local build, so to build as local, unset or set to `false` every one of them that is set, `CI` and `CONTINUOUS_INTEGRATION` included: `CI=` is enough on a plain shell, and inside GitHub Actions it takes `CI=false GITHUB_ACTIONS=false effected package build`, run in the package directory after its typecheck. On another provider, find what is set with `env`, and clear that provider's marker too. The `package_build` MCP tool takes its CI answer from the environment `effected-mcp` was launched in, so inside CI it builds as CI. `meta.optimistic = "auto"` also resolves to `false` under CI.

## Footguns

- A turbo cache hit replays a clean log verbatim and restores `issues.json` with it; `generatedAt`, not the log or the file's mtime, says whether a build ran. Before you say a build ran, load [reading-issues.md](building-a-package/reading-issues.md).
- A crashed build can leave every bucket empty, identical to a clean gate; only `buildOk` tells them apart. Before you say a build passed, load [reading-issues.md](building-a-package/reading-issues.md).
- Two entries whose own signatures name one class ship two copies of it under the default `declarations = "rollup"`, and a consumer cannot pass one for the other. Before you add a second entry, load [effected-toml.md](building-a-package/effected-toml.md#choosing-a-declaration-layout).
- A `"./*": "./src/*.ts"` export publishes every module of the directory, but leaves out a `.tsx` or `.mts` file without a word. Before you write one, load [outputs.md](building-a-package/outputs.md#one-export-per-module-with-a-wildcard).
- A `suppressWarnings` list replaces the default `_base` rule rather than adding to it. Before you set `suppressWarnings` in `effected.toml`, load [effected-toml.md](building-a-package/effected-toml.md).
- `copy = [{ from = "../../schemas", to = "schemas" }]` nests as `pkg/schemas/schemas/...`; a directory keeps its own basename. Before you write a `copy` entry, load [outputs.md](building-a-package/outputs.md).
- `bundledPackages` naming a workspace sibling inlines its **built** declarations, so the sibling builds first (`dependsOn: ["^build"]`). Before you bundle a sibling's declarations, load [outputs.md](building-a-package/outputs.md).
- An `exe` package accepts exactly one binary with one target. Before you configure a single-executable package, load [outputs.md](building-a-package/outputs.md).
- A bin-only package (`exports` is only `"./package.json"`) fails `Cannot merge zero API models` until it sets `emitDts = false`. Before you build a package whose only surface is a `bin`, load [effected-toml.md](building-a-package/effected-toml.md).
- `nodeOptions: --import=tsx` reaches every process a pnpm script starts, and a tool that loads its own bundles (`rspress build`) can break under it. Before you run a tool that loads its own bundles from a pnpm script, load [workspace-wiring.md](building-a-package/workspace-wiring.md).
- A built bin spawned inside a linked workspace still imports siblings from source, so its test passes `--import <tsx file URL>`. Before you test a built bin inside the workspace, load [workspace-wiring.md](building-a-package/workspace-wiring.md).

## Additional resources

- [references/effected-toml.md](building-a-package/effected-toml.md) — every `[package.build]`, `[package.build.meta]` and `[package.bundle]` key with its default, discovery and merge, the two declaration layouts, `pureCalls`, and the refusals before any pass. Load when: writing or reviewing an `effected.toml`, or reading an `EffectedConfigError` or `BuildConfigError`.
- [references/targets-and-groups.md](building-a-package/targets-and-groups.md) — `publishConfig.targets`, how targets collapse into publish groups, `dist/prod/<group>/{pkg,meta}` and `targets.json`. Load when: publishing to more than one registry or under more than one name, or reading `targets.json`.
- [references/outputs.md](building-a-package/outputs.md) — `copy`, `plugins`, `looseFiles`, `overrides` with `outSubdir`, `exe`, manifest `drop`/`set`, `bundledPackages` from a sibling, what each declaration layout publishes, and literal and wildcard `exports`. Load when: publishing an entry per module, shipping assets, adding a rolldown plugin, emitting a standalone file, building a framework runtime, a single-executable binary, or renaming the emitted package.
- [references/workspace-wiring.md](building-a-package/workspace-wiring.md) — links to `src/`, the scripts and turbo tasks, `nodeOptions` tsx, self-registering bins, tests of built output and built bins, and the `effected-built` condition. Load when: setting up a workspace on the kit, wiring a test that reads `dist`, or a plain-Node consumer such as `rspress build` cannot load a workspace sibling.
- [references/reading-issues.md](building-a-package/reading-issues.md) — the `issues.json` shape, the read order (`buildOk`, `ciFatal`, warnings), freshness, the journals, and a `jq` recipe. Load when: deciding whether a build passed, or before fixing anything it reported.
- [TSDoc](tsdoc.md) — the release-tag policy, the supported-tag allow-list, custom tags and every `ae-*`/`tsdoc-*` fix. Load when: `issues.json` reports an `ae-*` or `tsdoc-*` code.
- [capability map](../../actions/references/capabilities.md) — `effected action build`, `effected action init` and the `[action]` tables, which this page does not cover. Load when: the package is a GitHub Action.
