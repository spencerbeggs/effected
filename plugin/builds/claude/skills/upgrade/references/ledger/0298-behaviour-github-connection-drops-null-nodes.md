---
id: "0298"
title: "github: paginateConnection drops the null nodes of a connection, and its element type loses null"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])paginateConnection(Stream)?([^A-Za-z0-9_]|$)"]
---

GitHub answers `null` for a node the token cannot see. `GraphQL.paginateConnection` and `GraphQL.paginateConnectionStream` now drop each one. They used to hand it to you:

```ts
// before: the caller filters
const seen = (yield* paginateConnection(client, Items, variables, (data) => data.items)).filter(
  (node) => node !== null,
);

// after: nothing to filter
const seen = yield* GraphQL.paginateConnection(client, Items, variables, (data) => data.items);
```

- The element type is `NonNullable` of the node's type, so it has no `null` and no `undefined`. Delete the filter, the `?.` and the null check that handled one. The compiler flags none of them, because each is still legal.
- **Keep `Schema.NullOr(...)` around the node in the document's `response`.** The answer is decoded before a node is dropped, so a schema without it fails the page with kind `"decode"`.
- Check code that counts the nodes, pairs them with another list by position, or reports the `null` ones as hidden. To see them, walk the pages with `client.graphql` yourself.
- A page of nothing but `null` still counts toward `maxPages`, and the walk goes on to the next.
- A test that expects `null` among the nodes needs the list without it.
- No pattern finds a wrapper of your own around either function under another name.
