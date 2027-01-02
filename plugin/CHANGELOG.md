# @effected/ai-plugins

## 0.65.2

### Documentation

- The skill and agent pages on signing now describe `SigstoreSigner`'s `HttpClient` requirement, its options, its retry and failure behavior, and the signer's HTTP metrics [#1878][#1878]
- The `effected-packages` skill and its construct index describe `ByteOrderMark` and `LineEnding` in `@effected/source`, and the `effected-packages` package pages state how byte order marks, line endings and backslashes are handled
- The `actions` skill describes `ActionCache.literalPath` with a path separator [#1862][#1862]
- The `effected-tool` and `effected-packages` skills and the `tsdoc-fixer` agent describe the `declarations` and `pureCalls` build keys, wildcard exports, and how second entry points and `{@link}` references behave with per-module declarations [#1861][#1861]
- The `effect` skill's house style teaches plain module exports in place of static-only classes and namespace objects, one `export * as` line per module in an entry file, a published subpath per module, and Effect imports by subpath in library source
- Code samples across the other skills follow the same module shape
- The skills no longer sort the kit's packages into pure, boundary and integrated tiers, and state each package's IO and dependency rules instead [#1877][#1877]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

[#1878]: https://github.com/effected-dev/effected/pull/1878

## 0.65.1

### Bug Fixes

- The `upgrade` skill's entry for the renamed pnpm lanes no longer matches words that only end in `lanes:`, such as `planes:`. Refs [#1815][#1815]
- The construct index prints a linked class or function by its name, without the TSDoc declaration selector

### Documentation

- The `actions` skill's cache pages say that `ActionCache.save` looks its key up before packing, and when to pass `restoreKeys` with a plain string key [#1828][#1828]
- The `actions` skill describes how `effected action build` escapes control characters, and no longer says that building one at run time keeps it out of a bundle
- The `effect` skill's house style says what that rule does and does not guarantee
- The `effect` skill's Schema references check that an export exists in the installed declarations, since a runtime `typeof` test misses type-only exports
- The schema generation and document authoring pages explain when to use `annotateEncodedKey` instead of `annotateKey`
- The `upgrade` skill's ledger gains entries for the escaped action bundles and for `annotateEncodedKey` [#1816][#1816]
- The `actions` and `effected-packages` skills describe `ActionCache` as it now is: entries that match `actions/cache`, the zstd probe a scripted spawner sees, the `crossOsArchive` option, the `invalidKey` reason, and the real `GITHUB_WORKSPACE` a test with a real `tar` needs
- The upgrade ledger gains its entry for the change [#1840][#1840]
- The telemetry guidance lists the credential requests that record no HTTP client span, and no longer lists `ResponseBody` reads among the spans that hold data
- The `npm`, `github`, `crypto` and `http` references and the publish pipeline page describe the credential-safe error and span behaviour, including `PublishError.messageWithOutput()` [#1839][#1839]
- The `effect-testing` and `effected-packages` skill routers are shorter, so the `effect-developer` and `effect-reviewer` agents preload under their word budget again
- The `http` page routes to `HttpRedaction` in `@effected/crypto`
- A new section shows how to write a table of conditionally skipped Effect tests with a loop
- `reading-issues` lists the `changeset-private-package` warning
- The commands page states the shape of a failed synchronous start's error [#1831][#1831]
- The `effected-packages` skill describes `LineSplitter` and `TerminalText` in `@effected/source`, and the dependency on it that `@effected/commands`, `@effected/github-commands` and `@effected/kit` now have [#1841][#1841]
- The `effected-packages` skill covers durable atomic writes and lock refresh, `Run.detachSettled`, the `specDefaults` option and the file identity `@effected/memfs` reports
- The `effect-testing` skill proves what a span ends with by reading each captured span's `exit`
- The `telemetry` skill adds what a span's exit holds, and so what an exporter receives
- The `upgrade` skill's ledger gains entries for the breaking changes and new options of this release [#1819][#1819]
- The test double table now lives only on the `effect-testing` skill's doubles page, which the skill sends you to before writing a double
- Four skill introductions and four agent descriptions are shorter
- Test-run guidance covers both summary lines, `Tests:` for one project and `Total:` for two or more
- Package reference pages, construct indexes and span indexes use the kit's new export and span names
- The `effect-testing` skill's opening page is about 290 words shorter; the detail it dropped is on the pages it points to
- The `upgrade` skill's ledger check says why it refuses a word-boundary escape in a search pattern, and what to write instead
- The testing guidance says to read whether a fiber has finished with `fiber.pollUnsafe()`
- Package reference pages and construct indexes also follow the latest type renames, such as `CliMainOptions` and `SchemastoreConfigLoadError` [#1833][#1833]
- The skills cover what a carrier's tracer now receives from a span, the `Run.detach` stream default and the `cause` of a failed start, `ActionLogger.command` errors, `schema check` under `warn`, `MarkdownLint.fixReport`, the `bundle-control-bytes` warning and the `+next` version, and the construct index is updated
- The upgrade ledger has entries for the breaking changes [#1829][#1829]
- The `effected-packages` skill has a reference page for `@effected/telemetry`, and many package pages name the new dependency on it
- The `telemetry`, `effect`, `effect-testing` and `effected-packages` skills state that a library span applies `sealSpan` or a veil
- The generated span index has an Exit column that says whether each span is sealed or veiled [#1842][#1842]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1815]: https://github.com/spencerbeggs/effected/issues/1815

[#1816]: https://github.com/spencerbeggs/effected/pull/1816

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

[#1828]: https://github.com/spencerbeggs/effected/pull/1828

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1831]: https://github.com/spencerbeggs/effected/pull/1831

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1840]: https://github.com/spencerbeggs/effected/pull/1840

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.65.0

### Features

- The upgrade skill records the YAML, shell and pnpm planner changes, and the package references describe `shellInput`, `shouldStop`, `splitString`, the `variable` of a redirection, the first pnpm version of each replacement setting, and the `maxBytes` field of `PackageJsonReadError`, and `TestArtifactServer` for tests of an artifact download [#1810][#1810]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.64.1

### Documentation

- The `upgrade` skill's ledger records Effect 4.2.2: what changes in types, atoms, equality, MCP servers and CLI help, and the `@effected/facts` and `@effected/mcp-kit` versions to take with it
- The `effect` skill's `reactivity` page makes derived atoms not lazy. Without that, a batch leaves them stale and early cutoff is lost
- The `effect-cli-and-mcp` skill describes the stdin guard and the exit code of a server whose stdout failed
- The `effect` skill's module index lists `Assert`, `Spy`, `Crc32`, `Crc32c` and `Fnv1a`
- The `effected-packages` and `actions` skills cover `WorkflowArtifact`, `GitCommit.readTree` and `GitHubIssue.labelOption` in `@effected/github` [#1802][#1802]
- The `upgrade` skill's ledger starts a new round: the previous round's entries stay readable at the `@effected/ai-plugins@0.64.0` tag, and `applicable.mjs` fetches them for any repository below the new baseline
- The `upgrade` skill's standing traps name the case where every Vitest suite fails to start with `reading 'config'` because the worktree sits inside the main checkout and two copies of `vitest` load [#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.64.0

### Features

- The package index, the construct index and the span index cover `@effected/oauth`, with a reference page for signing a person in from a CLI or an MCP server
- The testing skill names `TestAuthServer` as the double for a program that signs in

### Documentation

- The `@effected/files` reference covers `mode` on `AtomicFile.write`, for a file that holds a secret
- The upgrade skill covers `mode` on `AtomicFile.write`
- The Effect module index lists `Zip` and `Tar` of `effect/encoding` in its task table, with the size limit an untrusted archive needs
- The GitHub App token pages and the `@effected/github` reference cover installation tokens narrowed to permissions and repositories [#1797][#1797]
- The `effected-packages` skill covers `confineByRegion` in `@effected/walker`: when to use it instead of `confineReal`, and that a refusal without a `region` is the caller's own failure
- The upgrade skill covers `confineByRegion`: where to use it instead of `confineReal`, and which packages to move with `@effected/walker` [#1796][#1796]
- The upgrade skill covers this release: the two new `GlyphSet` fields and live-frame links in `@effected/cli-kit`, the `effected schema` exit codes and error types, and the error types `@effected/engine` no longer re-exports
- The schema skill lists exit codes `2` and `3` for a schema that cannot become a document and for a file or engine failure
- The live view page says when `DocView` draws a hyperlink [#1793][#1793]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1793]: https://github.com/spencerbeggs/effected/pull/1793

[#1796]: https://github.com/spencerbeggs/effected/pull/1796

[#1797]: https://github.com/spencerbeggs/effected/pull/1797

## 0.63.1

### Features

- `stale-edges.mjs --own` in the upgrade skill reports only the split kit packages your own ranges reach, and exits 0 when every split is inside a published tool

### Documentation

- The upgrade skill covers this release: the removed enterprise teams and Classroom routes in `@effected/github`, the changed matches in `@effected/glob`, and the new git, walker, config-file, memfs, package-json, toml and cli-kit options
- It also covers the stricter confined reads in `@effected/files`, `env -S` and aliases in `@effected/shell`, `ExecutableLookup` and `ModuleImport` in `@effected/commands`, and check run buttons in `@effected/github`
- The upgrade skill says what to do about an empty Effect submodule in a new worktree, where a kit package's release notes are, and how to reconcile overlapping dependency changesets
- The skills say that a `Context.Reference` for a security input needs a refusing default, that the later of two merged layers wins, that a `{@link}` to an `@internal` symbol does not resolve, and how an empty extglob such as `*()` matches
- The construct index finds `@effected/git` for searches such as "is ancestor", "branch behind remote" and "ref exists" [#1787][#1787]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.63.0

### Features

#### The `upgrade` skill shows what its ledger count was measured against

- `applicable.mjs` prints `ledger: N entries from <source>` for each ledger it read, then a `moved:` line and one `<package> <from> -> <to>` line for each Effect or kit package whose version differs between the two lockfiles. A count of 0 now says what it was counted against, and a run with nothing moved points at `--base`. `--json` gains `ledgers` and `moved`.
- `bump-config-deps.mjs` takes a repeatable `--only <name>`, which bumps the named config dependency, or the name the ledger renames it to, and leaves every other pin as it is. A name that matches no config dependency exits 1 and writes nothing, and a bare `--only` exits 64.
- The skill tells the agent to hold another vendor's config plugin with `--only` when the dry run shows it crossing a major, and to name the held pin in its report.

### Documentation

- The `actions` skill's build reference and capabilities page cover the bundler's `[action.validation.allow]` table, and its GitHub API page and the `github` reference cover `WorkflowDispatch.rerun`, `RerunOptions` and the new `WorkflowRunStatus` fields. The `cli` reference describes the table and says an allowed warning prints with its reason.
- The `effected-tool` workspace-wiring page says a change to the tool is dogfooded by linking `@effected/plugin`.
- The effect-testing memfs page says `interleave` hooks `FileSystem` methods, not handle methods.
- The `effected-tool` schema authoring page says a `Schema.isPattern` check reaches the published document as `pattern` only when its regex carries the `u` flag.
- The `actions` GitHub API page lists `WorkflowDispatch.list`. [#1767][#1767]

#### The `pnpm-plugin-effected` reference no longer describes a peer rule

- The `effected-packages` skill's `pnpm-plugin-effected` reference said the plugin admits a TypeScript 7.1 prerelease under `tsdown` through a `peerDependencyRules.allowedVersions` rule. The plugin serves no peer rules now, because `tsdown`'s own `typescript` peer admits the stable TypeScript the catalog holds, and the reference says so. [#1767][#1767]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.62.1

### Documentation

#### The upgrade ledger records the new PublishError kinds

- The `upgrade` skill's ledger gains an entry for `@effected/npm` 0.41.0: `PublishError.kind` takes `"manifest"`, `"registry-override"` and `"pnpm-version"`, so an exhaustive switch needs the new arms, a hand-built `PackagePublish` double needs `publishWithProvenance`, and a publish to a registry other than npmjs can call it for provenance. [#1763][#1763]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1763]: https://github.com/spencerbeggs/effected/pull/1763

## 0.62.0

### Features

- The `effected-packages` npm reference covers `PackagePublish.publishWithProvenance`, for publishing a tarball with provenance to a registry other than npmjs through `pnpm publish --provenance`, with its three new `PublishError` kinds (`"manifest"`, `"registry-override"`, `"pnpm-version"`) and the `provenancePublishCalls()` recording double.
- The `actions` skill's publish-pipeline page explains the method: the pnpm version floor, the refusal of a `publishConfig` that names a registry, the config isolation, the inherited Actions identity variables and the single, never-unsigned attempt. Its capabilities table adds the pack-then-publish-with-provenance row. [#1761][#1761]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1761]: https://github.com/spencerbeggs/effected/pull/1761

## 0.61.0

### Features

#### The `upgrade` skill can be delegated

- The skill no longer carries the user-only flag, so the model can invoke it and hand the work to a subagent. The session-start briefing now lists only `/effected:bootstrapping-an-action` as a skill the user alone starts.

- Consent follows the user's request: `/effected:upgrade` typed by the user, their ask in their own words, or an agent's brief that passes such an ask on. A model that loaded the skill with none of those asks the user first and does nothing until they answer.

### Bug Fixes

- `outdated-direct.mjs` prints a one-line summary on stderr when no outdated dependency qualifies, and exits non-zero with pnpm's own error when `pnpm outdated` fails, whether pnpm writes it on stderr or as a JSON error report on stdout, so a failed check no longer reads as a clean one
- `applicable.mjs` reads the ledger at the catalog plugin's release tag when the upgrade moved the catalog plugin, from its old name `@effected/pnpm-plugin-effect` included, so an older installed ledger no longer reports 0 entries for a release it predates. When it cannot fetch the tag it fails, or warns when run offline
- `applicable.mjs` counts a fetched ledger round as cached only once every file in it was written, so an interrupted fetch is fetched again on the next run instead of hiding the entries it missed
- `stale-edges.mjs` labels an old kit parent inside a published tool's closure as a tool-closure copy, names the tool, and gives no override advice. When this repository's own range also reaches that copy, it says to raise the range instead of calling the copy harmless. A kit parent counts as current only when its version is on the range the installed catalog assigns it

### Documentation

- The `facts` reference describes `graph.watch()` and `FactGraph.nodeId`

- The `github` reference describes `updateIfOpen` and `CheckRunRef.reopened`

- The upgrade ledger's `updateIfOpen` entry no longer tells a repository to remove code that completes a reopened check run again, and a new entry tells a repository that removed it to put it back and test `run.reopened`

- The `upgrade` skill and `stale-edges.mjs --help` say that the script imports the catalog plugin installed beside the lockfile it reads, so it should be pointed only at an installation you trust

- The `lsp` reference describes `LspEdit` and `LspPositionIndex`

- The `files` reference describes `linkLeads` and `AtomicFile.readPrefix`

- The `plugin` reference describes `SpanCapture`'s `onEnd` option, `layerWith` and `timesEnded` on `CapturedSpan`

- The `pnpm-plugin-effected` reference spells the family overrides with their `:prod` scope

- The effect-testing memfs page notes that a mutation which swaps `open` for `readFile` dodges a staged interleave, so a test asserts `ran`

- Closes #1754, #1755, #1756 and #1757. [#1759][#1759]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1759]: https://github.com/spencerbeggs/effected/pull/1759

## 0.60.0

### Features

- The `effected-packages` skill covers `@effected/facts`, for derived values that should be memoized and recomputed only when an input changes. The `effect` skill points to it from its `effect/reactivity` pages.
- The markdown reference covers `MarkdownOutline`, for checking a document's structure, and `MarkdownProse`, for style checks over its sentences. [#1750][#1750]
- The schemastore reference covers `StructWithAdditional`, for a struct plus any other key that holds a given shape, and has a recipe for validating an instance against a JSON Schema document in a test.
- The `effect` skill's excess-keys page has a recipe that accepts a document and still names the keys it ignored, and the issue-diagnostics page opens with the core formatter for path and message pairs.

### Bug Fixes

- The excess-keys page no longer says that any rest on a struct switches excess checking off. A rest keyed by a pattern still rejects every key the pattern does not match, and a nested struct stays strict on its own. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.59.1

### Documentation

- The `@effected/github` reference shows the layers `GitHubApp` requires on Node and on Workers, and says `appId` takes a client id or a numeric app id
- The `@effected/markdown` reference covers `FrontmatterDecodeError.diagnostics`, and the `upgrade` skill's ledger gains entry 0126 for adopting it
- The `effected schema validate` page names the JSON Schema drafts a document may use [#1744][#1744]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.59.0

### Features

- The `upgrade` skill's ledger gains entries 0120 (`Workflow.intoResult` captures a scope-close defect), 0121 (`HttpRouter.toWebHandler` and `HttpEffect.toWebHandlerLayer` return a `ready` member, so a hand-built fake of the result needs it) 0122 (adopting the locate options on `Git.stamp`), 0123 (`ManifestPathError` joins the action-build error unions), 0124 (`@effected/git/commit` in place of commitlint) and 0125 (`OtlpCollector.layerServer` with the no-argument `OtlpCollector.refusingEndpoint()`, and the typed `OtlpExportedSpan.raw`)
- Ledger entry 0114 (adopting `McpProcess.connected`) now detects only the code it applies to
- The `upgrade` skill's traps page gains a row for the "two copies of `vitest`" failure in a nested worktree, and `outdated-direct.mjs` marks a major bump with `[major]` in its output

### Documentation

- The `effect-testing` skill's mutation-testing page warns that `yield* check(x) || true` parses as `yield* (check(x) || true)`, so the mutant is the original code and its green run proves nothing
- The `effect` skill's house-style page records that a control-character neutralizer is a code-point loop, not a regular expression
- The `action-engineer`, `effect-developer` and `effect-reviewer` agents tell an agent to run `biome_check` over the paths it changed, instead of a repo-wide script that rewrites other agents' work [#1739][#1739]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

## 0.58.0

### Features

- The `actions` skill gains a page on proving a cached tool on real runners, and `action-build` documents the control-byte rule for committed action bundles
- The `effected-tool` skill documents that `effected.toml` arrays replace inherited entries, that a subpath cannot link to a root-only symbol, and the structural-parameter fix for a cross-subpath `ae-forgotten-export`
- The `effect-testing` skill names the 0/0 project run as a compile-error trap
- The `upgrade` skill runs pending builds after its install, and the ledger gains entries 0101 to 0116: the `Run.stream` change in `@effected/commands`, the `FrontmatterCodec` and `OtlpCollector` `url` breaks, the `runtimes` emulated answer, the `provisionBuild` link rule, the `Sha256Hex` schema bounds, and adoptions across `markdown`, `github-actions`, `kit`, `git`, `glob`, `memfs`, `mcp-kit`, `lsp` and `plugin`
- The `effect-reviewer` agent's skip rules and the simplifier wording are tightened, and the per-file control-character constants are recorded as house style

### Documentation

- Ledger entries 0039, 0057, 0064, 0066 and 0076 to 0079 are corrected
- The generated construct and span indexes are regenerated for the new `commands`, `git`, `github-actions`, `lsp`, `memfs`, `markdown` and `plugin` exports [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.57.9

### Documentation

- The `effected-packages` skill gains `@effected/http` in its package table, with a reference page, construct index and span index
- The cache, GitHub resources and telemetry references now describe the new `CacheKey` helpers, the `ActionCache.restore` options object, ref-scoped test cache entries, `provisionBuild`, and the opt-in `mergeCommits` fill on pull requests
- The crypto, images, jwt, runtimes and sbom references describe `Sha256Hex` and `StableJson`
- The `github` skill pages are rewritten for the package's own transport over `HttpClient`: `GitHubError.fromResponse`, the `transport` error kind, the user agent and the paginating route types
- The `effect` skill gains an entry for the `Duration.fromInput(NaN)` trap, a routing row for capping a byte stream (`Stream.limitBytes`, `ResponseBody.readLimited`) and a recipe for overloaded signatures that narrow an option's error channel
- The construct index gains intents for canonical JSON (`StableJson`)
- The markdown reference, the facts page and the construct index name the frontmatter codecs' new `@effected/markdown/yaml`, `/toml` and `/json` entry points
- The `upgrade` skill's ledger gains entries 0086 to 0100 for this release: the opt-in `mergeCommits` fill and the octokit transport in `github`, `Sha256Hex` across `sbom`, `images` and `runtimes`, the `ActionCache.restore` options object, `provisionBuild`, typed `CacheKey` throws and the ref-scoped test cache in `github-actions`, and adopt entries for `Sha256Hex` and `StableJson`, the new `@effected/http` and the new `github-actions` helpers, and a breaking entry for the frontmatter codecs leaving `@effected/markdown`'s root entry, and an adopt entry for memfs's `directoryWritePermission` fault factory [#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.57.8

### Documentation

- The `effect-testing` skill gains `references/spawned-processes.md`: testing a spawned bin end to end. It covers keeping a developer's `OTEL_*` variables out of the child's environment, reading what the child exports over OTLP with `OtlpCollector` from `@effected/plugin/testing` (`make`, `spansUntil`, `logsUntil`), choosing when a signal or an injected crash lands, and proving a module was never loaded. The skill's table of what to reach for names the collector.
- The `telemetry` skill says that no kit span receives a child's output, lists the spans that end with stand-ins (commands, git and its fixtures, the `github-actions` installer, cache and artifact spans, `LspProbe.initialize`, `Manifest.resolve`, `Package.resolve`, `Bundler.build`, and the `workspaces` spans over a hook replay or a git read), and says that the kit's errors keep output off `message` and render its tail with `messageWithOutput()`. It also warns that a log line emitted inside a span is an event of that span, so a child's output belongs in `Console`, never an `Effect.log*` line. The LSP and MCP references cover the new handshake, transcript and signal tooling.
- The `effected-packages` skill covers the stand-ins `Git.standIn`, `CatalogAssemblyError.standIn` and `CatalogResolver.standIn` and how to compose them with `OutputVeil.commandStandIn`, building a stand-in by listing fields rather than spreading an error, veiling a generic `Effect.fn` inside its body, and the new `messageWithOutput()` methods across `git`, `npm`, `lsp` and `bundler`. The `LspProcess` and `McpProcess` additions (`handshake`, `connected`, `stdoutSoFar`, `transcript`, `pid`, `kill`), `OtlpCollector`, and the `injectCrash` `at: "signal"` option are covered too.
- The `actions` skill says a child's output belongs in `Console` and not in an `Effect.log*` line, that `ActionLogger.command` writes a child's lines that way, that `Checkout` writes git's output tail beneath a failed step's line, and that the installer, cache, artifact and checkout errors keep output off `message`.
- The `effect-cli-and-mcp` skill covers `McpProcess`'s `transcript`, `stdoutSoFar`, `pid` and `kill`, and `injectCrash` at `"signal"` for proving a guard exit flushes a serving server's telemetry.
- The construct indexes and span indexes for the packages above are regenerated.
- The `upgrade` skill's ledger gains entries 0064 to 0079: the `git`, `github-actions`, `lsp`, `npm` and `bundler` error messages that no longer carry a child's output, the `SIGUSR2` overload on `ProcessGuardHost` and `McpGuardHost`, git's size-only `Debug` transcript, `ActionLogger.command` writing through `Console`, span exits that hold stand-ins, the `workspaces` diagnosis moving to `detail`, and adoptions of `messageWithOutput()`, the `Git`, `CatalogAssemblyError` and `CatalogResolver` stand-ins, `OtlpCollector`, the `McpProcess` and `LspProcess` additions and `injectCrash` at `"signal"`. [#1682][#1682]
- The `upgrade` skill's ledger records this release's changes a consumer must find or act on: `ToolEntry` and `ProvisionedFile` gaining a required `verified`, a `provisionFile` or `provisionArchive` hit under a `sha256` counting only when the entry's integrity record holds that digest, `provisionArchive`'s `format: "tar"` extracting with `tar xf`, and `effected action build` warning `BUNDLE_CONTROL_BYTES`. It also offers `RuntimeChecksum.sha256` with `RuntimeDistribution.checksum`, and `ToolInstaller.integrityRecordName`. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.57.7

### Documentation

- The `upgrade` skill names its branch after the release it moves to, `chore/effected-upgrade-<version>`, reading the target version from the dry run of `bump-config-deps.mjs`, and falls back to a date when the repository has no config dependencies. It never reuses or deletes a branch that already exists under that name: it adds a numeric suffix to the new one.
- The `upgrade` skill ships the language service probe it uses to prove the Effect rules run as a file, `references/language-service-probe.md`, with the output it must print, in place of a prose description a probe written from memory could get wrong.
- The `actions` skill covers `ToolInstaller.remove`, `reinstall` on `provisionFile` and `provisionArchive`, `ToolInstaller.show` and `PackageManagerInstaller.show`, the `PackageManagerInstallerError` union, `PackageManagerInstaller.layerTestOnDisk`, `TestActionCacheService`, the `ActionCache` double's miss on an unstubbed `restore`, `ChildSpawn`, and `ChildEnv.pathKeyOf` with its platform argument. It also says that action state is not a trusted channel once a child shares the step's output, and that a `CacheKey` pattern with no slash matches the workspace root only.
- The `effected-packages` skill covers `RunOptions.killGrace`, the timeout's new behaviour and `CommandFailedError`'s `signal` and `escalated`; `GitFixture.layerIsolatedWith`, `GitFixture.outsideRepository` and the trap in merging two run-options layers; `PackageManagerPin.VersionString`, `installArguments`, `keepInstalledEnvironment`, `PackageManagerCache.environment` and `PackageManagerLockfile`; and the markdown serializer's character references.
- The `effect-testing` skill covers `ScriptedSpawner`'s `trap` and `kills`, and that `RunOptions.timeout` and `RunOptions.killGrace` run on the Effect `Clock`, so `TestClock` drives them, while a command's own `forceKillAfter` runs on native time.
- The `effect` skill's schema reference shows a filter returning `{ path, issue }` to report at the field a reader should fix.
- The construct indexes and span indexes for the packages above are regenerated.
- The `upgrade` skill's ledger gains entries 0043 to 0063 for this release: the `PackageManagerInstallerError` union, `ChildEnv.pathKeyOf`'s platform argument, `ToolInstallerShape.remove` and `place`, the provisioning answers' new `hit`, `replaced` and `binary`, the `placeFailed` reason and the per-member `Run` failure types; the `ActionCache` double's miss on an unstubbed `restore`, `Run`'s timeout and kill grace, the command error message that carries no output, git's forced-kill grace, `ChildSpawn`'s `share` beating `set`, the `ToolInstaller` double's installs, the markdown serializer's character references and `mcp-kit`'s bounded stdout lines; and the installer (`requires`, `verify`, `place`), `ChildSpawn` (`isolated`), `TestActionCacheService`, `@effected/commands` error-type, `@effected/npm` table and `GitFixture` additions to adopt. [#1679][#1679]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.57.6

### Bug Fixes

- The `upgrade` skill's `stale-edges.mjs` now finds a split in the repository's own closure: a current kit package whose regular-dependency range deduped down onto a tool's older copy is labelled and gets its own override line, and an older copy of a kit package is labelled as stale instead of asking for inspection
- The `upgrade` skill tells how to spot that split (`effect(duplicatePackage)` warnings while build and tests pass), and where to record a temporary override block in a repository whose formatter strips YAML comments. Refs #1653

### Documentation

- The `actions` skill teaches `ToolInstaller.provisionArchive` with `RuntimeDistribution` in place of a hand-composed find, download, extract and cache chain, the `sha256` option, the `ToolInstaller` double's `cached` tool-cache model, and what the installer leaves on disk
- The `actions` skill covers `Checkout.show`, the `retry` option with `Schedule.recurs(0)` in tests, `Action.layerStepDebug`, `ActionManifest.runnerInputsStrict`, `TestOidcRunner`'s `envFor`, `tokens` and `presign`, the `OidcTokenError` union with `isTransient`, `CommandNeutralizer.quote`, and how `ActionLogger.command` cuts a line over 1 MiB
- The `actions` skill says `ToolInstaller.layer` and `PackageManagerInstaller.layer` are not in the default Action runtime, that a child raced against a timeout needs `forceKillAfter`, and when to withhold `ChildEnv.actionAndStepPrivate`
- The `actions` skill covers the installer's integrity record, `verified`, the `integrityUnverifiable` reason, the double's `cached` model and `prependPath` on `ChildEnv.withhold`, and that a checkout does not retry refused credentials
- The `actions` skill covers the `ActionCache` hit and save results, its time bounds, `ActionCache.literalPath` and `CacheKey.encodeSegment`
- The `effected-packages` skill lists the variable each package manager reads for its store beside `PackageManagerCache.defaultDirectory`
- The `effected-tool` skill says a committed schema document in another layout must be reformatted once after the formatter override is added, and that under a tab-indented formatter preset the difference from generated schema documents is short arrays packed onto one line, not the indent
- The `effect-testing` skill says `ScriptedSpawner` needs `@effected/commands` as a devDependency, and that `forceKillAfter` runs on native time, not `TestClock`
- The `effected-packages` skill describes the new `github-actions`, `github-commands` and `runtimes` surfaces, including the `@effected/runtimes/distribution` subpath
- The construct indexes for `github-actions`, `github-commands` and `runtimes`, and the span indexes for `github-actions` and `runtimes`, are regenerated

### Maintenance

- Adds ten upgrade-ledger entries (0033 to 0042): the `OidcTokenError` union and the `ToolInstaller` reason and shape changes, the installer's on-disk behaviour, the narrower `checkout` variable set, the long-line cut in `ActionLogger.command`, kit dependents releasing together, the `PackageManagerInstaller` integrity changes, the `ActionCache` results and time bounds, and the new surfaces worth adopting [#1661][#1661]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1661]: https://github.com/spencerbeggs/effected/pull/1661

## 0.57.5

### Documentation

- The `actions` and `effected-packages` skills teach the `Checkout` service, its test doubles, `ActionEnvironment`'s `all`, `ChildEnv.withhold` with its `set` option and `ChildEnv.runnerFiles`
- The `actions` skill covers `Action.run` interrupting the program on `SIGINT` and `SIGTERM` (finalizers run, exit code `130` or `143`, `interruptOnSignal: false` to opt out) and `ActionLogger.command`'s `collect: false`, `drain` and `CommandOutputLimitError`
- The `effected-packages` and `telemetry` skills cover `LspTrace.request` and `LspTrace.notification`, `Git.layerNotARepository`, `SpanCapture.ancestors` and `ancestorNames`, and the `assertSame` and `assertNotSame` type assertions
- The `effect-testing` skill adds a page on work that must finish when its caller is interrupted and when to fork it with `forkChild`, `forkIn` or `forkDetach`, a section on code that may never return and why a timeout cannot stop it, and the gate's `calls`, `callsTo`, `peak` and `arrivedWhileHolding` counts in the doubles table
- The `effect-testing` skill explains how to wait for an `effect/reactivity` registry to drop a node nothing holds, without racing `setImmediate`, and says where a probe's console output goes under a reporter that captures it
- The `effect` skill's observability section explains that a context captured inside a span carries `Tracer.ParentSpan` and `References.CurrentStackFrame`, so later spans parent under the build-time span, and compares capturing an allowlist with `Context.pick` against omitting both keys with `Context.omit`
- The `actions` skill covers the checkout reading the remote with git, `Checkout.classify`, `ActionEnvironment.pickGitHub` and `pickRunner`, `ActionInput.trimmed`, the `TestOidcRunner` test endpoint, that a checkout ref or auth value is a plain tagged object, that a table cell is escaped for pipes only, core's `HttpClient.retryTransient` for an HTTP API with a credential, and how to find what brought a module into a bundle
- The `actions` skill names the second case where a mask line leaks (a child process sharing the action's stdout) beside the detached worker, with `OidcTokenIssuer.layerUnmasked`; covers `GitHubMarkdown.text`, `ActionInput.trimmedRedacted`, `TestOidcRunner`'s `handle` and its need for real time under `TestClock`; and says a test double that must stay out of a bundle ships as a free-standing export
- The `actions` skill's step example defines its error with `Schema.TaggedError`, matching the `effect` skill
- The `effected-tool` skill warns that overloading a member breaks every existing `{@link}` to it until the link names an overload
- Closes #1627, #1628, #1629 and #1605
- The github-actions, git, lsp and plugin construct indexes and the lsp span index are regenerated for the new exports

### Maintenance

- Adds sixteen upgrade-ledger entries (0017 to 0032) for this release's `github-actions`, `git`, `glob`, `lsp` and `plugin` changes: the `Checkout` service and its move to git for remote lookups, signal handling in `Action.run`, the `ActionLogger.command` output limit, the brace-expansion port, `Git`'s error class outside a repository, the `OidcTokenError` reason split, the mask line that prints a token after `::stop-commands::`, and the new surfaces worth adopting [#1650][#1650]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.57.4

### Documentation

- The `telemetry` skill teaches `TelemetryRedaction.layer` for exporting a failed span's and a logged cause's error as its name alone, and states that the kit records no filesystem location in span attributes
- The `telemetry` skill covers the CLI run span `effected.cli_kit.CliRuntime.main` and its `error.type`, loading an exporter only when an endpoint is set through `CliRuntime.main`'s effect form, the `loggers` option of `ProcessTelemetry` and `McpTelemetry`, and that `Otlp.layerFromConfig` dies on a malformed `OTEL_*` value, with the `Layer.catchCause` fallback for a CLI and a server
- The `effect-testing` skill covers the isolated real-git fixture, the recording `Git.layerTest`, the scoped `GitFixture.recorder({ members })`, `GitFixture.envOver` with `strict`, `MemoryFileSystem.gate` with its `calls`, `peak` and `arrivedWhileHolding` record, `MemoryFileSystem.layerDying`, and `SourceBoundary` import allowlists, forms and folded relative specifiers
- The package references, span indexes and construct tables for `kit`, `git`, `memfs`, `npm`, `templates`, `files`, `config-file` and `workspaces` match the new APIs and the removed span attributes
- The `effect` skill explains how to ask whether a fiber has finished (`fiber.pollUnsafe()`, `Fiber.await`, `Fiber.join`), that `Context.getOption` answers a `Context.Reference`'s default when the key is absent, so it cannot tell provided from defaulted, that a run of `yield*` steps is preemptible under the scheduler's op budget so only one `Effect.sync` body is atomic, and that `Option.fromNullishOr` exists where `Option.fromNullable` does not
- The `effect-testing` skill names the package that ships `SpanCapture` as a devDependency of any package whose tests import it, and records the house style of one `Effect.provideService` on the whole test body
- The `effect-cli-and-mcp` skill notes that the first turbo run after linking an unreleased build through a `file:` override must be forced
- The `upgrade` skill's ledger adds five entries: the removed filesystem-location span attributes in `git`, `npm`, `templates` and `config-file`; the `EncryptedCodec` security fix; the `SourceBoundary` rule changes; the `CliRuntime.main` root span; and the new redaction, logger and test-double surfaces to adopt [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.57.3

### Documentation

- The `upgrade` skill's ledger starts a new round: the previous round's entries stay readable at the `@effected/ai-plugins@0.57.2` tag, and `applicable.mjs` fetches them for any repository below the new baseline
- The new round opens with the Effect 4.2.1 entries: `withDecodingDefaultKey` keeping a present `undefined`, `McpServer`'s strict JSON-RPC wire, `Schema.toType`/`toEncoded` optionality, the CLI `orElse` and completions changes, the runtime fixes that can flip a test, the new surfaces worth adopting, and the catalog move
- Step 6 of the `upgrade` skill now carries the Effect language-service check: count warnings with a direct `effect-tsgo` run, then prove the rules fire with a scratch control file
- The schema skill states what a "Key" decoding default does with a present `undefined`; the MCP pages give the over-cap stdin line's current reply; the module index lists `FiberDiagnostics` and `HttpApiClientError`
- Source citations re-anchored to the vendored Effect 4.2.1 tree, including the rewritten regexp arbitrary compiler
- The effect skill has a page on `effect/reactivity` as a memoized derivation graph (`Atom`, `AtomRegistry`), its one working configuration and its sharp corners, with a "Routing by task" row pointing to it
- The telemetry skill has a Language Server page: where the layer goes under `LspStdio.launch` and `ProcessGuard`, the shared build through `ProcessTelemetry`, and the trace level from an environment variable through `TraceLevel`
- The ledger records the kit's new `ProcessTelemetry` and `TraceLevel`, the `McpTelemetry` report prefix, and the bundler's `inferred-any-export` check, which fails a CI build on an export the declaration pass typed `any`
- Every agent can now run `Monitor` and `TaskStop` to follow and end its own long build or test run, and `ListAgents` beside `SendMessage` to find the session it reports to. The developer, reviewer and action-engineer agents also get `LSP`, more vitest-agent tools and the plugin's own `effected` server tools (`package_build`, `action_build`, `schema_check` and the rest)
- The effected-tool skill names `inferred-any-export` beside `ae-forgotten-export` as a warning that fails CI
- The telemetry skill's MCP and Language Server pages say what a crash the guard policy only logs flushes: nothing at the crash, because the server keeps serving and its spans ship at shutdown, so under `exitBeforeConnect` the `beforeExit` hook covers the boot window alone [#1598][#1598]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.57.2

### Documentation

- The package references and construct tables for `kit`, `cli-kit`, `git`, `files`, `mcp-kit`, `commands`, `yaml`, `bundler` and `plugin` describe the new APIs: untrusted-text treatments, `CliPath`, `MultiSelect` footers and sections, `McpResourceSet`, the `git` conflict-marker subpath, and the `plugin` testing entry
- The `effect-cli-and-mcp` skill covers presentation, prompts and screens, MCP resources and MCP testing; the `effect` and `effect-testing` skills gain notes on errors and causes, fiber-local state, service edge cases, OTLP export and false greens
- The `upgrade` skill's ledger gains entries 0044 to 0062 for this release: the `cli-kit` text treatment, diff markers and `GlyphSet` breaks, the `yaml` parser and lint-fix breaks, `revParse`, the lock-record rule, `BuildJournal.pathAt`, the `spawn_failed` metric value, the typed root command, and the surfaces to adopt. Two notes on reading typed `AtomicFile` errors and Effect language-service warnings arrive as new entries, since the entries they extend are already released [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.57.1

### Documentation

- The `effect-testing` skill gains four notes, among them that `McpServer` replaces a resource by URI so `resources/list` cannot prove a single registration, and that the argument to `Semaphore.withPermits` is built before the permit is taken

- The package references for `git`, `files`, `kit`, `mcp-kit`, `walker` and `commands` describe the new APIs

- The `upgrade` skill's ledger gains entries 0032 to 0043 for the breaking and behaviour changes in `git`, `mcp-kit`, `github` and `walker`, and for the new surfaces in `git`, `files`, `kit` and `commands` worth adopting, `Git.checkoutExpecting` among them

- Closes #1568. Part of #1561 and #1578. [#1579][#1579]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.57.0

### Features

#### New `telemetry` skill

- A new skill teaches an application on the kit how to export its traces, metrics and logs: installing a tracer at the carrier (`CliRuntime.main`'s `telemetry` layer and `CliEnv`'s `trace` level, `McpTelemetry.make` with `McpGuardedServer.beforeExit`, `Action.run`'s layer), the OTLP environment variables for endpoints, headers and sampling, keeping exporter output off an MCP server's stdout, and reading the kit's span names, attribute keys, metrics and their closed tag values.

#### Updated pages

- The observability, CLI, MCP and actions pages describe the `effected.<package>.<Module>.<operation>` span names, attribute keys, the `Debug` detail spans, the kit's metrics and that the kit's HTTP clients send no trace context
- The GitHub and actions references show the GitHub client on Effect's `HttpClient`, with the removed `fetch` options and the new `HttpClient` requirement
- The `effected-packages` skill gains a generated span index: one page per package listing its spans, levels, attribute keys and metrics

#### Upgrade ledger entries for this release

- The `upgrade` skill's ledger gains nine entries, so a consumer's upgrade finds what this release changed in its own code:

- Every live GitHub layer requires an `HttpClient`, and the `fetch` options are removed

- `Action.run` releases its layer after the failure report, and a failing release only warns

- `ProcessGuardControl` has a new required `useBeforeExit` member

- Every kit span is renamed to `effected.<package>.<Module>.<operation>`

- Span attributes and log annotations move to `effected.<package>.<snake_case>` keys

- The kit's HTTP clients send no trace context to third-party hosts

- Credentials embedded in git config keys are masked (security)

- memfs `realPath` resolves `.` and `..` over the resolved path, as the host does

- The new telemetry surfaces to adopt: the carriers' tracer slots, trace levels, the crash flush and the kit's metrics [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.56.1

### Documentation

- The `effected-tool` and `actions` skills describe the new console output of `effected package build`, `effected action build` and `effected schema`: `--quiet` and `--verbose`, the four settings, the verdict line and size deltas.
- The construct index covers the new bundler and engine exports.
- Upgrade-ledger entries record the breaking changes for consumers of the tool's output, the bundler's `verbose` option and the engine's schema `Report` text renderers.

## 0.56.0

### Features

- The skills teach Effect 4.2. The `upgrade` ledger opens a new round with 14 entries for the 4.2 advance: the kit-wide `effect` `~4.2.0` requirement, `ChildProcessSpawner` handles needing `exitStatus`, `FileSystem.glob` taking a `PathFilter.Input`, `DirectoryNotEmpty` and the memfs removal change, the memfs recorder's glob paths, the `McpServer` result shapes, the stdio server changes, the `String` data-first overloads, core's `Yaml` and `Toml` parsers, the HTTP client and router changes, new required members on hand-built values, runtime fixes, new surfaces worth adopting, and the catalog plugin's 4.2 family.

- The `effect` skill's module index lists `PathFilter`, `IgnoreFile`, `Supervisor`, `effect/testing` and `effect/ui`, and its `FileSystem` row describes the new `glob` input. The MCP pages say what core's stdio decoder now answers on its own (every malformed line but one over the size cap, which the `McpStdio` guard still answers correctly) and that a top-level string success is served as plain text with no `outputSchema` on every revision. The memfs page lists the full errno-to-tag map and the new `remove` behaviour. Every source citation is re-anchored to the new source.

- The `effect` skill gains a `language-service` page: running `types:check` as `effect-tsgo tsc --noEmit` on the kit's catalog (and checking the compiler pair against it), the kit's rule profile, silencing a finding, and pointing Claude Code's language server at `effect-tsgo tsc --lsp --stdio` (#1484).

- The `effected-tool` workspace-wiring page's `types:check` script is now `effect-tsgo tsc --noEmit`.

- The `effected-packages` plugin reference names `@effect/tsgo` as a required peer of `@effected/plugin`.

- The `upgrade` ledger gains entry 0019, which tells a consumer to extend the rule profile, switch its typecheck to `effect-tsgo`, and pass kit options as `XOptions.make({...})`.

- The `effected-tool` TSDoc pages say what the build emits for `@internal` and how `stripInternal` strips it (#1532).

- The git and testing pages show strict untrusted mode refusing fixture remotes and the network-remote fixture that serves it (#1516, #1515), and that a scripted spawner must return git's real stderr.

- The upgrade ledger's entries take an `exclude` list for `detect`, and its first step says how to find `--base` when the catalog already moved; the developer, reviewer and action agents can read changesets and vendored repos through savvy-mcp (#1519).

- The reviewer reports simplifications as findings when edits are forbidden (#1509).

- The testing skill covers stream doubles `Console` cannot write to, faulting a handle's `sync`, `Arbitrary.all` for tuples, and a failed pre-build's `0 tests collected`; the construct index takes a row's purpose from its value declaration.

### Maintenance

- Closes the `upgrade` skill's ledger round released in 0.55.3, so the shipped ledger starts from that release. A repository older than the new baseline still gets every entry it crossed, fetched from the 0.55.3 release tag.
- The baseline floor rises to the versions the round brought consumers to (`effect` 4.1.7) and now also names `@effect/platform-node`, `@effected/app`, `@effected/kit`, `@effected/lsp`, `@effected/markdown-lint`, `@effected/pnpm`, `@effected/toml`, `@effected/tsconfig-json` and `@effected/xdg`.

## 0.55.3

### Bug Fixes

- The session briefing now warns when the session inherited a `NODE_OPTIONS` that imports tsx. That happens when a root `claude` or `copilot` script started it, and it makes a cold `pnpm install` die with `Cannot find package 'tsx'` and `pnpmfile worker exited`. The warning says to start installs with `NODE_OPTIONS=` and to begin the launch script with `NODE_OPTIONS=` too.

### Documentation

- The workspace-wiring, plugin and upgrade pages say to write a root `claude` or `copilot` script as `NODE_OPTIONS= claude …`, so an agent session does not hand the workspace's `--import=tsx` to every install it runs.

## 0.55.2

### Bug Fixes

- The `action-engineer`, `effect-developer` and `effect-reviewer` agents can now call the okfit MCP tools (`describe_vocabulary`, `list_concepts`, `get_concept`, `concept_neighbors`, `stale_report`, `validate_bundle`), so they can read and check the project's knowledge bundle while editing concepts

## 0.55.1

### Documentation

- Upgrade-ledger entries 0087 to 0091 cover the `@effected/git` and `@effected/github` changes: the new required shape members, `SigningFailedError` from `Git.commit`, and how to adopt patch replay, signing, branch rules, merge state and custom properties
- The git and github construct index is regenerated for the new exports
- The `effect` skill's module index routes collecting a byte stream to `Stream.mkUint8Array`, and says why decoded text loses bytes that are not UTF-8
- The `effect-testing` skill says a failing setup build reads as a `0/0` run that names no test file, where to read the cause, and when the kit's `EFFECTED_TEST_NO_BUILD` switch is sanctioned

## 0.55.0

### Features

#### Skill routers

- The plugin's 34 skills are restructured into six routers: `effect`, `effect-testing`, `effect-cli-and-mcp`, `effected-packages`, `actions` and `effected-tool`. The `upgrade` and `bootstrapping-an-action` skills stay as user-only skills. Agent preloads are now routers only.

- The session briefing no longer lists skills

- `building-a-format-package` moves to the repository's own skills

- The construct index is regenerated for `git`, `files` and `toml`

#### Upgrade ledger

- New upgrade-ledger entries 0073 to 0086 cover this release's `git`, `files`, `toml`, `kit`, `cli-kit`, `config-file` and `pnpm-plugin-effected` changes: the four `git` breaks (two new `GitShape` members, the new `operation` states, cone normalisation, `sameLocal` without `home` and empty `configGetAll` values), the `AtomicFile.update` step error and lock-path conflict, the `toml` lone-surrogate parse refusal, the `ErrorText` rendering change, the `ConfigValidationError.origins` pairing fix, the catalog plugin's kit-scoped Effect overrides with the release-candidate pairings removed, the fold of `effected:build` into `effected`, and adopt entries for `operationInProgress`, `ignoreSubmodules`, `remoteUrl` `asWritten`, `Gitmodules.resolveUrl` with `submoduleUrlBase`, `GitRemote.resolveLocalPath` and the `insertTable` `comments` option

## 0.54.6

### Documentation

- The `effected-packages` references cover the new kit surface: `MemoryFileSystem.spiesWith` and `recorder({ onCall })`; the `AtomicFile` checks' `wouldResolve`, `danglingLink`, `Absent` answer and required `Confined.root`; the pnpm settings catalog's `summary`, `Option` anchors, workspace-file set, pnpm 12.24.0 union shapes, new settings and read locations; and the section-form `catalog` and `overrides` in `@effected/workspaces`.
- The `@effected/config-file` reference covers `MergeStrategy.overlay`, `ConfigResolver.localOverlay` and its `localPath` option, `ConfigValidationError.origins`, the per-file save, each overlay source's `document`, `ConfigMerge.originOf` and `ConfigFile.readAll`.
- The `@effected/git` reference covers `GitRemote.parseIdentity` with exact `owner/name` shorthand, the `foldCase`, `strict` and `minSegments` options, the one trailing `/` that `strict` accepts on a URL, an scp form or scheme-less `host/path` text, and the empty-dot-label host rule. It also covers `GitRef` with its reusable `branchNameCheck` and `tagNameCheck` filters, and why their annotations survive into JSON Schema. It documents `clone`, `aheadBehind`, `workTreeState` with its in-progress `operation`, `followState` with its `FollowStateFetched` and `FollowStateUnfetched` answers, `submoduleState`, `mergeFastForward` with `FastForwardRefusedError` and `OperationInProgressError`, the `FileSystem` and `Path` that `Git.layer` now resolves for every member, the warning against re-providing a captured context inside a `withRunOptions` scope, `infoExcludeList` and `infoExcludeAdd`, `sparseCheckoutList` with its canonical cone list and `sparseCheckoutSet`'s result, `ignoredFiles`, `gitDir`, `lsFiles`'s `skipWorktree` and `assumeUnchanged`, the empty worktree config scope, `recurseSubmodules` on `fetch`, `fetchAny` and `pull`, `submoduleAdd`'s `branch` and `name`, and `commitsThatAdd`. It describes `GitCommandError.refusal` and `GitCommandError.access`, with an HTTP 403 read as `"authentication"`, and the never-prompt rule. It documents the `ext::` and `fd::` refusal on the members that take an address, and the opt-in through run-option `config`. For `GitRunOptions.untrusted` it states what reads get, including the `core.alternateRefsCommand` pin and the `--no-recurse-submodules` default, the write-safe subset mutating members get, and what neither covers, now including the address `submoduleUpdate` with `init` clones from. It adds the `submodule.recurse` and `submodule.<name>.update` pins and the refusal of a repository whose `core.worktree` moves its work tree. It covers the cost, the rule for filters only the repository defines, and how keys containing `=` are covered. It explains `{ reuse: "scope" }`: nesting only narrows, any mutating member clears its own scope and every enclosing one, and `layerRunOptions` refuses it. It also covers `unset`. It covers the `@effected/git/testing` `GitFixture`, with the branch named in its empty-commit error, `recordSpawns`, the `recorder()` double with its outermost-provide rule, and `faults()` for fault injection. It covers `GitRemote.redactText`, `localPath` and `sameLocal`. Its member counts are corrected to 97 members and 97 `GitCommand` constructors. The `actions-runtime` checkout reference notes what `Git.layer` itself requires.
- The `building-schemastore-schemas` skill and its references, the `effected-packages` `cli` and `schemastore` references, and the schema guidance in `design-patterns`, `actions-inputs-outputs`, `bootstrapping-an-action` and `effect-v4-cli` teach per-schema drift rules in place of the removed `published` flag:
  - the `open`, `semantic` and `strict` presets, and the `write`, `bump` and `refuse` actions;
  - `--drift`, `--allow` and `--force`;
  - the migration from `published`;
  - the refusal of a contract change to an unversioned schema under the default;
  - the pipeline's `drift: "enforce" | "report"` guard, `SchemaChangeRefusedError` and `RefusedSchemaChange`;
  - the `[rules …]` report lines;
  - the lifecycle from `"open"` to `"semantic"`;
  - the `DocumentDiff.changes` keyword list.
- The `effect-v4-schema` skill corrects the custom-filter annotation footgun. A filter given `toJsonSchema: () => [{}, true]` keeps annotations added in either order. Without that callback, an annotation on the filter or added after it is dropped from the output.
- The upgrade ledger records all three rounds' changes for downstream projects:
  - Breaks: the `AtomicFile` absent-target answers and required `Confined.root` (0045), the `PnpmSetting` shape and the pnpm 12.24.0 catalog (0046), the `@effected/git` typed breaks (0047), `ConfigSaveError` gaining `ConfigFileReadError` (0050), `ext::` and `fd::` refused by default on the `@effected/git` members that take an address (0061), `Git.layer` requiring `FileSystem` and `Path` (0062), the `-v` in `GitCommand.lsFiles` (0063), and `untrackedFiles` no longer declaring `UnknownRefError` (0066).
  - Adoptions: `GitRemote.parseIdentity` (0048), `MemoryFileSystem.spiesWith` (0049), the config overlay with its provenance and `readAll` (0051), checkout mounting, state and `followState` (0052), untrusted-repository reads, writes and scope reuse (0053), `GitRef` and its filters (0054), `GitFixture`, `recordSpawns`, `recorder` and `faults` (0055), the new `@effected/git` reads with `recurseSubmodules` and `GitCommandError.refusal` (0064), and `GitRemote.redactText`, `localPath` and `sameLocal` (0065).
  - The schemastore drift rules: the config migration from `published` (0056), the refused contract change to an unversioned schema (0057), the `DriftPolicy` and `SchemaTarget` API with the renamed pipeline guard, its error and its target (0058), and the reports' `rules` and `action` (0059).
  - The keyword change list (0060).
- The construct index lists the new constructs.
- The `effect-v4-services-layers` skill now says near the top that a service tag is yielded directly and has no `.asEffect()`. Calling it reports TS2339 and leaves the yielded value untyped. The `effect-api-extractor-bases` entry-points reference gives two more fixes for `ae-unresolved-link` on a second entry point: skip the re-export, or type the member structurally, as `GitFixture.runOptions` does.
- The `effect-v4-testing` skill adds three mutation-testing notes and one memfs trap:
  - prove a `sed` mutant changed the file, since `sed` exits 0 when nothing matches;
  - zsh does not split `$VAR` in a loop, so use an array;
  - git trace2 (`GIT_TRACE2_EVENT`) shows git's own child processes, which no spawner double sees;
  - a layer that resolves `FileSystem` when it is built, such as `Git.layer`, ignores a memfs volume provided around a later call.
- The `effect-v4-schema` skill notes that a check on a `Record` or `Struct` cannot see an excess key inside its values, because the nested struct drops it first.
- The `effected-packages` references cover `PnpmPackageMap`, `Git.mutatingMembers` and the `splitDocument` fix.
- Only `effect-v4-source-lookup` names the vendored Effect path. The `upgrade`, `effect-v4-cli`, `effect-v4-mcp` and `pnpm-plugin-effected` texts point at its resolution ladder instead of assuming a `.repos/` layout.
- The `effected-packages` references cover round 5 of the follow-ups:
  - `@effected/files`: `AtomicFile.update`, its lock options, `mayCreate`, and its three tagged errors;
  - `@effected/toml`: `TomlFormat.insertTable` with its placement rule, `TomlInsertTableOptions` and refusal codes, and the `LoneSurrogate` refusal on every write path;
  - `@effected/config-file`: merges that keep `__proto__`, `constructor` and `prototype` keys, reporting issues through `SchemaIssue.makeFormatterStandardSchemaV1()`, and `TomlCodec`'s lone-surrogate failure;
  - `@effected/git`: `GitRemote.credentials`, `GitRemote.sameRepository`, `SparseCheckoutState.canonicalCone`, the refusal line chosen from the access reading, `GitFixture`'s file-only transport default with `runOptionsWith`, and `GitSpawn`'s `cwd` and `command`.
- The `effect-v4-testing` skill lists `GitFixture.layer` as the way to run real git off the network, and its trace2 note names a spawn's `cwd` and `command`.
- The `effect-api-extractor-bases` link-resolution reference shows the selector for an overloaded static member, `{@link AtomicFile.(update:1)}`, and why the whole-path form fails `tsdoc-reference-missing-colon`.
- The upgrade ledger adds `AtomicFile.update` (0067), `TomlFormat.insertTable` (0068), the toml lone-surrogate break (0069), the config-file prototype-key break (0070), `GitRemote.credentials`, `sameRepository` and `canonicalCone` (0071), and the refusal, access and `GitFixture` transport refinements (0072). Entries 0055 and 0064 now describe the fixture's transport default and the refusal rule as released.

## 0.54.5

### Documentation

- Schema skill records that a refined `Schema.Record` key drops failing keys, and that an annotation lands on the last check so it is lost after a custom `makeFilter`.
- Testing skill adds the `assert.notDeepStrictEqual` run-time trap and the zero-tests build abort a type-only failing test produces, and reconciles `assert` versus `expect`.
- Planning skill adds a pure threading carve-out to the buy-in step and an inline simplifier fallback for subagents.
- The yaml reference points at `Yaml.parseResult`, and a copied directory is documented as keeping its basename.
- Package references and the construct index are refreshed for the new walker, files, cli-kit, memfs, git and changesets APIs.
- The upgrade ledger gains six entries: the walker and files breaks, and adoptions for `GitRemote.identity`, the memfs recorder, changeset rendering and the cli-kit additions.

## 0.54.4

### Documentation

- The `effect-v4-mcp` skill explains when a write tool needs `ToolReplay` and when a write that is idempotent by construction does not, and that a non-destructive write tool must set `Tool.Destructive` to `false`. Its references cite source symbols instead of line numbers.
- The `upgrade` skill verifies the Effect source re-pin by commit SHA, since a tag name check can report a sibling package's tag for a correct pin.
- The upgrade ledger's confined-write entry now says to keep a re-check that does more than confinement.
- The construct index covers `DurationWords`, `LspEdit`, `LspPositionIndex` and the new `AtomicFile` capabilities.

## 0.54.3

### Documentation

- The `effect-v4-testing`, `effected-packages` and `effect-v4-module-index` skills now say that `NodeServices.layer` provides no crypto service, `Digest` included, and that a program or test that hashes composes `NodeCrypto.layerDigest` (or core's `Digest.layerWebCrypto`) beside it. The `mcp-kit` reference no longer claims `NodeServices.layer` bundles crypto.
- The `release-and-publish` and `effect-v4-idioms` skills now treat narrowing a public error type as a breaking change: `Effect.catchTag` and `Effect.catchTags` only accept tags in the error union, so a caller's handler for a removed error stops compiling. Ship it as a minor on `0.x`, and tell callers to delete the dead handler.
- The upgrade ledger records five changes for downstream projects: `AtomicFile.write`'s `confineTo`, the markdown BOM option and image descriptions, `Fmt.durationWords`, the nested-image lint findings, and declaring `typescript` under bun.

## 0.54.2

### Documentation

- The Effect v4 skills cite the vendored Effect 4.1.7 source, and the MCP skill states that a handler's `McpSchema.InvalidParams` is answered as invalid input, not as a declared failure.
- The upgrade ledger records the Effect 4.1.7 change to how an MCP server answers a handler's `InvalidParams`.

## 0.54.1

### Documentation

- Skill references document `flag(f)` on `renderUsageError`'s usage-error details.
- Skill references document the YAML `tagRange` and `anchorRange` property spans and `YamlScalar.sourceText`.
- The walker package reference documents the `"special"` `SkippedLink` kind, a link to a device, FIFO or socket
- The memfs package reference documents `MemoryFileSystem.special` and its `ENXIO` rule
- New upgrade-ledger entries for the widened `SkippedLink` kind, including the `if`/`else` branch the compiler does not catch, and for memfs's special seed entries and widened port shapes

## 0.54.0

### Features

- The session briefing and the vendored-source pin name Effect 4.1.6, and every skill line citation is re-derived against it
- `effect-v4-schema` states that built-in schemas and checks carry no `toCode` annotation, since `Codegen` writes their code itself
- `effect-v4-cli` documents `renderUsageError` and that a merged `Stream.fromPubSub` is subscribed in time for a live view
- `effect-v4-module-index` adds `effect/ai/Skill`; the package references add walker's skipped links, memfs's sync `readLink` and the `CryptoFailed` routing in `@effected/jwt`
- New upgrade-ledger entries for what Effect 4.1.6 changed in a consumer's types and behaviour, and for the kit's new walker, memfs and cli-kit surface

#### The upgrade skill is `/effected:upgrade` and runs unattended

- The consumer upgrade skill is renamed from `effected-renovate` to `upgrade`, so it is invoked as `/effected:upgrade`; the old name no longer exists. Invoking it is consent to every repository-local step, adopt entries included: it applies them by default and holds one back only for a named serious issue (a change to a published package's API or behaviour, a conflict with the repository's own instructions or a deliberate pin, a fix that needs a forbidden workaround, or a design decision with more than one reasonable answer), reporting held-back items at the end instead of stopping. It still never commits, pushes or opens a pull request. A new step repins a vendored Effect submodule to the resolved `effect` tag on every upgrade.

#### Agents look up the kit and core before they write

- The SessionStart briefing opens with a lookup ritual (name the capability, grep the construct index, read the package reference and core's routing table, confirm in source) with absolute paths that run in an installed plugin, and is about half its former length
- A new SubagentStart hook gives `effect-developer`, `effect-reviewer` and `action-engineer` the same lookup rule
- Those three agents preload `effect-v4-module-index`, gate every new helper on the lookup, and name the construct they chose in their report
- The map skills open with a one-minute lookup procedure; `effect-v4-module-index` gains routing rows for globs, semver, parsing, retries, environment reads, temporary directories and HTTP; `effect-v4-testing` gains a table of which test double fits which service
- Skill descriptions lead with the verbs and objects an agent searches by

#### A simplifier pass is part of every code change

- `effect-developer` and `action-engineer` run a simplifier pass over their diff once it is green and re-run the gates; `effect-reviewer` runs it as a standard review step and reports a behaviour-changing simplification as a defect. On Claude Code the pass is the built-in `simplify` skill; on Copilot it is an inline checklist.

#### Large skills load in layers

- Twelve skills that ran from 300 to 784 lines are split: each `SKILL.md` keeps what every task needs and moves deep material into named reference files, and every reference is offered at the moment it matters, naming the situation and what skipping it costs. Every other skill's reference pointers are rewritten the same way. `effected-packages` drops its internal dogfood section.

### Bug Fixes

- `effect-v4-planning` routed one pillar to a skill that does not exist, and `effect-v4-module-index` contradicted itself on what `References` holds; both are corrected
- Examples that hand-rolled file reads, UUIDs and clock reads now use `@effected/memfs`, `SecureRandom` and `DateTime`

## 0.53.4

### Documentation

- The `effected-packages` skill documents the new `@effected/markdown-lint` surface: the markdownlint 0.42 rule set, configuration and inline comments, `applyFixes`, and the `./config` reader. Its construct index is regenerated.
- The upgrade ledger gains entries for the `@effected/markdown-lint` changes.

### Maintenance

- Closes the `effected-renovate` upgrade-ledger round released in 0.53.3, so the shipped ledger starts from that release. A repository older than the new baseline still gets every entry it crossed, fetched from the 0.53.3 release tag.
- The baseline floor rises to the versions the round brought consumers to, and now names `@effected/jsonl` and the Effect satellites `@effect/ai-anthropic`, `@effect/ai-openai`, `@effect/ai-openrouter` and `@effect/openapi-generator`

## 0.53.3

### Documentation

- The Actions skills and the `effected-packages` references name the S3 blob backend `S3BlobStore.layer`, and teach `OidcTokenIssuer.recording()` without claims, `JwksResolver.layerUncoalesced` and `TestIssuer.make`'s `resolver` option
- Upgrade-ledger entries 0038 to 0041: `BlobStore.layerS3` became `S3BlobStore.layer`; `JwksResolver.layerUncoalesced`, `TestIssuer.make`'s `resolver` and `JwtKey.verificationOf`; `JournalFile`; and `OidcTokenIssuer.recording()` without claims
- The `effected-packages` `@effected/jsonl` reference and construct index teach `JournalFile` from `@effected/jsonl/node`: read a journal file with no Effect runtime, resume from a saved `JournalCursor`, and detect a truncated, replaced or rewritten file, instead of hand-rolling `readSync` around `Line` and `Envelope`
- The `effected-packages` `@effected/jwt` reference warns that a resolver shared between requests on Cloudflare Workers must be `JwksResolver.layerWith({ coalesce: false })`, and teaches `JwtKey.verificationOf` for deriving a verification key from a signing key

## 0.53.2

### Documentation

- The `actions-reporting` logging contract says `ActionLogger.command` resolves with `stderr` as well as `stdout`: classify a failure from the stream a tool writes it to instead of merging the streams with `2>&1`, and scrub the returned text before quoting it, since it is not redacted

## 0.53.1

### Documentation

- Upgrade-ledger entry 0037: `@effected/github`'s `ActionsOidcClaims` requires `refProtected`, `refType`, `baseRef` and `headRef`, so hand-built claims and wire payloads must supply them

- The `effected-packages` `@effected/github` reference teaches gating a privileged action on `refProtected` rather than on the ref's name

- The `effected-packages` construct index lists `ConfigDependencyHooksSubprocessOptions` and says `GitRunOptions` installs through `Git.layerRunOptions` as well as `Git.withRunOptions`

- `effect-v4-testing`'s false-greens reference puts a test's environment in through `vi.stubEnv`, undone by `vi.unstubAllEnvs()` in `afterEach`, instead of a hand-written `process.env` save and restore

## 0.53.0

### Features

- The Actions skills teach the step log (`phase`, `step`, `ActionLogger.command` and `ActionLogger.recording()`) and the `Checkout` service
- New upgrade-ledger entries 0025 (the `@effected/github-actions` step log replacing `withStep`, `withBuffer` and `heading`) and 0026 (the `@effected/git` `GitShape` members that hand-built doubles must add)
- The session briefing and the vendored-source pin name Effect 4.1.5, and every skill line citation is re-derived against it
- `effect-v4-schema` teaches schema source generation through `Codegen.Module` (`addSchemas` and `print`) and the `diagnostics` an exhausted `Arbitrary` sample carries
- `effect-v4-mcp` states the `destructiveHint` a read-only tool lists and which malformed stdio lines core now answers
- `effect-v4-module-index` adds `Codegen`, `effect/chat`, `effect/protobuf`, `crypto/Password`, `SharedMemory`, `TextDiff.hunks`, the unpadded and lenient Base64 functions and `String.isWellFormed` / `toWellFormed`; `effect-v4-testing` adds the per-level `TestConsole` readers
- New upgrade-ledger entries 0027 to 0036 for what Effect 4.1.5 changed in a consumer's types and behaviour, and the helpers worth adopting
- The `building-a-github-action`, `structuring-an-action` and `bootstrapping-an-action` skills teach local-only actions (`base = "workspace"`, `dist = false`), `action build --check` and `action init --local`.
- The `effected-packages` references for the bundler, cli and mcp cover the new options, and the construct index is regenerated.
- A new upgrade-ledger entry covers the breaking `persistLocal` and persist-API changes in `@effected/bundler`.

## 0.52.2

### Documentation

- The `engine` construct reference lists `BuildWatch` and `DEFAULT_EXCLUDES`, the watch loop behind `--watch` on the `effected` build commands.

## 0.52.1

### Documentation

- The package references describe `@effected/github`'s in-house sealed-box primitives and `@effected/github-actions`' `HttpClient` blob transport in place of `tweetnacl`, `blakejs` and `@azure/storage-blob`.
- The `glob` reference describes the engine as following minimatch 11.0.8, including the leading `!`/`#` rule in `GlobPattern.escape`.
- The upgrade ledger gains entries for the `RepositorySecret` key validation, the `BlobTransferError.cause` shape change and the `glob` 11.0.8 behaviour changes.

## 0.52.0

### Documentation

- The skills teach the new `@effected/pnpm` and `@effected/bun` manager packages, `@effected/npm`'s Node transport, and pnpm-native release planning in `@effected/changesets`.
- They warn about the lanes dist-tag trap, add testing riders, and describe an API Extractor second entrypoint.
- The upgrade ledger gains entries for the npm, pnpm, bun, lockfiles, workspaces, changesets, commands and github-actions changes: where each import moved, yarn removal, the new required peers and the pnpm-native release planner.
- The `effected-renovate` skill's ledger entry 0012 now states that passing a runtime `HostedSchema` from `@effected/schemastore` as a config's `hosted` needs `@effected/plugin` 0.6.2 and `@effected/schemastore` 0.33.1 to type-check, and that a config which rebuilt the identity from the plugin's copy should return to the runtime value. A new trap names the `separate declarations of a private property 'resolved'` error those versions fix.

## 0.51.3

### Documentation

- The `effected-renovate` upgrade ledger records what Effect 4.1.4 changed for a downstream project, in nine entries:
  - the reworked `--wizard` argv
  - `TestClock` letting a finalizer finish its first sleep
  - the regenerated `@effect/ai-openrouter` client
  - the structured-output codecs' dropped duplicate `null` branch
  - the OpenAI WebSocket and Anthropic finish-reason changes
  - the `toCodeDocument` and `fromJsonSchemaDocument` output changes
  - MCP Skills on older protocol revisions
  - two adoptions: `HttpApi.RedactedNames` and `WorkloadIdentity`
- The upgrade ledger records this release's kit changes in four more entries: the `@effected/memfs` errno fixes, the `@effected/bundler` helpers becoming Effects, the bundled `@effected/plugin` carrier (configs import `defineSchemastore` and the authoring surface from it, and declare the `effect` and kit packages they use), and bundling a tool's closure with `effected package build`
- `effect-v4-observability` names `HttpApi.RedactedNames` for names secret in one API, `effect-v4-schema` states which annotations `toCodeDocument` omits, and `effect-v4-module-index` lists `WorkloadIdentity`
- `building-schemastore-schemas` teaches importing the schemastore authoring surface from `@effected/plugin`, and the `memfs` skill references are corrected
- The construct index is regenerated for `@effected/bundler`
- The session briefing names the vendored Effect source at 4.1.4

### Maintenance

- Closes the `effected-renovate` upgrade-ledger round released in 0.51.2, so the shipped ledger starts from that release. A repository older than the new baseline still gets every entry it crossed, fetched from the 0.51.2 release tag.
- The baseline floor rises to the versions the round brought consumers to, and now names `@effected/engine` and `@effected/shell`

## 0.51.2

### Documentation

- The `design-patterns` skill teaches the carrier closure: a tool pins every kit dependency of its packages exactly, while libraries keep carets and peers, with what pinning does not seal and the breaking-floor rule for library releases.
- The `effected-renovate` skill's step 3 explains when two versions of a kit package are correct, and bridges a tool whose caret ranges let a kit peer cross release lines with parent-scoped overrides; step 7 offers exact pins for the repository's own tools, and ledger entry 0011 records the kit tool's change.
- The `effected-renovate` skill ships `stale-edges.mjs`, which reads a lockfile, lists each kit package resolved at two versions and the edges that pull the stale copy, and prints the parent-scoped override line for each tool edge (exit 2 when a split exists).
- The `effected-packages` construct index lists `BreakingFloor` and `FloorCause`.

## 0.51.1

### Bug Fixes

- The `effected-renovate` `applicable.mjs` no longer crashes with `ENOBUFS` on a repository with minified bundles: it raises its git buffer, skips committed build output in detect searches and caps each hit line
- The renovate install step clears `NODE_OPTIONS`, because a session started through `pnpm run` inherits `--import=tsx`, which kills a fresh install before `tsx` exists

### Documentation

- The skills document the new action worker tables, the build lock and the workspaces sync throws, and the shell, walker, workspaces and npm changes
- The `effected-renovate` upgrade ledger records this release's kit changes in ten entries: the shell README guard bypass, the throwing `getWorkspacePackagesSync`, the engine build lock, the bundler worker tables, the memfs and walker path fixes, the `@rspack/*` release-age exemption, the per-worker import check and `NpmWorkspacePatterns` adoptions, and the check-run PATCH retrying a 404

### Maintenance

- Closes the `effected-renovate` upgrade-ledger round released in 0.51.0, so the shipped ledger starts empty from that release. A repository older than the new baseline still gets every entry it crossed, fetched from the 0.51.0 release tag.
- Three traps from the round move into the standing table: `effect/package.json` not resolving from the root, `noUndeclaredDependencies` on `@effected/plugin` beside a `schemastore.config.*`, and `TS2883` after a kit package stops importing a dependency in its declarations.
- The `NODE_OPTIONS` install trap joins the standing table

## 0.51.0

### Documentation

- The upgrade ledger records what Effect 4.1.3 changes for a consumer: `Command.withHandler` keeping the command's earlier error types, driver SQL clients no longer assignable to `SqlClient`, the required `MessageStorage.deleteProcessed`, tool results encoded with their JSON codec, the new MCP server telemetry and stdio exit code, OTLP unit and span status changes, `isAnyOf` tag checking, `Schema.Struct` fields named after `Object.prototype` members, RPC middleware errors in handler types, and `Runtime.InterruptExitCode`.
- It also records the `effected` catalog serving the Effect family at exact versions, the local `catalogs.effected` block a consumer must re-export or remove, and the switch of every peer to `catalog:effected:peers`.
- The `@effected/pnpm-plugin-effected` reference teaches the peers catalogs: `catalog:effected` for dependencies, `catalog:effected:peers` for peers.
- Skill citations are re-derived against Effect 4.1.3, and the `TestClock` notes cite its rewritten implementation. [#1320][#1320]

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1320]: https://github.com/spencerbeggs/effected/pull/1320

## 0.50.0

### Features

- A `building-a-package` skill for repositories that build with `effected package build`. It covers:
  - every `effected.toml` table and key, taken from `PackageBuildConfig`;
  - targets and publish groups;
  - output keys (`copy`, `plugins`, `looseFiles`, `overrides` with `outSubdir`, `exe`, manifest `drop` and `set`);
  - workspace wiring;
  - how to read `dist/prod/issues.json`, including what changes when a build runs under CI.
- An `authoring-tsdoc` skill on TSDoc for the kit build: the release-tag policy, fixes for each `ae-*` and `tsdoc-*` diagnostic, the supported tags, and registering custom tags and suppressions in `[package.build.meta.tsdoc]`. It sits beside `effect-api-extractor-bases`, and the two cross-link.
- A `tsdoc-fixer` agent that builds a package, reads `issues.json` and fixes every API Extractor diagnostic in source, then rebuilds to confirm.
  - It adds no suppressions and makes no config changes; it reports dependency, `dtsExternals` and suppression changes as recommendations.
  - It stops when a round makes no progress or after five rounds.
- A Claude Code background monitor, `build-diagnostics`, that reports `ae-*` and `tsdoc-*` diagnostics from `dist/prod/issues.json` once a package's count settles.
  - It stays quiet when the build failed, when the artifact is older than its sources or `effected.toml`, and when those inputs have uncommitted changes.
  - Set `EFFECTED_BUILD_MONITOR_STABLE_POLLS` to change how long a count must hold steady before it reports.
  - One monitor reports per project. One that loses its lock to a rival, as after a long suspension, stops instead of reporting beside it, and an artifact it cannot read is logged once per state, not on every poll.
  - The Copilot build omits it.

### Bug Fixes

- Every platform example in the skills and agents imports `@effect/platform-node` by subpath. `effect-v4-idioms` states the rule: import `@effect/platform-node` and `@effect/platform-bun` by subpath, never from the root, which re-exports `NodeRedis` and so needs its required `redis` peer installed.
- The bundler reference in `effected-packages` described `effected.toml` discovery as "later wins". It now gives the rule the config loader follows: the first file found in each tier is the only one read, then the package tier merges over the root. [#1318][#1318]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.49.1

### Documentation

- The upgrade ledger records the `bundle.json` and `[package.bundle]` rename, the `@effected/npm` packument reads that answer `Option`, and the `PackedInstall` `NODE_OPTIONS` fix, with adopt entries for `@effected/manifest`, `[package.build.manifest] set`, the `effected-built` condition, the runtime-subdirectory override, `PendingChangesets.readSettled`, `@effected/plugin/env` and the action tsconfig preset
- Ledger entry 0001 replaces its stale `dist/dev` and transform guidance, repoints the env reference and the action tsconfig, and warns about a leftover `tsdown` override and the dropped pre-test build
- The npm adopt entry names the transport gap and its recipe
- Two new traps: a leftover `tsdown` override, and `TS2883` after a dependency stops importing a package in its declarations
- The `effected-packages` skill adds `@effected/manifest`, and its npm, bundler, cli and plugin references and the release skill state the new shapes [#1310][#1310]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.49.0

### Features

- The `effected-renovate` upgrade ledger gains migration entries for this release's breaking and behavioural changes in `@effected/walker`, `@effected/markdown`, `@effected/glob` and `@effected/npm`
- The ledger also gains opt-in adoption entries for the new surfaces in `glob`, `walker`, `markdown`, `npm`, `workspaces`, `lockfiles`, `crypto`, `webhooks`, `github` and `files`, each offered to the user and never applied unasked
- The `effected-packages` skill and construct index now route to those new surfaces, including `Wildcard`, `PosixPath`, `@effected/markdown/stringify`, `Hash.digest`, `LockfileDiff`, `PnpmSettings` and `GitHubUserAuth`

#### Upgrade ledger

- Five new `effected-renovate` entries: the `@effected/glob` compile budget and kept-whole numeric ranges, the `@effected/lockfiles` glob peer and npm workspace reading, the `@effected/crypto` `SigV4EncodingError`, the `@effected/npm` key-variable rule and exported npmrc parser, and walks under `matchBase` reaching every match. Seven existing entries now describe the shapes this release ships, including `@effected/changesets` planning fixed, linked and pre releases and `effected action init`.

#### Skills and references

- `effect-v4-idioms` says core `HttpClient` already aborts its fetch on interruption, and when to use the `Effect.tryPromise` signal instead
- The action skills, the action engineer agent and the GitHub Action canon name `effected action init` and the `effected.toml` `[action]` tables
- Package references and the construct index cover every new export, with intent keywords for each value export [#1295][#1295]

### Bug Fixes

- `effected-renovate` now verifies the resolved Effect version with `pnpm why effect --depth 0`. The previous `node -p` check failed with `Cannot find module` after a good install, from a root that does not declare `effect`
- A new ledger entry corrects the schemastore migration: declare `@effected/plugin` in the manifest of the package that holds `schemastore.config.*`, not only at the root, or Biome's `noUndeclaredDependencies` reports it. Both traps are also listed in the skill's traps reference [#1250][#1250]

### Documentation

- The plugin's skills teach the single-target `effected package build` and `effected action build`, and the upgrade ledger gains three entries for moving a consumer off `@savvy-web/bundler` [#1249][#1249]

### Maintenance

- Closes the `effected-renovate` upgrade-ledger round released in 0.48.0, so the shipped ledger starts empty from that release
- A repository older than the new baseline still gets every entry it crossed, fetched from the 0.48.0 release tag [#1249][#1249]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.48.0

### Features

- The consumer upgrade ledger gains entries for this sweep: `AtomicDirectory` moved to `@effected/files`, `ManagedSection` requiring `Path`, `@effected/cli-kit` dropping its `@effected/config-file` peer, the `CliUi.prompt` `otherwise` overloads, adopting the new helpers, and writes needing directory permission (#1176, #1185, #1203).
- The `effected-packages` skill and construct index cover `@effected/files`, `EditDistance`, `CliExit.report`, `McpToolkit.provideLifetime` and the `promiseInExclusive` boundary rule.
- Skills teach `effected schema` for building, checking and validating SchemaStore schemas.

### Documentation

- The observability skill (#1215) now covers the OTLP gate, export intervals and endpoint URLs.
- The package reference skills for `env`, `github`, `github-actions`, `glob`, `jsonc`, `markdown`, `memfs`, `npm`, `package-json`, `semver` and `store`, plus the Actions and GitHub API skills, follow the package changes in this release. [#1239][#1239]
- The `effect-v4-cli`, `effect-v4-mcp`, `effect-v4-schema`, `effect-v4-services-layers` and `effect-v4-testing` skills are corrected to match the sweep's behaviour (#1089). [#1237][#1237]

### Maintenance

- The consumer upgrade ledger is reset for the new round. [#1233][#1233]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.47.0

### Features

- The `effected-packages` skill routes to the `effected` tool: rows and references for `@effected/plugin`, `@effected/cli`, `@effected/mcp` and `@effected/engine`, with the package count at 47. The skill recommends installing only `@effected/plugin`, as a root devDependency through `catalog:effected`.
- The construct index covers the four tool packages. [#1229][#1229]

#### `/effected-renovate`

- A new user-invoked skill that moves a repository onto a new `@effected` release. It bumps the catalog plugin and the other config dependencies, regenerates the lockfile, checks that one `effect` resolves, then builds, tests and aligns the remaining dependencies.

- **The upgrade ledger.** Each release now ships one entry per change a consumer must act on: a break, a behaviour change, a security fix, a tooling change or a surface worth adopting. `applicable.mjs` compares the pre-upgrade lockfile with the new one, lists only the entries the upgrade crossed, and shows the files where each one meets your code. A repository several releases behind gets the earlier rounds too, fetched from the plugin's release tags.

- **The first round** covers the move to Effect 4.1.1 and 4.1.2, the carrier-library rename and the matching kit releases, in 53 entries.

- **Renames count as the same package.** A repository that still resolves a renamed package under its old name crosses the new name's thresholds from its old version, so a repository on `@effected/pnpm-plugin-effect` still sees the entries keyed on `@effected/pnpm-plugin-effected`.

- **Renamed config dependencies** declared in the ledger are applied by `bump-config-deps.mjs`, for example `@effected/pnpm-plugin-effect` to `@effected/pnpm-plugin-effected`.

- The session briefing lists the new skill.

- The effected agent plugin launches the `effected-mcp` server.

- The upgrade ledger records the carrier rename (`@effected/cli`, `@effected/mcp` and `@effected/engine` became `@effected/cli-kit`, `@effected/mcp-kit` and `@effected/kit`) and how to install the effected tool through `@effected/plugin`. [#1229][#1229]

### Documentation

- The `effected-packages` references for `@effected/pnpm-plugin-effected` and `@effected/workspaces` describe the plugin's single declared `effected` catalog and the `:peers` twin its hook hides. [#1229][#1229]
- Four new `effected-renovate` ledger entries for Effect 4.1.2: refs compare by their contents again, `McpServer` JSON-encodes declared tool failures, core fixes that change a tested result, and SQL transaction spans plus idle OTLP exporters.
- `effect-v4-idioms` now says `Ref` and `MutableRef` compare by their current contents, and `effect-v4-module-index` lists core's `Jsonc` and `Json5` parsers.
- The `pnpm-plugin-effected` README and the `effected-packages` skill describe the Effect catalog range without naming a patch release, so they no longer go stale on each Effect patch. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | config | updated | 4.1.1 | 4.1.2 |

- The `effected` catalog moves the Effect family to 4.1.2, and the derived graph-wide pins follow it.

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]
- The tracking package is renamed from `@effected/ai-plugin` to `@effected/ai-plugins`, so plugin release tags now read `@effected/ai-plugins@<version>`. [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.46.0

### Features

- Skills and references now teach Effect 4.1 and the matching kit shapes: `Digest` in place of `Crypto`, `McpStdio` `registrations`, inherited-flag help, `Redacted` spawn arguments and core's derived `glob`.
- New `pnpm-plugin-effected` package reference replaces the `pnpm-plugin-effect` one, covering the single `effected` catalog. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.45.0

### Features

- The `@effected/git` skill reference and construct index now cover `Git.diffFile`, its `allowMissing` and `ignoreRepositoryEnv` options and `FileNotFoundError`. [#1161][#1161]
- The `@effected/env` skill reference and construct index now cover `ShellExports.quote` options (`dialect: "posix"`, `always`), `ShellExports.quoteResult` and `ShellQuoteError`. [#1160][#1160]
- The `@effected/walker` skill reference and construct index now cover `relativeWithin` and `relativeWithinSync`, the physical base-relative placement of an absolute path that may not exist yet. [#1162][#1162]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1160]: https://github.com/spencerbeggs/effected/pull/1160

[#1161]: https://github.com/spencerbeggs/effected/pull/1161

[#1162]: https://github.com/spencerbeggs/effected/pull/1162

## 0.44.0

### Features

- Skills and package references cover the backlog-drain APIs: `@effected/source`, `ErrorText`, `CliFormat` and `CliTest.spawn`, `Walker` marker and sync forms, `PackageExports`, `NpmConfig`, `LspUri`, `Run.bytes`, `ConfigMerge.deep`, `HttpRedaction` and `SourceBoundary`'s `forbidImportedNames`.

### Documentation

- New warnings: `baseUrl` sends the token to any host, and a `doesNotThrow` label is read as a matcher. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.43.2

### Maintenance

- Updated the skills and regenerated the construct index for the kit-ports API changes in env, git, app, cli, commands, engine, mcp, walker, glob, xdg and memfs, and rebuilt the Claude and Copilot plugin builds. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.43.1

### Maintenance

- Regenerated the construct index with rows for the new synchronous facades in `@effected/commands` and `@effected/workspaces`, and rebuilt the plugin builds under pluginfinity 0.3.8. [#1101][#1101]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.43.0

### Documentation

- `effected-packages` references and the construct index cover the wave's API changes: Option lookups in markdown and schemastore, Result twins in the format packages and package-json, npm workload credentials and the publish auth path, nested `ActionLogger` groups, decorated config-file codecs, the semver range edges, the xdg relative-value rules and the `Git.status` untracked-files default.
- `effect-v4-idioms`, `effect-v4-source-lookup`, `effect-v4-module-index` and `running-commands-and-tools` no longer claim `Effect.cached` caches an interrupt, and teach an exit-keyed `Effect.cachedWithTTL` for success-only memoization.
- `effect-v4-house-style` corrects the class/interface merge rule: only a type alias blocks the class form.
- `effect-v4-module-index` and `effected-packages` route semver and xdg between the kit and core.
- `effect-v4-source-lookup` explains that published Effect source is reflowed and carries extra TSDoc, and looks anchors up by symbol through the skill-anchors manifest.
- Every source citation in the skills is now checked by symbol, and the wrong citations found are corrected. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.42.0

### Documentation

- `effected-packages` indexes `@effected/crypto`, `@effected/webhooks` and `@effected/oidc`, each with its own reference, and updates the `sbom`, `github` and `github-actions` references for the moved identity-token contract and the shared OIDC claims.
- `effect-v4-observability` teaches core's Otlp layers, `Tracer.externalSpan` and `TracerPropagationEnabled`. [#1051][#1051]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051

## 0.41.0

### Documentation

- Skills cite the Effect 4.0.6 source: re-derived line anchors, and stale citations outside the anchor manifest relocated or corrected.
- `effect-v4-idioms` explains that a defect beside a typed failure turns the failure into a defect, so typed recovery does not run.
- `effect-v4-services-layers` explains that composed layers are memoized by identity, so a `Layer.fresh` dependency inside a shared composed layer is shared with it.
- `effect-v4-cli` covers `Command.validate` for rules across flags, `Flag.withNegation` / `Flag.withoutNegation`, and which colour rule core's built-in help follows.
- `effect-v4-module-index` lists `Bytes`, `SemVer`, `SemVerRange`, `TextDiff`, the `Tar`/`Zip`/`Xml`/`JsonArray` codecs, `UserDirectories`, `McpClient`, `EventRow` and `TerminalCapabilities`.
- `effect-v4-schema` states that a duplicate `toTaggedUnion` discriminant is caught at runtime only, and shows `Cause` JSON with `reasons`. [#1039][#1039]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.40.0

### Documentation

- The `TestClock` reference no longer says that a nested `TestClock.layer()` reads virtual time from `withLive`. A nested clock resolves the real clock behind the outer one, and `TestClock.layer()` also provides its own `Scheduler`.
- The schema reference now says that `Schema.toTaggedUnion` rejects duplicate discriminants at compile time. It also still throws at runtime when member types are widened.
- The jsonl reference now describes `FileSystem.watch`'s `onReady` callback when it explains the `JournalWatcher` seam.
- Corrects stale `FileSystem.ts` line citations in the module index, and re-derives skill source anchors against the new vendored tree. [#1019][#1019]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.39.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.38.0

### Documentation

- The vendored-source pin and SessionStart briefing move to effect 4.0.3, and the skill anchors are re-derived.
- The `effect-v4-module-index` Crypto row covers the `randomUUIDv4`/`randomUUIDv7` call form, ULID and `TestCrypto.layer`.
- The CLI skill and the `effected-packages` env reference no longer tell bins to pass `process.stderr.isTTY`. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.37.0

### Documentation

- The `effected-packages` github reference and the `github-app-tokens` skill now cover the widened `CheckRunRef`, `CheckRun.updateRef`, `completeRef` and `list`, the new `AuthenticatedApp` service, and `GitHubApp.botUser`.
- The construct index lists the new `@effected/github` exports. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.36.0

### Documentation

- The `effected-packages` skill gains a reference for `@effected/jwt` and lists the package in its index.
- The `github-api`, `github-app-tokens`, `actions-reporting` and `testing-actions` skills describe the new App-auth surface, OIDC verification, check-run options and the shared error classifier.
- The construct index gains the `@effected/jwt` entries and the new `@effected/github` entries, in both the Claude Code and Copilot builds. [#984][#984]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#984]: https://github.com/spencerbeggs/effected/pull/984

## 0.35.0

### Documentation

- The `effect-v4-cli` skill's live-view and testing references teach `LiveHandle.printAbove`, which prints a forwarded line above a mounted frame and reports whether it did, and the `CliUiTestLive` test seams `write`, `stdoutWritten` and `stderrWritten` for reproducing and asserting a torn frame.
- The `building-schemastore-schemas` skill now teaches a scoped Biome `json.formatter.expand: "always"` override, so a freshly built schema is lint-clean under CI, and records that the CLI writes every array element and object member on its own line. [#981][#981]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#981]: https://github.com/spencerbeggs/effected/pull/981

## 0.34.0

### Documentation

- The `effected-packages` skill gains a reference for `@effected/images`, covering image facts from bytes and the generated-image cache, and lists the package in its index.
- The construct index gains the `@effected/images` entries, in both the Claude Code and Copilot builds. [#977][#977]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#977]: https://github.com/spencerbeggs/effected/pull/977

## 0.33.0

### Documentation

- The `effected-packages` skill's `@effected/jsonl` reference documents the new `JournalWatcher` service and `NodeJournalWatcher.layer` from `@effected/jsonl/node`, and the updated provide pattern for journal layers.
- The construct index entries for `@effected/jsonl` are regenerated to match, in both the Claude Code and Copilot builds. [#971][#971]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#971]: https://github.com/spencerbeggs/effected/pull/971

## 0.32.0

### Documentation

- The `effect-v4-cli` skill's live-view reference no longer lists `drainPerformance` among the `CliUi.live` options, which `@effected/cli` 0.15.0 removes. [#960][#960]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#960]: https://github.com/spencerbeggs/effected/pull/960

## 0.31.0

### Features

- The session-start briefing runs on the pluginfinity 0.3.0 hook library as one script for both hosts. Copilot now receives the same briefing as Claude Code.

### Documentation

- The `effected-packages` skill's `@effected/jsonl` reference is rewritten for the redesigned journal API: the `Journal.Service` factory with a static `layer`, `position` on envelopes, `Slice` with `onInvalid`, and the per-operation error types.
- The construct index entries for `@effected/jsonl` are regenerated to match, in both the Claude Code and Copilot builds. [#951][#951]
- Skills are updated for Effect 4.0.2: stability tags are corrected, platform modules are marked unstable, and `Effect.retry` no longer retries defect or interrupt causes.
- The schema skill covers `.tag` on `Schema.TaggedUnion`, about 200 source citations are remapped, the module-index Encoding rows are fixed, and a Version row is added.
- The `effect-v4-cli` and `effected-packages` skills reflect Ink 8 and the U+2800 neutralizer marker, and the SPDX reference reflects the refreshed license counts.

### Maintenance

- `pluginfinity` is bumped to 0.3.0. [#959][#959]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#951]: https://github.com/spencerbeggs/effected/pull/951

[#959]: https://github.com/spencerbeggs/effected/pull/959

## 0.30.0

### Documentation

- The `effected-packages` skill gains a reference for `@effected/lsp` (frame codec and boot probe), and its `engine`, `mcp`, `store` and `workspaces` references cover the new surfaces: `ProcessGuard` in `@effected/engine/guard`, `McpHarness.stop` and the draining `close`, `McpProcess.stderrUntil`, `RunBinOptions.stdin`, and `PackedInstall.preflight` / `gate`.
- The `effect-v4-mcp` skill covers the stop/drain semantics of the test harness, the crash guard, stderr waits, and that structured data on a refusal is unreachable.
- The `effect-v4-cli` skill covers the `isCancelled` and `isNotInteractive` failure flags and `env.formatter` for `helpOnUsageError`.
- The `design-patterns` skill carries the packed-install preflight and CI-gate recipe for carrier verification.
- The store references no longer prescribe a first-open warm-up workaround, and the `effect-reviewer` and `effect-developer` agents are updated to match. [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.29.1

### Documentation

- The `effect-v4-services-layers` skill now covers pinning a key over a generic shape such as `ConfigFileShape<A>`. It shows how to intersect the plain `Context.Key<I, Shape<A>>` back in, so that `A` is still inferred from the key. [#935][#935]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#935]: https://github.com/spencerbeggs/effected/pull/935

## 0.29.0

### Documentation

- The `effect-v4-cli`, `effected-packages`, `building-schemastore-schemas` and `effect-v4-testing` skills now cover the new `@effected/cli` surface: `CliUi.map`, `CliUi.lazyView` and `LiveOptions.final`, masked `TextInput`, the span-trail modes, the `CliUiTest` transcripts and serializer, and the new `@effected/schemastore-cli` failure report
- The `effect-v4-cli` skill now covers six adoption traps: where `CliUiTest.session` goes relative to `CliEnv.layerTest`, `Select` drawing `detail` only for the highlighted choice, the session's 80-column default and row truncation, `CliUi.prompt` keeping `NotInteractive` without `otherwise`, `Doc.print` writing one `Console.log`, and top-level `Doc` blocks printing with no blank line
- The `effect-reviewer`, `effect-developer` and `action-engineer` agents are updated to match [#933][#933]
- The `effected-packages` references for `app`, `store` and `config-file` cover `App.layerDirs`, the keyed `layerAs` and `layerSqliteAs` layers, `location`, Migrator ledger adoption and mirroring, and the wider-key caveat on `ConfigFile.layer`.
- The `effect-v4-services-layers` skill states the verified memoisation rule (a layer builds once per provided graph and a nested `Effect.provide` reuses the enclosing build, while sequential or sibling provides build again) and the key-pin edge case where a key parameter accepts wider service shapes.
- The `effect-reviewer` and `effect-developer` agents check a project's database wiring: one shared layer binding per database, `App.layerDirs` at a CLI edge, a distinct `layerAs` filename, per-connection pragmas in `client` / `onConnect` rather than migrations, and retrying only a warm-up open on `SQLITE_BUSY`.
- The `effect-v4-testing` memfs reference reflects the `FileSystem` requirement on the app database layers. [#933][#933]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#933]: https://github.com/spencerbeggs/effected/pull/933

## 0.28.0

### Features

#### One plugin for Claude Code and GitHub Copilot

- The effected plugin is now built from a single source for both hosts, so the Claude Code and Copilot plugins carry the same skills, agents and session briefing at the same version. The Copilot plugin moves onto the shared version line with this release.

- The Copilot plugin now carries every skill reference the Claude Code plugin does, including the installer integrity options that had fallen out of its `actions-cache-and-artifacts` reference

- Copilot agents list only tools Copilot provides: `read`, `edit`, `search`, `todo`, `execute` and `web`

- Four skills whose combined trigger text exceeded Copilot's 1024-character limit now ship a shorter Copilot description that fits within it

- The Copilot session briefing finds the project root from the session's working directory, since Copilot exposes no project-root variable

### Bug Fixes

- The `effect-v4-testing` and `effected-packages` skills now parse correctly: unquoted `when_to_use` text containing a colon followed by a space, or a `#`, had been invalid or cut short [#929][#929]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#929]: https://github.com/spencerbeggs/effected/pull/929
