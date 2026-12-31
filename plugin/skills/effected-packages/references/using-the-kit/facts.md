# Facts about depending on the kit

The facts that change how a consumer depends on the kit, the two warnings every consumer inherits, and the facts that
cut across packages.

## Facts that change how you depend on the kit

- **Every published kit package is `0.x`, so a minor is a breaking line.** Whether a package has published at all is a check, not something to remember: `npm view @effected/<name> version`.
- **`@effected/markdown` peers on `@effected/yaml` / `@effected/toml` /
  `@effected/jsonc` *optionally*** (`peerDependenciesMeta`), consumed only by the
  three frontmatter codecs, which ship from `@effected/markdown/yaml`, `/toml`
  and `/json` and never from the root. Parsing markdown pulls in none of them. Note
  also that **markdown→HTML and HTML→markdown are permanently out of scope**: to
  render, project via `Mdast` and hand the plain-mdast tree to a renderer.
- **`@effected/package-json` delegates license validity to `@effected/spdx`** —
  do not re-validate an SPDX expression yourself downstream of it.
- **`@effected/commands` owns no subprocess vocabulary.** Commands are core
  `ChildProcess.Command` values built with core's own constructors; `Run` adds
  the outcome (collected output, typed failure), the policy (timeout,
  redaction, transience) and the tool. It ships no spawner backend — you provide
  a platform layer at the edge, as with any package that does IO.
- **`@effected/github-actions` is the ONE package in the kit with a required
  `@effect/platform-node` peer.** An action always compiles into Node on a
  GitHub runner, so there is no second platform to abstract over. Its
  blob transport (plain `HttpClient`, no Azure SDK) is confined to three modules
  and asserted by a reachability test — import `ActionOutputs` and you cannot
  link it.
- **`@effected/sbom`'s entrypoint re-exports `Package`, `Person` and
  `Repository` from `@effected/package-json`** — a consumer constructing
  `SbomMetadataSource` inputs imports them from `@effected/sbom` directly
  instead of adding the `package-json` edge itself.
- **`@effected/github` re-exports exactly six names from
  `@effected/github-references`** (`CLOSING_KEYWORDS`, `ClosingKeyword`,
  `IssueReference`, `harvestIssueReferences`, `BareLineReference`,
  `parseBareLineReference`) as a **droppable compat shim** for consumers of the
  grammar's old home. New consumers import `@effected/github-references`
  directly — it is pure and octokit-free. The closing-list surfaces are
  deliberately NOT re-exported from `github`; widening that shim would make it
  permanent by accident.
- **`@effected/github` deliberately omits `@octokit/rest` and
  `@octokit/auth-app`.** The former is a second spelling of the endpoint types;
  the latter makes ~492 KB of OAuth machinery reachable just to mint installation
  tokens, and the user OAuth web flow is `GitHubUserAuth` over the application's `HttpClient`. Do
  not reintroduce either.
- **`@effected/memfs` has zero `@effected/*` edges — by law, not accident** —
  so ANY kit package may devDepend on it for tests without creating a cycle
  (`glob` included: the engine keeps its embedded mini-glob; do not
  "deduplicate" it). The engine is vendored from Effect-TS/effect PRs
  #6573/#6555, with a planned sunset when core ships its own in-memory
  `FileSystem`.
- **`@effected/workspaces` publishability has NO ambient default.** No
  composite (`Workspaces.layer`, `layerWithGit`, …) provides
  `PublishabilityDetector`, and none *requires* it either — nothing inside a
  composite asks a publishability question, so its `R` stays `FileSystem |
  Path`. The requirement surfaces only in the `R` of an operation that does
  ask (`VersioningStrategy.detect`, e.g.): a program that asks and never wires
  one fails to compile there, and a program that never asks never needs a
  policy. Wire one explicitly where needed — `Layer.mergeAll(Workspaces.layer(),
  PublishabilityDetector.layerNpm)` for npm semantics, `layerNone`, or your own
  policy. The composite used to bake npm semantics in, and because
  `Layer.mergeAll` is last-wins, the natural spelling of an override
  (`Layer.mergeAll(mine, Workspaces.layer())`) silently lost to it. Each
  shipped policy is also reachable as a **value** (`PublishabilityDetector.npm`),
  so a policy that wraps npm semantics does not have to re-enter the tag it is
  replacing.

