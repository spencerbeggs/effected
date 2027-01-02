---
id: "0268"
title: "github: a refusal by the package itself is kind refused, where it was rejected, transport or a made-up 404"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["hasKind\\([^)]*[\"']rejected[\"']", "kind[[:space:]]*[!=]==?[[:space:]]*[\"']rejected[\"']", "case[[:space:]]+[\"']rejected[\"']", "status[[:space:]]*[!=]==?[[:space:]]*422([^0-9]|$)", "(^|[^A-Za-z0-9_])GitHubErrorKind([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])roleId([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])GitHubGraphQLError([^A-Za-z0-9_]|$)"]
---

- `GitHubErrorKind` has one more member, `"refused"`, and so has the `kind` of `GitHubGraphQLError`. An exhaustive `switch` or `Record` over the kinds no longer typechecks: add the case.
- `"rejected"` is now always GitHub's own answer. Every check the package makes itself is `"refused"`, on both errors.
- These failures were `GitHubError`s of kind `"rejected"` with `status: 422`. They are now kind `"refused"` with no `status`, because GitHub never answered 422:

| Call | When |
| --- | --- |
| `GitHubContent.getFile`, `getFileOption` | the path is a directory, is not a regular file, or came back without base64 content |
| every `GitBranch` method but `createLinked` | the name is empty |
| every `GitTag` method that takes a tag | the name is empty |
| `GitTag.resolve` | the tag nests more than five levels deep, or points at no commit |

- These were `"rejected"` with no `status`, and are now `"refused"`, still with no `status`:

| Call | When |
| --- | --- |
| `GitHubClient` `request`, `requestDecoded`, `paginate`, `paginateStream`, on the live client and its doubles | the request would go to another host, moves the request with a parameter, or a next page is on another host |
| the same | the body cannot be serialized, or the method is not an HTTP method |
| `GitHubRelease.uploadAsset` | the release's upload URL is on another host |
| `WorkflowArtifact.download` | the `HttpClient` follows redirects itself, or the API redirects without end |
| `GitHubIssue.label`, which was `labelOption` | the name is empty, `.` or `..` |

- `GitHubClient.graphql` fails with a `GitHubGraphQLError` of kind `"refused"` when a variable cannot be written as JSON, such as a `bigint` or a value that holds itself. It was `"transport"`, and the default `RetryPolicy` waited and tried again for a request it could never build. Nothing is sent, as before. Where a handler for `"transport"` means "GitHub was not reachable", this failure no longer lands in it. Write the `bigint` as a string or a number.
- `GitHubClient.makeTest`, `layerTest` and `layerFixture` refuse the same bodies, methods and GraphQL variables with the same errors. They served them before, so a test that passes a `bigint` in a body or in variables now fails, where the program it tests already failed. Nothing is recorded in `requested`.
- `Ruleset.roleId` fails with `"refused"` and no `status` for a name the organization does not have. It was `"notFound"` with `status: 404`, though GitHub had answered the list. A handler for `"notFound"` around it must also take `"refused"`. A 404 for the list itself is still `"notFound"`.
- Where code handles `"rejected"` or a 422 from one of those calls, match `"refused"`: `GitHubError.hasKind("rejected", "refused")` keeps both. The compiler flags no comparison with `"rejected"` or `422`, because both are still legal.
- The `reason` text is unchanged. The `message` no longer holds `(422)` or, for `roleId`, `(404)`: `GitBranch.create failed: a branch name is required`. Check log searches and snapshots.
- A 422 from GitHub is still `"rejected"` or `"alreadyExists"`.
- `"refused"` is never retried. In a test, build one with `GitHubError.refused(operation, reason)` or `GitHubGraphQLError.refused(operation, reason)`.
- You can hold such an error through any program that uses those services, and through the `cause` of an error that keeps it.
- No pattern finds the operands in the other order (`422 === error.status`), a kind held in a variable or a list, or a `Match` or `catchTags` arm that reads `error.kind` indirectly.
