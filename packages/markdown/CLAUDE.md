# CLAUDE.md — @effected/markdown

CommonMark 0.31.2 + GFM as pure Effect schemas: parse into mdast-shaped nodes
with byte offsets, compute offset-splice edits, format, modify by node, project
to and from plain mdast, walk as a `Stream`, read and write frontmatter
through free-standing codecs, and lint with markdownlint's rules (see Lint
below). It does no IO outside `MarkdownlintConfigFile` and has two runtime deps (the dependency-free `@effected/source`,
whose `LineIndex` positions every node and diagnostic, and `@effected/telemetry`, which depends only on `effect`),
optional kit peers only for the frontmatter codecs and `MarkdownlintConfigFile`.

Durable knowledge about this package lives in the OKF bundle, not here. Load
the concept a task needs:

- `okf/modules/markdown.md` — Load when: touching anything in `src/` — the
  engine (two-phase commonmark.js port, dialect registries, the raw-carrier
  cycle firewall), the node shape and its deliberate deltas from
  commonmark.js/mdast, hardening (`MAX_NESTING_DEPTH`, the paren cap, the
  pathological suite), navigation and section finders, the edit/format/modify
  layer, testing corpora and the differential oracle, or the build.
- The package has the module shape (`okf/conventions/module-shape.md`):
  `src/index.ts` is `export * as X` lines only, one per module, and each module
  is also a subpath. `__test__/surface.test.ts` pins every module's exports and
  every class identifier. A part `src/internal/` builds is declared there
  (`node.ts`, `markdownDiagnostic.ts`, `parsePass.ts`) and its public module
  re-exports it by name.
- `src/MarkdownStringify.ts` and `src/MarkdownNode.ts` are the parser-free
  import: neither may reach a parser module. `stringify-module.test.ts`, the
  built-package test and a bundle budget hold it.
- `src/MarkdownOutline.ts` is a reading of the parsed tree (heading tree,
  content summaries, `shape`, `insertSectionResult`). It owns no section rule:
  boundaries come from `internal/sectionBounds.ts`, slugs from `headingSlugs`.
- `src/MarkdownFormat.ts` may leave no other block changed. `format` checks the
  lines beside each marker and never parses the document again; `modify` parses
  every candidate through `internal/blockFrame.ts`. `format.property.test.ts`
  holds both, so a new marker option or replacement spelling is added there too.
- `src/MarkdownProse.ts` reads the document as sentences that map back to the
  source. The splitting rules are `internal/sentences.ts`. The mapping is
  `internal/textSources.ts`, filled by the inline pass: a pass that rewrites
  text nodes must keep one node per source piece, or the mapping is lost.
- `okf/conventions/markdown-canonical-form-is-a-published-commitment.md` —
  Load when: changing anything `Markdown.stringify` emits; a canonical row that
  moves is a breaking change and three copies of the table move together.
  `Text.escapeStyle: "literal"` is the one escaping opt-out (block-structure
  escapes kept) and the one fidelity field `Mdast.decode` admits.
- `okf/decisions/markdown-dialects-closed-set.md`,
  `okf/decisions/markdown-editing-is-offset-splice.md` — Load when: tempted to
  add a public extension API or a lossless CST; both were decided against.
- `okf/interfaces/markdown-frontmatter.md`,
  `okf/gotchas/markdown-frontmatter-write-loses-untracked-data.md`,
  `okf/limitations/markdown-modify-refuses-frontmatter.md` — Load when: working
  on a frontmatter codec, the capture toggle and `hasFrontmatterBlock`, the
  `$schema` resolver grammar, `FrontmatterSource.split`/`join`, or the optional
  `yaml`/`toml`/`jsonc` peers.
- `okf/interfaces/markdown-mdx.md`,
  `okf/decisions/markdown-mdx-escape-presence-keyed.md` — Load when: touching
  an MDX node class, the unions it widens, or how the stringifier serializes it.
