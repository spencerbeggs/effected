---
"@effected/github": patch
---

## Bug Fixes

* `Rest.Data<R>` now resolves to `void` for a route GitHub describes with no response body, such as a `204` delete, where it was `never`. `client.request("DELETE ...")` is typed `Effect<void, GitHubError>` rather than `Effect<never, GitHubError>`. There is no runtime change. Code that relied on such a call typing as never-returning now sees `void`.
