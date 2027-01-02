# CLAUDE.md — @effected/github

Typed GitHub REST and GraphQL over the package's own transport and the
application's `HttpClient`, typed by `@octokit/types` (types only), with App
auth, one resource service per GitHub noun, the configuration-write half, and
GitHub's issue-reference grammar as pure functions.
It owns GitHub's transport and semantics so nothing
downstream has to, and no `@octokit/*` package runs.

Durable knowledge lives in the bundle, not here. Start at
`okf/modules/github.md` and load the child a task needs:

- `okf/modules/github.md` — Load when: starting any work here. The dependency
  table, why `@octokit/rest` / `@octokit/auth-app` are absent and
  the sealed-box primitives are confined, the measured bundle-reachability invariant,
  module topology, the per-call `Repo` coordinate, Actions decoupling, the
  test harnesses and the fixture client's contract.
- `okf/interfaces/github-rest-client.md` — Load when: adding or changing a
  REST call, the route table, `requestDecoded`, `RepositoryPatch`, resource
  id narrowing, or pagination.
- `okf/interfaces/github-errors-and-retry.md` — Load when: touching the
  error taxonomy, classification or the retry policy.
- `okf/interfaces/github-app-auth.md` — Load when: working on GitHub App
  auth, the token lifecycle, bot identity and signoff, or the
  Actions-runtime seam.
- `okf/interfaces/github-resources.md` — Load when: changing a resource
  service, an upsert, a projection, a normalising write, the
  configuration-write six or the check-run bracket.
- `okf/interfaces/github-graphql.md` — Load when: adding a typed GraphQL
  document or changing response decoding.
- `okf/gotchas/branch-reset-closes-pull-request.md` — Load when: composing
  `GitBranch.upsert` with `GitCommit.commitFiles`.
- `okf/gotchas/repaired-fixtures-go-green-on-impossible-state.md` — Load
  when: a source change moves a call to a new route and the fixture suites
  die with `no fixture for`.
- `okf/decisions/github-owns-its-rest-transport.md` — Load when: adding a
  dependency, or touching `src/internal/endpoint.ts`, `transport.ts` or the
  generated `paginatingRoutes.ts`.
- `okf/modules/github.md`, "Issue references", and
  `okf/decisions/issue-references-in-github.md` — Load when: changing the
  issue-reference grammar in `src/IssueReferences.ts`, adding a keyword set, or
  ruling on a disagreement with a downstream hand-rolled copy.

## The issue-reference grammar

`src/IssueReferences.ts` is strings in, values out: no service, no layer. It
reads three dialects, and they stay apart because their producers differ: prose
for GitHub's scanner, a generated region for humans.

- **Inline-in-prose**, `harvest` and `harvestLists`:
  whitespace mandatory, **no colon**, offsets on each hit. Accepting the colon
  here harvests references GitHub will not link.
- **Bare-line**, `parseBareLine`: the whole trimmed line, colon
  optional, no offsets.
- **List**, `parseReferenceList` and its closing-only view `parseClosingList`:
  one whole line naming several issues.

Rules that hold it:

- It imports nothing but `effect`, and no other module of `src/` but the index
  imports it. `__test__/reachability.test.ts` pins both.
- **`#` is mandatory in every dialect**, and duplicates are preserved.
- `closingKeywords` is GitHub's nine. `referenceKeywords` is a separate,
  non-closing set: never merge them. Every keyword table derives from the two
  constants, and `keywordFamily` is a total `Record`, never a `startsWith`.
- **The unsafe-integer asymmetry is deliberate.** Past
  `Number.MAX_SAFE_INTEGER` prose skips the one match, and a list, whole-line or
  inline, is rejected entirely.
- **Whitespace inside a list is `[ \t]` only**, so a list cannot cross a
  newline. The gap between an inline keyword and its first item takes any
  whitespace. The `and` separator is lowercase-only.
