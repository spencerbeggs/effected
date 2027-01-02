---
id: "0289"
title: "github: GraphQLDocument.make is one call, and a schema types and encodes the variables"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])GraphQLDocument[.]make([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])GraphQLDocument<", "(^|[^A-Za-z0-9_])encodeVariables([^A-Za-z0-9_]|$)"]
---

`GraphQLDocument.make` returned a function that took the variables as a type argument. It now answers the document itself, and the variables are a schema:

```ts
// before
const OwnerLogin = GraphQLDocument.make({
  name: "ownerLogin",
  document: "query ($owner: String!) { repositoryOwner(login: $owner) { login } }",
  response: OwnerResponse,
})<{ readonly owner: string }>();

// after
const OwnerLogin = GraphQLDocument.make({
  name: "ownerLogin",
  document: "query ($owner: String!) { repositoryOwner(login: $owner) { login } }",
  variables: Schema.Struct({ owner: Schema.String }),
  response: OwnerResponse,
});
```

- Delete the trailing `<...>()` and write its type as the `variables` schema. For `<Record<string, never>>()` or `<{}>()`, leave `variables` out; the call still takes `{}`. A document that takes a variable needs the schema: an annotation or a type argument alone does not compile.
- **A key the schema does not declare is no longer sent.** Every key of the object used to go out. A literal with an extra key does not compile, but a key that arrives through a wider object or a cast is dropped in silence. Declare every variable the document text does, a connection's `first` and `after` included, which `paginateConnection` adds itself. The typecheck rejects a connection document that leaves them out, or whose `after` does not take both a string and `null`.
- A variable that holds an open object, such as a mutation's `input`, is `Schema.Record(Schema.String, Schema.Unknown)`, which sends every key.
- An encoder passed to the second call goes into the schema. `make({...})<{ since: Date }>((v) => ({ since: v.since.toISOString() }))` becomes `variables: Schema.Struct({ since: Schema.DateFromString })`.
- A value the schema refuses fails `client.graphql` with a `GitHubGraphQLError` of kind `"refused"`, named for the document, before any request. Nothing checked a value before. `makeTest`, `layerTest` and `layerFixture` refuse it too, so a test that passes a wrong value through a cast now fails.
- `document.encodeVariables(variables)` answers a `Result` of the encoded object or a `SchemaError`, where it answered the object. Read it with `Result.match` or `Result.getOrThrow`.
- `GraphQLDocument<A, V>` is exact in `V`. A document that needs other variables than a parameter declares no longer passes for it, in either direction. Give both the same variables.
- The second type parameter of `paginateConnection` and `paginateConnectionStream` is the document's whole variables type, where it was the variables without `first` and `after`. Drop explicit type arguments and let the call infer them.
