---
id: "0249"
title: "runtimes: one namespace per module, a service or class is NodeResolver.NodeResolver, and Runtime, the credential layers and the host functions are renamed"
kind: breaking
shows: typed
applies:
  "@effected/runtimes": ">=0.27.0"
detect: ["(^|[^A-Za-z0-9_.\"'])(BunResolverOptions|DenoResolverOptions|NodeResolverOptions|BunRelease|DenoRelease|GitHubAuthShape|GitHubReleaseFeedShape|GitHubReleaseFeedListOptions|GitHubTag|GitHubReleaseEntry|NodePhase|NodeScheduleData|NodeScheduleEntry|NodeReleaseLine|nodeReleaseLine|RuntimeChecksumOptions|ChecksumLocation|ChecksumSubject|DistributionRequest|RuntimeArch|RuntimeOs|RuntimeHost|RuntimeChecksumSource|DistributionError)([^A-Za-z0-9_]|$)", "(import|export).*([^A-Za-z0-9_])(isLtsPhase|InvalidScheduleDateError|NoMatchingVersionError|UnresolvableDefaultError|FreshnessError|ResolutionSource|Increments|AuthenticationError|RateLimitError|NetworkError|ResponseParseError|GitHubReleaseFeedError|RuntimeChecksumError|ChecksumFetchError|ChecksumFileError|DistributionError|UnsupportedHostError|UnsupportedVersionError|Runtime)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/runtimes(/checksum|/distribution)?[\"']", "^[[:space:]]*(type[[:space:]]+)?(isLtsPhase|InvalidScheduleDateError|NoMatchingVersionError|UnresolvableDefaultError|FreshnessError|ResolutionSource|Increments|AuthenticationError|RateLimitError|NetworkError|ResponseParseError|GitHubReleaseFeedError|RuntimeChecksumError|ChecksumFetchError|ChecksumFileError|DistributionError|UnsupportedHostError|UnsupportedVersionError)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_])(GitHubAuth\\.(anonymous|token)|RuntimeChecksum\\.(maxBytes|retries))([^A-Za-z0-9_]|$)", "yield[*][[:space:]]*[(]?[[:space:]]*(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_.\"'])(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)\\.(make|makeOption|makeEffect|of|use|useSync|key|fields|identifier|mapFields|extend|annotate|check|Type|Encoded|Service)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)\\[", "(:|<|[|]|&|=|=>|[(])[[:space:]]*(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_])(readonly|keyof|typeof|extends|implements|satisfies|instanceof|new)[[:space:]]+(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)([^A-Za-z0-9_.]|$)", "([^A-Za-z0-9_*])(as|is)[[:space:]]+(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)([^A-Za-z0-9_.[:space:]]|[[:space:]]+[^f[:space:]]|$)", ",[[:space:]]*(BunResolver|DenoResolver|NodeResolver|GitHubAuth|GitHubReleaseFeed|NodeRelease|NodeSchedule|ResolvedVersions|RuntimeDistribution)[[:space:]]*[>|&]", "import\\([[:space:]]*[\"']@effected/runtimes[\"']"]
exclude: ["*.md"]
---