- The inline and bare-line dialects are one regular expression each, built from
  `closingKeywords`. **The list functions use none**: one left-to-right scan,
  linear by construction. No dialect truncates its input; do not add a length
  cap.
- `collectReferenceLists` tries the whole line first and harvests inline only
  when that fails. The other order counts a colon-less trailer line twice.
- Out of scope: cross-repo and full-URL references, and an issue's state.

## Spellings that stay

The class and function names were shortened; these strings were not, and
`__test__/surface.test.ts` pins them: the identifiers `GitHubValidationEntry`
and `GraphQLErrorEntry`, the span `effected.github.RepoRef.parse`, and the
`GraphQLDocument "<name>" may not set` refusal. An error factory that
`internal/` calls is declared beside its class in `internal/githubError.ts` or
`internal/graphqlError.ts`, and its public module re-exports it by name.

A converted service module is reached as `<Module>.<Module>`, with `Shape`,
`layer`, `makeTest` and `layerTest` beside the empty class
(`InstallationTokenStore` has `layerMemory` and no `layer`). Its
`"<Module>.makeTest"` defect text and `"<Module>.<method>"` operation text are
strings, not paths: leave them as they are.

The test clients `GitHubFixtures` and `TestArtifactServer` are in `src/testing/`
and published by `@effected/github/testing` alone. Nothing the root lists may
import them, and `src/testing.ts` holds `export * as` lines only.

## Operating rules

- `pnpm build --filter @effected/github`. The bundler's default config suppresses only the synthesized `_base` schema
  class warnings — never widen it.
- Tests: `@effect/vitest`, `it.effect`, `assert.*` — never `expect`; in
  `__test__/`, run root-relative with `--coverage.enabled=false` for a
  subset. Tests drive the real client through `fetchClient` in
  `__test__/fixtures.ts` (core's `FetchHttpClient.layer` over a scripted
  `fetch`): every live layer requires `HttpClient` and there is no `fetch`
  option; every service ships `makeTest` / `layerTest`.
- Read `__test__/reachability.test.ts` before adding any import between
  `src/` modules or any dependency: it pins the import graph the bundle's
  reachability table describes, that every `src/` module is listed in
  `src/index.ts`, that no module of the root reaches `src/testing/`, that only
  `GitHubApp` and `ActionsOidc` reach `@effected/jwt`, that
  `RepositorySecret` alone reaches the sealed-box primitives, and that no `src/` module imports an `@octokit/*` package at
  runtime.
- `@octokit/core`, `@octokit/endpoint` and `@octokit/plugin-paginate-rest`
  are `devDependencies`: `__test__/endpoint.test.ts` pins route expansion
  against `@octokit/endpoint` over every route literal in `src/`, and the
  paginate plugin is the oracle for the paginating-route map, which is
  generated from `@octokit/openapi-types`
  (`lib/scripts/generate-paginating-routes.ts`; re-run it, and
  `generate-rest-setting-keys.ts`, after bumping the types,
  `__test__/paginatingRoutes.test.ts` fails on drift). Never import them
  from `src/`.
- Keep `internal/crypto.ts` and the copied primitives beside it
  (`blake2b.ts`, `x25519.ts`, `xsalsa20poly1305.ts`, each with a provenance
  header) imported by `RepositorySecret` and nothing else; `tweetnacl`,
  `blakejs` and `libsodium-wrappers` are test oracles in `devDependencies`, never
  runtime imports; `crypto.libsodium.test.ts` is the authoritative cross-check.
- Wrap a `layer` factory (`(client) => make(client)`) in an arrow, whether it
  is a module constant or a static; classify status codes
  only through `internal/githubError.ts`'s shared `classify` (`GitHubError.fromResponse`) — the one exception is `GitHubUserAuth`, whose OAuth
  final/temporary-with-`remedy` contract is not `GitHubError`'s `kind` and
  whose token endpoint refuses with HTTP 200, so it classifies its own
  replies (`okf/modules/github.md`); narrow ids only through
  `internal/ids.ts`; paginate every list read.
