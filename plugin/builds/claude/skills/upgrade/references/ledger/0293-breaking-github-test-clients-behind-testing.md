---
id: "0293"
title: "github: the fixture client and TestArtifactServer are in @effected/github/testing, and every module has its own subpath"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
detect: ["[.]layerFixture([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])GitHubFixtures[.]failure([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(GitHubFixtures|RawFailure|RecordedCall|TestArtifactServer|TestArtifactAnswer|TestArtifactRequest)([^A-Za-z0-9_].*)?from [\"']@effected/github[\"']", "^[[:space:]]*(type )?(RawFailure|TestArtifactAnswer|TestArtifactRequest),?$", "(^|[^A-Za-z0-9_])TestArtifactServerOptions([^A-Za-z0-9_]|$)"]
---

The two test clients are no longer in the package root. Import each as a namespace from `@effected/github/testing`:

| Before, from `@effected/github` | After, from `@effected/github/testing` |
| --- | --- |
| `GitHubClient.layerFixture(fixtures)` | `GitHubFixtures.layer(fixtures)` |
| `GitHubFixtures.failure(response)` | `GitHubFixtures.makeRawFailure(response)` |
| the type `GitHubFixtures` | `GitHubFixtures.GitHubFixtures` |
| `RawFailure` | `GitHubFixtures.RawFailure` |
| the type `RecordedCall` | `GitHubFixtures.RecordedCall` |
| `TestArtifactServer.make(options)` | `TestArtifactServer.make(options)`, on the namespace |
| the type `TestArtifactServer` | `TestArtifactServer.TestArtifactServer` |
| the type `TestArtifactServerOptions` | `TestArtifactServer.Options` |
| the types `TestArtifactAnswer`, `TestArtifactRequest` | `TestArtifactServer.TestArtifactAnswer`, `TestArtifactServer.TestArtifactRequest` |

```ts
// before
import { GitHubClient, GitHubFixtures } from "@effected/github";
const client = GitHubClient.layerFixture({
  request: { "GET /user": GitHubFixtures.failure({ status: 500 }) },
});

// after
import { GitHubFixtures } from "@effected/github/testing";
const client = GitHubFixtures.layer({
  request: { "GET /user": GitHubFixtures.makeRawFailure({ status: 500 }) },
});
```

- `GitHubClient.makeTest` and `GitHubClient.layerTest` stay on `GitHubClient`, and so does every other service's `makeTest` and `layerTest` with its service.
- There is no subpath for the two modules themselves. `@effected/github/GitHubFixtures` and `@effected/github/TestArtifactServer` do not resolve.
- Every other module has a subpath of its own name, such as `import * as GitHubClient from "@effected/github/GitHubClient"`. The root import still works, and lists each module as a namespace. A subpath under `internal/` does not resolve.
- Two messages follow the new names. A GraphQL call with no fixture dies with `GitHubFixtures.layer: no graphql fixture for <name>`, and the refusal of `GitHubClient.makeTest` ends with `use GitHubFixtures.layer from @effected/github/testing for recorded responses.` Change a test that compares either text.
- A name that stands on its own line of a longer import has a pattern only for `RawFailure`, `TestArtifactAnswer` and `TestArtifactRequest`. The typecheck reports the others, a dynamic `import()` of the package, and a member read through a namespace import of the root, as in `Github.RawFailure`.
