---
"@effected/github": minor
---

## Breaking Changes

### The enterprise teams routes are gone from `RestRoute`

GitHub dropped the enterprise teams endpoints from its API description, so `RestRoute` no longer has the 17 routes under `/enterprises/{enterprise}/teams`. A call such as `client.request("GET /enterprises/{enterprise}/teams", …)` no longer compiles. No service in this package used them.

**Migration:** if your enterprise still serves one of these routes, call it through `client.requestDecoded`, which takes any route and a schema for the response.

### Retired routes no longer count as paginating

`RestPaginatingRoute` no longer has the three enterprise teams lists or the three GitHub Classroom lists (`GET /classrooms`, `GET /classrooms/{classroom_id}/assignments` and `GET /assignments/{assignment_id}/accepted_assignments`). GitHub now answers the Classroom routes with `410 Gone`.

**Migration:** delete the call. There is no replacement route.

## Features

### Routes and fields from GitHub's December 2026 API description

- `RestRoute` gains the Actions policies, runner version deprecation, code scanning AI scan and app installation property routes, `GET /repos/{owner}/{repo}/actions/jobs/{job_id}/steps/{step_number}/logs`, `POST /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers/rerequest`, the issue `relates_to` routes and `GET /repos/{owner}/{repo}/stargazers/history`
- `client.paginate` accepts four of them: Actions policies for an organization and for a repository, an issue's `relates_to` list and the stargazer history
- Response types carry the new fields, such as `archived_at` and `archived_by` on a label, and `issues/create` accepts `parent_issue_id`

## Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @octokit/types | dependency | updated | ^18.0.0 | ^19.0.0 |
