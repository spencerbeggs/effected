---
type: Interface
title: "@effected/github REST client"
description: The route-keyed REST client over octokit's generated types, its escape hatch, the package's own transport, and the pagination model.
status: stable
x-okfit-kind: api
resource: ../../packages/github/src/Rest.ts
tags: [bundle]
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T15:12:28Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:11:33.163Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-14T20:14:50Z
  - by: human:spencer
    at: 2027-01-02T16:26:42Z
x-okfit-integrity:
  generated:
    body: 7f287e63db3becd0
  verified:
    by: human:spencer
    at: 2027-01-02T16:26:42Z
    content: ebcfd865b9df08ae
    resources:
      '../../packages/github/src/Rest.ts': 43d92c2a88ad898e
---

# @effected/github REST client

The typed REST surface is how a request is spelled, typed and paginated: the
route vocabulary in `Rest.ts` over octokit's generated endpoint map, the
client that keys both parameters and response data off a route literal, the
decoding escape hatch for routes the generated map does not carry, and the
one pagination engine every list read runs through. It owns wire mechanics
only — which endpoints earn a domain method, and how their responses project
into kit values, is [the resource services](github-resources.md); how a
failed request is classified and retried is
[errors and resilience](github-errors-and-retry.md). Package-wide framing is
in [the `github` module](../modules/github.md).

## The route is the key

`client.request("GET /repos/{owner}/{repo}", { owner, repo })` types both the
parameters and the returned data from the route literal alone
(`packages/github/src/Rest.ts`). There is no operation string, no callback
and no type parameter to invent, and no cast — a typed route makes the
projection from response to domain model a checked mapping rather than a
cast, where an operation-string surface costs a cast at every projection.

Two narrowings against octokit's own surface are deliberate:

- **The parameter type intersects a two-field `RequestExtras` record, not
  octokit's own request parameters.** octokit's own type carries an index
  signature that would silently accept every typo. The two kept fields are
  `headers` (an asset content type, a pinned API version) and `mediaType`
  (raw content reads) — the ones evidence proves are needed. Everything else
  a caller might reach for is a real parameter and is already typed.
  `baseUrl` was a third field until it was found to aim the configured token
  at whatever host it named: it is now typed `never` on `Rest.Params` and on
  `requestDecoded`'s params, so passing one is a compile error. See
  [the token stays on the configured base](#the-token-stays-on-the-configured-base).
- **The element type of a paginating route is derived here**, because the
  paginator plugin's own helper — which handles the array-versus-`{
  total_count, items }` split — is not exported. This is what makes a
  paginated read return domain values rather than `unknown[]`.

There is no `operation: string` parameter: the route names the endpoint and
the span carries it.

### `RepositoryPatch` owns the cast consumers would write

`RepositoryPatch.RepositoryPatch` is octokit's generated parameter type, and octokit spells
an optional field as `has_issues?: boolean` — not `has_issues?: boolean |
undefined`. Under `exactOptionalPropertyTypes` (on in this repo's tsconfig
base), a `Partial<T>` assembled from a consumer's own settings schema does
not assign to it at all, so every consumer applying "only what the user
configured" would write the same `as`.

`RepositoryPatch.Draft` is a shape with every field optional and explicitly
`undefined`-able, and `RepositoryPatch.makeUnsafe(draft)` narrows it by dropping keys
whose value is `undefined` — `PATCH` reads an absent field as "leave it
alone," while an explicit `null` or `undefined` is a value. A key-by-key loop
still defeats TypeScript's correlation between two indexed accesses over a
union key, so this residual limitation is recorded rather than fixed: build
the draft as a literal where possible.

`makeUnsafe(draft, { extra })` is the typed escape hatch for a setting
GitHub accepts before octokit's generated types declare it (effected#1115).
`RepositoryPatch.Extra` is an open map minus every key the patch type
declares, so a known key in a literal `extra` is a compile error and has to
go in the draft, where its value is checked; only what octokit has not caught
up with travels unchecked. Because a value already typed `Record<string,
unknown>` assigns to that type anyway (an index signature does not meet an
optional property), the builder checks again at runtime and refuses a key in
the generated REST key list or in `graphqlOnlySettings`. The
result is still typed as the patch; `updateSettings` sends every key it
carries, and GitHub may ignore an extra silently, since the `PATCH` answers
200 for a field it does not recognise.

A refusal is a `RepositoryPatchError` with the `key`, a `kind` (`"reserved"`,
`"graphqlOnly"`, `"declared"`) and a `reason`. `makeUnsafe` throws it, a wiring
bug raised where it was written, and `makeResult` answers the same failure in a
`Result` for keys that come from data, such as a settings file.

For an open map, the matching switch is on the applicator:
`applySettings(settings, { unknownKeys: "send" })` forwards a key neither API
declares on the REST patch instead of ignoring it, and names it in
`AppliedSettings.unverified` (always a subset of `rest`) as well as `rest`.
A key the client's api-version removed is still ignored and GraphQL-only
keys still route to GraphQL, because those two facts are known rather than
merely undescribed; `__proto__` is never sent, since assigning it would set
the body's prototype rather than a field. `unverified` is a required field,
empty under the default `"ignore"`.

### Both write paths send the settings as the `data` body

The client takes a route's path parameters, body fields and transport
options in one flat object, an octokit convention its route expansion
(`src/internal/endpoint.ts`, a port of `@octokit/endpoint`) keeps, and the
expansion's `parse` splits it: `method`,
`baseUrl`, `url`, `headers`, `request` and `mediaType` are read as the
request itself, any key the URL template names (`owner`, `repo`) is consumed
as the path, and a `data` key replaces the whole body. (When octokit was the
runtime, `@octokit/request` also read `request.fetch` off the merged options,
which is why `request` stays reserved.) An open
settings map spread beside `owner` and `repo` could therefore send the
authenticated PATCH to another host with the token attached (the transport
adds it to every request), replace its body, or have an
`owner` / `repo` key silently overwritten while it was reported sent.

So `updateSettings` and `applySettings` send `{ owner, repo, data: body }`
(`patchParams` in `GitHubRepository.ts`): no key inside `data` is ever read
as an option, and confinement holds by construction. The reserved names
(`src/internal/requestOptions.ts`) are refused as
well, as defence in depth: `RepositoryPatch` refuses one in
the draft or the extra (`RepositoryPatch.ReservedKey`, typed `never` in
`RepositoryPatch.Extra`), and `applySettings` reports one in `ignored` under
either `unknownKeys` mode, so `rest` and `unverified` name only keys that went
into the body. The patch type omits `Rest.RequestExtras` (`headers`,
`mediaType`, `baseUrl`): in a body they would be fields, not the options they
are named after. A `GitHubFixtures.layer` records the PATCH's params as
`{ owner, repo, data }`.

### Every open map the kit sends is a `data` body or an allowlist

The settings writes are not the only open map. An audit of every call site
in `src/` that builds request params found two more, both now confined the
same way:

- **`DeploymentEnvironment.upsert(name, config)`** sends
  `{ owner, repo, environment_name, data: { ...config } }`. The config used
  to be spread into the flat params (first, so the coordinates won), which
  left `baseUrl`, `headers`, `request` and `data` live. A reserved name
  (`reservedBodyKey` with `ENVIRONMENT_PUT_ROUTE_PARAMS`: the request options,
  `owner`, `repo`, `environment_name`, `__proto__`) now dies with a
  `RangeError` before any request; a config naming a coordinate used to
  succeed with the key silently overridden. The fixture records
  `{ owner, repo, environment_name, data }`.
- **GraphQL variables.** `@octokit/graphql` merges a call's variables into
  its request options and lifts `baseUrl`, `headers`, `request`, `mediaType`
  and `operationName` out as the request (its `NON_VARIABLE_OPTIONS`), and
  rejects `query`, `method` and `url`. A variable named `baseUrl` sent the
  authenticated call, token attached, to that host. The transport
  (`internal/transport.ts`) therefore sends `POST /graphql` with
  `data: { query, variables }`, rewriting a GHES `/api/v3` base to
  `/api/graphql` as `@octokit/graphql` did, and hands an answer's `errors`
  with its headers to `errorFromThrowable`, which classifies
  them as it did through octokit. No variable name is refused: GraphQL
  variable names are the document's own namespace, and inside `data` none is
  ever read as an option.

The rest are closed: typed literals of route parameters, conditional spreads
of typed fields, or a fixed allowlist (`CodeScanning`'s `SETUP_KEYS`,
`Ruleset`'s six payload fields); open values (`WorkflowDispatch` `inputs`,
ruleset `rules`, check-run `output`) sit one level down, where nothing is
read as an option. `client.request` itself is the raw surface: its params are the
caller's own, and `Rest.RequestExtras` deliberately lets a call set
`headers` and `mediaType`, so a caller must never spread an untrusted map
into it. The options that would move the request are refused there at
runtime, as the next section describes.

### The token stays on the configured base

A client's token goes to the host it was configured with and nowhere else.
Route expansion sends a request wherever its options point: a `baseUrl` or `url`
parameter, an absolute-URL route (`"POST https://host/path"`, sent as
written), a `{+x}` template expanding to one, or, during pagination, the
absolute `next` URL of the response's `Link` header (and, for a comparison,
the response's own URL). `@octokit/plugin-paginate-rest`'s iterator, which
the package used until it owned its transport, followed that URL to any
origin with the auth header attached; a scripted fetch returning a foreign
`Link` header proved it.

So every request the public raw surface (`request`, `requestDecoded`,
`paginate`, `paginateStream`) makes is confined in the transport
(`packages/github/src/internal/transport.ts`):

- A `baseUrl`, `url`, `request` or `method` parameter is refused by name. The
  list is `OCTOKIT_REQUEST_OPTION_KEYS` in
  `packages/github/src/internal/requestOptions.ts`, minus the options the raw
  surface accepts (`headers`, `mediaType`, and `data`, which replaces the body
  but cannot move it). Only a cast reaches this, since the types exclude them.
  A body field that would be read as an option, such as a webhook
  configuration's `url`, goes inside `data`.
- The URL the transport itself would send — its route expansion's
  `endpoint(defaults, route, params).url`, so template expansion, absolute
  routes and the base are all applied — must be on the configured base's
  origin.
- The page walk (`pageSource`) refuses any page whose URL is on another
  origin before requesting it, and resolves a relative `Link` target
  against the configured base.

The rules are written once, in `packages/github/src/internal/confinement.ts`
(`rawRequestRefusal`, `refusedRequest`); the transport supplies its own
URL expansion to them.

Every refusal is a `GitHubError` of `kind: "refused"` with no status and
nothing on the wire, matching `uploadAsset`'s refusal of a foreign upload
URL. A refused page fails the walk rather than ending it, because a walk that
stopped early would return a truncated collection as if it were complete.

The shipped doubles, `GitHubClient.makeTest` (and `layerTest`) and
`GitHubFixtures.layer`, apply the same functions in front of their four
raw members, so a consumer's suite on a double sees the refusal production
would raise. They also run `internal/wireBody.ts`, the one place a method and a
body become what is sent: a body JSON cannot hold (a `bigint`, a cycle) and a
method that is not HTTP's are `refused` on a double as on the live client, and
so are such variables of a double's `graphql`, and variables the document's
schema refuses. A page carries no body, so a
paged route is checked for its method alone. A double has no configured base, so it is held to github.com's
REST root (`expandOnDotcom` in `internal/transport.ts`, the route expansion
over github.com's defaults, which never sends): an absolute-URL route on a double must name
`api.github.com`. A refused call never reaches the override, the fixture or
`fixtures.requested`, as a refused live call never reaches the wire. Only the
`Link`-header check has no double counterpart, since a double's pages come
from a recorded array.

### Interrupting a walk aborts its page request

Each page is an Effect sent through `sendOver` in the calling fiber, so
interrupting `paginate` or `paginateStream` interrupts the page attempt and
core aborts the HTTP request. (Under octokit's iterator, which dropped every
request option, the fiber's `AbortSignal` never reached a page request and a
fix had to thread it through by hand.) Interrupting a walk aborts the
in-flight page and requests nothing further
(`packages/github/__test__/PaginationAbort.test.ts`, over a fetch that never
resolves).

### An artifact download keeps the storage address private

`WorkflowArtifact.download` asks GitHub for the artifact's zip, reads the
`location` of the redirect, and fetches that address without the token. The
address is a credential, so the two requests go through `getOnce`
(`packages/github/src/internal/http.ts`), which follows no redirect, bounds the
body, opens no span and turns every failure, defects included, into a
`GitHubTransportError`. It does that in an uninterruptible region: with an
interruption pending, core skips an ordinary recovery handler and keeps a
failure a dying finalizer turned into a defect, request and all. The public
surface cannot carry the download, so the client carries it as a second
module-private symbol property (`internal/downloads.ts`), which the App layers'
rotating client delegates too.

A redirect to a URL under the API's own base is a renamed or transferred
repository, so it is followed with the token. The base path decides and not the
origin, because an Enterprise Server can host storage itself.

A storage failure is `kind: "transport"` with its status in the `reason` only,
because `status` means GitHub's own answer, and a retry starts again from GitHub
for a new address.

### The release-asset upload host comes from the configured base

Asset uploads go to a separate host: `https://uploads.github.com` on
github.com, `https://<host>/api/uploads` on GitHub Enterprise Server (GitHub's
GHES REST docs for "Upload a release asset"). `GitHubRelease.uploadAsset`
used to hard-code the github.com host, so a client configured for GHES sent
its installation or personal token to github.com. The host is now derived by
`uploadsBaseUrlFor` (`packages/github/src/internal/uploads.ts`) from the base
URL the client was configured with: absent or `https://api.github.com` →
`https://uploads.github.com`; `…/api/v3` → `…/api/uploads`; anything else →
the configured base itself, so the token never goes to a host the caller did
not configure.