## The two warnings every consumer inherits

- **`@effected/config-file`'s codecs are free-standing named exports**
  (`JsonCodec`, `JsoncCodec`, `YamlCodec`, `TomlCodec`) — import exactly the
  one you use and never collect them into a namespace object; a namespace
  object reaches every codec and silently drags every parsing engine into the
  bundle. `JsonCodec` is on the root; the other three import from
  `@effected/config-file/jsonc`, `/yaml` and `/toml`, and each needs its
  optional engine peer (`@effected/jsonc`, `@effected/yaml`,
  `@effected/toml`) installed.
- **No library or package may depend on `@effected/app`** — but the application
  itself is exactly its intended consumer. It is the application control plane;
  a library taking it as a dependency drags the SQLite driver into every consumer,
  so libraries compose `xdg`/`store`/`config-file` directly.

## Cross-cutting facts

- Every package has a code entrypoint, `@effected/<pkg>`, in one of two shapes.
  The Import section of the package's reference page shows which, and so does the `exports` field of
  its installed `package.json`:
  - With **no key for each module**, the root exports its functions, classes and types by name.
  - With **a PascalCase key for each module** (`"./SemVer"`), the root exports one namespace per
    module, and each module is a subpath of its own:
    `import * as SemVer from "@effected/semver/SemVer"` gives the same namespace as
    `import { SemVer } from "@effected/semver"`. Rolldown drops the members you do not use from
    either import; esbuild does so only from the subpath.
- A lowercase subpath is a special entry, which the main entry never re-exports. The `exports` field
  lists all of a package's; these are the ones most often needed:
  `@effected/workspaces/node-sync` (Node bindings for the synchronous escape
  hatch), `@effected/workspaces/testing` (the repo-shape checks),
  `@effected/memfs/node` (`NodeSyncFileSystem`, a read-only synchronous
  `FileSystem` over the real disk), `@effected/commands/node-sync` and
  `@effected/walker/node-sync` (Node bindings for their sync forms),
  `@effected/commands/node-bounded` (`runBounded`, a deadline-bounded child
  process that loads without `effect`),
  `@effected/app/testing` (`AppTest`), `@effected/plugin/testing` (`SpanCapture`, `MetricSnapshot`, `assertSame`), `@effected/markdown/stringify` (serialize
  markdown with no parser in the bundle), `@effected/markdown/yaml`, `/toml` and
  `/json` (the frontmatter codecs, behind the optional format-package peers), `@effected/mcp-kit/node` (`StdioCapture`),
  `@effected/cli-kit/testing` (`CliTest`, `TestTerminal`), `@effected/cli-kit/ui`
  (Ink screens and the live view, behind the optional `ink`/`react` peers),
  `@effected/cli-kit/ui/testing` (`CliUiTest`), `@effected/mcp-kit/testing` (`McpHarness`,
  `McpProbe` and friends), `@effected/lsp/testing` (`LspProbe`, `LspProcess`), the two
  import-free crash-guard entrypoints `@effected/kit/guard`
  (`ProcessGuard`, any transport) and `@effected/mcp-kit/guard` (`McpGuard`, its
  MCP launcher), `@effected/npm/node` (`NpmHttpClient` and
  `NpmTransportError`, behind the optional `@effect/platform-node` peer),
  `@effected/pnpm/settings` (`PnpmSettingsCatalog`, which the root entry
  never reaches), `@effected/oauth/node` (`Session`, `TokenStore`,
  `LoopbackCallback`, `Browser`) and `@effected/oauth/testing`
  (`TestAuthServer`), and `@effected/schema-org/validate` (offline
  conformance validation). Each package also exports its own `./package.json`
  for tooling; that is metadata, not API.