- `okf/gotchas/languageless-code-node-indents.md` — Load when: a synthesized
  `Code` node serializes indented and someone calls that a bug.
- `okf/gotchas/markdown-red-tripwire-may-mean-a-limitation-moved.md` — Load
  when: a `KNOWN LIMITATION`, `divergence tripwires`, oracle-defect or
  dialect-matrix test goes red after an engine change.
- `okf/conventions/format-package-convention.md`,
  `okf/conventions/sync-primitive-policy.md` — Load when: changing the
  edit/range/diagnostic parity surface or a `Result`/`Effect` twin.

## Scope

Markdown→HTML and HTML→markdown are permanently out of scope as product
features; `__test__/e2e/support/htmlWriter.ts` is test-harness machinery — do
not promote it to `src/`. Never add a public extension API: a dialect is a
registry composition and a future one lands as construct modules only.

## Lint

Each lint module is a namespace, so a module's own class is written twice. A
`LintRule.LintRule` (markdownlint metadata plus a synchronous `check` over a
`LintContext.LintContext`) is defined once and run by two hosts: `MarkdownLint`, a pure
programmatic linter, and `MarkdownlintAdapter`, which turns it into a
markdownlint custom rule. `LintConfig` and `InlineDirectives` resolve
markdownlint's configuration and inline comments, `LintRules` lists all 53 ported
built-in rules, and `MarkdownlintConfigFile` reads config files through core
`FileSystem` and `Path`, required in `R`. Shared parts live in
`src/internal/lint/`, one file per rule in `src/internal/rules/`. The rule and
finding classes are declared in `src/internal/lint/rule.ts` and `diagnostic.ts`,
because the rule files and the host construct them; `LintRule` and
`LintDiagnostic` re-export them.

- `okf/modules/markdown.md`, its lint sections — Load when: changing the lint
  surface, the mapping, the adapter's numbering, a rule port, the config
  reader, a recorded divergence, what `fixReport` withholds or the lint corpus.
- `okf/decisions/markdown-lint-in-markdown.md` — Load when: asking why the lint
  is in this package, or tempted to import markdownlint or read micromark
  tokens.
- `okf/decisions/markdown-lint-targets-markdownlint.md` — Load when: asked to
  read `.markdownlint-cli2.*` files or model cli2 `overrides` or `customRules`.

Rules that are load-bearing:

- **Never import `markdownlint`, in `src/` or as a dependency or peer.** The
  adapter's local types are a structural subset of markdownlint's
  `lib/markdownlint.d.mts`. Keep them mutable where markdownlint's are (`names`,
  `tags`, `range` are `Array`s) or the adapted object stops being assignable to
  markdownlint's `Rule`.
- **Every position goes through `PositionMapping`.** Both hosts build contexts
  in `src/internal/lint/host.ts`; never compute a line number anywhere else, or
  the hosts can disagree.
- **Diagnostic line numbers count the whole source.** Only
  `MarkdownlintAdapter`'s `forward` converts to markdownlint's numbering.
- **`LintRule.LintRule.make` validates to markdownlint's custom-rule validation.** A
  metadata rule markdownlint would refuse must throw at `make`.
- **Both hosts report a parse refusal as one finding per rule.** Neither throws
  on input.
- **Only `LintRules` reaches a rule, and only `MarkdownlintConfigFile` reaches
  the config reader or a format engine.** `lint/rules-metadata.test.ts` walks
  the source import graph of the other lint modules, and `lint/subpaths.test.ts`
  reads the built declarations of these two.
- **`applyFixes` is markdownlint's own policy, losses included; `fixReport` is
  the checked path.** Never put a guard in `applyFixes`: the differential
  harness holds it to markdownlint's text. The content invariant and its search
  live in `src/internal/lint/content.ts`; `@effected/yaml` holds a copy of the
  search, so change both.