The public surface cannot reach the upload host, since it is confined to the
API host. `makeClientShape` marks the shape it builds with a module-private
symbol property carrying an upload channel: the configured base, and a
request function that sends to `uploadsBaseUrlFor(base)` and is confined to
that origin. It takes no host from its caller, and only code that imports
`internal/uploads.ts` can name it. The property survives a `{ ...client }`
spread, so a spread client uploads through its channel and not through an
overridden `requestDecoded`. A shape the package did not build (a
hand-written double, `makeTest`, a fixture) carries none: it is read as
github.com for the cross-check below, and the upload goes to its own
`requestDecoded`, so a double records it. The release's own `uploadUrl` is
response data, so it is never the route. It is a cross-check: its origin must equal the derived host's, or
the upload fails `kind: "refused"` with no status before any request. That
is what refuses a GHES release reached through an unmarked client, rather
than sending the GHES token to github.com.

A shape built from another shape must carry a channel of its own, because a
fresh literal reads as "not built here". `GitHubApp.layerClient` and
`GitHubApp.layerAppClient` build their client as a rotating facade over a
live inner client, and the facade once omitted the channel: under App auth
an upload went to `api.github.com/repos/…/releases/{id}/assets`, where GitHub
serves no uploads, and a GHES App's upload was refused because the expected
host fell back to `uploads.github.com`. The facade's channel carries the
configured base and delegates each upload through the current inner client,
so an upload after a token rotation uses the new token
(`packages/github/__test__/GitHubRelease.upload.test.ts`).