- `@effected/runtimes` exports eleven namespaces, one per module, from the root and from the subpaths of the same names: `BunResolver`, `DenoResolver`, `GitHubAuth`, `GitHubReleaseFeed`, `JsRuntime`, `NodeRelease`, `NodeResolver`, `NodeSchedule`, `ResolvedVersions`, `RuntimeChecksum` and `RuntimeDistribution`. Check the names against the installed `.d.ts`.
- What a resolver answers is unchanged, and so are the download URLs, the digests, the instance members, the error messages, the span names, the service keys, the `_tag`s and the schema identifiers. A stored value or error decodes as before.
- The service or class a module is named after is inside it, so it takes both parts wherever it is yielded, provided, constructed, a type, a schema or the right side of `instanceof`: `yield* NodeResolver.NodeResolver`, `Layer.succeed(GitHubAuth.GitHubAuth)`, `NodeRelease.NodeRelease.make({ ... })`, `: ResolvedVersions.ResolvedVersions`. The layers and functions stand beside it, so `NodeResolver.layer`, `BunResolver.layerOffline`, `GitHubReleaseFeed.layerDefault`, `NodeSchedule.fromData(...)`, `RuntimeChecksum.sha256(...)` and `RuntimeDistribution.resolve(...)` need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `BunResolver`, `DenoResolver`, `NodeResolver`, `GitHubAuth`, `GitHubReleaseFeed` (the services) | the same name twice, such as `NodeResolver.NodeResolver` |
| `BunResolverOptions`, `DenoResolverOptions`, `NodeResolverOptions` | `BunResolver.Options`, `DenoResolver.Options`, `NodeResolver.Options` |
| `BunRelease`, `DenoRelease` | `BunResolver.Release`, `DenoResolver.Release` |
| `NodeRelease`, `NodeSchedule`, `ResolvedVersions`, `RuntimeDistribution` (the classes), and `make` of each | the same name twice, such as `NodeRelease.NodeRelease.make` |
| `GitHubAuth.anonymous`, `GitHubAuth.token` | `GitHubAuth.layerAnonymous`, `GitHubAuth.layerToken` |
| `GitHubAuthShape` | `GitHubAuth.Shape` |
| `GitHubReleaseFeedShape`, `GitHubReleaseFeedListOptions`, `GitHubTag`, `GitHubReleaseEntry` | `GitHubReleaseFeed.Shape`, `.ListOptions`, `.Tag`, `.Entry` |
| `GitHubReleaseFeedError`, `AuthenticationError`, `RateLimitError`, `NetworkError`, `ResponseParseError` | the same names, in `GitHubReleaseFeed` |
| `NodePhase`, `NodeScheduleData`, `NodeScheduleEntry`, `NodeReleaseLine`, `nodeReleaseLine` | `NodeSchedule.Phase`, `.Data`, `.Entry`, `.ReleaseLine`, `.releaseLine` |
| `isLtsPhase`, `InvalidScheduleDateError` | the same names, in `NodeSchedule` |
| `ResolutionSource`, `Increments`, `NoMatchingVersionError`, `UnresolvableDefaultError`, `FreshnessError` | the same names, in `ResolvedVersions` |
| `Runtime` | `JsRuntime.JsRuntime` |
| `RuntimeChecksum.maxBytes`, `RuntimeChecksum.retries` | `RuntimeChecksum.MAX_BYTES`, `RuntimeChecksum.RETRIES`; `RuntimeChecksum.timeout` is unchanged, and there is no class `RuntimeChecksum` |
| `RuntimeChecksumOptions`, `ChecksumLocation`, `ChecksumSubject` | `RuntimeChecksum.Options`, `.Location`, `.Subject` |
| `RuntimeChecksumError`, `ChecksumFetchError`, `ChecksumFileError` | the same names, in `RuntimeChecksum` |
| `DistributionRequest`, `RuntimeArch`, `RuntimeOs`, `RuntimeHost`, `RuntimeChecksumSource` | `RuntimeDistribution.Request`, `.Arch`, `.Os`, `.Host`, `.ChecksumSource` |
| `RuntimeHost.fromProcess`, `RuntimeHost.fromRunner` | `RuntimeDistribution.hostFromProcess`, `RuntimeDistribution.hostFromRunner` |
| `DistributionError` | `RuntimeDistribution.RuntimeDistributionError`: a type alias of a union, so no tag and no message changed |
| `UnsupportedHostError`, `UnsupportedVersionError` | the same names, in `RuntimeDistribution` |

- No pattern finds an import that names only modules whose calls did not change, such as `import { NodeResolver } from "@effected/runtimes"`: the line is correct, and what changes is each use of the service. List the files with `git grep -nE "@effected/runtimes"` and read them.
- No pattern finds: `Runtime` alone on a line of an import of several lines, or its uses; a service or class passed as a plain value after another argument (`Effect.provideService(program, GitHubAuth, auth)`), in an array literal or after `return`; a class alone on a line of a type written over several lines; a name under an import alias; several old names on one line of an import of several lines; or a name read through a namespace import of the root (`Runtimes.GitHubTag`, now `Runtimes.GitHubReleaseFeed.Tag`). The typecheck reports each of these. In an untyped file, `GitHubAuth.anonymous` and the two checksum bounds read as `undefined`, and `GitHubAuth.token` throws when called.
- The patterns also match correct code that imports a class or a service by name from its subpath, such as `import { NodeResolver } from "@effected/runtimes/NodeResolver"` and then `yield* NodeResolver`, and a name of your own or of another package, such as Effect's `RateLimitError` and `AuthenticationError`. Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace.
- `Effect.catchTag("NetworkError", ...)` and every other tag need no change.
- No other package of the kit exports these names, so a consumer holds them through `@effected/runtimes` alone.
- A test that replaces `RuntimeChecksum.sha256` or another of these functions with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/runtimes/RuntimeChecksum", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use: `nodeResult` from `@effected/runtimes/RuntimeDistribution` takes about three quarters of what it takes from the root.
