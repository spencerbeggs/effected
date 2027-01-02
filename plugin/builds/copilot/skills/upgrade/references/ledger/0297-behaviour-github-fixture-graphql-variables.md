---
id: "0297"
title: "github: the fixture client records GraphQL variables as encoded, and unstubbed covers GraphQL documents"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])kind[\"']?[[:space:]]*:[[:space:]]*[\"']graphql[\"']", "(^|[^A-Za-z0-9_])kind[[:space:]]*[!=]==?[[:space:]]*[\"']graphql[\"']", "(^|[^A-Za-z0-9_])requested[^A-Za-z0-9_;][^;]*[.]params([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])unstubbed:[[:space:]]*[\"'](fail|empty)[\"']", "(^|[^A-Za-z0-9_])(GitHubFixtures[.]failure|makeRawFailure)([^A-Za-z0-9_]|$)", "no graphql fixture for"]
---

This applies to tests that use the fixture client, `GitHubFixtures.layer` from `@effected/github/testing`, which was `GitHubClient.layerFixture`. Three things changed for a GraphQL call.

**The `params` of a recorded call are the encoded variables**, which is what the live client sends. They were the object the caller passed:

```ts
// before: the caller's Date
assert.deepStrictEqual(requested[0]?.params, { login: "octocat", since: new Date("2026-12-01T10:00:00.000Z") });

// after: what goes on the wire
assert.deepStrictEqual(requested[0]?.params, { login: "octocat", since: "2026-12-01T10:00:00.000Z" });
```

- Variables whose schema encodes each value to itself, such as strings and numbers, record as before.
- The search also finds the `params` of a REST call, which did not change. Skip those.
- A key the document's `variables` schema does not declare is absent from `params`, as it is from the request.

**A document with no fixture follows `unstubbed`.** It died under every setting:

| `unstubbed` | A GraphQL document with no fixture |
| --- | --- |
| absent, or `"die"` | dies, naming the document, as before |
| `"fail"` | fails with a `GraphQL.GitHubGraphQLError` of kind `"notFound"` |
| `"empty"` | answers `{}`, which is not decoded |

- Check each test that sets `"fail"` or `"empty"`. A missing GraphQL fixture stopped it before. Now the code under test may recover from the failure, or read a field of `{}` and get `undefined`, and the test can pass for the wrong reason. Record a fixture under `graphql` for every document the test reaches.
- A test that expects the death under `"fail"` or `"empty"` needs the new outcome.

**A REST failure recorded under `graphql` dies, naming the document.** That is a `GitHubError.GitHubError`, or a `GitHubFixtures.makeRawFailure(...)`, which was `GitHubFixtures.failure(...)`. Under `graphql` either was decoded as the document's data, so it failed with kind `"decode"`, or was served as the answer where the schema takes anything. Record a `GraphQL.GitHubGraphQLError` there instead: the call fails with it. The search also finds a raw failure under `request` or `paginate`, which did not change. Skip those. No pattern finds a `GitHubError` under `graphql`, so read each `graphql` table of fixtures.
