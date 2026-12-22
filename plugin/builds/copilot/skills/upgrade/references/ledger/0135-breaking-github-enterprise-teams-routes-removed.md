---
id: "0135"
title: "github: RestRoute drops the enterprise teams routes, and the retired Classroom lists no longer paginate"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.43.0"
detect: ["/enterprises/[{]enterprise[}]/teams", "(GET|POST|PUT|PATCH|DELETE) /(classrooms|assignments)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["github-openapi-30"]
---

`@effected/github` types its routes from GitHub's December 2026 API description, which has no enterprise teams endpoints and answers the GitHub Classroom endpoints with `410 Gone`.

- **Where you call a route under `/enterprises/{enterprise}/teams`** through `request` or `paginate`, the route no longer compiles. If the enterprise still serves it, call it through `requestDecoded` with a schema for the response; otherwise delete the call.
- **Where you paginate a Classroom list**, delete the call. No route replaces it.

The same release adds routes `paginate` accepts: the Actions policies of an organization or a repository, an issue's `relates_to` list and a repository's stargazer history. Replace a `requestDecoded` workaround for one of them with the typed call.
