---
id: "0292"
title: "github: repositoryPatch is RepositoryPatch.makeUnsafe, and refuses a key with a RepositoryPatchError"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])repositoryPatch([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])RepositoryPatch(Draft|Extra|Options|ReservedKey)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])RepositoryPatch([^A-Za-z0-9_.]|$)"]
---

The builder and its types are in one namespace, `RepositoryPatch`, which the package root exports:

| Before | After |
| --- | --- |
| `repositoryPatch(draft, options)` | `RepositoryPatch.makeUnsafe(draft, options)` |
| the type `RepositoryPatch` | `RepositoryPatch.RepositoryPatch` |
| `RepositoryPatchDraft` | `RepositoryPatch.Draft` |
| `RepositoryPatchExtra` | `RepositoryPatch.Extra` |
| `RepositoryPatchOptions` | `RepositoryPatch.Options` |
| `RepositoryPatchReservedKey` | `RepositoryPatch.ReservedKey` |

```ts
// before
import { repositoryPatch } from "@effected/github";
const patch = repositoryPatch({ has_issues: config.has_issues }, { extra: config.extra });

// after
import { RepositoryPatch } from "@effected/github";
const patch = RepositoryPatch.makeUnsafe({ has_issues: config.has_issues }, { extra: config.extra });
```

- **A refused key no longer throws a `RangeError`.** It throws a `RepositoryPatch.RepositoryPatchError`, a tagged error that is not a `RangeError`. An `instanceof RangeError` or an `error.name === "RangeError"` around the call still compiles and no longer matches, so the refusal goes on as an unhandled error. Check what catches each call.
- Read the error's `key` and its `kind` in place of the text: `"reserved"` for a request option, `owner`, `repo` or `__proto__`; `"graphqlOnly"` for a setting that only `GitHubRepository.applySettings` can set; `"declared"` for a known setting passed in `extra`.
- The message starts with `RepositoryPatch:`, where it started with `repositoryPatch:`. The rest is the same but for a request option, which is no longer called an octokit one.
- Where the keys come from data and the code wraps the call in a `try`, call `RepositoryPatch.makeResult` instead. It takes the same arguments and answers the same error in a `Result`.
- Which keys are refused is unchanged, and so is the patch that is built.
- `import { RepositoryPatch }` and `import type { RepositoryPatch }` still resolve, to the namespace. The compiler flags the bare name used as a type. The third pattern also finds an import that is already right.
