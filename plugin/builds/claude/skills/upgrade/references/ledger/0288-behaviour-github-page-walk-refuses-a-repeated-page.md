---
id: "0288"
title: "github: a page walk fails when GitHub's next link repeats a page, where it looped for ever"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])rel=\\\\?[\"']next"]
---

- Every list read over REST, `paginate` and `paginateStream` included, fails with a `GitHubError` of kind `"decode"` when it would ask for a page it has already read. It asked again without end.
- A 409 on a page after the first fails the walk. It ended the walk, and the pages read so far were answered as the whole list. On the first page a 409 is still an empty list, on every route.
- `PageOptions` takes `firstPageConflict: "fail"`, which makes a first-page 409 fail the read. Pass it where an empty list would be taken as an answer, such as a raw `paginate` of an attestation route. `Attestation.listForSubject` needs no change: it still fails on a 409.
- `layerFixture` reads a first-page 409 as the live client does. A test that scripts `GitHubFixtures.failure({ status: 409 })` under `paginate` and expects a failure gets an empty list, unless the read passes `firstPageConflict: "fail"`. It failed on every route.
- Only a test finds this: a scripted `fetch` or `HttpClient` that answers every request with the same `Link: <...>; rel="next"`. Give each page its own address, or set `maxPages`: a walk that stops at its bound asks for no repeated page and does not fail.
- No pattern finds a reply kept in a JSON file, or a `Link` header that a helper of your own builds.
