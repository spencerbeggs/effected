---
"@effected/github-actions": minor
---

## Breaking Changes

### `Action.run` releases your layer after the failure report, and a failing release only warns

`Action.run` now holds the `layer` you pass it open until the program has finished and its failure, if any, has been reported, then releases it. Finalizers in that layer see the run's real exit, so a finalizer that branches on success or failure now sees a failed run as failed.

A layer finalizer that fails no longer fails the step. It prints one `::warning::` line with the rendered cause, and the run's exit code is unchanged. An action that relied on a failing cleanup (a cache save, an artifact upload) to turn the step red must now check its result inside the program.

### HTTP client changes

* `ClientLayerOptions.fetch` is removed
* `GitHubToken.clientLayer` and `Checkout.checkout` now require `HttpClient.HttpClient`; `ActionRuntime.layer` already provides one, so an action on it needs no change
* The cache, artifact, GitHub-cache blob store, OIDC token, tool download and detached-process readiness requests no longer send `traceparent` or `b3` headers

**Migration:** replace a custom `fetch` with a custom `HttpClient` layer. A test that builds `GitHubToken.clientLayer` or runs `Checkout.checkout` outside `ActionRuntime.layer` must provide an `HttpClient`.

### Span names and attribute keys carry the `effected.github_actions` prefix

Every span is renamed from `Module.operation` to `effected.github_actions.Module.operation`: `ActionCache.save` is now `effected.github_actions.ActionCache.save`. Span attributes move to `effected.github_actions.<snake_case>` keys:

| Old key | New key |
| :--- | :--- |
| `audience` | `effected.github_actions.audience` |
| `key` (cache) | `effected.github_actions.cache_key_length`: the key's length, never the key |
| `tool` / `version` | `effected.github_actions.tool_name` / `tool_version` |
| `name` / `version` (package manager) | `effected.github_actions.package_manager_name` / `package_manager_version` |
| `pid` | `effected.github_actions.process_id` |
| `name` / `artifactId` (artifact) | `effected.github_actions.artifact_name` / `artifact_id` |
| `outcome` (check document) | `effected.github_actions.check_document_outcome` |

The annotation keys `ActionLogger` writes are unchanged.

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute by key must use the new names.

## Features

* New metrics `effected.github_actions.spawn.count` (processes that ended, tagged `exit_class`) and `effected.github_actions.spawn.duration` (seconds from spawn to end)
