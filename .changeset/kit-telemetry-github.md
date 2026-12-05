---
"@effected/github": minor
---

## Breaking Changes

### Requests go through Effect's `HttpClient`

The package now sends every request, octokit's included, through Effect's `HttpClient` instead of the global `fetch`. The live layers require `HttpClient.HttpClient`, and the `fetch` options are removed:

* `GitHubClientOptions.fetch`, `GitHubAppOptions.fetch` and `GitHubUserAuthOptions.fetch` are removed
* `GitHubClient.layerFromToken` and `GitHubUserAuth.layer` now require `HttpClient` (they required nothing)
* `GitHubClient.layerFromConfig` and `GitHubApp.cachedClientLayer` now also require `HttpClient`
* `GitHubApp.layer`, `layerWith`, `clientLayer` and `appClientLayer` now require `Signature | HttpClient`
* `GitHubUserAuthTemporary.cause` is a credential-free transport failure, with a fixed message and no underlying cause
* An interrupted call returns only after its request has ended
* A request with a stream or form body is refused

**Migration:** provide an `HttpClient` layer, such as `FetchHttpClient.layer` from `effect/http`, beside the GitHub layers, and replace a custom `fetch` with a custom `HttpClient`. Use a plain client: no base URL, credentials or retries of its own. A GitHub Action on `ActionRuntime.layer` needs no change, since that layer already provides one.

### Span names and attribute keys carry the `effected.github` prefix

Every span is renamed from `Module.operation` to `effected.github.Module.operation`: `ActionsOidc.verify` is now `effected.github.ActionsOidc.verify`. Every span attribute moves to an `effected.github.<snake_case>` key, and generic names became specific ones: `number` and `prNumber` are `pull_number` or `issue_number`, `id` is `check_run_id` or `release_id`, `name` is `check_name`, `status` is `check_status`, `method` is `merge_method`, `prefix` is `tag_prefix`, `document` is `graphql_document`, and counts such as `changes`, `topics`, `fields` and `labels` are `change_count`, `topic_count`, `field_count` and `label_count`. The `operation` log annotation is `effected.github.operation`, and the device-flow reply status is the semantic-convention `http.response.status_code`. The `ChangelogInfo.batch` span now declares the `Debug` level.

**Migration:** dashboards, alerts, sampling rules, tests and log queries that match a span name or read a key must use the new names. The plugin's span index lists every key.

## Features

* New metrics `effected.github.http.requests` (request attempts, tagged `http.request.method` and `status_class`), `effected.github.http.duration` (seconds per attempt, including reading the body) and `effected.github.http.retries` (retries the client performs)
* Each attempt also appears as core's HTTP client span under your tracer; disable it with `HttpClient.TracerDisabledWhen` if you do not want it