### Resource ids come off the wire as `number | bigint`

`@octokit/types` v17 widened every GitHub resource id to `number | bigint`,
future-proofing the generated map against ids past 2^53. The public surface
stays `id: number`: REST payloads arrive through `JSON.parse`, which never
yields a bigint, so the union is a claim about a future that has not
happened. One internal leaf, `packages/github/src/internal/ids.ts`, narrows
it, and every response-mapping site that reads an id goes through it — the
check-run ref, the comment record, the App identity's user id, the
issue-comment writes. A new mapping site adds a call to that funnel, never a
cast. If GitHub ever crosses 2^53, the coercion is not the fix: the `id:
number` fields on the record classes would need redesigning, and the funnel
is where that would show up.

## The escape hatch is from the route table, never from typing

A route GitHub does not document in its OpenAPI schema, or one whose live
shape differs from it, goes through a decoding request that takes a
**mandatory** schema. Two real cases: release-asset upload (omitted by
`@octokit/types`' generator because it takes a raw binary body on the upload host)
and the attestation reads (the client's API version is newer than the one the
generated types describe, so the live contract differs from the description).

A hand-written route owns its query parameters in the template. Outside the
generated map, nothing tells route expansion that a given parameter is a query
parameter, so a parameter it cannot place is silently dropped — the live
symptom was a rejection on every asset upload, from a call whose arguments
all looked right. The template must spell them, and in two forms rather than
one: an "optional" parameter in an RFC 6570 template is not optional in the
way a caller assumes, since an absent value still expands to a dangling
separator. The general lesson: the typed route table does more work than
routing, and every parameter-placement decision the generated map makes for
free must be made by hand on a route that is not in it — with a dropped
value, not a type error, as the failure mode.

## The client shape

See `packages/github/src/GitHubClient.ts`. One request member, one
decoding-request member, a collected and a streaming paginate, a GraphQL
member, and an effect-valued rate-limit snapshot. Every member is an
`Effect`, a `Stream`, or a function returning one — including the snapshot,
which is an effect-valued property — so the whole shape stays mock-optional
and stubbable from a partial record.

Layer variants: from an explicit token, and from the ambient config
provider. Both require the application's `HttpClient.HttpClient` in `R`:
the package's own transport sends every request through that client
(`sendOver`), so no request can reach the global `fetch`. There is no
`fetch` option. The config variant reads a
redacted token and fails with
`ConfigError` — an honest "no token is configured" rather than a
wire-failure type. The layer is then testable by providing a provider, is
not Actions-coupled, and lets a consumer let the config error sit in the
layer's error channel instead of writing a comment justifying an `orDie`.
The App-authenticated variant lives in
[the App module](github-app-auth.md#where-the-app-client-layer-lives), for
reachability reasons.

## Pagination

Three hazards shape the model: a list read that hard-codes its page size
gives the caller no control, a list read that does not paginate silently
truncates (a pull request with more than a page of comments loses its
sticky-comment marker), and a test double that ignores page options makes
truncation structurally untestable.

Four rules:

1. **Every paginating method takes page options and forwards them.** No
   method hard-codes them, and a test drives each list method through a
   counting fixture and asserts the page requests it issued.
2. **The page size is validated, not clamped.** A caller asking for more
   than GitHub's ceiling has a bug — GitHub silently caps and the caller's
   arithmetic is then wrong. Failing typed at the boundary is the intended
   input-hardening posture.
3. **Both a collected and a streaming form share one engine.** The collected
   form is the stream run to completion, and the page bound is applied
   inside the iterator adapter so the traversal stops issuing requests
   rather than filtering after the fact.
4. **A non-paginating route is a compile error**, which an
   operation-string-plus-callback surface could never express. The set of
   paginating routes, and the envelope key each one's items sit under, is
   `src/internal/paginatingRoutes.ts`, generated from
   `@octokit/openapi-types` (a devDependency) and exported
   as the type `Rest.PaginatingRouteNamespaces`. A `GET` paginates when it
   takes `per_page` and answers a list, or answers a linked array and takes a
   cursor; a route with several arrays in its envelope is named by hand in the
   generator, which fails on one it does not know. A route GitHub has retired
   declares no `200` and drops out.
   `__test__/paginatingRoutes.test.ts` fails on drift, checks the envelope
   keys against `@octokit/plugin-paginate-rest`'s own map, and checks that
   every `Rest.PaginatingRoute` has a `Rest.Item`.

The live page source is the transport's `Link`-header walk (`pageSource`
in `src/internal/transport.ts`, over core's `Headers.parseLink`), a port of
the paginate plugin's iterator: its cursor advances only on success, so
wrapping it in the retry re-requests a failed page rather than skipping it,
and it carries a compare endpoint's `page` continuation (until
`page * per_page` reaches `total_commits`), the envelope normalization (an
envelope yields its one array, a comparison its `commits`, and an envelope of
counts alone an empty page), and the empty-repository 409, which ends
the walk empty. Only a first page's 409 does so, and the caller can refuse
even that: `PageOptions.firstPageConflict` is `"empty"` when absent, and
`"fail"` makes the 409 fail the read. `PageOptions.failOnConflict(options)`
sets it and keeps the other fields. The transport knows no route, so the
default holds on every one, a raw read of an attestation route included;
`Attestation.listForSubject` passes `"fail"`, because its caller must not read
"I do not know" as "there are none". The fixture client reads the same field,
and `__test__/firstPageConflict.test.ts` runs each case over both. On a later
page a 409 always fails the walk, because a cut list would read as a whole
one. A GraphQL connection walk and `GitHubCommit.changedFiles` have page
sources of their own and do not read the field: there a 409 always fails. Unlike the plugin, it fails `decode` when a page names as next one
the walk has already read, which would loop. Also unlike the plugin, it fails `decode` on a success reply that
holds no list, which would otherwise read as an empty one.
`__test__/pageWalk.test.ts` pins each. The page bound and
header capture live in the engine.

There is exactly one pagination implementation
(`packages/github/src/internal/paginate.ts`), and the seam that keeps it
that way is a page source. One resource pages by file at a fixed size on a
route the paginate plugin does not list as paginating (its payload is an object, not an
array), so it constructs pages itself and hands them to the same engine. The
fixture client double in [the `github` module's testing
section](../modules/github.md#testing) feeds the same engine from recorded
arrays, so it cannot drift from the live behaviour.

One documented GitHub constraint stays documented rather than papered over: a
single commit's file list pages by file while a comparison pages by commit,
so a one-commit comparison is permanently truncated at the file cap. One
resource still filters client-side after fetching, because GitHub has no
server-side ref-prefix filter for it, with a short-circuit on the common case
so the full walk is rarely paid.
