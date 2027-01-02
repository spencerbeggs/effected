---
type: Interface
title: "@effected/github GraphQL"
description: Typed GraphQL documents over the same client, errors and spans as REST.
status: stable
x-okfit-kind: api
resource: ../../packages/github/src/GraphQL.ts
tags: [bundle]
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T15:39:57Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:11:30.132Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
  - by: human:spencer
    at: 2026-12-14T20:14:50Z
  - by: human:spencer
    at: 2027-01-02T16:26:39Z
x-okfit-integrity:
  generated:
    body: 118c7fb49d952220
  verified:
    by: human:spencer
    at: 2027-01-02T16:26:39Z
    content: 43b5faa178b99cf1
    resources:
      '../../packages/github/src/GraphQL.ts': 489b3c49a0082ed5
---

# @effected/github GraphQL

GraphQL is the package's second transport: a `GraphQL.Document`
(`packages/github/src/GraphQL.ts`) carrying a name, the document text, a
variables schema and a response schema, executed through the same client, the same
[error taxonomy](github-errors-and-retry.md) and the same span conventions
as a REST call. There is no separate GraphQL service. Package-wide framing
is in [the `github` module](../modules/github.md).

What differs from [the REST surface](github-rest-client.md) is ownership:
REST routes come from a generated map describing all of GitHub, while every
GraphQL document here is one the kit chose to write — see
[the ownership limitation](../limitations/github-graphql-schema-not-owned.md).

## Typed documents, decoded responses

One call builds a document: `GraphQL.makeDocument({ name, document,
variables?, response, headers? })`. Both types are inferred, the variables
from a `Schema.Codec<V, Record<string, unknown>>` and the answer from
`response`, so no call spells a type argument. Core's `effect/graphql` builds
its operations the same way. Neither schema may need a service, because the
client runs them itself.

