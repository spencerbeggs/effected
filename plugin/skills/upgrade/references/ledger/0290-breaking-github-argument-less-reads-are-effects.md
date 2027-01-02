---
id: "0290"
title: "github: eight service reads that take no argument are effects, not functions"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["[.](languages|vulnerabilityAlerts|automatedSecurityFixes|privateVulnerabilityReporting)\\(\\)", "(^|[^A-Za-z0-9_])(rulesets?|variables?|environments?)[.]list\\(\\)", "(^|[^A-Za-z0-9_])(AuthenticatedApp|CodeScanning|DeploymentEnvironment|RepositorySecurity|RepositoryVariable|Ruleset)[.](makeTest|layerTest)\\(", "(yield[*][[:space:]]*|(map|flatMap|andThen|succeed|mock|provideService)\\()(AuthenticatedApp|CodeScanning|DeploymentEnvironment|RepositorySecurity|RepositoryVariable|Ruleset)([^A-Za-z0-9_.]|$)", "[^A-Za-z0-9_](get|list|languages|vulnerabilityAlerts|automatedSecurityFixes|privateVulnerabilityReporting)[\\\\]*\\([\\\\]*\\) was called but not stubbed"]
---

Delete the `()` from each of these. The member is the effect itself:

| Service | Member |
| --- | --- |
| `AuthenticatedApp` | `get` |
| `CodeScanning` | `languages` |
| `DeploymentEnvironment` | `list` |
| `RepositorySecurity` | `vulnerabilityAlerts`, `automatedSecurityFixes`, `privateVulnerabilityReporting` |
| `RepositoryVariable` | `list` |
| `Ruleset` | `list` |

```ts
// before
const found = yield* rulesets.list();
const scoped = variables.list().pipe(Repo.provide(ref));

// after
const found = yield* rulesets.list;
const scoped = variables.list.pipe(Repo.provide(ref));
```

- An override in `makeTest` or `layerTest`, or in a double you wrote by hand, is an effect too: `Ruleset.layerTest({ list: () => Effect.succeed([]) })` becomes `Ruleset.layerTest({ list: Effect.succeed([]) })`. For an override that counts its calls or answers differently each time, wrap the body: `list: Effect.sync(() => { calls++; return []; })`.
- The compiler flags a call and an override it can see the type of. It sees neither in a JavaScript file, behind a cast to `any` or `never`, nor in a mock function typed `any`. Such a call throws `is not a function`, and such an override dies with `Not a valid effect` or, under `yield*`, `is not iterable`, when the code runs. Read each hit for these.
- The defect of a member that has no override is now `Ruleset.makeTest: list was read but not stubbed`, where it was `list() was called but not stubbed`. Check a test that matches the text.
- Nothing else changes. Each run still sends its own request, in a span of the same name, and reads `Repo` afresh.
- `RepositoryVariable.listForEnvironment` and the `list` of `RepositorySecret`, `CheckRun`, `GitHubCommit`, `GitHubIssue`, `GitHubRelease`, `GitTag` and `PullRequest` take arguments, some of them optional, and stay functions. Keep their `()`. `WorkflowDispatch.list` and the reads of `GitHubRepository` that take no argument were effects already, and need no change.
- The patterns find `list` and `get` by the service's name or by the usual variable names. A service held under another name, or read through a computed key such as `security[name]()`, needs the compiler.