- One platform layer at the edge discharges all IO: `NodeFileSystem.layer` +
  `NodePath.layer` for the fs-only packages (walker, xdg, config-file,
  package-json, tsconfig-json, workspaces), `NodeServices.layer` when
  `ChildProcessSpawner` is also needed (git, `Workspaces.layerWithGit`,
  `Workspaces.layerWithConfigDependenciesSubprocess`), or
  the `@effect/platform-bun` equivalents. **`NodeServices.layer` carries no
  crypto service**, `Digest.Digest` included: a package that requires it
  (`@effected/crypto`'s `MessageDigest`, `SigV4` and `Fingerprint`, `@effected/s3`,
  `@effected/images`' `ImageCacheKey.fromParams`, `JsoncFingerprint.hash`, `@effected/npm`'s
  `PackageTarball` and `PackagePublish`, `@effected/oauth`, which needs
  `SecureRandom` too, `@effected/github-actions`'
  `S3BlobStore.layer`, which also needs `Mac.Mac`) also needs `NodeCrypto.layerDigest`
  from `@effect/platform-node` or core's `Digest.layerWebCrypto`, and a `Mac`,
  `Signature` or `SecureRandom` requirement needs its own family layer the
  same way. `runtimes` needs only
  `FetchHttpClient.layer`; `@effected/store/node`'s layers need
  nothing in `R` but the `@effect/sql-sqlite-node` package installed. Pure packages and every `layerTest`/`testLayer` need nothing.
- Parameterized layer factories (`ConfigFile.layer(...)`,
  `NodeStore.layer(...)`, `App.layer(...)`, `WorkspaceDiscovery.layer(...)`)
  mint a fresh layer per call and layers memoize by reference — bind the
  result to a `const` once and reuse it.
- Test machinery worth knowing: `ConfigFile.testLayer`, `TestStore.layerMemory`,
  `TestSqlCache.layerMemory`, `AppTest.layer` (`@effected/app/testing`), `@effected/npm`'s `Default` noop
  resolvers, and `@effected/runtimes`' `.layerOffline`. Everything else tests
  against core layers (`Path.layer`; a `FileSystem` double is `@effected/memfs`,
  never `FileSystem.layerNoop`) or a mocked
  `ChildProcessSpawner` — no platform package needed in unit tests.
- If a package feels like it is missing a service, a construct reads awkwardly,
  or you re-implement something twice, surface it to the user as an
  improvement suggestion for the kit — the ecosystem is actively dogfooding.

## Related pages

- [module index](../../../effect/references/module-index.md) routes Effect
  core; load it first, before you look for a kit package. The kit requires
  core contracts (`FileSystem`, `ChildProcessSpawner`) in `R` rather than
  re-declaring them.
- [CLIs](../../../effect-cli-and-mcp/references/cli.md) and
  [MCP servers](../../../effect-cli-and-mcp/references/mcp.md) teach the CLI and MCP boundaries
  in depth; [design patterns](../../../effect-cli-and-mcp/references/design-patterns.md) teaches the carrier
  pattern a CLI and an MCP front end share through `@effected/kit`. Load them
  before you build a front end on `@effected/cli-kit` or `@effected/mcp-kit`.
- [building a package](../../../effected-tool/references/building-a-package.md) teaches
  `effected package build` and `effected.toml`, and
  [TSDoc](../../../effected-tool/references/tsdoc.md) the TSDoc and API Extractor
  rules that build enforces. Load them before you build or document a package
  on the kit.

The construct index is generated from every package's API model, so it lists
every export the kit ships. When the tables and this file's prose disagree, the
tables are right.