The client encodes the variables, posts the document and decodes the
response, so a GraphQL result is a domain value rather than an `unknown` the
caller casts, and a decode failure becomes
[the decode kind](github-errors-and-retry.md#seven-errors-and-classification-happens-once)
with the schema error carried structurally.

- **The variables schema decides what is sent.** A struct drops a key it does
  not declare, in silence at runtime, so a document declares every variable its
  text does, the `first` and `after` of a connection included. An open `input`
  is a `Schema.Record(Schema.String, Schema.Unknown)`, as
  `GitHubRepository.applySettings` needs. `__test__/GraphQLWire.test.ts` pins
  the whole JSON body of every document the package owns, so a dropped key
  fails there.
- **Encoding is synchronous.** `encodeVariables` answers a `Result`, and
  `graphqlBody` in `internal/wireBody.ts` turns it into the body or a refusal.
  The live client and the shipped doubles both call it, so a value the schema
  refuses fails `kind: "refused"` with the same reason on each, before any
  request. The reason names the expected type and the path and not the value,
  which may be a secret.
- **`V` is invariant** (`in out V` on the class). Inferred variance would be
  contravariant, and a document that declares fewer variables would then pass
  for one that declares more, whose extra variables its schema would drop.
- **Without `variables`, `V` is `Record<string, never>`** and the call takes
  `{}`. Core answers `Schema.Struct<{}>` there, whose type `{}` accepts any
  object and whose encoder passes any key through, so a stray variable would
  compile and be sent. The schema behind the default is a record of `Never`,
  which refuses a key at runtime too. It is an overload of its own, not a
  default type parameter, so an annotation or a type argument cannot claim
  variables that no schema encodes.
- **A walk takes its type from the document.** `paginateConnection` infers `V`
  from the document and asks for `Omit<V, "first" | "after">`. Inferring it from
  the variables argument would make an invariant document match that argument
  exactly, and refuse `"x"` for a nullable variable. A bound on the document's
  encoder requires that `V` admits the cursor the walk sends, `null` included.

The name is not decoration: it names the span and the error's operation
field, rather than a literal `"graphql"` standing in for every call.

There is no separate GraphQL service. The only thing one could do beyond the
typed document is error shaping — parsing another error's message string
looking for an errors array — and with a typed error carrying that array
structurally there is nothing left for it to do.

## On the wire: `POST /graphql` with a `data` body

The transport (`packages/github/src/internal/transport.ts`) sends
`POST /graphql` through the same route expansion and request call as REST,
with the whole body as `data: { query, variables }` (`variables` omitted
when there are none). octokit's own `graphql`, which an earlier transport
called, merges a call's variables into its request options
and reads `baseUrl`, `headers`, `request`, `mediaType` and `operationName`
off them as the request itself, so a variable named `baseUrl` sent the
authenticated call, token attached, to that host. Inside `data`, route
expansion reads no key as a request option, so every variable name, `baseUrl` and
`query` included, reaches GitHub as a variable. No name is refused, because
variable names are the document's own namespace.

On GitHub Enterprise Server the REST root is `https://<host>/api/v3` and
GraphQL is served at `https://<host>/api/graphql`, so `<base>/graphql` would
miss it. A configured base ending in `/api/v3` is rewritten to `/api/graphql`,
the rewrite `@octokit/graphql` applied, and any other base keeps the route's
own `/graphql` under it. The endpoint is derived from the configured base
alone, so it never names another host. That is why the GraphQL call sends
through the transport directly with its own `url`, rather than through the confined
REST `request`, which refuses a `url` option from a caller (see the REST
client interface's "The token stays on the configured base"): the URL here is
the transport's own, never a caller's.

GitHub answers a GraphQL failure with HTTP 200 and an `errors` array. The
transport hands that array with the response headers to
`errorFromThrowable` (published by `GraphQL`), which reads it structurally, so a failure
classifies the same way it did through `@octokit/graphql`; an HTTP failure's
reason is the body's `message` (or `HTTP <status>`), without a
documentation URL.

## A document owns its headers

`GraphQL.makeDocument` takes `headers`, sent with every call of that
document: what a header unlocks, a preview media type in `accept` for
instance, is a property of the fields the document selects, so the
document carries it rather than each call. Because the document is what
every client receives, the App layers' rotating facade and the shipped
doubles need no change to carry it. Names are lowercased when the document
is built. `authorization`, `content-type`, `content-length` and `host` are
refused there with a `RangeError`, a wiring bug raised where it was
written, as `RepositoryPatch.makeUnsafe` raises one: the client owns the credential
and the JSON body. The transport sets `authorization` after every other
header when a token is configured, but an unauthenticated client would
have sent the document's.

## Connections page through the one engine

`paginateConnection` and `paginateConnectionStream` walk a connection by
its `pageInfo { hasNextPage endCursor }` cursor, decoded with
`GraphQL.PageInfo`. They take the client (anything with its `graphql`
member), a document that declares `$first` and `$after`, the other
variables, and a function that picks the connection out of the answer.
The walk is a page source handed to the same engine every REST list read
uses (`internal/paginate.ts`, now generic over its failure), so
`PageOptions` means one thing everywhere: `perPage` is `first`, default
100, and `maxPages` stops requests rather than trimming afterwards. Every
page goes through `client.graphql`, so it carries the document's headers,
the retry policy and the error taxonomy, and a double's `graphql` drives
it. The cursor advances only on a decoded page. A page claiming
`hasNextPage` with no `endCursor`, or with one the walk has already asked
for, however many pages back, fails `kind: "decode"`, because ending early would return a
truncated collection as complete and following it would loop.

GitHub answers `null` for a node the token cannot see. The walk drops it and
emits `NonNullable` of the node's type, so a document declares its nodes as
`Schema.NullOr(...)` and no caller filters. A page of `null` alone still counts
as a page and moves the cursor. A document that does not admit `null` fails
`kind: "decode"` on such a page. An answer that also carries `errors` still
fails the call: `readGraphQLAnswer` in `internal/transport.ts` refuses it before
any node is read.

The package's own connection reads go through it too. `GitHubIssue.linkedIssues`
and `ChangelogInfo.commit` take the first page in the query they already send,
and walk the connection from its start only when that page says there is more, so
the common case stays one request. `GitHubIssue.isCrossReferencedBy` walks the
timeline from its start and stops at the first match, which is the pull request
of that number in the issue's own repository: the source's `nameWithOwner` is
compared, without case, with the name GitHub answers for the repository asked
for, so a renamed repository still matches. None of them returns a
truncated list as a complete one. Each passes over a `null` node, on the first
page as in the walk: the issue reads filter it, `isCrossReferencedBy` inside the
function that picks the connection, which runs before the walk drops anything.

They are free functions over the client rather than client members, since
they need nothing from the transport, so no client shape gained a member.

`PullRequest.listMergeStates` stays on the paginated REST list plus
`nodes(ids:)`. GraphQL's `Repository.pullRequests` filters a head by
`headRefName` only (its arguments are `states`, `labels`, `headRefName`,
`baseRefName` and `orderBy`), so it cannot say `owner:ref` and would mix a
fork's same-named branch into the answer; REST's `head` filter is exact.

## A response class can be its own wire schema

`PullRequest.MergeState` is decoded straight from GraphQL's answer: its
nullable fields are `Schema.OptionFromNullOr` and its timestamps
`Schema.DateTimeUtcFromString`, so the class is the document's response
schema and no projection sits between them. GitHub's enums are literal
unions spelled as GitHub spells them, and a value outside them fails
`kind: "decode"`; the one exception is the merge method, which
`MergeMethod.FromGitHub` decodes from GitHub's capitals into the kit's
lowercase `MergeMethod` so it round-trips into `setAutoMerge`.

A read over many pull requests uses `nodes(ids:)`, which answers
positionally, one entry per id and `null` for an id that resolves to
nothing. `PullRequest` batches it at 100 ids per call through one helper
shared by the merge-commit fill and `listMergeStates`; an answer of the
wrong length, or a `null` for an id the REST list just returned, fails as a
decode error rather than pairing answers with the wrong pull requests.

## Ownership: the mechanism is ours, the schema may not be

The rule that sorts documents between the kit and its consumers:

- **A document whose subject is a GitHub primitive this package already
  models is owned here** — linked issues, cross-reference timeline probes,
  creating a branch linked to an issue (which has no REST equivalent, and is
  the clearest case for owning a document at all), enabling or disabling
  auto-merge behind
  [the resource method](github-resources.md#shapes-corrected-against-the-domain-rather-than-against-fixtures),
  and a pull request's merge state (`reviewDecision`, `autoMergeRequest`,
  `mergeQueueEntry`, `mergeStateStatus`), which only GraphQL carries — see
  [the reads that say how a change will land](github-resources.md#reads-that-say-how-a-change-will-land).
- **A document that merely happens to be spelled in GraphQL has no place
  here.** A consumer that does over GraphQL what a REST resource method
  already does reached for it only because it happened to hold a node id;
  the resource method is the answer.
- **A document whose subject is a domain no other consumer touches stays
  with that consumer.** Project boards are one repository's domain, not the
  kit's; that consumer constructs its own typed document value, gaining
  typed variables, a decoded response and the structural already-exists
  discriminant in place of a message sniff. The document type is the
  mechanism, owned here; a domain schema is content, owned by whoever has
  the domain.

Where two spellings of one owned document exist, the strict superset wins
and the resource method exposes its extra filter rather than shipping two
documents.
