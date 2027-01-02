---
id: "0268"
title: "github: a refusal by the package itself is kind refused with no status, where it was rejected with 422"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["hasKind\\([^)]*[\"']rejected[\"']", "kind[[:space:]]*[!=]==?[[:space:]]*[\"']rejected[\"']", "case[[:space:]]+[\"']rejected[\"']", "status[[:space:]]*[!=]==?[[:space:]]*422", "(^|[^A-Za-z0-9_])GitHubErrorKind([^A-Za-z0-9_]|$)"]
---

- `GitHubErrorKind` has one more member, `"refused"`. An exhaustive `switch` or `Record` over the kinds no longer typechecks: add the case.
- These failures were `GitHubError`s of kind `"rejected"` with `status: 422`. They are now kind `"refused"` with no `status`, because GitHub never answered 422:

| Call | When |
| --- | --- |
| `GitHubContent.getFile`, `getFileOption` | the path is a directory, is not a regular file, or came back without base64 content |
| every `GitBranch` method but `createLinked` | the name is empty |
| every `GitTag` method that takes a tag | the name is empty |
| `GitTag.resolve` | the tag nests more than five levels deep, or points at no commit |

- Where code handles `"rejected"` or a 422 from one of those calls, match `"refused"`: `GitHubError.hasKind("rejected", "refused")` keeps both. The compiler flags no comparison with `"rejected"` or `422`, because both are still legal.
- The `reason` text is unchanged. The `message` no longer holds `(422)`: `GitBranch.create failed: a branch name is required`. Check log searches and snapshots.
- A 422 from GitHub is still `"rejected"` or `"alreadyExists"`. So is the client's own refusal to send a request to another host, `uploadAsset`'s refusal of another origin, and `labelOption`'s of an unusable name: `"rejected"` with no `status`.
- `"refused"` is never retried. In a test, build one with `GitHubError.refused(operation, reason)`.
- You can hold such an error through any program that uses those services, and through the `cause` of an error that keeps it.
- No pattern finds the operands in the other order (`422 === error.status`), a kind held in a variable or a list, or a `Match` or `catchTags` arm that reads `error.kind` indirectly.
