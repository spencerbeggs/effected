# CLAUDE.md — @effected/github

Typed GitHub REST and GraphQL over the package's own transport and the
application's `HttpClient`, typed by `@octokit/types` (types only), with App
auth, one resource service per GitHub noun, and the configuration-write half.
**Integrated tier** — it owns GitHub's transport and semantics so nothing
downstream has to, and no `@octokit/*` package runs.

Durable knowledge lives in the bundle, not here. Start at
`okf/modules/github.md` and load the child a task needs:

- `okf/modules/github.md` — Load when: starting any work here. Tier and
  dependency table, why `@octokit/rest` / `@octokit/auth-app` are absent and
  the sealed-box primitives are confined, the measured bundle-reachability invariant,
  module topology, the per-call `Repo` coordinate, Actions decoupling, the
  test harnesses and the fixture client's contract.
- `okf/interfaces/github-rest-client.md` — Load when: adding or changing a
  REST call, the route table, `requestDecoded`, `repositoryPatch`, resource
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
- `okf/decisions/github-owns-its-rest-transport.md` (superseding
  `github-owns-octokit-runtime.md`),
  `okf/decisions/github-compat-re-export-droppable.md` — Load when: adding a
  dependency, touching `src/internal/endpoint.ts`, `transport.ts` or the
  generated `paginatingRoutes.ts`, or touching the six-name
  `@effected/github-references` re-export in `src/index.ts`.
- `okf/modules/github-references.md` — Load when: the task is the
  issue-reference grammar itself; it lives in `packages/github-references`.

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
  reachability table describes, that every `src/` module is re-exported from
  `src/index.ts`, that `RepositorySecret` alone reaches the sealed-box
  primitives, and that no `src/` module imports an `@octokit/*` package at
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
- Wrap a `static readonly layer` factory in an arrow; classify status codes
  only through `GitHubError`'s shared `classify` (`fromResponse`) — the one exception is `GitHubUserAuth`, whose OAuth
  final/temporary-with-`remedy` contract is not `GitHubError`'s `kind` and
  whose token endpoint refuses with HTTP 200, so it classifies its own
  replies (`okf/modules/github.md`); narrow ids only through
  `internal/ids.ts`; paginate every list read.
