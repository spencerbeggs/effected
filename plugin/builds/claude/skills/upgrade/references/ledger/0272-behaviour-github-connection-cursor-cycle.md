---
id: "0272"
title: "github: a GraphQL connection whose cursors go round fails decode, where it paged for ever"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])paginateConnection(Stream)?([^A-Za-z0-9_]|$)", "answered the cursor it was asked for"]
---

- `GraphQL.paginateConnection` and `GraphQL.paginateConnectionStream` fail with a `GitHubGraphQLError` of kind `"decode"` at the first page that answers a cursor the walk has already asked for. They used to notice only a page that repeated its own cursor, so a cycle of two or more was requested without end.
- The `reason` is now `a page answered a cursor that was already asked for, which would loop`, for both cases. Check a test that matches the old text, `a page answered the cursor it was asked for, which would loop`.
- In a test double, give each page its own `endCursor`. Two pages that share one now fail, even when other pages lie between them.
- A `maxPages` set only to guard against such a cycle can go.
- No pattern finds a wrapper of your own around either function under another name.
