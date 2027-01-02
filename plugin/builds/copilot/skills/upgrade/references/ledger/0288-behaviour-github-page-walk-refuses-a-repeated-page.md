---
id: "0288"
title: "github: a page walk fails when a next link repeats a page or a later page answers 409, and a fixture's first-page 409 is an empty list"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])rel=\\\\?[\"']next", "(^|[^A-Za-z0-9_])GitHubFixtures[.]failure([^A-Za-z0-9_]|$)"]
---

- Every list read over REST, `paginate` and `paginateStream` included, fails with a `GitHubError` of kind `"decode"` when it would ask for a page it has already read. It asked again without end.
- A 409 on a page after the first fails the walk. It ended the walk, and the pages read so far were answered as the whole list. On the first page a 409 is still an empty list, on every route.
- `PageOptions.PageOptions` takes `firstPageConflict: "fail"`, which makes a first-page 409 fail the read. Pass it where an empty list would be taken as an answer, such as a raw `paginate` of an attestation route. `Attestation.listForSubject` needs no change: it still fails on a 409.
- `GitHubFixtures.layer`, which was `GitHubClient.layerFixture`, reads a first-page 409 as the live client does. A test that scripts `GitHubFixtures.makeRawFailure({ status: 409 })`, which was `GitHubFixtures.failure`, under `paginate` and expects a failure gets an empty list, unless the read passes `firstPageConflict: "fail"`. It failed on every route. Read each hit for a `status: 409`; another status needs no change here.
- The typecheck finds none of this. Look for a scripted `fetch` or `HttpClient` that answers every request with the same `Link: <...>; rel="next"`: a walk over it now fails. Give each page its own address, or set `maxPages`: a walk that stops at its bound asks for no repeated page and does not fail.
- No pattern finds a reply kept in a JSON file, or a `Link` header that a helper of your own builds.