- **A rule port matches markdownlint finding for finding.** Every rule test runs
  the differential harness (`__test__/lint/helpers/differential.ts`) over the
  vendored corpus and asserts its exact divergence list; a divergence is fixed,
  or pinned there and recorded by name in the module concept, never silent.

Lint tests, all under `__test__/lint/`:

- `rules/` also holds five changeset rules (CSH001–CSH005, savvy-web's house
  style, which savvy-web owns) as test-only copies: an engine-fidelity corpus,
  never public API.
- `fixtures/changesets/golden.json` is captured: regenerate it only with
  `capture/` per its `README.md`, and never edit a diagnostic by hand.
  `@effected/changesets`' tests read it too.
- `fixtures/markdownlint/` is copied from `.repos/markdownlint` by
  `scripts/capture-markdownlint-corpus.mjs`; never edit a fixture by hand.
- **The corpus runs as a fixed sample on pull requests and in full for a
  release.** Every file that imports the harness is named `.parity.test.ts`, and
  exact corpus counts go through `Corpus.pin`. Never edit the sample by hand:
  `pnpm --filter @effected/markdown run corpus:sample --write` rewrites it. Run
  the whole corpus with `pnpm test:full --project @effected/markdown`.
- `inputs.hostile.test.ts` holds each once-superlinear input to linear growth:
  `pnpm test:hostile --project @effected/markdown`.
- Only test code imports markdownlint, all of it through
  `helpers/markdownlint-oracle.ts`: an exact-pinned devDependency at the version
  of `.repos/markdownlint` and of the workspace root's markdownlint-cli2, through
  a variable specifier so no `src/` type resolves against its declarations.

## Working here

```bash
pnpm vitest run packages/markdown/__test__   # this package's tests
pnpm build --filter @effected/markdown
```

- Tests use `@effect/vitest` and `assert.*` — **never `expect`** — and live in
  `__test__/` (conformance in `__test__/e2e/`), never in `src/`. Assert
  `position` with `deepStrictEqual`, never `strictEqual`: `make` re-constructs
  nested values.
- `src/internal/` throws raw carriers and **never imports a public module**,
  with two exceptions: `internal/replacement.ts` imports the parser-free
  `MarkdownStringify`, and `internal/lint/` and `internal/rules/` import public
  modules. Nothing outside the lint imports those two folders. That house rule is what holds error-level
  `noImportCycles`; never add an import of a module that reaches back.
- `src/internal/entityMap.ts` is generated by
  `__test__/tools/generate-entities.ts` from the WHATWG entity document —
  hand-run, never in CI; never edit it by hand, and accept a regeneration only
  on entry-for-entry data equality with the old map.
- The `commonmark` oracle is an exact-pinned devDependency imported only by
  `__test__/oracle.property.test.ts` — never a runtime dep, never elsewhere.
- `YamlFrontmatter`, `TomlFrontmatter`, `JsonFrontmatter` and
  `MarkdownlintConfigFile` are subpath-only
  modules, never listed in `src/index.ts`: each needs an optional peer, and a
  root re-export makes
  `import "@effected/markdown"` fail wherever that peer is missing.
  `__test__/subpaths.test.ts` walks the built graph to hold the rule, and
  `__test__/integration/built-package.int.test.ts` imports the build in a
  consumer without the peers.
  Each codec's `decodeResult`/`encodeResult` (module-local consts over the
  engine's `parseResult`/`stringifyResult`) are the primitives; `decode` and
  `encode` are `Effect.fn` spans over `Effect.fromResult` of them. Never call
  the engine's `Effect` form from a codec again.
- The package has no `effected.toml`: the bundler's default suppresses
  `ae-forgotten-export` / `_base` for inline class-factory heritage symbols.
  **Never widen it.** The codecs name `MarkdownFrontmatter.Codec` through a
  type-only import, and per-module declarations, the kit default,
  declare it once. `package.json` stays `"private": true` — the bundler
  emits the publishable manifest.
